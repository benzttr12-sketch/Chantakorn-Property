'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, ArrowUpDown, ChevronDown, Building, Home, Trees, Store, RotateCcw } from 'lucide-react';
import HeroSection from './HeroSection';
import PropertyCard from '@/components/properties/PropertyCard';
import { Property } from '@/lib/types';
import { fetchProperties } from '@/lib/store/properties-store';

const INITIAL_COUNT = 9;
const MORE_COUNT = 6;
const GROUP_PREVIEW_COUNT = 3;

const CATEGORY_SECTIONS = [
  { id: 'house', label: 'บ้าน / ทาวน์โฮม', icon: Home },
  { id: 'land', label: 'ที่ดิน', icon: Trees },
  { id: 'commercial', label: 'อาคารพาณิชย์', icon: Store },
  { id: 'condo', label: 'คอนโด', icon: Building },
] as const;

const FILTER_TABS = [
  { id: 'all', label: 'ทั้งหมด', icon: null },
  ...CATEGORY_SECTIONS.map(({ id, label, icon }) => ({ id, label, icon })),
];

function sortProperties(list: Property[], sort: string): Property[] {
  if (sort === 'lowest' || sort === 'highest') {
    return [...list].sort((a, b) => {
      // Contact-for-price listings stay last in both directions.
      if (!a.price || !b.price) return Number(!a.price) - Number(!b.price);
      return sort === 'lowest' ? a.price - b.price : b.price - a.price;
    });
  }
  if (sort === 'newest') {
    return [...list].sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  }
  return [...list.filter(property => property.featured), ...list.filter(property => !property.featured)];
}

function FeaturedCard({ property, priority }: { property: Property; priority: boolean }) {
  return (
    <PropertyCard
      id={property.id}
      title={property.title}
      type={property.property_type}
      status={property.status}
      price={property.price}
      location={property.address || `${property.district}, ${property.province}`}
      district={property.district}
      province={property.province}
      coverImage={property.cover_image}
      images={property.images}
      bedrooms={property.bedrooms}
      bathrooms={property.bathrooms}
      landSize={property.land_size}
      usableArea={property.usable_area}
      homePreview
      featured={property.featured}
      imagePriority={priority}
      video_url={property.video_url}
      slug={property.slug}
      createdAt={property.created_at}
    />
  );
}

