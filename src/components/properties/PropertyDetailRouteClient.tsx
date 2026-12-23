'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import PropertyDetail from '@/components/properties/PropertyDetail';
import type { Property } from '@/lib/types';

export default function PropertyDetailRouteClient({
  initialSlug = '',
  initialProperty = null,
}: {
  initialSlug?: string;
  initialProperty?: Property | null;
}) {
  const params = useParams();
  const rawSlug = initialSlug || ((params?.slug as string) || '');
  let decodedSlug = rawSlug;
  try {
    decodedSlug = decodeURIComponent(rawSlug);
  } catch {
    decodedSlug = rawSlug;
  }

  return <PropertyDetail key={decodedSlug} slug={decodedSlug} initialProperty={initialProperty} />;
}
