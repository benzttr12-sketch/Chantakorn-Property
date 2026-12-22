'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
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
import GooglePropertyMap from '@/components/properties/GooglePropertyMap';
import { Property, PropertyFilters, PropertyType } from '@/lib/types';
import { fetchPropertyPage } from '@/lib/store/properties-store';
import { useCloudflarePropertyBackend } from '@/lib/backend';
import { LayoutGrid, Columns2, MapPin as MapPinIcon } from 'lucide-react';

import { filtersFromQuery, locationFilters, priceError, priceLabel, searchLink } from '@/lib/property-search';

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
  const validation = priceError(filters);
  const [attempt, setAttempt] = useState(0);

  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedProperty, setSelectedProperty] = useState<Property | null>(null);

  // Desktop & Mobile View Modes: 'grid' (listings only), 'split' (list + map), 'map' (full map)
  const view = searchParams?.get('view');
  const viewMode: ViewMode = view === 'map' || view === 'grid' ? view : 'split';
  const localQuery = React.useRef(queryString);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  useEffect(() => {
    // Browser navigation can change the query without remounting the page.
    if (queryString === localQuery.current) return;
    localQuery.current = queryString;
    updateFilters(filtersFromQuery(queryString));
  }, [queryString]);

  function replaceSearch(next: PropertyFilters, mode: ViewMode) {
    const url = new URL(searchLink(next, mode, window.location.search), window.location.origin);
    localQuery.current = url.searchParams.toString();
    // Keep the active deployment's base path and optional trailing slash.
    window.history.replaceState(null, '', window.location.pathname + url.search + window.location.hash);
  }

  function setFilters(next: PropertyFilters) {
    updateFilters(next);
    if (!priceError(next)) replaceSearch(next, viewMode);
  }

  function setViewMode(mode: ViewMode) {
    replaceSearch(validation ? filtersFromQuery(queryString) : filters, mode);
  }

  const filterKey = JSON.stringify(filters);
  const [navigation, setNavigation] = useState<{ key: string; cursors: (string | null)[]; index: number }>({ key: '', cursors: [null], index: 0 });
  useEffect(() => { setNavigation({ key: filterKey, cursors: [null], index: 0 }); }, [filterKey]);
  const pageIndex = navigation.key === filterKey ? navigation.index : 0;
  const cursor = navigation.key === filterKey ? navigation.cursors[pageIndex] : null;
  const requestKey = JSON.stringify([filterKey, cursor]);
  const [pageResult, setPageResult] = useState<{ key: string; next: string | null }>({ key: '', next: null });
  const nextCursor = pageResult.key === requestKey ? pageResult.next : null;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setProperties([]);
    setSelectedProperty(null);
    if (validation) {
      setLoading(false);
      setPageResult({ key: requestKey, next: null });
      return;
    }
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
    }, useCloudflarePropertyBackend ? 300 : 0);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [filters, cursor, requestKey, validation, attempt]);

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

  const handleResetFilters = () => setFilters(filtersFromQuery(''));
  const selectedLocation = filters.subdistrict || filters.district || '';
  const handleDistrictSelect = (location: string) => {
    setFilters({ ...filters, ...locationFilters(location) });
  };
  const hasFilters = filters.type !== 'all' || filters.status !== 'all' || selectedLocation ||
    priceLabel(filters) || filters.bedrooms !== 'any' || filters.bathrooms !== 'any' ||
    filters.searchQuery || filters.features?.length || filters.hasVideo;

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
                maxLength={120}
                aria-label="ค้นหาชื่อทรัพย์ รหัส หรือทำเล"
                placeholder="ค้นหาชื่อทรัพย์ รหัส หรือทำเล เช่น ควนลัง"
                value={filters.searchQuery || ''}
                onChange={(e) => setFilters({ ...filters, searchQuery: e.target.value })}
                className="w-full bg-navy-900 border border-navy-700 text-white text-xs sm:text-sm rounded-xl pl-10 pr-4 py-2.5 focus:outline-hidden focus:ring-2 focus:ring-gold-500 placeholder-gray-400"
              />
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              {filters.searchQuery && (
                <button
                  type="button"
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
                onClick={() => handleDistrictSelect(selectedLocation === dist ? '' : dist)}
                aria-pressed={selectedLocation === dist}
                className={`px-3 py-1.5 rounded-xl font-medium shrink-0 transition-all ${
                  selectedLocation === dist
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
            <span>ตัวกรอง ({properties.length})</span>
          </button>

          {/* Mobile View Toggle */}
          <div className="flex items-center bg-gray-100 p-1 rounded-xl">
            <button
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition-all ${
                viewMode !== 'map'
                  ? 'bg-navy-950 text-gold-400 shadow-xs'
                  : 'text-gray-600 hover:text-navy-950'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>รายการ</span>
            </button>
            <button
              onClick={() => setViewMode('map')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition-all ${
                viewMode === 'map'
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
              {useCloudflarePropertyBackend ? 'หน้านี้' : 'พบ'} <span className="text-gold-600 font-extrabold text-base">{sortedProperties.length}</span> รายการ
            </span>
            {selectedLocation && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-gold-50 text-gold-800 text-xs font-bold border border-gold-200">
                📍 {selectedLocation}
              </span>
            )}
          </div>

          <div className="flex items-center space-x-4">
            {/* Sort Selector */}
            <div className="flex items-center space-x-2">
              <ArrowUpDown className="w-3.5 h-3.5 text-gray-500" />
              <span className="text-xs text-gray-500">เรียงตาม:</span>
              <select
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

        {(error || validation) && (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-800">
            {validation || error}
            {validation ? (
              <button type="button" onClick={() => setFilters({ ...filters, minPrice: undefined, maxPrice: undefined })}
                className="font-bold underline">ล้างช่วงราคา</button>
            ) : (
              <button type="button" onClick={() => setAttempt(n => n + 1)}
                className="rounded-lg bg-navy-950 px-4 py-2 font-semibold text-white">ลองโหลดอีกครั้ง</button>
            )}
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
        {viewMode === 'map' ? (
          <div className="space-y-4">
            {/* Quick Top Bar for Full Map Mode */}
            <div className="flex items-center justify-between bg-white p-3 rounded-2xl border border-surface-border shadow-xs">
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-navy-950">
                  {loading ? 'กำลังโหลดรายการทรัพย์…' : error || validation ? 'แผนที่' : 'แผนที่ (' + sortedProperties.length + ' รายการ)'}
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
                  onClick={() => setViewMode('grid')}
                  className="px-3 py-1.5 bg-navy-950 text-gold-400 text-xs font-bold rounded-lg hover:bg-navy-900 transition-colors"
                >
                  กลับสู่มุมมองรายการ
                </button>
              </div>
            </div>

            {!loading && !error && !validation && !sortedProperties.length && (
              <p role="status" className="rounded-xl bg-white p-4 text-center text-sm">
                ไม่พบทรัพย์ตามเงื่อนไขที่เลือก
                <button type="button" className="ml-3 font-bold underline" onClick={handleResetFilters}>ล้างตัวกรอง</button>
              </p>
            )}
            {/* Google Map Full View */}
            <div className="h-[75vh] min-h-[550px] w-full rounded-2xl overflow-hidden shadow-lg border border-surface-border">
              <GooglePropertyMap
                properties={sortedProperties}
                selectedProperty={selectedProperty}
                onSelectProperty={(prop) => setSelectedProperty(prop)}
                selectedLocation={selectedLocation}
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
                  resultCount={sortedProperties.length}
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
              {!!hasFilters && (
                <div className="bg-white/80 backdrop-blur-sm rounded-2xl p-3 border border-gray-200 mb-4 flex flex-wrap items-center gap-1.5 text-xs animate-in fade-in">
                  <span className="text-[11px] text-gray-500 font-semibold mr-1">กำลังกรอง:</span>
                  
                  {filters.status !== 'all' && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-gold-100 text-gold-900 font-medium text-[11px]">
                      <span>{filters.status === 'rent' ? 'สำหรับเช่า' : 'สำหรับขาย'}</span>
                      <button type="button" onClick={() => setFilters({ ...filters, status: 'all' })} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {filters.type !== 'all' && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 font-medium text-[11px]">
                      <span>{PROPERTY_TYPE_LABELS[filters.type ?? ''] || filters.type}</span>
                      <button type="button" onClick={() => setFilters({ ...filters, type: 'all' })} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {selectedLocation && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 font-medium text-[11px]">
                      <span>📍 {[filters.subdistrict, filters.district].filter(Boolean).join(' · ')}</span>
                      <button type="button" aria-label="ล้างทำเล" onClick={() => handleDistrictSelect('')} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {filters.searchQuery && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-gray-100 text-gray-800 font-medium text-[11px]">
                      <span>ค้นหา: &quot;{filters.searchQuery}&quot;</span>
                      <button type="button" onClick={() => setFilters({ ...filters, searchQuery: '' })} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {priceLabel(filters) && (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-purple-50 text-purple-800 font-medium text-[11px]">
                      <span>
                        {priceLabel(filters)}
                      </span>
                      <button type="button" onClick={() => setFilters({ ...filters, minPrice: undefined, maxPrice: undefined })} className="hover:text-red-600">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}

                  {filters.bedrooms !== 'any' && <span>{filters.bedrooms}+ ห้องนอน</span>}
                  {filters.bathrooms !== 'any' && <span>{filters.bathrooms}+ ห้องน้ำ</span>}
                  {filters.hasVideo && <span>มีวิดีโอ</span>}
                  {filters.features?.map(feature => <span key={feature} className="rounded-lg bg-gray-100 px-2 py-1">{feature}</span>)}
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
              ) : error || validation ? null : sortedProperties.length === 0 ? (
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
                  {sortedProperties.map((prop) => {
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

            {/* PANE 3: RIGHT INTERACTIVE GOOGLE MAP (Visible in Split Mode) */}
            {viewMode === 'split' && (
              <aside className="hidden lg:block lg:col-span-4 xl:col-span-4">
                <div className="sticky top-20 h-[calc(100vh-120px)] min-h-[580px]">
                  <GooglePropertyMap
                    properties={sortedProperties}
                    selectedProperty={selectedProperty}
                    onSelectProperty={(prop) => setSelectedProperty(prop)}
                    selectedLocation={selectedLocation}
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
                  onClick={() => setMobileFilterOpen(false)}
                  className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              {validation && <p role="alert" className="py-3 text-sm text-red-700">{validation}</p>}
              <PropertyFilterPanel
                filters={filters}
                onChange={setFilters}
                onReset={handleResetFilters}
                resultCount={sortedProperties.length}
              />
            </div>

            <div className="pt-4 border-t border-gray-100 mt-6 sticky bottom-0 bg-white">
              <button
                onClick={() => setMobileFilterOpen(false)}
                className="w-full py-3 bg-navy-950 text-gold-400 rounded-xl font-bold text-sm shadow-md"
              >
                {validation || error ? 'กลับไปแก้ไขการค้นหา' : loading ? 'กำลังค้นหา…' : 'ดูผลการค้นหา (' + sortedProperties.length + ' รายการ)'}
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
    <Suspense fallback={<div className="p-12 text-center text-navy-900 font-bold">กำลังโหลดข้อมูลการค้นหา...</div>}>
      <PropertiesContent />
    </Suspense>
  );
}

