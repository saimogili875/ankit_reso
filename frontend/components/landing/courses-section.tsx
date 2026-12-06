'use client';

import React, { useEffect, useState } from 'react';
import { buildApiUrl } from '@/lib/api-client';
import {
  DynamicClassPricingView,
  getVisibleCategories,
  PricingCategoryData,
} from '@/components/landing/DynamicClassPricingView';

export function CoursesSection() {
  const [categories, setCategories] = useState<PricingCategoryData[]>([]);
  const [initialSlug, setInitialSlug] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const classParam = params.get('class');
      if (classParam) {
        setInitialSlug(classParam.trim());
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch(buildApiUrl('/api/pricing/categories/'), { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PricingCategoryData[] | null) => {
        if (!active) return;
        if (Array.isArray(data)) {
          setCategories(data);
        }
      })
      .catch(() => {
        // Keep empty on error
      })
      .finally(() => {
        if (active) setLoaded(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const visible = getVisibleCategories(categories);
  if (!loaded || visible.length === 0) {
    return null;
  }

  return (
    <section className="landing-section courses-section" id="courses" aria-label="Curated Courses">
      <div className="landing-wrap">
        <DynamicClassPricingView categories={categories} initialSlug={initialSlug} />
      </div>
    </section>
  );
}

export default CoursesSection;
