'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { apiClient } from '@/lib/api-client';
import {
  flushActivityQueue,
  setActivityTrackingEnabled,
  trackActivityEvent,
} from '@/lib/activity-tracker';

export function ActivityTrackerProvider() {
  const { user, isLoading } = useAuth();
  const pathname = usePathname() || '/';
  const consentCheckedRef = useRef<string | null>(null);
  const lastTrackedPathRef = useRef<string>('');

  const isEligibleStudent = Boolean(
    !isLoading &&
      user &&
      !user.is_admin &&
      (user.role === 'STUDENT' || !user.role)
  );

  useEffect(() => {
    if (!isEligibleStudent || !user) {
      setActivityTrackingEnabled(false);
      consentCheckedRef.current = null;
      return;
    }

    let cancelled = false;
    const uid = String(user.id || user.email || '');
    if (consentCheckedRef.current === uid) return;

    apiClient
      .get<{ consent_analytics: boolean }>('/auth/me/consent/')
      .then((res) => {
        if (cancelled) return;
        consentCheckedRef.current = uid;
        setActivityTrackingEnabled(Boolean(res?.consent_analytics ?? true));
      })
      .catch(() => {
        if (!cancelled) setActivityTrackingEnabled(true);
      });

    return () => {
      cancelled = true;
    };
  }, [isEligibleStudent, user]);

  useEffect(() => {
    if (!isEligibleStudent) return;
    if (pathname.startsWith('/admin')) return;
    if (lastTrackedPathRef.current === pathname) return;
    lastTrackedPathRef.current = pathname;

    if (pathname.startsWith('/books/package/')) {
      trackActivityEvent({
        event_type: 'BOOK_VIEW',
        path: pathname,
        entity_type: 'book_package',
        entity_id: pathname.replace('/books/package/', '').split('/')[0] || '',
      });
    } else if (pathname.startsWith('/books/')) {
      trackActivityEvent({
        event_type: 'BOOK_VIEW',
        path: pathname,
        entity_type: 'book',
        entity_id: pathname.replace('/books/', '').split('/')[0] || '',
      });
    } else if (pathname === '/books') {
      trackActivityEvent({ event_type: 'BOOK_VIEW', path: pathname, entity_type: 'catalog' });
    } else if (pathname.startsWith('/courses/')) {
      trackActivityEvent({
        event_type: 'COURSE_VIEW',
        path: pathname,
        entity_type: 'course',
        entity_id: pathname.replace('/courses/', '').split('/')[0] || '',
      });
    } else if (pathname === '/courses') {
      trackActivityEvent({ event_type: 'COURSE_VIEW', path: pathname, entity_type: 'catalog' });
    } else {
      trackActivityEvent({ event_type: 'PAGE_VIEW', path: pathname });
    }
  }, [isEligibleStudent, pathname]);

  useEffect(() => {
    if (!isEligibleStudent) return;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushActivityQueue(true);
      }
    };
    const onUnload = () => flushActivityQueue(true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onUnload);
    };
  }, [isEligibleStudent]);

  return null;
}
