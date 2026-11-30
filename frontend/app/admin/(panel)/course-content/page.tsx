'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { apiClient, ApiError } from '@/lib/api-client';
import { asList } from '@/lib/api-utils';
import { useVideoUpload } from '@/hooks/use-video-upload';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  useAdminCourse,
  CoursePicker,
  CourseHeader,
  FileUploader,
  AssetDetails,
  ShareModal,
  AcademicPicker,
} from '@/components/admin';
import {
  Plus,
  Trash2,
  Edit2,
  Video,
  FileText,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Layers,
  Share2,
  UploadCloud,
} from 'lucide-react';

interface TestOption {
  id: string;
  title: string;
  duration_minutes: number;
  total_marks: number;
}

type SectionType = 'MODULES' | 'PRACTICE' | 'SHORT_NOTES' | 'TEST_SERIES' | 'ADVANCED_TEST_SERIES';

interface ContentItem {
  id: string;
  section: string;
  title: string;
  description: string;
  order: number;
  is_published: boolean;
  is_free_preview: boolean;
  subject?: string | null;
  chapter?: string | null;
  year?: number | null;
  group_label: string;
  pdf: string;
  solution_pdf: string;
  pdf_asset?: string | null;
  solution_pdf_asset?: string | null;
  pdf_asset_details?: AssetDetails | null;
  solution_pdf_asset_details?: AssetDetails | null;
  source_item?: string | null;
  video?: string | null;
  video_title?: string;
  video_source_type?: string;
  youtube_video_id?: string;
  exam?: string | null;
  exam_title?: string;
  is_exam: boolean;
  release_at?: string | null;
  solution_release_at?: string | null;
  created_at?: string;
}

interface CourseSection {
  id: string;
  course: string;
  section_type: SectionType;
  title: string;
  order: number;
  is_published: boolean;
  items_count?: number;
  items: ContentItem[];
}

