'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { 
  SlidersHorizontal, 
  Map as MapIcon, 
  List, 
  ArrowUpDown, 
  Building2, 
  X,
  Search,
  Video
} from 'lucide-react';
import PropertyCard from '@/components/properties/PropertyCard';
import PropertyFilterPanel from '@/components/properties/PropertyFilterPanel';
import { Property, PropertyFilters, PropertyType } from '@/lib/types';
import { fetchPropertyPage } from '@/lib/store/properties-store';
import { budgetLabel, filtersFromQuery, filtersToQuery, locationFilters } from '@/lib/property-search';
import { useCloudflarePropertyBackend } from '@/lib/backend';
import { LayoutGrid, Columns2, MapPin as MapPinIcon } from 'lucide-react';

const GooglePropertyMap = dynamic(() => import('@/components/properties/GooglePropertyMap'), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full min-h-[320px] rounded-2xl bg-slate-100 animate-pulse border border-slate-200" aria-hidden="true" />
  ),
});

export type ViewMode = 'grid' | 'split' | 'map';

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  house: 'บ้านเดี่ยว / ทาวน์โฮม',
  condo: 'คอนโดมิเนียม',
  land: 'ที่ดิน',
  commercial: 'อาคารพาณิชย์',
  investment: 'เพื่อการลงทุน',
  consignment: 'ฝากขาย',
};

