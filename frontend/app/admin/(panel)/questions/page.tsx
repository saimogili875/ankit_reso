'use client';

import React, { useEffect, useState, useCallback, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  HelpCircle,
  Plus,
  Search,
  Menu,
  X,
} from 'lucide-react';
import { apiClient, ApiError } from '@/lib/api-client';
import { asList, PaginatedResponse } from '@/lib/api-utils';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import {
  QuestionTree,
  QuestionTypeTabs,
  QuestionFormModal,
  QuestionList,
  QuestionItem,
  QuestionCounts,
  TreeExam,
  TreeSelection,
  QuestionTypeFilter,
} from '@/components/admin/questions';

function AdminQuestionsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // URL-synced states
  const initialType = (searchParams.get('type')?.toUpperCase() as QuestionTypeFilter) || 'ALL';

  // Library Tree State
  const [tree, setTree] = useState<TreeExam[]>([]);
  const [isTreeLoading, setIsTreeLoading] = useState(true);
  const [isMobileTreeOpen, setIsMobileTreeOpen] = useState(false);
  const [treeSelection, setTreeSelection] = useState<TreeSelection>({ level: 'ALL' });

  // Type Tab State
  const [activeTypeTab, setActiveTypeTab] = useState<QuestionTypeFilter>(initialType);

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDifficulty, setFilterDifficulty] = useState<string>('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Questions Data & Counts
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [isQuestionsLoading, setIsQuestionsLoading] = useState(true);
  const [counts, setCounts] = useState<QuestionCounts>({
    total: 0,
    by_type: { SINGLE: 0, MULTIPLE: 0, NUMERICAL: 0 },
    by_difficulty: { EASY: 0, MEDIUM: 0, HARD: 0 },
    pyq: 0,
  });

  // Flat Exams lookup for modal PYQ tagging
  const [examsLookup, setExamsLookup] = useState<Array<{ id: string; name: string }>>([]);

  // Selection & Bulk
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  // Single Item Delete
  const [deleteTarget, setDeleteTarget] = useState<QuestionItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Modal State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<QuestionItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Feedback Alerts
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // 1. Fetch Tree Hierarchy
  const fetchTree = useCallback(async () => {
    setIsTreeLoading(true);
    try {
      const data = await apiClient.get<TreeExam[]>('/admin-panel/questions/tree/');
      const treeData = asList<TreeExam>(data);
      setTree(treeData);
      setExamsLookup(treeData.map((e) => ({ id: e.id, name: e.name })));
    } catch (err: unknown) {
      console.error('[AdminQuestions fetchTree error]', err);
    } finally {
      setIsTreeLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTree();
  }, [fetchTree]);

  // 2. Build Filter Query String
  const buildQuery = useCallback(
    (overrideParams: Record<string, string | number | undefined> = {}) => {
      const params = new URLSearchParams();

      // Tree scope
      if (treeSelection.level === 'EXAM' && treeSelection.examId) {
        params.set('exam', treeSelection.examId);
      } else if (treeSelection.level === 'CLASS' && treeSelection.classId) {
        params.set('class', treeSelection.classId);
      } else if (treeSelection.level === 'SUBJECT' && treeSelection.subjectId) {
        params.set('subject', String(treeSelection.subjectId));
      } else if (treeSelection.level === 'CHAPTER' && treeSelection.chapterId) {
        params.set('chapter', treeSelection.chapterId);
      }

      // Type Tab
      if (activeTypeTab === 'PYQ') {
        params.set('pyq', 'true');
      } else if (activeTypeTab !== 'ALL') {
        params.set('question_type', activeTypeTab);
      }

      // Difficulty
      if (filterDifficulty) {
        params.set('difficulty', filterDifficulty);
      }

      // Search
      if (searchQuery.trim()) {
        params.set('q', searchQuery.trim());
      }

      // Overrides
      for (const [k, v] of Object.entries(overrideParams)) {
        if (v !== undefined && v !== '') {
          params.set(k, String(v));
        } else {
          params.delete(k);
        }
      }

      return params.toString();
    },
    [treeSelection, activeTypeTab, filterDifficulty, searchQuery]
  );

  // 3. Fetch Counts & Questions List
  const fetchQuestionsAndCounts = useCallback(async () => {
    setIsQuestionsLoading(true);
    try {
      const qsQuery = buildQuery({ page, page_size: pageSize });
      const countsQuery = buildQuery();

      const [qRes, cRes] = await Promise.all([
        apiClient.get<PaginatedResponse<QuestionItem>>(`/admin-panel/questions/?${qsQuery}`),
        apiClient.get<QuestionCounts>(`/admin-panel/questions/counts/?${countsQuery}`),
      ]);

      if (qRes) {
        setQuestions(asList<QuestionItem>(qRes));
        setTotalQuestions(qRes.count || (Array.isArray(qRes) ? qRes.length : 0));
      }

      if (cRes) {
        setCounts(cRes);
      }
    } catch (err: unknown) {
      console.error('[AdminQuestions fetch error]', err);
      const msg = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Failed to load questions.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setIsQuestionsLoading(false);
    }
  }, [buildQuery, page, pageSize]);

  useEffect(() => {
    fetchQuestionsAndCounts();
  }, [fetchQuestionsAndCounts]);

  // Sync Tab with URL
  const handleTabChange = (newTab: QuestionTypeFilter) => {
    setActiveTypeTab(newTab);
    setPage(1);
    setSelectedIds([]);

    const params = new URLSearchParams(searchParams.toString());
    if (newTab === 'ALL') {
      params.delete('type');
    } else {
      params.set('type', newTab.toLowerCase());
    }
    router.replace(`?${params.toString()}`);
  };

  // Tree Selection Handler
  const handleTreeSelect = (selection: TreeSelection) => {
    setTreeSelection(selection);
    setPage(1);
    setSelectedIds([]);
    setIsMobileTreeOpen(false);
  };

  // Selection Checkboxes
  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAllOnPage = () => {
    const pageIds = questions.map((q) => q.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  // Delete Single Question
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await apiClient.delete(`/admin-panel/questions/${deleteTarget.id}/`);
      setFeedback({ type: 'success', message: 'Question deleted successfully.' });
      setDeleteTarget(null);
      setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id));
      await Promise.all([fetchQuestionsAndCounts(), fetchTree()]);
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Failed to delete question.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setIsDeleting(false);
    }
  };

  // Bulk Delete
  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setIsBulkDeleting(true);
    try {
      await Promise.all(
        selectedIds.map((id) => apiClient.delete(`/admin-panel/questions/${id}/`))
      );
      setFeedback({
        type: 'success',
        message: `Successfully deleted ${selectedIds.length} question(s).`,
      });
      setSelectedIds([]);
      setBulkDeleteOpen(false);
      await Promise.all([fetchQuestionsAndCounts(), fetchTree()]);
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Bulk delete encountered an issue.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setIsBulkDeleting(false);
    }
  };

  // Export Selected
  const handleExport = (format: 'json' | 'csv') => {
    const targetQuestions =
      selectedIds.length > 0
        ? questions.filter((q) => selectedIds.includes(q.id))
        : questions;

    if (targetQuestions.length === 0) {
      setFeedback({ type: 'error', message: 'No questions available to export.' });
      return;
    }

    if (format === 'json') {
      const jsonStr = JSON.stringify(targetQuestions, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `questions-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const headers = ['ID', 'Type', 'Difficulty', 'Subject', 'Chapter', 'Question', 'Correct Answer'];
      const rows = targetQuestions.map((q) => {
        let answer = '';
        if (q.question_type === 'NUMERICAL') {
          answer = `${q.numerical_lower_bound ?? ''} - ${q.numerical_upper_bound ?? ''}`;
        } else {
          answer = q.options
            .filter((o) => o.is_correct)
            .map((o) => o.option_text)
            .join(' | ');
        }
        return [
          q.id,
          q.question_type,
          q.difficulty,
          q.subject_name || '',
          q.chapter_name || '',
          `"${(q.question_text || '').replace(/"/g, '""')}"`,
          `"${answer.replace(/"/g, '""')}"`,
        ];
      });

      const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `questions-export-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }

    setFeedback({
      type: 'success',
      message: `Exported ${targetQuestions.length} questions as ${format.toUpperCase()}.`,
    });
  };

  // Save (Create/Update) Question from Modal
  const handleSaveQuestion = async (payload: Partial<QuestionItem>) => {
    setIsSaving(true);
    try {
      if (editingQuestion) {
        await apiClient.put(`/admin-panel/questions/${editingQuestion.id}/`, payload);
        setFeedback({ type: 'success', message: 'Question updated successfully.' });
      } else {
        await apiClient.post('/admin-panel/questions/', payload);
        setFeedback({ type: 'success', message: 'Question created successfully.' });
      }
      setIsFormOpen(false);
      setEditingQuestion(null);
      await Promise.all([fetchQuestionsAndCounts(), fetchTree()]);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5 pb-12">
      {/* PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <HelpCircle className="w-6 h-6 text-brand-400" />
            Academic Question Bank
          </h1>
          <p className="text-sm text-slate-400">
            Exam and chapter-scoped library of Single Choice, Multiple Choice, and Numerical problems.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Mobile tree toggle */}
          <Button
            type="button"
            variant="outline"
            onClick={() => setIsMobileTreeOpen(true)}
            className="lg:hidden border-slate-800 text-slate-300 flex items-center gap-1.5"
          >
            <Menu className="w-4 h-4 text-brand-400" />
            <span>Syllabus Tree</span>
          </Button>

          <Button
            onClick={() => {
              setEditingQuestion(null);
              setIsFormOpen(true);
            }}
            className="bg-brand-500 hover:bg-brand-600 text-white flex items-center gap-2 shadow-lg shadow-brand-500/20"
          >
            <Plus className="w-4 h-4" />
            <span>Add Question</span>
          </Button>
        </div>
      </div>

      {/* FEEDBACK ALERT */}
      {feedback && (
        <div
          className={`p-4 rounded-xl flex items-center justify-between gap-3 text-sm animate-in fade-in ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            onClick={() => setFeedback(null)}
            className="text-xs opacity-70 hover:opacity-100 transition-opacity"
          >
            ✕
          </button>
        </div>
      )}

      {/* MAIN TWO-COLUMN WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* DESKTOP LEFT TREE COLUMN (3.5 / 12) */}
        <div className="hidden lg:block lg:col-span-4 xl:col-span-3 sticky top-4 max-h-[calc(100vh-6rem)]">
          <QuestionTree
            tree={tree}
            selection={treeSelection}
            onSelect={handleTreeSelect}
            onRefreshTree={fetchTree}
            isLoading={isTreeLoading}
          />
        </div>

        {/* MOBILE DRAWER TREE */}
        {isMobileTreeOpen && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm lg:hidden flex">
            <div className="w-5/6 max-w-sm h-full bg-slate-900 border-r border-slate-800 p-3 flex flex-col shadow-2xl animate-in slide-in-from-left">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-2">
                <span className="text-sm font-bold text-slate-100">Browse Syllabus</span>
                <button
                  onClick={() => setIsMobileTreeOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto">
                <QuestionTree
                  tree={tree}
                  selection={treeSelection}
                  onSelect={handleTreeSelect}
                  onRefreshTree={fetchTree}
                  isLoading={isTreeLoading}
                />
              </div>
            </div>
          </div>
        )}

        {/* RIGHT QUESTIONS LIST & TOOLBAR (8.5 / 12) */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-4">
          {/* TOP STICKY TAB BAR */}
          <QuestionTypeTabs
            activeTab={activeTypeTab}
            onChangeTab={handleTabChange}
            counts={counts}
          />

          {/* ACTIVE SCOPE PILL / TOOLBAR */}
          <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Scope Breadcrumb */}
            <div className="flex items-center gap-2 text-xs truncate">
              <span className="text-slate-500 shrink-0 font-medium">Scope:</span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-brand-300 font-semibold truncate border border-slate-700/60">
                {treeSelection.level === 'ALL'
                  ? 'All Library Questions'
                  : treeSelection.name || treeSelection.level}
              </span>
              {treeSelection.level !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => handleTreeSelect({ level: 'ALL' })}
                  className="text-xs text-slate-400 hover:text-slate-200 underline shrink-0"
                >
                  Clear filter
                </button>
              )}
            </div>

            {/* Search & Difficulty Filter Toolbar */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-500" />
                <input
                  type="text"
                  placeholder="Search problem text..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-brand-500"
                />
              </div>

              <select
                value={filterDifficulty}
                onChange={(e) => {
                  setFilterDifficulty(e.target.value);
                  setPage(1);
                }}
                className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-brand-500"
              >
                <option value="">All Difficulties</option>
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium</option>
                <option value="HARD">Hard</option>
              </select>
            </div>
          </div>

          {/* QUESTIONS LIST */}
          <QuestionList
            questions={questions}
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
            onSelectAll={handleSelectAllOnPage}
            onClearSelection={() => setSelectedIds([])}
            onEdit={(q) => {
              setEditingQuestion(q);
              setIsFormOpen(true);
            }}
            onDelete={(q) => setDeleteTarget(q)}
            onBulkDelete={() => setBulkDeleteOpen(true)}
            onExport={handleExport}
            page={page}
            totalCount={totalQuestions}
            pageSize={pageSize}
            onPageChange={setPage}
            isLoading={isQuestionsLoading}
          />
        </div>
      </div>

      {/* QUESTION FORM MODAL */}
      <QuestionFormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingQuestion(null);
        }}
        onSave={handleSaveQuestion}
        editingQuestion={editingQuestion}
        treeSelection={treeSelection}
        defaultType={activeTypeTab === 'ALL' || activeTypeTab === 'PYQ' ? 'SINGLE' : activeTypeTab}
        exams={examsLookup}
        isSaving={isSaving}
      />

      {/* SINGLE DELETE CONFIRM DIALOG */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Question"
        description="Are you sure you want to permanently delete this question from the question bank? This action cannot be undone."
        confirmText={isDeleting ? 'Deleting...' : 'Delete Question'}
        isLoading={isDeleting}
        variant="danger"
        onConfirm={handleConfirmDelete}
      />

      {/* BULK DELETE CONFIRM DIALOG */}
      <ConfirmDialog
        open={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        title={`Delete ${selectedIds.length} Selected Question(s)`}
        description={`Are you sure you want to delete ${selectedIds.length} questions from the library? This action is permanent and cannot be reversed.`}
        confirmText={isBulkDeleting ? 'Deleting...' : `Delete ${selectedIds.length} Questions`}
        isLoading={isBulkDeleting}
        variant="danger"
        onConfirm={handleBulkDelete}
      />
    </div>
  );
}

export default function AdminQuestionsPage() {
  return (
    <Suspense fallback={<div className="p-16 text-center text-slate-400">Loading Question Bank...</div>}>
      <AdminQuestionsContent />
    </Suspense>
  );
}