const SECTION_TYPE_LABELS: Record<SectionType, { label: string; desc: string; badge: string }> = {
  MODULES: { label: 'Modules & Practice Books', desc: 'Chapter-wise view-only PDF theory and graded problems', badge: 'bg-blue-500/10 text-blue-400 border-blue-500/20' },
  PRACTICE: { label: 'Practice & PYQ Archive', desc: 'JEE Mains & Advanced (2007-2026), Olympiad tests with video solutions', badge: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' },
  SHORT_NOTES: { label: 'Short Notes & Handouts', desc: 'Handwritten revision maps and rapid formulas', badge: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
  TEST_SERIES: { label: 'Test Series (Weekly / Monthly)', desc: 'Timed CBT online exams with timed solution release', badge: 'bg-purple-500/10 text-purple-400 border-purple-500/20' },
  ADVANCED_TEST_SERIES: { label: 'Advanced Test Series', desc: 'High-difficulty Olympiad & JEE Advanced mocks', badge: 'bg-rose-500/10 text-rose-400 border-rose-500/20' },
};

function CourseContentAdminContent() {
  const { courseId, course, courses, setCourse, clear } = useAdminCourse();
  const searchParams = useSearchParams();
  const selectedCourseId = courseId || '';

  const [sections, setSections] = useState<CourseSection[]>([]);
  const [availableTests, setAvailableTests] = useState<TestOption[]>([]);
  const [activeTab, setActiveTab] = useState<string>('ALL');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleCloseItemModal = () => {
    resetVideoUpload();
    setIsItemModalOpen(false);
  };

  // Section Modal
  const [isSectionModalOpen, setIsSectionModalOpen] = useState<boolean>(false);
  const [editingSection, setEditingSection] = useState<Partial<CourseSection> | null>(null);

  // Item Modal
  const [isItemModalOpen, setIsItemModalOpen] = useState<boolean>(false);
  const [editingItem, setEditingItem] = useState<Partial<ContentItem> & { video_input?: string } | null>(null);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    uploadState: videoUploadState,
    startUpload: startVideoUpload,
    cancelUpload: cancelVideoUpload,
    resetUpload: resetVideoUpload,
  } = useVideoUpload({
    onSuccess: (res) => {
      setEditingItem((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          video_input: res.videoId,
          video: res.videoId,
          video_title: res.title,
        };
      });
    },
  });

  // Share Modal
  const [isShareModalOpen, setIsShareModalOpen] = useState<boolean>(false);

  // Expanded section state
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});

  // 1. Sync tab from URL if present
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && ['MODULES', 'PRACTICE', 'SHORT_NOTES', 'TEST_SERIES', 'ADVANCED_TEST_SERIES', 'ALL'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  // 2. Fetch tests once
  useEffect(() => {
    async function initTests() {
      try {
        const tRes = await apiClient.get<TestOption[]>('/admin-panel/tests/');
        setAvailableTests(asList<TestOption>(tRes));
      } catch (err: unknown) {
        console.error('[CourseContent] tests error:', err);
      }
    }
    initTests();
  }, []);

  // 3. Fetch sections whenever selected course changes
  const fetchSections = async (cId: string) => {
    if (!cId) {
      setSections([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const res = await apiClient.get<CourseSection[]>(`/course-content/admin/sections/?course=${cId}`);
      const list = asList<CourseSection>(res);
      setSections(list);
      const initialExpanded: Record<string, boolean> = {};
      list.forEach((s) => {
        initialExpanded[s.id] = true;
      });
      setExpandedSections(initialExpanded);
    } catch (err: unknown) {
      console.error('[CourseContent] fetchSections error:', err);
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to fetch course sections',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (selectedCourseId) {
      fetchSections(selectedCourseId);
    } else {
      setSections([]);
      setIsLoading(false);
    }
  }, [selectedCourseId]);

  const toggleSectionExpand = (id: string) => {
    setExpandedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // 3. Section CRUD
  const handleOpenCreateSection = () => {
    setEditingSection({
      course: selectedCourseId,
      section_type: 'MODULES',
      title: '',
      order: (sections.length + 1) * 10,
      is_published: true,
    });
    setIsSectionModalOpen(true);
  };

  const handleOpenEditSection = (s: CourseSection) => {
    setEditingSection(s);
    setIsSectionModalOpen(true);
  };

  const handleSaveSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSection || !selectedCourseId) return;
    setIsSaving(true);
    setFeedback(null);

    try {
      if (editingSection.id) {
        await apiClient.patch(`/course-content/admin/sections/${editingSection.id}/`, editingSection);
        setFeedback({ type: 'success', message: 'Section updated successfully.' });
      } else {
        await apiClient.post('/course-content/admin/sections/', {
          ...editingSection,
          course: selectedCourseId,
        });
        setFeedback({ type: 'success', message: 'Section created successfully.' });
      }
      setIsSectionModalOpen(false);
      setEditingSection(null);
      await fetchSections(selectedCourseId);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to save section.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteSection = async (s: CourseSection) => {
    if (!confirm(`Are you sure you want to delete section "${s.title}" and all its content items?`)) return;
    try {
      await apiClient.delete(`/course-content/admin/sections/${s.id}/`);
      setFeedback({ type: 'success', message: 'Section deleted.' });
      await fetchSections(selectedCourseId);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to delete section.',
      });
    }
  };

  // 4. Content Item CRUD
  const handleOpenCreateItem = (sectionId: string) => {
    resetVideoUpload();
    const parentSection = sections.find((s) => s.id === sectionId);
    const existingCount = parentSection?.items?.length || 0;
    const isTestType = parentSection?.section_type === 'TEST_SERIES' || parentSection?.section_type === 'ADVANCED_TEST_SERIES';

    setEditingItem({
      section: sectionId,
      title: '',
      description: '',
      order: (existingCount + 1) * 10,
      is_published: true,
      is_free_preview: false,
      group_label: '',
      year: null,
      pdf: '',
      solution_pdf: '',
      pdf_asset: null,
      solution_pdf_asset: null,
      pdf_asset_details: null,
      solution_pdf_asset_details: null,
      subject: null,
      chapter: null,
      video_input: '',
      exam: null,
      is_exam: isTestType,
      release_at: null,
      solution_release_at: null,
    });
    setIsItemModalOpen(true);
  };

  const handleOpenEditItem = (item: ContentItem) => {
    resetVideoUpload();
    setEditingItem({
      ...item,
      pdf_asset: item.pdf_asset || null,
      solution_pdf_asset: item.solution_pdf_asset || null,
      pdf_asset_details: item.pdf_asset_details || null,
      solution_pdf_asset_details: item.solution_pdf_asset_details || null,
      subject: item.subject || null,
      chapter: item.chapter || null,
      video_input: item.youtube_video_id
        ? `https://www.youtube.com/watch?v=${item.youtube_video_id}`
        : item.video || '',
    });
    setIsItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || !editingItem.section) return;
    setIsSaving(true);
    setFeedback(null);

    try {
      const payload: Record<string, unknown> = {
        section: editingItem.section,
        title: editingItem.title,
        description: editingItem.description || '',
        order: Number(editingItem.order) || 10,
        is_published: !!editingItem.is_published,
        is_free_preview: !!editingItem.is_free_preview,
        group_label: editingItem.group_label || '',
        year: editingItem.year ? Number(editingItem.year) : null,
        pdf: editingItem.pdf || '',
        solution_pdf: editingItem.solution_pdf || '',
        pdf_asset: editingItem.pdf_asset || null,
        solution_pdf_asset: editingItem.solution_pdf_asset || null,
        subject: editingItem.subject || null,
        chapter: editingItem.chapter || null,
        video_input: editingItem.video_input || '',
        exam: editingItem.exam || null,
        is_exam: !!editingItem.is_exam,
        release_at: editingItem.release_at || null,
        solution_release_at: editingItem.solution_release_at || null,
      };

      if (editingItem.id) {
        await apiClient.patch(`/course-content/admin/items/${editingItem.id}/`, payload);
        setFeedback({ type: 'success', message: 'Item updated successfully.' });
      } else {
        await apiClient.post('/course-content/admin/items/', payload);
        setFeedback({ type: 'success', message: 'Item created successfully.' });
      }
      setIsItemModalOpen(false);
      setEditingItem(null);
      await fetchSections(selectedCourseId);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to save content item.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteItem = async (item: ContentItem) => {
    if (!confirm(`Delete item "${item.title}"?`)) return;
    try {
      await apiClient.delete(`/course-content/admin/items/${item.id}/`);
      setFeedback({ type: 'success', message: 'Content item deleted.' });
      await fetchSections(selectedCourseId);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to delete item.',
      });
    }
  };

  const filteredSections = useMemo(() => {
    if (activeTab === 'ALL') return sections;
    return sections.filter((s) => s.section_type === activeTab);
  }, [sections, activeTab]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Feedback Alert */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/30 border-rose-500/40 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
            )}
            <span className="text-sm">{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* When no course is selected: show CoursePicker */}
      {!selectedCourseId || !course ? (
        <div className="space-y-6">
          <CoursePicker
            courses={courses}
            selectedCourseId={selectedCourseId}
            onSelect={(c) => setCourse(c)}
            title="Course Content Workspace"
            subtitle="Select a course to view and organize its curriculum sections, modules, notes, and tests."
          />
        </div>
      ) : (
        /* Course Workspace */
        <>
          {/* Selected Course Header */}
          <CourseHeader
            course={course}
            onBack={clear}
            subtitle="Managing curriculum sections, practice modules, and test series for this course."
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  onClick={() => setIsShareModalOpen(true)}
                  variant="outline"
                  size="sm"
                  className="border-amber-500/30 text-amber-300 hover:bg-amber-950/30"
                >
                  <Share2 className="w-4 h-4 mr-1.5" />
                  Share Content
                </Button>
                <Link href="/admin/tests?create=true">
                  <Button variant="outline" size="sm" className="border-purple-500/30 text-purple-300 hover:bg-purple-950/30">
                    <Plus className="w-4 h-4 mr-1.5" />
                    Add Test (CBT)
                  </Button>
                </Link>
                <Button
                  onClick={handleOpenCreateSection}
                  size="sm"
                  className="bg-amber-600 hover:bg-amber-500 text-slate-950 font-medium"
                >
                  <Plus className="w-4 h-4 mr-1.5" />
                  Add Section
                </Button>
              </div>
            }
          />

          {/* Section Type Filter Tabs Bar */}
          <Card className="p-3 bg-slate-900/60 border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider pl-1">
                Filter by Section Type:
              </span>
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-950/70 p-1 rounded-lg border border-slate-800/80">
                {['ALL', 'MODULES', 'PRACTICE', 'SHORT_NOTES', 'TEST_SERIES', 'ADVANCED_TEST_SERIES'].map((tab) => {
                  const count = tab === 'ALL' ? sections.length : sections.filter((s) => s.section_type === tab).length;
                  return (
                    <button
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      className={`px-2.5 py-1 text-xs rounded-md font-medium transition-all flex items-center gap-1.5 ${
                        activeTab === tab
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span>{tab.replace('_', ' ')}</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-300">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

      {/* Main Sections List */}
      {isLoading ? (
        <div className="flex items-center justify-center p-12 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin mr-2 text-amber-400" />
          Loading course content...
        </div>
      ) : filteredSections.length === 0 ? (
        <Card className="p-10 text-center bg-slate-900/30 border-slate-800/60">
          <Layers className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-200">No sections found</h3>
          <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
            Get started by creating your first section (e.g. Chapter Modules, JEE Advanced PYQs, or Weekly CBT Test Series).
          </p>
          <Button
            onClick={handleOpenCreateSection}
            size="sm"
            className="mt-4 bg-amber-600 hover:bg-amber-500 text-slate-950 font-medium"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Create First Section
          </Button>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredSections.map((section) => {
            const meta = SECTION_TYPE_LABELS[section.section_type] || {
              label: section.section_type,
              desc: '',
              badge: 'bg-slate-800 text-slate-300 border-slate-700',
            };
            const isExpanded = !!expandedSections[section.id];
            const items = section.items || [];

            return (
              <Card
                key={section.id}
                className="bg-slate-900/70 border-slate-800 overflow-hidden shadow-sm"
              >
                {/* Section Header */}
                <div className="p-4 bg-slate-900/90 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => toggleSectionExpand(section.id)}
                      className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-100 text-base">
                          {section.title}
                        </span>
                        <Badge variant="outline" className={`text-xs px-2 py-0.5 ${meta.badge}`}>
                          {meta.label}
                        </Badge>
                        {!section.is_published && (
                          <Badge variant="outline" className="text-xs bg-slate-800/80 text-slate-400 border-slate-700">
                            Draft
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {meta.desc} &bull; Order: {section.order} &bull; {items.length} item{items.length !== 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end md:self-auto">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setIsShareModalOpen(true)}
                      className="text-xs border-amber-500/30 text-amber-300 hover:bg-amber-950/30"
                    >
                      <Share2 className="w-3.5 h-3.5 mr-1" />
                      Share
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenCreateItem(section.id)}
                      className="text-xs border-amber-500/30 text-amber-300 hover:bg-amber-950/30"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" />
                      Add Item
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleOpenEditSection(section)}
                      className="text-slate-400 hover:text-slate-200 text-xs px-2"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteSection(section)}
                      className="text-rose-400 hover:text-rose-300 text-xs px-2"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Items in Section */}
                {isExpanded && (
                  <div className="p-4 space-y-2">
                    {items.length === 0 ? (
                      <div className="text-center py-6 text-slate-500 text-xs border border-dashed border-slate-800/80 rounded-lg">
                        No content items yet. Click &quot;Add Item&quot; to attach videos, view-only PDFs, or online exams.
                      </div>
                    ) : (
                      items.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-slate-950/60 border border-slate-800/80 hover:border-slate-700/80 transition-all"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-slate-200 text-sm">
                                {item.title}
                              </span>
                              {item.group_label && (
                                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                                  {item.group_label}
                                </span>
                              )}
                              {item.year && (
                                <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 font-mono">
                                  {item.year}
                                </span>
                              )}
                              {item.is_free_preview && (
                                <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                  Free Preview
                                </span>
                              )}
                              {!item.is_published && (
                                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                                  Draft
                                </span>
                              )}
                            </div>

                            {/* Badges for attachments */}
                            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                              {item.youtube_video_id ? (
                                <span className="flex items-center gap-1 text-red-400">
                                  <Video className="w-3.5 h-3.5" />
                                  YouTube ({item.youtube_video_id})
                                </span>
                              ) : item.video ? (
                                <span className="flex items-center gap-1 text-sky-400">
                                  <Video className="w-3.5 h-3.5" />
                                  R2 Video
                                </span>
                              ) : null}

                              {item.pdf && (
                                <span className="flex items-center gap-1 text-amber-400">
                                  <FileText className="w-3.5 h-3.5" />
                                  View-Only PDF
                                </span>
                              )}

                              {item.solution_pdf && (
                                <span className="flex items-center gap-1 text-emerald-400">
                                  <FileText className="w-3.5 h-3.5" />
                                  Solution PDF
                                </span>
                              )}

                              {item.is_exam && (
                                <span className="flex items-center gap-1 text-purple-400 font-medium">
                                  <Clock className="w-3.5 h-3.5" />
                                  {item.exam_title ? `Exam: ${item.exam_title}` : 'Online Exam'}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-auto">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setIsShareModalOpen(true)}
                              className="text-slate-400 hover:text-amber-300 text-xs px-2"
                              title="Share to other courses"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenEditItem(item)}
                              className="text-slate-400 hover:text-slate-200 text-xs px-2"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteItem(item)}
                              className="text-rose-400 hover:text-rose-300 text-xs px-2"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* =========================================================================
          SECTION MODAL (Create / Edit)
         ========================================================================= */}
      {isSectionModalOpen && editingSection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-semibold text-slate-100 text-lg">
                {editingSection.id ? 'Edit Section' : 'Add Course Section'}
              </h3>
              <button
                onClick={() => setIsSectionModalOpen(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSection} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Section Type *
                </label>
                <select
                  value={editingSection.section_type || 'MODULES'}
                  onChange={(e) =>
                    setEditingSection({
                      ...editingSection,
                      section_type: e.target.value as SectionType,
                    })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  <option value="MODULES">MODULES (Practice books, view-only PDF theory &amp; problems)</option>
                  <option value="PRACTICE">PRACTICE (JEE Mains, Advanced 2007-2026, Olympiad)</option>
                  <option value="SHORT_NOTES">SHORT_NOTES (Handwritten notes &amp; formula maps)</option>
                  <option value="TEST_SERIES">TEST_SERIES (Week-wise / month-wise CBT exams)</option>
                  <option value="ADVANCED_TEST_SERIES">ADVANCED_TEST_SERIES (Advanced level mock tests)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Section Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Chapter Modules, JEE Advanced PYQs, or Week 1 Tests"
                  value={editingSection.title || ''}
                  onChange={(e) => setEditingSection({ ...editingSection, title: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Display Order
                  </label>
                  <input
                    type="number"
                    value={editingSection.order ?? 10}
                    onChange={(e) => setEditingSection({ ...editingSection, order: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex items-center pt-5">
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-300">
                    <input
                      type="checkbox"
                      checked={!!editingSection.is_published}
                      onChange={(e) => setEditingSection({ ...editingSection, is_published: e.target.checked })}
                      className="rounded bg-slate-950 border-slate-700 text-amber-500 focus:ring-amber-500/20"
                    />
                    Published
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setIsSectionModalOpen(false)}
                  className="text-slate-400"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSaving}
                  className="bg-amber-600 hover:bg-amber-500 text-slate-950 font-medium"
                >
                  {isSaving ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
                  Save Section
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          CONTENT ITEM MODAL (Create / Edit)
         ========================================================================= */}
      {isItemModalOpen && editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-2xl w-full p-6 shadow-2xl space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-semibold text-slate-100 text-lg">
                {editingItem.id ? 'Edit Content Item' : 'Add Content Item'}
              </h3>
              <button
                onClick={handleCloseItemModal}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="space-y-4">
              {/* Title & Description */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Item Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Module 1: Quadratic Equations Theory & Problems"
                  value={editingItem.title || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  placeholder="Short summary of topics or instructions"
                  value={editingItem.description || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, description: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              {/* Group Label, Year, Order */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Group Label
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. JEE Mains, Olympiad, Week 1"
                    value={editingItem.group_label || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, group_label: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Year (for PYQ)
                  </label>
                  <input
                    type="number"
                    placeholder="e.g. 2024"
                    value={editingItem.year ?? ''}
                    onChange={(e) =>
                      setEditingItem({
                        ...editingItem,
                        year: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Display Order
                  </label>
                  <input
                    type="number"
                    value={editingItem.order ?? 10}
                    onChange={(e) => setEditingItem({ ...editingItem, order: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {/* VIDEO FIELD: Single input for YouTube URL or R2 key + Upload from device */}
              <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Video className="w-4 h-4 text-red-400" />
                    Lecture / Solution Video Input
                  </label>
                  <span className="text-[11px] text-slate-400 font-normal">
                    YouTube URL, R2 Video ID, or Device Upload
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                  <input
                    type="text"
                    placeholder="Paste YouTube URL (e.g. https://youtu.be/...) or R2 Video ID"
                    value={editingItem.video_input || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, video_input: e.target.value })}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                  />

                  <input
                    type="file"
                    ref={videoFileInputRef}
                    className="hidden"
                    accept="video/mp4,video/quicktime,video/webm,video/mkv,video/x-matroska"
                    disabled={videoUploadState.isUploading}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        await startVideoUpload(file, editingItem.title || file.name);
                      }
                      e.target.value = '';
                    }}
                  />

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={videoUploadState.isUploading}
                    onClick={() => videoFileInputRef.current?.click()}
                    className="h-9 px-3 bg-slate-900 border-slate-700 hover:bg-slate-800 text-slate-200 flex items-center gap-1.5 whitespace-nowrap text-xs shrink-0"
                  >
                    {videoUploadState.isUploading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                    ) : (
                      <UploadCloud className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    <span>Upload from device</span>
                  </Button>
                </div>

                {/* Upload in Progress Display */}
                {(videoUploadState.isUploading || videoUploadState.progressPercent > 0) && (
                  <div className="p-2.5 bg-slate-900/90 border border-slate-800 rounded-lg space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium flex items-center gap-1.5">
                        {videoUploadState.isUploading && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
                        )}
                        <span>{videoUploadState.statusText}</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-amber-400">
                          {videoUploadState.progressPercent}%
                        </span>
                        {videoUploadState.isUploading && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={cancelVideoUpload}
                            className="h-6 px-2 text-[11px] border-red-500/40 text-red-400 hover:bg-red-500/10"
                          >
                            Cancel
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="w-full bg-slate-950 rounded-full h-2 overflow-hidden border border-slate-800">
                      <div
                        className="bg-gradient-to-r from-amber-500 to-indigo-500 h-2 transition-all duration-300 rounded-full"
                        style={{ width: `${videoUploadState.progressPercent}%` }}
                      />
                    </div>

                    {videoUploadState.totalParts > 0 && (
                      <div className="flex justify-between text-[11px] text-slate-500 font-mono">
                        <span>
                          Chunk {videoUploadState.currentPart} of {videoUploadState.totalParts} (10 MB chunks)
                        </span>
                        <span>
                          {(videoUploadState.uploadedBytes / (1024 * 1024)).toFixed(1)} /{' '}
                          {(videoUploadState.totalBytes / (1024 * 1024)).toFixed(1)} MB
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Upload Error Display */}
                {videoUploadState.error && (
                  <div className="p-2 bg-red-950/40 border border-red-800/60 rounded text-xs text-red-300 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                      <span>{videoUploadState.error}</span>
                    </div>
                    <button
                      type="button"
                      onClick={resetVideoUpload}
                      className="text-red-400 hover:text-red-200 text-xs ml-2"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {/* Upload Success Display */}
                {!videoUploadState.isUploading && videoUploadState.videoId && (
                  <div className="p-2 bg-emerald-950/40 border border-emerald-800/60 rounded text-xs text-emerald-300 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Video uploaded and attached to item.</span>
                    </div>
                    <Badge variant="outline" className="border-emerald-500/30 text-emerald-400 text-[10px]">
                      Attached
                    </Badge>
                  </div>
                )}

                <p className="text-[11px] text-slate-400">
                  YouTube Unlisted videos are automatically parsed and embedded for normal lectures. R2 video keys/IDs are streamed via signed HLS for premium solutions.
                </p>
              </div>

              {/* Academic Syllabus Mapping (Subject & Chapter) */}
              <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-lg space-y-2">
                <label className="block text-xs font-semibold text-slate-200">
                  Academic Syllabus Mapping (Optional)
                </label>
                <AcademicPicker
                  subjectId={editingItem.subject ? String(editingItem.subject) : undefined}
                  chapterId={editingItem.chapter ? String(editingItem.chapter) : undefined}
                  onChange={(val) => {
                    setEditingItem({
                      ...editingItem,
                      subject: val.subjectId ?? null,
                      chapter: val.chapterId ?? null,
                    });
                  }}
                  size="sm"
                />
              </div>

              {/* View-Only PDF & Solution PDF Uploaders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FileUploader
                  kind="PDF"
                  label="View-Only PDF Document"
                  currentAsset={editingItem.pdf_asset_details || null}
                  legacyKey={editingItem.pdf || undefined}
                  onSuccess={(asset) => {
                    setEditingItem({
                      ...editingItem,
                      pdf_asset: asset.id,
                      pdf_asset_details: asset,
                      pdf: asset.r2_key,
                    });
                  }}
                  onClear={() => {
                    setEditingItem({
                      ...editingItem,
                      pdf_asset: null,
                      pdf_asset_details: null,
                      pdf: '',
                    });
                  }}
                />

                <FileUploader
                  kind="PDF"
                  label="Solution PDF Document"
                  currentAsset={editingItem.solution_pdf_asset_details || null}
                  legacyKey={editingItem.solution_pdf || undefined}
                  onSuccess={(asset) => {
                    setEditingItem({
                      ...editingItem,
                      solution_pdf_asset: asset.id,
                      solution_pdf_asset_details: asset,
                      solution_pdf: asset.r2_key,
                    });
                  }}
                  onClear={() => {
                    setEditingItem({
                      ...editingItem,
                      solution_pdf_asset: null,
                      solution_pdf_asset_details: null,
                      solution_pdf: '',
                    });
                  }}
                />
              </div>

              {/* Advanced Collapsible Accordion: Direct Legacy R2 Keys */}
              <details className="text-xs text-slate-400 group">
                <summary className="cursor-pointer hover:text-slate-300 font-medium flex items-center gap-1 select-none py-1">
                  <span>Advanced: Paste Direct R2 Storage Keys (Legacy)</span>
                </summary>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Direct PDF R2 Key
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. materials/maths/ch1-theory.pdf"
                      value={editingItem.pdf || ''}
                      onChange={(e) => setEditingItem({ ...editingItem, pdf: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Direct Solution PDF R2 Key
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. materials/maths/ch1-solutions.pdf"
                      value={editingItem.solution_pdf || ''}
                      onChange={(e) => setEditingItem({ ...editingItem, solution_pdf: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500 font-mono"
                    />
                  </div>
                </div>
              </details>

              {/* CBT Online Exam Link */}
              <div className="p-3 bg-purple-950/20 border border-purple-500/20 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-purple-300">
                    <input
                      type="checkbox"
                      checked={!!editingItem.is_exam}
                      onChange={(e) => setEditingItem({ ...editingItem, is_exam: e.target.checked })}
                      className="rounded bg-slate-950 border-purple-500/40 text-purple-600 focus:ring-purple-500/20"
                    />
                    Attach CBT Online Exam (Timed Mock Test)
                  </label>
                  <Link
                    href="/admin/tests?create=true"
                    target="_blank"
                    className="text-[11px] text-purple-400 hover:text-purple-300 flex items-center gap-1"
                  >
                    + Create New Exam in CBT Engine <ExternalLink className="w-3 h-3" />
                  </Link>
                </div>

                {editingItem.is_exam && (
                  <div>
                    <select
                      value={editingItem.exam || ''}
                      onChange={(e) =>
                        setEditingItem({
                          ...editingItem,
                          exam: e.target.value || null,
                        })
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-purple-500"
                    >
                      <option value="">-- Select an Exam --</option>
                      {availableTests.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({t.duration_minutes}m, {t.total_marks} marks)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Release Schedule */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Exam / Content Opens At
                  </label>
                  <input
                    type="datetime-local"
                    value={editingItem.release_at ? editingItem.release_at.substring(0, 16) : ''}
                    onChange={(e) =>
                      setEditingItem({
                        ...editingItem,
                        release_at: e.target.value ? new Date(e.target.value).toISOString() : null,
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Solution Release At
                  </label>
                  <input
                    type="datetime-local"
                    value={editingItem.solution_release_at ? editingItem.solution_release_at.substring(0, 16) : ''}
                    onChange={(e) =>
                      setEditingItem({
                        ...editingItem,
                        solution_release_at: e.target.value ? new Date(e.target.value).toISOString() : null,
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Students can view solution video &amp; PDF once this window opens.
                  </p>
                </div>
              </div>

              {/* Toggles */}
              <div className="flex flex-wrap items-center gap-6 pt-2">
                <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={!!editingItem.is_published}
                    onChange={(e) => setEditingItem({ ...editingItem, is_published: e.target.checked })}
                    className="rounded bg-slate-950 border-slate-700 text-amber-500 focus:ring-amber-500/20"
                  />
                  Published
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={!!editingItem.is_free_preview}
                    onChange={(e) => setEditingItem({ ...editingItem, is_free_preview: e.target.checked })}
                    className="rounded bg-slate-950 border-slate-700 text-emerald-500 focus:ring-emerald-500/20"
                  />
                  Free Preview (unlocked for non-enrolled students)
                </label>
              </div>

              {/* Submit Buttons */}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={handleCloseItemModal}
                  className="text-slate-400"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSaving}
                  className="bg-amber-600 hover:bg-amber-500 text-slate-950 font-medium"
                >
                  {isSaving ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
                  Save Content Item
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Share Modal */}
      {course && (
        <ShareModal
          isOpen={isShareModalOpen}
          onClose={() => setIsShareModalOpen(false)}
          sourceCourse={{ id: course.id, title: course.title }}
          courses={courses}
          onSuccess={() => {
            if (selectedCourseId) fetchSections(selectedCourseId);
          }}
        />
      )}
        </>
      )}
    </div>
  );
}

export default function CourseContentAdminPage() {
  return (
    <Suspense fallback={<div className="p-16 text-center text-slate-400">Loading course workspace...</div>}>
      <CourseContentAdminContent />
    </Suspense>
  );
}
