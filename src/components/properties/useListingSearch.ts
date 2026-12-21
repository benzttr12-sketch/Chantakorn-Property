'use client';

import { useEffect, useState } from 'react';
import type { Property, PropertyFilters, PropertyStatus, PropertyType } from '@/lib/types';
import { fetchProperties, filterProperties } from '@/lib/store/properties-store';
import { priceError, searchLink } from '@/lib/property-search';

export function useListingSearch(status: PropertyStatus) {
  const [rows, setRows] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [typeFilter, setTypeFilter] = useState<PropertyType | 'all'>('all');
  const [districtFilter, setDistrictFilter] = useState('all');
  const [budget, setBudget] = useState('');
  const [bedrooms, setBedrooms] = useState('any');

  // The store already downloads the complete public catalog. Reuse it while typing.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetchProperties({ status }).then(data => {
      if (active) setRows(data);
    }).catch(() => {
      if (active) setError('โหลดรายการทรัพย์ไม่สำเร็จ');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [status, attempt]);

  const filters: PropertyFilters = {
    status, type: typeFilter,
    district: districtFilter === 'all' ? '' : districtFilter,
    maxPrice: budget ? Number(budget) : undefined,
    bedrooms: bedrooms === 'any' ? 'any' : Number(bedrooms),
  };
  const validation = priceError(filters);
  function reset() {
    setTypeFilter('all');
    setDistrictFilter('all');
    setBudget('');
    setBedrooms('any');
  }
  return {
    typeFilter, setTypeFilter, districtFilter, setDistrictFilter,
    budget, setBudget, bedrooms, setBedrooms, reset,
    loading, error, validation, retry: () => setAttempt(n => n + 1),
    properties: validation ? [] : filterProperties(rows, filters),
    href: searchLink(filters, status === 'sale' ? 'map' : undefined),
  };
}
