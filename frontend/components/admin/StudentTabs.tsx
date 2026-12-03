'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  BookOpen,
  CheckCircle,
  Clock,
  CreditCard,
  Loader2,
  Plus,
  Shield,
  TrendingUp,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import { apiClient, ApiError } from '@/lib/api-client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export type StudentTabKey = 'overview' | 'courses' | 'progress' | 'exams' | 'payments' | 'activity';

interface TabConfigItem {
  key: StudentTabKey;
  label: string;
  endpointSuffix: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STUDENT_TABS_CONFIG: TabConfigItem[] = [
  { key: 'overview', label: 'Overview', endpointSuffix: '', icon: UserIcon },
  { key: 'courses', label: 'Courses', endpointSuffix: '/courses/', icon: BookOpen },
  { key: 'progress', label: 'Progress', endpointSuffix: '/progress/', icon: TrendingUp },
  { key: 'exams', label: 'Exams', endpointSuffix: '/exams/', icon: Award },
  { key: 'payments', label: 'Payments', endpointSuffix: '/payments/', icon: CreditCard },
  { key: 'activity', label: 'Activity', endpointSuffix: '/activity/', icon: Activity },
];

export interface StudentOverviewPayload {
  id: string;
  student_code: string;
  full_name: string;
  first_name: string;
  last_name: string;
  email_masked: string;
  phone_masked: string;
  is_active: boolean;
  is_verified: boolean;
  academic_class: string;
  target_exam: string;
  target_year: number | null;
  city: string;
  state: string;
  date_joined: string;
  last_login: string | null;
  has_active_session: boolean;
  enrolled_courses: Array<{
    course_id: string;
    title: string;
    slug: string;
    enrolled_at: string;
  }>;
  stats: {
    test_attempts_count: number;
    dpp_attempts_count: number;
    completed_videos_count: number;
    overall_accuracy: number;
  };
  recent_audit_logs: Array<{
    id: string;
    action: string;
    admin_name: string;
    target_student_code: string;
    metadata: Record<string, unknown>;
    created_at: string;
  }>;
}

interface StudentCoursesPayload {
  tab: 'courses';
  student_id: string;
  enrollments: Array<{
    id: string;
    course_id: string;
    course_title: string;
    course_slug: string;
    status: string;
    enrolled_at: string;
  }>;
  available_courses: Array<{
    id: string;
    title: string;
    slug: string;
    is_free: boolean;
    price: string;
  }>;
}

interface ComingSoonPayload {
  tab: string;
  status: 'coming_soon';
  message: string;
}

interface StudentTabsProps {
  studentId: string;
  overview: StudentOverviewPayload | null;
  onRefreshOverview: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

export function StudentTabs({
  studentId,
  overview,
  onRefreshOverview,
  onFeedback,
}: StudentTabsProps) {
  const [activeTab, setActiveTab] = useState<StudentTabKey>('overview');
  const [isLoadingTab, setIsLoadingTab] = useState(false);
  const [coursesData, setCoursesData] = useState<StudentCoursesPayload | null>(null);
  const [comingSoonData, setComingSoonData] = useState<Record<string, ComingSoonPayload>>({});
  const [selectedEnrollCourseId, setSelectedEnrollCourseId] = useState('');
  const [isMutatingCourse, setIsMutatingCourse] = useState(false);

  const loadTabData = useCallback(
    async (tab: StudentTabKey) => {
      if (tab === 'overview') return;
      const cfg = STUDENT_TABS_CONFIG.find((t) => t.key === tab);
      if (!cfg) return;

      setIsLoadingTab(true);
      try {
        const res = await apiClient.get<StudentCoursesPayload | ComingSoonPayload>(
          `/admin/students/${studentId}${cfg.endpointSuffix}`
        );
        if (tab === 'courses') {
          const cData = res as StudentCoursesPayload;
          setCoursesData(cData);
          if (cData.available_courses?.length > 0 && !selectedEnrollCourseId) {
            setSelectedEnrollCourseId(cData.available_courses[0].id);
          }
        } else {
          setComingSoonData((prev) => ({ ...prev, [tab]: res as ComingSoonPayload }));
        }
      } catch (err) {
        onFeedback('error', err instanceof ApiError ? err.message : `Failed to load ${cfg.label} tab.`);
      } finally {
        setIsLoadingTab(false);
      }
    },
    [studentId, onFeedback, selectedEnrollCourseId]
  );

  useEffect(() => {
    if (activeTab !== 'overview') {
      loadTabData(activeTab);
    }
  }, [activeTab, loadTabData]);

  const handleEnroll = async () => {
    if (!selectedEnrollCourseId) return;
    setIsMutatingCourse(true);
    try {
      const res = await apiClient.post<{ message: string }>(`/admin/students/${studentId}/enroll/`, {
        course_id: selectedEnrollCourseId,
      });
      onFeedback('success', res.message || 'Student enrolled.');
      await Promise.all([loadTabData('courses'), onRefreshOverview()]);
    } catch (err) {
      onFeedback('error', err instanceof ApiError ? err.message : 'Failed to enroll student.');
    } finally {
      setIsMutatingCourse(false);
    }
  };

  const handleUnenroll = async (courseId: string) => {
    setIsMutatingCourse(true);
    try {
      const res = await apiClient.post<{ message: string }>(`/admin/students/${studentId}/unenroll/`, {
        course_id: courseId,
      });
      onFeedback('success', res.message || 'Student unenrolled.');
      await Promise.all([loadTabData('courses'), onRefreshOverview()]);
    } catch (err) {
      onFeedback('error', err instanceof ApiError ? err.message : 'Failed to unenroll student.');
    } finally {
      setIsMutatingCourse(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Config-driven Tab Strip */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-xl bg-slate-900 border border-slate-800">
        {STUDENT_TABS_CONFIG.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                isActive
                  ? 'bg-brand-600 text-white shadow'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      {isLoadingTab ? (
        <Card className="p-12 bg-slate-900 border-slate-800 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
        </Card>
      ) : activeTab === 'overview' && overview ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Profile & Session Card */}
          <Card className="p-5 bg-slate-900 border-slate-800 space-y-4 lg:col-span-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-brand-400" /> Student Overview
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block">Student ID</span>
                <span className="font-mono font-bold text-white mt-0.5 block">
                  {overview.student_code || 'Unassigned'}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block">Masked Contact</span>
                <span className="text-white mt-0.5 block">{overview.email_masked || '—'}</span>
                {overview.phone_masked && (
                  <span className="text-slate-400 font-mono text-[11px] block">{overview.phone_masked}</span>
                )}
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block">Academic Profile</span>
                <span className="text-white mt-0.5 block">
                  Class {overview.academic_class || '—'} · {overview.target_exam || 'JEE'} ({overview.target_year || '—'})
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-400 block">Session & Login</span>
                <span className="text-white mt-0.5 block">
                  {overview.has_active_session ? 'Active session online' : 'No active session'}
                </span>
                <span className="text-slate-400 text-[11px] block">
                  Last login: {overview.last_login ? new Date(overview.last_login).toLocaleString() : 'Never'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-center">
                <p className="text-[11px] text-slate-400">Enrolled</p>
                <p className="text-lg font-bold text-white">{overview.enrolled_courses.length}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-center">
                <p className="text-[11px] text-slate-400">Tests</p>
                <p className="text-lg font-bold text-white">{overview.stats.test_attempts_count}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-center">
                <p className="text-[11px] text-slate-400">DPPs</p>
                <p className="text-lg font-bold text-white">{overview.stats.dpp_attempts_count}</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-center">
                <p className="text-[11px] text-slate-400">DPP Accuracy</p>
                <p className="text-lg font-bold text-emerald-400">{overview.stats.overall_accuracy}%</p>
              </div>
            </div>
          </Card>

          {/* Admin Audit Trail Card */}
          <Card className="p-5 bg-slate-900 border-slate-800 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-amber-400" /> Admin Audit Log
            </h3>
            {overview.recent_audit_logs.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No admin actions recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {overview.recent_audit_logs.map((log) => (
                  <div key={log.id} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">{log.action.replace(/_/g, ' ')}</span>
                      <span className="text-[10px] text-slate-500">
                        {new Date(log.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">By {log.admin_name}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : activeTab === 'courses' ? (
        <Card className="p-5 bg-slate-900 border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-white">Course Enrollments</h3>
              <p className="text-xs text-slate-400">Manually grant or revoke access to courses.</p>
            </div>
            {coursesData && coursesData.available_courses.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={selectedEnrollCourseId}
                  onChange={(e) => setSelectedEnrollCourseId(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  {coursesData.available_courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  onClick={handleEnroll}
                  disabled={isMutatingCourse || !selectedEnrollCourseId}
                  className="bg-brand-600 hover:bg-brand-500 text-white gap-1 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" /> Enroll
                </Button>
              </div>
            )}
          </div>

          {!coursesData || coursesData.enrollments.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No course enrollments yet.</p>
          ) : (
            <div className="space-y-2">
              {coursesData.enrollments.map((enr) => (
                <div
                  key={enr.id}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-white">{enr.course_title}</span>
                      <Badge variant={enr.status === 'ACTIVE' ? 'emerald' : 'slate'}>
                        {enr.status === 'ACTIVE' ? (
                          <span className="flex items-center gap-1">
                            <CheckCircle className="w-3 h-3" /> Active
                          </span>
                        ) : (
                          <span className="flex items-center gap-1">
                            <XCircle className="w-3 h-3" /> {enr.status}
                          </span>
                        )}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Enrolled {new Date(enr.enrolled_at).toLocaleDateString()}
                    </p>
                  </div>
                  {enr.status === 'ACTIVE' && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isMutatingCourse}
                      onClick={() => handleUnenroll(enr.course_id)}
                      className="border-rose-500/30 text-rose-300 hover:bg-rose-500/10 text-xs"
                    >
                      Unenroll
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <Card className="p-10 bg-slate-900 border-slate-800 text-center space-y-2">
          <Clock className="w-8 h-8 text-slate-500 mx-auto" />
          <h3 className="text-sm font-bold text-white capitalize">{activeTab} — Coming Soon</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {comingSoonData[activeTab]?.message || `Detailed ${activeTab} view for this student is coming soon.`}
          </p>
        </Card>
      )}
    </div>
  );
}
