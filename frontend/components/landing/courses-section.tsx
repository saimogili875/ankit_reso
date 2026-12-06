'use client';

import React, { useEffect, useState } from 'react';
import { buildApiUrl } from '@/lib/api-client';
import {
  HomeCourseClassData,
  HomeCoursesSettingsData,
  HomeCoursesShowcase,
} from '@/components/landing/HomeCoursesShowcase';

interface HomeCoursesApiResponse {
  settings: HomeCoursesSettingsData;
  classes: HomeCourseClassData[];
}

export function CoursesSection() {
  const [data, setData] = useState<HomeCoursesApiResponse | null>(null);
  const [initialSlug, setInitialSlug] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('class');
      if (q) setInitialSlug(q.trim());
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch(buildApiUrl('/api/home-courses/'), { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: HomeCoursesApiResponse | null) => {
        if (active && payload && payload.settings && Array.isArray(payload.classes)) {
          setData(payload);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!data || !data.settings.is_enabled || data.classes.length === 0) {
    return null;
  }

  return (
    <section className="landing-section courses-section" id="courses" aria-label="Select Your Class">
      <div className="landing-wrap">
        <HomeCoursesShowcase
          settings={data.settings}
          classes={data.classes}
          initialSlug={initialSlug}
        />
      </div>
    </section>
  );
}

export default CoursesSection;
