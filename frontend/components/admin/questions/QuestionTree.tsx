'use client';

import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  BookOpen,
  GraduationCap,
  Layers,
  Plus,
  Check,
  X,
  Loader2,
  Library,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { TreeExam, TreeSelection } from './types';

interface QuestionTreeProps {
  tree: TreeExam[];
  selection: TreeSelection;
  onSelect: (selection: TreeSelection) => void;
  onRefreshTree: () => Promise<void>;
  isLoading?: boolean;
}

export const QuestionTree: React.FC<QuestionTreeProps> = ({
  tree,
  selection,
  onSelect,
  onRefreshTree,
  isLoading = false,
}) => {
  // Expanded state by node key: "exam_<id>", "class_<id>", "subj_<id>"
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // Inline creation states
  const [creatingUnder, setCreatingUnder] = useState<{
    type: 'EXAM' | 'CLASS' | 'SUBJECT' | 'CHAPTER';
    parentId?: string | number;
    parentName?: string;
  } | null>(null);

  const [newItemName, setNewItemName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState('');

  const toggleExpand = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const slugify = (text: string) =>
    text
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creatingUnder || !newItemName.trim()) return;

    setIsSubmitting(true);
    setInlineError('');

    try {
      const name = newItemName.trim();
      const slug = slugify(name);
      const code = slug.replace(/-/g, '').slice(0, 20);

      if (creatingUnder.type === 'EXAM') {
        await apiClient.post('/admin-panel/exams/', { name, slug });
      } else if (creatingUnder.type === 'CLASS') {
        await apiClient.post('/admin-panel/classes/', {
          exam: creatingUnder.parentId,
          name,
          slug,
          code,
        });
      } else if (creatingUnder.type === 'SUBJECT') {
        await apiClient.post('/admin-panel/subjects/', {
          academic_class: creatingUnder.parentId,
          name,
          slug,
        });
      } else if (creatingUnder.type === 'CHAPTER') {
        await apiClient.post('/admin-panel/chapters/', {
          subject: creatingUnder.parentId,
          name,
          slug,
        });
      }

      setCreatingUnder(null);
      setNewItemName('');
      await onRefreshTree();
    } catch (err: unknown) {
      let msg = 'Failed to create item.';
      if (err && typeof err === 'object') {
        const errorObj = err as Record<string, unknown>;
        if (typeof errorObj.message === 'string') {
          msg = errorObj.message;
        }
        if (errorObj.data && typeof errorObj.data === 'object') {
          const fieldErrors = Object.entries(errorObj.data as Record<string, unknown>)
            .map(([field, errVal]) => {
              const strVal = Array.isArray(errVal) ? errVal.join(' ') : String(errVal);
              return `${field}: ${strVal}`;
            })
            .join(' | ');
          if (fieldErrors) {
            msg = fieldErrors;
          }
        }
      } else if (err instanceof Error) {
        msg = err.message;
      }
      setInlineError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isSelected = (level: TreeSelection['level'], id?: string | number) => {
    if (level === 'ALL') return selection.level === 'ALL';
    return selection.level === level && String(selection.id) === String(id);
  };

  return (
    <div className="flex flex-col h-full bg-slate-900/70 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
      {/* Header */}
      <div className="p-3.5 border-b border-slate-800/80 bg-slate-950/40 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Library className="w-4 h-4 text-brand-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Syllabus Library
          </h3>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreatingUnder({ type: 'EXAM' });
            setNewItemName('');
            setInlineError('');
          }}
          title="Add New Exam"
          className="text-xs text-brand-400 hover:text-brand-300 flex items-center gap-1 font-semibold hover:bg-slate-800/80 px-2 py-1 rounded-lg transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Exam</span>
        </button>
      </div>

      {/* Tree Content */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1 text-xs">
        {/* ALL QUESTIONS ROOT ITEM */}
        <div
          onClick={() => onSelect({ level: 'ALL' })}
          className={`flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${isSelected('ALL')
            ? 'bg-brand-500/20 text-brand-300 font-bold border border-brand-500/40'
            : 'text-slate-300 hover:bg-slate-800/60'
            }`}
        >
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-brand-400" />
            <span>All Questions</span>
          </div>
          <Badge variant="slate" className="text-[10px] py-0 px-1.5">
            {tree.reduce((acc, ex) => acc + ex.questions_count, 0)}
          </Badge>
        </div>

        {/* INLINE CREATE MODAL / ROW */}
        {creatingUnder && (
          <form
            onSubmit={handleCreate}
            className="p-2.5 my-1.5 bg-slate-950 border border-brand-500/40 rounded-xl space-y-2 animate-in fade-in"
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-brand-300">
              <span>
                New {creatingUnder.type.toLowerCase()}{' '}
                {creatingUnder.parentName ? `under ${creatingUnder.parentName}` : ''}
              </span>
              <button
                type="button"
                onClick={() => setCreatingUnder(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {creatingUnder.type === 'CLASS' ? (
              <select
                required
                autoFocus
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-brand-500"
              >
                <option value="">Select class...</option>
                {['Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12'].map((clsName) => (
                  <option key={clsName} value={clsName}>
                    {clsName}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                required
                autoFocus
                placeholder={`Enter ${creatingUnder.type.toLowerCase()} name...`}
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-brand-500"
              />
            )}
            {inlineError && <p className="text-[10px] text-rose-400">{inlineError}</p>}
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setCreatingUnder(null)}
                className="px-2 py-1 text-[10px] rounded text-slate-400 hover:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !newItemName.trim()}
                className="px-2.5 py-1 text-[10px] font-bold rounded bg-brand-500 hover:bg-brand-600 text-white flex items-center gap-1"
              >
                {isSubmitting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                <span>Save</span>
              </button>
            </div>
          </form>
        )}

        {/* EXAM NODES */}
        {isLoading ? (
          <div className="p-8 text-center text-slate-500 flex flex-col items-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-brand-400" />
            <span className="text-[11px]">Loading library tree...</span>
          </div>
        ) : tree.length === 0 ? (
          <div className="p-6 text-center text-slate-500">
            <p>No exams configured.</p>
          </div>
        ) : (
          tree.map((exam) => {
            const examKey = `exam_${exam.id}`;
            const isExamOpen = expanded[examKey] ?? true;
            const examSelected = isSelected('EXAM', exam.id);

            return (
              <div key={exam.id} className="space-y-0.5">
                {/* Exam Row */}
                <div
                  className={`flex items-center justify-between px-2 py-1.5 rounded-lg group transition-colors ${examSelected
                    ? 'bg-brand-500/15 text-brand-300 font-bold'
                    : 'text-slate-300 hover:bg-slate-800/40'
                    }`}
                >
                  <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleExpand(examKey)}
                      className="p-0.5 text-slate-400 hover:text-slate-200"
                    >
                      {isExamOpen ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <div
                      onClick={() =>
                        onSelect({
                          level: 'EXAM',
                          id: exam.id,
                          name: exam.name,
                          examId: exam.id,
                        })
                      }
                      className="flex items-center gap-1.5 truncate cursor-pointer flex-1"
                    >
                      <GraduationCap className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      <span className="truncate">{exam.name}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingUnder({
                          type: 'CLASS',
                          parentId: exam.id,
                          parentName: exam.name,
                        });
                        setNewItemName('');
                        setInlineError('');
                      }}
                      title={`Add Class under ${exam.name}`}
                      className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-200 p-1 rounded hover:bg-slate-800 transition-opacity"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400 font-mono">
                      {exam.questions_count}
                    </span>
                  </div>
                </div>

                {/* Academic Classes under Exam */}
                {isExamOpen && exam.classes && (
                  <div className="pl-4 space-y-0.5 border-l border-slate-800/60 ml-3.5">
                    {exam.classes.map((cls) => {
                      const classKey = `class_${cls.id}`;
                      const isClassOpen = expanded[classKey] ?? true;
                      const classSelected = isSelected('CLASS', cls.id);

                      return (
                        <div key={cls.id} className="space-y-0.5">
                          {/* Class Row */}
                          <div
                            className={`flex items-center justify-between px-2 py-1.5 rounded-lg group transition-colors ${classSelected
                              ? 'bg-brand-500/15 text-brand-300 font-bold'
                              : 'text-slate-300 hover:bg-slate-800/40'
                              }`}
                          >
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              <button
                                type="button"
                                onClick={() => toggleExpand(classKey)}
                                className="p-0.5 text-slate-400 hover:text-slate-200"
                              >
                                {isClassOpen ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <div
                                onClick={() =>
                                  onSelect({
                                    level: 'CLASS',
                                    id: cls.id,
                                    name: `${exam.name} · ${cls.name}`,
                                    examId: exam.id,
                                    classId: cls.id,
                                  })
                                }
                                className="flex items-center gap-1.5 truncate cursor-pointer flex-1"
                              >
                                <Folder className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                                <span className="truncate">{cls.name}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setCreatingUnder({
                                    type: 'SUBJECT',
                                    parentId: cls.id,
                                    parentName: `${exam.name} · ${cls.name}`,
                                  });
                                  setNewItemName('');
                                  setInlineError('');
                                }}
                                title={`Add Subject under ${cls.name}`}
                                className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-200 p-1 rounded hover:bg-slate-800 transition-opacity"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400 font-mono">
                                {cls.questions_count}
                              </span>
                            </div>
                          </div>

                          {/* Subjects under Class */}
                          {isClassOpen && cls.subjects && (
                            <div className="pl-4 space-y-0.5 border-l border-slate-800/60 ml-3.5">
                              {cls.subjects.map((subj) => {
                                const subjKey = `subj_${subj.id}`;
                                const isSubjOpen = expanded[subjKey] ?? false;
                                const subjSelected = isSelected('SUBJECT', subj.id);

                                return (
                                  <div key={subj.id} className="space-y-0.5">
                                    {/* Subject Row */}
                                    <div
                                      className={`flex items-center justify-between px-2 py-1.5 rounded-lg group transition-colors ${subjSelected
                                        ? 'bg-brand-500/15 text-brand-300 font-bold'
                                        : 'text-slate-300 hover:bg-slate-800/40'
                                        }`}
                                    >
                                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                                        <button
                                          type="button"
                                          onClick={() => toggleExpand(subjKey)}
                                          className="p-0.5 text-slate-400 hover:text-slate-200"
                                        >
                                          {isSubjOpen ? (
                                            <ChevronDown className="w-3.5 h-3.5" />
                                          ) : (
                                            <ChevronRight className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                        <div
                                          onClick={() =>
                                            onSelect({
                                              level: 'SUBJECT',
                                              id: subj.id,
                                              name: `${cls.name} · ${subj.name}`,
                                              examId: exam.id,
                                              classId: cls.id,
                                              subjectId: subj.id,
                                            })
                                          }
                                          className="flex items-center gap-1.5 truncate cursor-pointer flex-1"
                                        >
                                          <BookOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                          <span className="truncate">{subj.name}</span>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setCreatingUnder({
                                              type: 'CHAPTER',
                                              parentId: subj.id,
                                              parentName: `${cls.name} · ${subj.name}`,
                                            });
                                            setNewItemName('');
                                            setInlineError('');
                                          }}
                                          title={`Add Chapter under ${subj.name}`}
                                          className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-200 p-1 rounded hover:bg-slate-800 transition-opacity"
                                        >
                                          <Plus className="w-3 h-3" />
                                        </button>
                                        <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400 font-mono">
                                          {subj.questions_count}
                                        </span>
                                      </div>
                                    </div>

                                    {/* Chapters under Subject */}
                                    {isSubjOpen && subj.chapters && (
                                      <div className="pl-4 space-y-0.5 border-l border-slate-800/60 ml-3.5">
                                        {subj.chapters.map((chap) => {
                                          const chapSelected = isSelected('CHAPTER', chap.id);

                                          return (
                                            <div
                                              key={chap.id}
                                              onClick={() =>
                                                onSelect({
                                                  level: 'CHAPTER',
                                                  id: chap.id,
                                                  name: `${subj.name} · ${chap.name}`,
                                                  examId: exam.id,
                                                  classId: cls.id,
                                                  subjectId: subj.id,
                                                  chapterId: chap.id,
                                                })
                                              }
                                              className={`flex items-center justify-between px-2 py-1.5 rounded-lg cursor-pointer transition-colors ${chapSelected
                                                ? 'bg-brand-500/20 text-brand-300 font-bold border border-brand-500/40'
                                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                                                }`}
                                            >
                                              <span className="truncate pr-1">{chap.name}</span>
                                              <span className="text-[10px] px-1 py-0.2 rounded bg-slate-800/80 text-slate-500 font-mono shrink-0">
                                                {chap.questions_count}
                                              </span>
                                            </div>
                                          );
                                        })}

                                        {subj.chapters.length === 0 && (
                                          <p className="text-[10px] text-slate-500 py-1 italic pl-2">
                                            No chapters yet.
                                          </p>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}

                              {cls.subjects.length === 0 && (
                                <p className="text-[10px] text-slate-500 py-1 italic pl-2">
                                  No subjects yet.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {exam.classes.length === 0 && (
                      <p className="text-[10px] text-slate-500 py-1 italic pl-2">
                        No classes yet.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