function PropertiesContent() {
  const searchParams = useSearchParams();

  const queryString = searchParams?.toString() || '';
  const [filters, updateFilters] = useState<PropertyFilters>(() => filtersFromQuery(queryString));
  const locationName = filters.subdistrict || filters.district;
  const budget = budgetLabel(filters);

  // Keep text inputs synchronous. Next also updates useSearchParams on
  // replaceState, so ignore a delayed echo of our own edit.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).toString() !== queryString) return;
    const incoming = filtersFromQuery(queryString);
    updateFilters(current => filtersToQuery(current) === filtersToQuery(incoming) ? current : incoming);
  }, [queryString]);

  function setFilters(next: PropertyFilters) {
    const url = new URL(window.location.href);
    url.search = filtersToQuery(next, url.search);
    if (url.href !== window.location.href) window.history.replaceState(null, '', url);
    updateFilters(next);
  }

  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selectedProperty, setSelectedProperty] = useState<Property | null>(null);

  // Desktop & Mobile View Modes: 'grid' (listings only), 'split' (list + map), 'map' (full map)
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [mobileViewMode, setMobileViewMode] = useState<'list' | 'map'>('list');
  const [isDesktopViewport, setIsDesktopViewport] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktopViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const filterKey = JSON.stringify(filters);
  const [navigation, setNavigation] = useState<{ key: string; cursors: (string | null)[]; index: number }>({ key: '', cursors: [null], index: 0 });
  useEffect(() => { setNavigation({ key: filterKey, cursors: [null], index: 0 }); }, [filterKey]);
  const pageIndex = navigation.key === filterKey ? navigation.index : 0;
  const cursor = navigation.key === filterKey ? navigation.cursors[pageIndex] : null;
  const requestKey = JSON.stringify([filterKey, cursor]);
  const [pageResult, setPageResult] = useState<{ key: string; next: string | null }>({ key: '', next: null });
  const nextCursor = pageResult.key === requestKey ? pageResult.next : null;
  const prevSearchQueryRef = useRef(filters.searchQuery);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const searchChanged = prevSearchQueryRef.current !== filters.searchQuery;
    prevSearchQueryRef.current = filters.searchQuery;
    const delayMs = useCloudflarePropertyBackend && searchChanged ? 300 : 0;
    setLoading(true);
    setError('');
    setProperties([]);
    setSelectedProperty(null);
    const timer = setTimeout(async () => {
      try {
        const page = await fetchPropertyPage(filters, cursor, controller.signal);
        if (active) {
          setProperties(page.data);
          setPageResult({ key: requestKey, next: page.nextCursor });
        }
      } catch {
        if (active) {
          setProperties([]);
          setError('โหลดรายการทรัพย์ไม่สำเร็จ กรุณาลองอีกครั้ง');
          setPageResult({ key: requestKey, next: null });
        }
      } finally { if (active) setLoading(false); }
    }, delayMs);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [filters, cursor, requestKey, retry]);

  function changePage(forward: boolean) {
    if (loading) return;
    const cursors = navigation.key === filterKey ? navigation.cursors : [null];
    if (forward && nextCursor) setNavigation({ key: filterKey, cursors: [...cursors.slice(0, pageIndex + 1), nextCursor], index: pageIndex + 1 });
    else if (!forward && pageIndex > 0) setNavigation({ key: filterKey, cursors, index: pageIndex - 1 });
  }

  // Sort properties
  const sortedProperties = useMemo(() => {
    if (useCloudflarePropertyBackend) return properties;
    const list = [...properties];
    if (filters.sortBy === 'price_asc') {
      return list.sort((a, b) => a.price - b.price);
    }
    if (filters.sortBy === 'price_desc') {
      return list.sort((a, b) => b.price - a.price);
    }
    if (filters.sortBy === 'popular') {
      return list.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
    }
    // Default newest
    return list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [properties, filters.sortBy]);

  const resultCount = loading || error ? null : sortedProperties.length;
  const handleResetFilters = () => setFilters(filtersFromQuery(''));

  const handleDistrictSelect = (name: string) => {
    setFilters({ ...filters, ...locationFilters(locationName === name ? '' : name) });
  };

  return (
    <div className="bg-surface-bg min-h-screen pb-20">
      {/* Top Banner / Search Context */}
      <div className="bg-navy-950 text-white py-7 border-b border-navy-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-gold-400 uppercase tracking-wider mb-1 flex items-center">
                <Building2 className="w-3.5 h-3.5 mr-1" />
                หาดใหญ่ – สงขลา Interactive Real Estate
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
                ค้นหาอสังหาริมทรัพย์บนแผนที่จริง
              </h1>
            </div>

            {/* Quick Text Search Bar */}
            <div className="relative max-w-md w-full">
              <input
                type="text"
                placeholder="ค้นหาชื่อโครงการ, ถนน, หรือทำเล เช่น เซ็นทรัล, ควนลัง..."
                value={filters.searchQuery || ''}
                onChange={(e) => setFilters({ ...filters, searchQuery: e.target.value })}
                className="w-full bg-navy-900 border border-navy-700 text-white text-xs sm:text-sm rounded-xl pl-10 pr-4 py-2.5 focus:outline-hidden focus:ring-2 focus:ring-gold-500 placeholder-gray-400"
              />
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              {filters.searchQuery && (
                <button
                  type="button"
                  aria-label="ล้างคำค้นหา"
                  onClick={() => setFilters({ ...filters, searchQuery: '' })}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Quick Filter Horizontal Scrollbar */}
          <div className="mt-5 pt-4 border-t border-navy-800/80 flex items-center gap-2 overflow-x-auto pb-1 text-xs no-scrollbar">
            <span className="text-gray-400 text-xs font-semibold shrink-0 mr-1">กรองด่วน:</span>

            {/* Status pills */}
            <button
              type="button"
              onClick={() => setFilters({ ...filters, status: 'all' })}
              className={`px-3 py-1.5 rounded-xl font-bold shrink-0 transition-all ${
                filters.status === 'all'
                  ? 'bg-gold-500 text-navy-950 shadow-xs'
                  : 'bg-navy-900 text-gray-300 hover:bg-navy-800'
              }`}
            >
              ทั้งหมด
            </button>
            <button
              type="button"
              onClick={() => setFilters({ ...filters, status: 'sale' })}
              className={`px-3 py-1.5 rounded-xl font-bold shrink-0 transition-all ${
                filters.status === 'sale'
                  ? 'bg-gold-500 text-navy-950 shadow-xs'
                  : 'bg-navy-900 text-gray-300 hover:bg-navy-800'
              }`}
            >
              สำหรับขาย
            </button>
            <button
              type="button"
              onClick={() => setFilters({ ...filters, status: 'rent' })}
              className={`px-3 py-1.5 rounded-xl font-bold shrink-0 transition-all ${
                filters.status === 'rent'
                  ? 'bg-gold-500 text-navy-950 shadow-xs'
                  : 'bg-navy-900 text-gray-300 hover:bg-navy-800'
              }`}
            >
              สำหรับเช่า
            </button>

            {/* Video Tour Quick Filter Button */}
            <button
              type="button"
              onClick={() => setFilters({ ...filters, hasVideo: !filters.hasVideo })}
              className={`px-3 py-1.5 rounded-xl font-bold shrink-0 transition-all flex items-center space-x-1.5 ${
                filters.hasVideo
                  ? 'bg-red-600 text-white shadow-md ring-2 ring-red-400'
                  : 'bg-navy-900 text-red-300 hover:bg-navy-850 hover:text-white border border-red-500/40'
              }`}
            >
              <Video className="w-3.5 h-3.5 text-red-400" />
              <span>วิดีโอพาทัวร์ 🎬</span>
            </button>

            <span className="text-navy-700 mx-1 shrink-0">|</span>

            {/* Popular property types */}
            {[
              { label: 'บ้านเดี่ยว/ทาวน์โฮม', val: 'house' },
              { label: 'คอนโดมิเนียม', val: 'condo' },
              { label: 'ที่ดิน', val: 'land' },
              { label: 'อาคารพาณิชย์', val: 'commercial' }
            ].map(item => (
              <button
                key={item.val}
                type="button"
                onClick={() => setFilters({ ...filters, type: filters.type === item.val ? 'all' : item.val as PropertyType })}
                className={`px-3 py-1.5 rounded-xl font-medium shrink-0 transition-all ${
                  filters.type === item.val
                    ? 'bg-gold-400 text-navy-950 font-bold shadow-xs'
                    : 'bg-navy-900 text-gray-300 hover:bg-navy-800'
                }`}
              >
                {item.label}
              </button>
            ))}

            <span className="text-navy-700 mx-1 shrink-0">|</span>

            {/* Popular districts */}
            {['หาดใหญ่', 'ควนลัง', 'คลองแห', 'บ้านพรุ', 'เมืองสงขลา', 'สะเดา', 'สิงหนคร'].map(dist => (
              <button
                key={dist}
                type="button"
                onClick={() => handleDistrictSelect(dist)}
                className={`px-3 py-1.5 rounded-xl font-medium shrink-0 transition-all ${
                  locationName === dist
                    ? 'bg-gold-400 text-navy-950 font-bold shadow-xs'
                    : 'bg-navy-900 text-gray-300 hover:bg-navy-800'
                }`}
              >
                📍 {dist}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        {/* Mobile Control Bar */}
        <div className="lg:hidden flex items-center justify-between bg-white p-3 rounded-2xl border border-surface-border shadow-xs mb-4">
          <button
            onClick={() => setMobileFilterOpen(true)}
            className="flex items-center space-x-1.5 px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-navy-950 text-xs font-semibold rounded-xl"
          >
            <SlidersHorizontal className="w-4 h-4 text-gold-600" />
            <span>ตัวกรอง{resultCount !== null && ` (${resultCount})`}</span>
          </button>

          {/* Mobile View Toggle */}
          <div className="flex items-center bg-gray-100 p-1 rounded-xl">
            <button
              onClick={() => {
                setMobileViewMode('list');
                setViewMode('grid');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition-all ${
                mobileViewMode === 'list'
                  ? 'bg-navy-950 text-gold-400 shadow-xs'
                  : 'text-gray-600 hover:text-navy-950'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>รายการ</span>
            </button>
            <button
              onClick={() => {
                setMobileViewMode('map');
                setViewMode('map');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition-all ${
                mobileViewMode === 'map'
                  ? 'bg-navy-950 text-gold-400 shadow-xs'
                  : 'text-gray-600 hover:text-navy-950'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>แผนที่</span>
            </button>
          </div>
        </div>

        {/* Desktop View Header / Toggle Controls */}
        <div className="hidden lg:flex items-center justify-between bg-white p-3.5 rounded-2xl border border-surface-border shadow-xs mb-6">
          <div className="flex items-center space-x-3">
            <span className="text-sm font-bold text-navy-950">
              {resultCount === null ? (loading ? 'กำลังค้นหา…' : 'ยังไม่มีผลการค้นหา') : (
                <>{useCloudflarePropertyBackend ? 'หน้านี้' : 'พบ'} <span className="text-gold-600 font-extrabold text-base">{resultCount}</span> รายการ</>
              )}
            </span>
            {locationName && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-gold-50 text-gold-800 text-xs font-bold border border-gold-200">
                📍 {locationName}
              </span>
            )}
          </div>

          <div className="flex items-center space-x-4">
            {/* Sort Selector */}
            <div className="flex items-center space-x-2">
              <ArrowUpDown className="w-3.5 h-3.5 text-gray-500" />
              <span className="text-xs text-gray-500">เรียงตาม:</span>
              <select
                aria-label="เรียงลำดับทรัพย์"
                value={filters.sortBy || 'newest'}
                onChange={(e) => setFilters({ ...filters, sortBy: e.target.value as PropertyFilters['sortBy'] })}
                className="text-xs font-semibold text-navy-950 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-hidden focus:ring-1 focus:ring-gold-500 cursor-pointer"
              >
                <option value="newest">ล่าสุด</option>
                <option value="price_asc">ราคาต่ำ → สูง</option>
                <option value="price_desc">ราคาสูง → ต่ำ</option>
                <option value="popular">ยอดนิยม</option>
              </select>
            </div>

            <div className="h-5 w-px bg-gray-200" />

            {/* Interactive View Mode Segmented Switcher */}
            <div className="flex items-center bg-gray-100 p-1 rounded-xl border border-gray-200/80">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-navy-950 text-gold-400 shadow-xs'
                    : 'text-gray-600 hover:text-navy-950'
                }`}
                title="แสดงเฉพาะรายการแบบเต็มจอ"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>รายการ</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === 'split'
                    ? 'bg-navy-950 text-gold-400 shadow-xs'
                    : 'text-gray-600 hover:text-navy-950'
                }`}
                title="แสดงรายการพร้อมแผนที่แบ่งครึ่งจอ"
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>แบ่งหน้าจอ</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === 'map'
                    ? 'bg-navy-950 text-gold-400 shadow-xs'
                    : 'text-gray-600 hover:text-navy-950'
                }`}
                title="แสดงแผนที่แบบเต็มจอ"
              >
                <MapPinIcon className="w-3.5 h-3.5" />
                <span>แผนที่เต็มจอ</span>
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-800">
            <span>{error}</span>
            <button type="button" className="min-h-11 rounded-lg bg-navy-950 px-4 font-semibold text-white" onClick={() => setRetry(value => value + 1)}>
              ลองโหลดอีกครั้ง
            </button>
          </div>
        )}
        {useCloudflarePropertyBackend && (
          <nav aria-label="หน้ารายการทรัพย์" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4">
            <span className="text-sm text-gray-600" aria-live="polite">หน้า {pageIndex + 1} · รายการและแผนที่แสดงเฉพาะหน้านี้</span>
            <div className="flex gap-3">
              <button type="button" onClick={() => changePage(false)} disabled={loading || pageIndex === 0} className="rounded-lg border px-4 py-2 text-sm disabled:opacity-40">ก่อนหน้า</button>
              <button type="button" onClick={() => changePage(true)} disabled={loading || !nextCursor} className="rounded-lg bg-navy-950 px-4 py-2 text-sm text-white disabled:opacity-40">ถัดไป</button>
            </div>
          </nav>
        )}

        {/* FULL MAP VIEW MODE (Desktop & Mobile) */}
        {viewMode === 'map' || mobileViewMode === 'map' ? (
          <div className="space-y-4">
            {/* Quick Top Bar for Full Map Mode */}
            <div className="flex items-center justify-between bg-white p-3 rounded-2xl border border-surface-border shadow-xs">
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-navy-950">
                  แผนที่{resultCount !== null && ` (${resultCount} รายการ)`}
                </span>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setMobileFilterOpen(true)}
                  className="lg:hidden px-3 py-1.5 bg-gray-100 text-navy-950 text-xs font-semibold rounded-lg"
                >
                  ตัวกรอง
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('split');
                    setMobileViewMode('list');
                  }}
                  className="px-3 py-1.5 bg-navy-950 text-gold-400 text-xs font-bold rounded-lg hover:bg-navy-900 transition-colors"
                >
                  กลับสู่มุมมองรายการ
                </button>
              </div>
            </div>

            {/* Google Map Full View */}
            <div className="h-[75vh] min-h-[550px] w-full rounded-2xl overflow-hidden shadow-lg border border-surface-border">
              <GooglePropertyMap
                properties={sortedProperties}
                selectedProperty={selectedProperty}
                onSelectProperty={(prop) => setSelectedProperty(prop)}
                onDistrictSelect={handleDistrictSelect}
                isFullScreen={true}
                height="100%"
              />
            </div>
          </div>
        ) : (
          /* GRID OR SPLIT VIEW MODE */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* PANE 1: LEFT FILTER PANEL (3 Cols) */}
            <aside className="hidden lg:block lg:col-span-3">
              <div className="sticky top-20">
                <PropertyFilterPanel
                  filters={filters}
                  onChange={setFilters}
                  onReset={handleResetFilters}
                  resultCount={resultCount}
                />
              </div>
            </aside>

            {/* PANE 2: PROPERTY LISTINGS (9 Cols in Grid mode, 5 Cols in Split mode) */}
            <section
              className={`transition-all duration-300 ${
                viewMode === 'grid'
                  ? 'lg:col-span-9'
                  : 'lg:col-span-5 xl:col-span-5'
              }`}
            >
              {/* Active Filters Bar */}
              {(filters.type !== 'all' || filters.status !== 'all' || locationName || budget || filters.bedrooms !== 'any' || filters.bathrooms !== 'any' || filters.hasVideo || Boolean(filters.features?.length) || filters.searchQuery) && (
                <div className="bg-white/80 backdrop-blur-sm rounded-2xl p-3 border border-gray-200 mb-4 flex flex-wrap items-center gap-1.5 text-xs animate-in fade-in">
                  <span className="text-[11px] text-gray-500 font-semibold mr-1">กำลังกรอง:</span>
                  
                  {filters.status !== 'all' && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-gold-100 text-gold-900 font-medium text-[11px]">
                      <span>{filters.status === 'rent' ? 'สำหรับเช่า' : 'สำหรับขาย'}</span>
                      <button type="button" aria-label="ล้างสถานะ" onClick={() => setFilters({ ...filters, status: 'all' })} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {filters.type !== 'all' && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 font-medium text-[11px]">
                      <span>{PROPERTY_TYPE_LABELS[filters.type ?? ''] || filters.type}</span>
                      <button type="button" aria-label="ล้างประเภททรัพย์" onClick={() => setFilters({ ...filters, type: 'all' })} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {locationName && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 font-medium text-[11px]">
                      <span>📍 {locationName}</span>
                      <button type="button" aria-label="ล้างทำเล" onClick={() => setFilters({ ...filters, ...locationFilters('') })} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {filters.searchQuery && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-gray-100 text-gray-800 font-medium text-[11px]">
                      <span>ค้นหา: &quot;{filters.searchQuery}&quot;</span>
                      <button type="button" aria-label="ล้างคำค้นหา" onClick={() => setFilters({ ...filters, searchQuery: '' })} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {budget && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-purple-50 text-purple-800 font-medium text-[11px]">
                      <span>{budget}</span>
                      <button type="button" aria-label="ล้างงบประมาณ" onClick={() => setFilters({ ...filters, minPrice: undefined, maxPrice: undefined })} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {(['bedrooms', 'bathrooms', 'hasVideo'] as const).map(key => {
                    const value = filters[key];
                    if (!value || value === 'any') return null;
                    const label = key === 'hasVideo' ? 'มีวิดีโอ' : `${value}+ ${key === 'bedrooms' ? 'ห้องนอน' : 'ห้องน้ำ'}`;
                    return (
                      <button key={key} type="button" aria-label={`ล้างตัวกรอง ${label}`}
                        onClick={() => setFilters(key === 'hasVideo' ? { ...filters, hasVideo: false } : { ...filters, [key]: 'any' })}
                        className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 font-medium text-navy-950">
                        {label}<X className="size-3" />
                      </button>
                    );
                  })}
                  {filters.features?.map(feature => (
                    <button key={feature} type="button" aria-label={`ล้างตัวกรอง ${feature}`}
                      onClick={() => setFilters({ ...filters, features: filters.features?.filter(item => item !== feature) })}
                      className="inline-flex max-w-full items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 font-medium text-navy-950">
                      <span className="truncate">{feature}</span><X className="size-3" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="text-[11px] text-red-600 hover:underline font-bold ml-auto px-2 py-0.5"
                  >
                    ล้างทั้งหมด
                  </button>
                </div>
              )}


              {/* Listings Grid */}
              {loading ? (
                <div className={`grid gap-5 ${viewMode === 'grid' ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
                  {[...Array(6)].map((_, i) => (
                    <div key={i} className="bg-white rounded-3xl overflow-hidden border border-slate-200/80 shadow-xs flex flex-col" aria-hidden="true">
                      <div className="relative aspect-[4/3] skeleton-block rounded-none">
                        <span className="absolute left-3.5 top-3.5 skeleton-block h-6 w-16 !rounded-full" />
                        <span className="absolute right-3.5 top-3.5 skeleton-block h-9 w-9 !rounded-full" />
                        <span className="absolute bottom-3 left-3.5 skeleton-block h-6 w-20 !rounded-lg" />
                      </div>
                      <div className="p-5 sm:p-6 space-y-3.5">
                        <span className="skeleton-block block h-3.5 w-2/5" />
                        <span className="skeleton-block block h-5 w-11/12" />
                        <span className="skeleton-block block h-5 w-3/5" />
                        <div className="flex items-center gap-2 pt-1">
                          <span className="skeleton-block h-7 w-24 !rounded-full" />
                          <span className="skeleton-block h-7 w-16 !rounded-full" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : error ? null : sortedProperties.length === 0 ? (
                <div className="bg-white rounded-2xl p-12 text-center border border-surface-border">
                  <Building2 className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                  <h3 className="font-bold text-navy-950 text-lg mb-1">ไม่พบอสังหาริมทรัพย์ที่ตรงกับเงื่อนไข</h3>
                  <p className="text-xs text-gray-500 mb-5">ลองปรับตัวกรอง หรือค้นหาทำเลอื่นในหาดใหญ่-สงขลา</p>
                  <button
                    onClick={handleResetFilters}
                    className="px-4 py-2 bg-navy-950 text-gold-400 text-xs font-semibold rounded-lg hover:bg-navy-900"
                  >
                    ล้างตัวกรองทั้งหมด
                  </button>
                </div>
              ) : (
                <div className={`grid gap-5 ${viewMode === 'grid' ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
                  {sortedProperties.map((prop, index) => {
                    const isSelected = selectedProperty?.id === prop.id;
                    return (
                      <div
                        key={prop.id}
                        onMouseEnter={() => setSelectedProperty(prop)}
                        className={`transition-all duration-200 rounded-2xl ${
                          isSelected ? 'ring-2 ring-gold-500 shadow-md' : ''
                        }`}
                      >
                        <PropertyCard
                          id={prop.id}
                          title={prop.title}
                          type={prop.property_type}
                          status={prop.status}
                          price={prop.price}
                          location={prop.address || `${prop.district}, ${prop.province}`}
                          district={prop.district}
                          province={prop.province}
                          coverImage={prop.cover_image}
                          images={prop.images}
                          bedrooms={prop.bedrooms}
                          bathrooms={prop.bathrooms}
                          landSize={prop.land_size}
                          usableArea={prop.usable_area}
                          featured={prop.featured}
                          imagePriority={index < 2}
                          video_url={prop.video_url}
                          slug={prop.slug}
                          createdAt={prop.created_at}
                          facingDirection={prop.facing_direction}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* PANE 3: RIGHT INTERACTIVE GOOGLE MAP (Visible in Split Mode on Desktop) */}
            {viewMode === 'split' && isDesktopViewport && (
              <aside className="hidden lg:block lg:col-span-4 xl:col-span-4">
                <div className="sticky top-20 h-[calc(100vh-120px)] min-h-[580px]">
                  <GooglePropertyMap
                    properties={sortedProperties}
                    selectedProperty={selectedProperty}
                    onSelectProperty={(prop) => setSelectedProperty(prop)}
                    onDistrictSelect={handleDistrictSelect}
                    onToggleFullScreen={() => setViewMode('map')}
                    height="100%"
                  />
                </div>
              </aside>
            )}
          </div>
        )}
      </div>

      {/* Mobile Slide-Out Filter Drawer Modal */}
      {mobileFilterOpen && (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-sm bg-white h-full overflow-y-auto p-5 shadow-2xl flex flex-col justify-between animate-fadeIn">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-gray-100 mb-4">
                <div className="flex items-center space-x-2 font-bold text-navy-950 text-base">
                  <SlidersHorizontal className="w-4 h-4 text-gold-600" />
                  <span>ตัวกรองการค้นหา</span>
                </div>
                <button
                  aria-label="ปิดตัวกรอง"
                  onClick={() => setMobileFilterOpen(false)}
                  className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <PropertyFilterPanel
                filters={filters}
                onChange={setFilters}
                onReset={handleResetFilters}
                resultCount={resultCount}
              />
            </div>

            <div className="pt-4 border-t border-gray-100 mt-6 sticky bottom-0 bg-white">
              <button
                onClick={() => setMobileFilterOpen(false)}
                className="w-full py-3 bg-navy-950 text-gold-400 rounded-xl font-bold text-sm shadow-md"
              >
                {resultCount === null ? 'กลับไปหน้าค้นหา' : `ดูผลการค้นหา (${resultCount} รายการ)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PropertiesPage() {
  return (
    <React.Suspense fallback={<div className="p-12 text-center text-navy-900 font-bold">กำลังโหลดข้อมูลการค้นหา...</div>}>
      <PropertiesContent />
    </React.Suspense>
  );
}

