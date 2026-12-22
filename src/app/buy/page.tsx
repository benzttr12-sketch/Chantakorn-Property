'use client';

import React from 'react';
import Link from 'next/link';
import { Home, Filter, Sparkles, Building2 } from 'lucide-react';
import PropertyCard from '@/components/properties/PropertyCard';
import type { PropertyType } from '@/lib/types';
import { useListingSearch } from '@/components/properties/useListingSearch';
import { DISTRICTS_LIST } from '@/data/locations';

export default function BuyPage() {
  const {
    properties, loading, error, validation, retry, reset, href,
    typeFilter, setTypeFilter, districtFilter, setDistrictFilter,
    budget, setBudget,
  } = useListingSearch('sale');

  return (
    <div className="bg-surface-bg min-h-screen pb-20">
      {/* Header Banner */}
      <div className="bg-navy-950 text-white py-12 border-b border-navy-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <div className="inline-flex items-center space-x-1.5 text-xs font-bold text-gold-400 uppercase tracking-wider bg-navy-900 px-3.5 py-1 rounded-full border border-gold-500/30 mb-3">
              <Home className="w-3.5 h-3.5 text-gold-400" />
              <span>ทรัพย์สำหรับขาย</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-white">
              ซื้อบ้าน ที่ดิน และคอนโด หาดใหญ่–สงขลา
            </h1>
            <p className="text-gray-300 text-sm sm:text-base mt-2">
              รวมรายการทรัพย์เพื่อการอยู่อาศัยและการลงทุน คัดกรองคุณภาพ มีโฉนดพร้อมโอนกรรมสิทธิ์
            </p>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-6">
        <div className="bg-white p-4 rounded-2xl border border-surface-border shadow-card flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[160px]">
            <label htmlFor="buy-type" className="block text-[11px] font-bold text-gray-600 mb-1">ประเภททรัพย์</label>
            <select
              id="buy-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as PropertyType | 'all')}
              className="w-full bg-gray-50 border border-gray-200 rounded-lg py-2 px-3 text-xs text-navy-950 font-medium cursor-pointer"
            >
              <option value="all">ทุกประเภททรัพย์</option>
              <option value="house">บ้านเดี่ยว / ทาวน์โฮม</option>
              <option value="land">ที่ดินเปล่า</option>
              <option value="condo">คอนโดมิเนียม</option>
              <option value="commercial">อาคารพาณิชย์</option>
              <option value="investment">อสังหาฯ ลงทุน</option>
            </select>
          </div>

          <div className="flex-1 min-w-[160px]">
            <label htmlFor="buy-district" className="block text-[11px] font-bold text-gray-600 mb-1">ทำเลในสงขลา</label>
            <select
              id="buy-district"
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 rounded-lg py-2 px-3 text-xs text-navy-950 font-medium cursor-pointer"
            >
              <option value="all">ทุกทำเล</option>
              {DISTRICTS_LIST.map((dist) => (
                <option key={dist} value={dist}>{dist}</option>
              ))}
            </select>
          </div>

          <div className="flex-1 min-w-[160px]">
            <label htmlFor="buy-budget" className="block text-[11px] font-bold text-gray-600 mb-1">งบประมาณสูงสุด (บาท)</label>
            <input
              id="buy-budget"
              type="number"
              placeholder="เช่น 5,000,000"
              min="0"
              step="0.01"
              aria-invalid={!!validation}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 rounded-lg py-2 px-3 text-xs text-navy-950"
            />
          </div>

          <div className="self-end">
            <button
              onClick={reset}
              className="py-2 px-4 text-xs font-semibold text-gray-600 hover:text-navy-950 hover:bg-gray-100 rounded-lg transition-colors"
            >
              ล้างค่า
            </button>
          </div>
        </div>
      </div>

      {/* Listings Grid */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div role="status" className="text-sm font-semibold text-navy-950">
            {loading ? 'กำลังโหลดรายการทรัพย์…' : validation || error || (
              <>พบทรัพย์สำหรับขาย <span className="text-gold-600 font-bold text-base">{properties.length}</span> รายการ</>
            )}
          </div>
          {error && (
            <button type="button" onClick={retry} className="rounded-xl bg-navy-950 px-4 py-2 text-sm text-white">ลองโหลดอีกครั้ง</button>
          )}
          {!validation && (
            <Link href={href} className="text-xs font-semibold text-navy-900 hover:text-gold-600 underline">
              ดูมุมมองแผนที่
            </Link>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="bg-white rounded-2xl h-80 animate-pulse" />
            ))}
          </div>
        ) : error || validation ? null : properties.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center border border-surface-border">
            <Building2 className="w-12 h-12 text-gray-300 mx-auto mb-3" />
            <h3 className="font-bold text-navy-950 text-lg">ไม่พบทรัพย์สำหรับขายตามเงื่อนไขที่เลือก</h3>
            <p className="text-xs text-gray-500 mt-1">กรุณาลองปรับเปลี่ยนช่วงราคาหรือทำเลที่ต้องการค้นหา</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {properties.map((prop) => (
              <PropertyCard
                key={prop.id}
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
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