export default function FeaturedProperties({ initialProperties }: { initialProperties?: Property[] } = {}) {
  const [allProperties, setAllProperties] = useState<Property[]>(initialProperties ?? []);
  const [activeCategory, setActiveCategory] = useState('all');
  const [sort, setSort] = useState('featured');
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_COUNT);
  const categoriesRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(initialProperties === undefined);
  const [error, setError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (initialProperties !== undefined) {
      setAllProperties(initialProperties);
      setLoading(false);
      setError('');
      return;
    }
    let active = true;
    async function loadProperties() {
      setLoading(true);
      setError('');
      try {
        const properties = await fetchProperties();
        if (active) setAllProperties(properties);
      } catch (e) {
        if (active) setError(e instanceof Error && !(e instanceof TypeError)
          ? e.message : 'โหลดรายการทรัพย์ไม่สำเร็จ กรุณาลองอีกครั้ง');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProperties();
    return () => { active = false; };
  }, [initialProperties, loadAttempt]);

  function selectCategory(category: string) {
    if (category === activeCategory) return;
    setActiveCategory(category);
    setVisibleLimit(INITIAL_COUNT);
  }

  function expandCategory(category: string) {
    selectCategory(category);
    // The group link disappears when the grid switches to a single category.
    const tab = categoriesRef.current?.querySelector<HTMLButtonElement>(`[data-category="${category}"]`);
    tab?.focus({ preventScroll: true });
    tab?.scrollIntoView({ block: 'start', inline: 'nearest' });
  }

  useEffect(() => {
    if (activeCategory === 'all' || visibleLimit <= INITIAL_COUNT) return;
    // Keep keyboard navigation on the first newly revealed listing.
    gridRef.current?.children[visibleLimit - MORE_COUNT]?.querySelector('a')?.focus();
  }, [activeCategory, visibleLimit]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const property of allProperties) {
      counts.set(property.property_type, (counts.get(property.property_type) || 0) + 1);
    }
    counts.set('all', allProperties.length);
    return counts;
  }, [allProperties]);

  const orderedProperties = useMemo(() => {
    const filtered = activeCategory === 'all'
      ? allProperties
      : allProperties.filter(property => property.property_type === activeCategory);
    return sortProperties(filtered, sort);
  }, [allProperties, activeCategory, sort]);

  const groupedCategories = useMemo(() => {
    if (activeCategory !== 'all') return [];
    const knownIds = new Set<string>(CATEGORY_SECTIONS.map(section => section.id));
    const groups: Array<{
      id: string;
      label: string;
      items: Property[];
      filterable: boolean;
    }> = [];

    for (const section of CATEGORY_SECTIONS) {
      const items = sortProperties(
        allProperties.filter(property => property.property_type === section.id),
        sort,
      );
      if (items.length > 0) {
        groups.push({ ...section, items, filterable: true });
      }
    }

    const otherItems = sortProperties(
      allProperties.filter(property => !knownIds.has(property.property_type)),
      sort,
    );
    if (otherItems.length > 0) {
      groups.push({
        id: 'other',
        label: 'ทรัพย์ประเภทอื่น',
        items: otherItems,
        filterable: false,
      });
    }
    return groups;
  }, [allProperties, activeCategory, sort]);

  const displayedProperties = orderedProperties.slice(0, visibleLimit);
  const totalMatches = orderedProperties.length;
  const nextCount = Math.min(MORE_COUNT, totalMatches - displayedProperties.length);
  const activeLabel = FILTER_TABS.find(tab => tab.id === activeCategory)?.label || 'ทั้งหมด';

  const catalog = (
    <section data-home-reveal id="home-properties" tabIndex={-1} aria-labelledby="home-properties-title" className="relative pb-10 pt-5 md:pb-14 md:pt-8">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-3 grid grid-cols-[1fr_auto_auto] items-center gap-x-2 gap-y-1 sm:mb-5 sm:gap-x-5 sm:gap-y-2 xl:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
          <h2 id="home-properties-title" className="home-section-title">
            ทรัพย์แนะนำ
          </h2>
          <div ref={categoriesRef} id="home-categories" role="group" aria-label="เลือกประเภททรัพย์" className="no-scrollbar col-span-full row-start-2 -mx-4 flex min-w-0 items-center gap-1.5 overflow-x-auto px-4 py-1.5 sm:mx-0 sm:px-1.5 xl:col-span-1 xl:col-start-2 xl:row-start-1 xl:justify-start">
            {FILTER_TABS.map(tab => {
              const Icon = tab.icon;
              const isActive = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-category={tab.id}
                  aria-pressed={isActive}
                  aria-controls="home-property-results"
                  onClick={() => selectCategory(tab.id)}
                  className={`inline-flex min-h-11 shrink-0 scroll-mt-4 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2 sm:text-[13px] ${isActive ? 'border-[#092d3d] bg-[#092d3d] text-white shadow-sm' : 'border-[#e4ded1] bg-white/75 text-slate-600 hover:border-gold-300 hover:text-navy-950'}`}
                >
                  {Icon && <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />}
                  <span>{tab.label}</span>
                  <span className={`rounded-full px-1.5 text-[11px] leading-5 ${isActive ? 'bg-white/10 text-gold-200' : 'bg-[#f3f1eb] text-[#665d50]'}`}>
                    {loading || error ? '—' : categoryCounts.get(tab.id) || 0}
                  </span>
                </button>
              );
            })}
          </div>
          <p role="status" aria-live="polite" className="sr-only">
            {loading
              ? 'กำลังโหลดรายการทรัพย์…'
              : error
                ? 'ยังโหลดรายการทรัพย์ไม่ได้'
                : activeCategory === 'all'
                  ? `แยกตามประเภท · ${groupedCategories.length} ประเภท · ทั้งหมด ${totalMatches} รายการ`
                  : `${activeLabel} · ${nextCount ? `แสดง ${displayedProperties.length} จาก ${totalMatches}` : totalMatches} รายการ`}
          </p>
          <label className="relative inline-flex min-h-11 items-center text-xs font-medium text-[#294754] sm:text-sm">
            <ArrowUpDown className="pointer-events-none absolute left-3.5 size-4 sm:left-2 text-[#88652c]" aria-hidden="true" />
            <span className="sr-only">เรียงลำดับทรัพย์</span>
            <select
              value={sort}
              onChange={event => setSort(event.target.value)}
              className="min-h-11 w-11 cursor-pointer appearance-none rounded-xl bg-transparent text-transparent hover:bg-white sm:w-auto sm:pl-8 sm:pr-7 sm:text-inherit [&>option]:text-[#294754]"
            >
              <option value="featured">แนะนำก่อน</option>
              <option value="newest">ลงล่าสุด</option>
              <option value="lowest">ราคาต่ำไปสูง</option>
              <option value="highest">ราคาสูงไปต่ำ</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-1 hidden size-4 sm:block" aria-hidden="true" />
          </label>
          <Link href="/properties" aria-label="ดูทรัพย์ทั้งหมด" className="home-section-link">
            ดูทั้งหมด <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        <div id="home-property-results" aria-busy={loading}>
          {loading ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
              {[0, 1, 2].map(index => <div key={index} className="h-[420px] rounded-3xl border border-slate-200 bg-slate-100 motion-safe:animate-pulse" />)}
            </div>
          ) : error ? (
            <div className="rounded-3xl border border-red-100 bg-white p-8 text-center">
              <p role="alert" className="text-sm text-red-700">{error}</p>
              <button type="button" onClick={() => setLoadAttempt(attempt => attempt + 1)} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-navy-950 px-5 py-2.5 text-sm font-semibold text-gold-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2">
                <RotateCcw aria-hidden="true" className="h-4 w-4" />ลองโหลดอีกครั้ง
              </button>
            </div>
          ) : totalMatches === 0 ? (
            <div key={activeCategory} className="home-results-enter rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center">
              <div aria-hidden="true" className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gold-50 text-gold-700"><Home className="h-5 w-5" /></div>
              <h3 className="text-lg font-bold text-navy-950">{activeCategory === 'all' ? 'ยังไม่มีรายการทรัพย์ที่เปิดเผยแพร่' : `ยังไม่มี${activeLabel}ในขณะนี้`}</h3>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-500">{activeCategory === 'all' ? 'คุณสามารถสอบถามทำเลและประเภททรัพย์ที่สนใจกับทีมงานได้' : 'ลองดูประเภทอื่น หรือกลับไปดูรายการทั้งหมดที่มีอยู่'}</p>
              {activeCategory !== 'all' ? (
                <button type="button" onClick={() => selectCategory('all')} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-navy-950 px-5 py-2.5 text-sm font-semibold text-gold-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2">
                  ดูรายการทั้งหมด<ArrowRight aria-hidden="true" className="h-4 w-4" />
                </button>
              ) : (
                <Link href="/contact" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-navy-950 px-5 py-2.5 text-sm font-semibold text-gold-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2">ปรึกษาทีมงาน<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
              )}
            </div>
          ) : activeCategory === 'all' ? (
            <div key="all-grouped" className="home-results-enter space-y-6 sm:space-y-9">
              {groupedCategories.map((group, groupIndex) => {
                const previewItems = group.items.slice(0, GROUP_PREVIEW_COUNT);
                const hasMore = group.items.length > GROUP_PREVIEW_COUNT;
                return (
                  <div key={group.id} id={`home-category-${group.id}`} className="min-w-0">
                    <h3 className="sr-only">{group.label}</h3>
                    <div className={`grid gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 lg:gap-6 ${previewItems.length > 1 ? 'max-sm:no-scrollbar max-sm:-mx-4 max-sm:snap-x max-sm:snap-mandatory max-sm:scroll-px-4 max-sm:auto-cols-[89%] max-sm:grid-flow-col max-sm:overflow-x-auto max-sm:px-4 max-sm:py-1 max-sm:[&>*]:snap-start' : ''}`}>
                      {previewItems.map((property, index) => (
                        <FeaturedCard
                          key={property.id}
                          property={property}
                          priority={groupIndex === 0 && index < 3 && property.featured}
                        />
                      ))}
                    </div>
                    <div className="mt-2 flex items-center gap-4 sm:mt-3">
                      <span aria-hidden="true" className="h-px flex-1 bg-[#e5dfd2]" />
                      {group.filterable && hasMore ? (
                        <button type="button" onClick={() => expandCategory(group.id)} className="home-section-link">
                          ดู{group.label}ทั้งหมด ({group.items.length})
                          <ArrowRight aria-hidden="true" className="size-4" />
                        </button>
                      ) : (
                        <Link href={group.filterable ? `/properties?type=${group.id}` : '/properties'} className="home-section-link">
                          {group.filterable ? `ดู${group.label}ในหน้าค้นหา` : 'ดูทรัพย์ทั้งหมด'}
                          <ArrowUpRight aria-hidden="true" className="size-4" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              <div ref={gridRef} key={activeCategory} className="home-results-enter grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
                {displayedProperties.map((property, index) => (
                  <FeaturedCard key={property.id} property={property} priority={index < 3 && property.featured} />
                ))}
              </div>
              {nextCount > 0 && (
                <div className="mt-7 flex justify-center [overflow-anchor:none]">
                  <button
                    type="button"
                    aria-controls="home-property-results"
                    onClick={() => setVisibleLimit(limit => limit + MORE_COUNT)}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-navy-950 bg-navy-950 px-7 py-3 text-sm font-semibold text-white transition-colors hover:bg-navy-900 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold-600 sm:w-auto"
                  >
                    ดูทรัพย์เพิ่มอีก {nextCount} รายการ
                    <ChevronDown aria-hidden="true" className="size-4 text-gold-300" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );

  return (
    <>
      <HeroSection properties={allProperties} onCategory={selectCategory} />
      {catalog}
    </>
  );
}
