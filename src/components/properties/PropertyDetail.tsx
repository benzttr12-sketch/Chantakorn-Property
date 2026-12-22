'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  MapPin,
  Bed,
  Bath,
  Car,
  Maximize,
  Check,
  Building2,
  Phone,
  MessageCircle,
  Calendar,
  ChevronRight,
  ShieldCheck,
  Compass,
  Copy
} from 'lucide-react';
import PropertyGallery from '@/components/properties/PropertyGallery';
import PropertySpecs from '@/components/properties/PropertySpecs';
import PropertyVideoTour from '@/components/properties/PropertyVideoTour';
import AgentCard from '@/components/properties/AgentCard';
import PropertyInquiryForm from '@/components/properties/PropertyInquiryForm';
import PropertyCard from '@/components/properties/PropertyCard';
import GooglePropertyMap from '@/components/properties/GooglePropertyMap';
import LandsMapsParcelViewer from '@/components/landsmaps/LandsMapsParcelViewer';
import SendToLineButton from '@/components/properties/SendToLineButton';
import { fetchPropertyBySlug, fetchPropertyPage } from '@/lib/store/properties-store';
import { formatPrice, getPropertyStatusBadge, formatThaiNumber, formatPropertyCode, formatLineUrl } from '@/lib/utils';

import { Property } from '@/lib/types';
import { calculateNearbyLandmarks } from '@/lib/nearby-landmarks';
import { getPropertyCoordinates } from '@/lib/property-coordinates';
import { getStoredUser } from '@/lib/auth-helpers';

export default function PropertyDetail({ slug, initialProperty = null }: { slug: string; initialProperty?: Property | null }) {
  const [property, setProperty] = useState<Property | null>(initialProperty);
  const [relatedProperties, setRelatedProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(!initialProperty);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [bookingRequest, setBookingRequest] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [userProfile, setUserProfile] = useState<any>(null);

  useEffect(() => {
    setUserProfile(getStoredUser());
  }, []);

  const handleCopyCode = () => {
    if (!property) return;
    const code = formatPropertyCode(property.id);
    navigator.clipboard?.writeText(code).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }).catch(() => {});
  };

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setRelatedProperties([]);

    async function load() {
      let current: Property | null;
      try {
        current = slug ? await fetchPropertyBySlug(slug) : null;
      } catch {
        if (!active) return;
        setError('โหลดรายละเอียดทรัพย์ไม่สำเร็จ กรุณาลองอีกครั้ง');
        setLoading(false);
        return;
      }
      if (!active) return;
      setProperty(current);
      setLoading(false);
      if (!current) return;

      // Recommendations are optional. Their failure must never remove the listing or contact form.
      const { id, district, status, property_type } = current;
      try {
        const page = await fetchPropertyPage(
          { status, ...(district ? { district } : { type: property_type }) }, null, controller.signal,
        );
        if (active) setRelatedProperties(page.data.filter(p => p.id !== id).slice(0, 4));
      } catch {
        // Keep the primary listing usable even when the catalog is temporarily unavailable.
      }
    }
    void load();
    return () => { active = false; controller.abort(); };
  }, [slug, attempt]);

  if (loading && !property) return <div className="p-16 text-center" role="status">กำลังโหลดรายละเอียดทรัพย์...</div>;
  if (!property) return (
    <div className="mx-auto max-w-xl space-y-5 px-5 py-16 text-center">
      <h1 className="text-xl font-bold" role="alert">{error || 'ไม่พบอสังหาริมทรัพย์นี้'}</h1>
      {error && (
        <button type="button" onClick={() => setAttempt(n => n + 1)}
          className="rounded-xl bg-navy-950 px-5 py-3 font-semibold text-white">ลองโหลดอีกครั้ง</button>
      )}
      <div className="flex flex-wrap justify-center gap-4">
        <Link className="text-gold-700 underline" href="/properties">กลับไปค้นหาอสังหาริมทรัพย์</Link>
        <Link className="text-navy-950 underline" href="/contact">ติดต่อทีมงาน</Link>
      </div>
    </div>
  );

  const photos = Array.from(new Set([property.cover_image, ...property.images].filter(Boolean)));
  const statusBadge = getPropertyStatusBadge(property.status);
  const coordinates = getPropertyCoordinates(property);

  // JSON-LD Structured Data for RealEstateListing
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: property.title,
    description: property.description,
    image: photos,
    offers: {
      '@type': 'Offer',
      price: property.price,
      priceCurrency: 'THB',
      availability: 'https://schema.org/InStock',
    },
    address: {
      '@type': 'PostalAddress',
      addressLocality: property.district,
      addressRegion: property.province,
      addressCountry: 'TH',
    },
    ...(coordinates ? {
      geo: {
        '@type': 'GeoCoordinates',
        latitude: coordinates.lat,
        longitude: coordinates.lng,
      },
    } : {}),
  };

  const dynamicLandmarks = coordinates ? calculateNearbyLandmarks(coordinates.lat, coordinates.lng, { limit: 8 }) : [];
  const nearbyAmenities = dynamicLandmarks.map(item => ({
    title: item.title,
    distance: item.combinedText,
    categoryLabel: item.categoryLabel,
  }));

  return (
    <div className="bg-surface-bg min-h-screen pb-24 md:pb-16">
      {/* Schema.org Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />

      {/* Breadcrumb Navigation Bar */}
      <div className="bg-white border-b border-surface-border py-3">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center space-x-2 text-xs text-brand-muted">
          <Link href="/" className="hover:text-navy-950">หน้าแรก</Link>
          <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
          <Link href="/properties" className="hover:text-navy-950">อสังหาริมทรัพย์</Link>
          <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
          <span className="text-gray-400 truncate max-w-xs sm:max-w-md">{property.title}</span>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left / Main Column (8 Cols) */}
          <div className="lg:col-span-8 space-y-8">
            {/* 1. Header Section */}
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span className={`px-3 py-1 rounded-full text-xs font-bold shadow-xs ${statusBadge.bgClass} ${statusBadge.textClass}`}>
                  {statusBadge.text}
                </span>
                {property.featured && (
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-navy-950 text-gold-400 border border-gold-500/30">
                    ทรัพย์เด่นแนะนำ
                  </span>
                )}
                <div className="text-xs text-gray-600 flex items-center ml-auto bg-gray-50 hover:bg-gray-100 transition-colors px-2.5 py-1 rounded-lg border border-gray-200">
                  <Compass className="w-3.5 h-3.5 mr-1.5 text-gold-600 shrink-0" />
                  <span>รหัสทรัพย์:</span>
                  <strong className="ml-1 text-navy-950 font-mono font-bold tracking-wide">
                    {formatPropertyCode(property.id)}
                  </strong>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    title={copiedCode ? 'คัดลอกรหัสเรียบร้อย' : 'คัดลอกรหัสทรัพย์'}
                    className="ml-1.5 p-0.5 text-gray-400 hover:text-navy-950 transition-colors cursor-pointer"
                    aria-label="คัดลอกรหัสทรัพย์"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-navy-950 tracking-tight leading-snug">
                {property.title}
              </h1>

              <div className="flex items-center text-brand-muted text-xs sm:text-sm mt-2">
                <MapPin className="w-4 h-4 text-gold-600 mr-1.5 shrink-0" />
                <span>{property.address || `${property.district}, ${property.province}`}</span>
              </div>

              {/* Price Banner */}
              <div className="mt-4 p-4 sm:p-5 rounded-2xl bg-navy-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs border border-navy-800">
                <div>
                  <span className="text-xs text-gray-400 uppercase tracking-wider block">
                    {property.status === 'rent' ? 'ค่าเช่าต่อเดือน' : 'ราคาเสนอขาย'}
                  </span>
                  <span className="text-2xl sm:text-3xl font-extrabold text-gold-400 font-mono">
                    {formatPrice(property.price, property.status)}
                  </span>
                  <div className="text-[11px] text-gray-300 mt-0.5">
                    <span>{property.status === 'rent' ? 'สอบถามวันเข้าอยู่กับผู้ดูแลทรัพย์' : 'สอบถามวันนัดชมและเงื่อนไขการโอนกับผู้ดูแลทรัพย์'}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <SendToLineButton
                    property={{
                      id: property.id,
                      title: property.title,
                      price: property.price,
                      status: property.status,
                      district: property.district,
                      province: property.province,
                      slug: property.slug
                    }}
                    variant="banner"
                    label="ส่งทรัพย์นี้ให้ทีมงานทาง LINE"
                  />
                </div>
              </div>
            </div>

            {/* 2. Photo Gallery Component */}
            <PropertyGallery
              id={property.id}
              title={property.title}
              images={photos}
              videoUrl={property.video_url}
            />

            {/* 3. Quick Stats Bar */}
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 p-4 bg-white rounded-2xl border border-surface-border shadow-card text-center">
              {property.bedrooms > 0 && (
                <div className="p-2 border-r border-gray-100 last:border-0">
                  <Bed className="w-5 h-5 mx-auto text-gold-600 mb-1" />
                  <span className="text-xs text-gray-500 block">ห้องนอน</span>
                  <span className="text-sm font-bold text-navy-950">{property.bedrooms}</span>
                </div>
              )}
              {property.bathrooms > 0 && (
                <div className="p-2 border-r border-gray-100 last:border-0">
                  <Bath className="w-5 h-5 mx-auto text-gold-600 mb-1" />
                  <span className="text-xs text-gray-500 block">ห้องน้ำ</span>
                  <span className="text-sm font-bold text-navy-950">{property.bathrooms}</span>
                </div>
              )}
              {property.parking > 0 && (
                <div className="p-2 border-r border-gray-100 last:border-0">
                  <Car className="w-5 h-5 mx-auto text-gold-600 mb-1" />
                  <span className="text-xs text-gray-500 block">ที่จอดรถ</span>
                  <span className="text-sm font-bold text-navy-950">{property.parking} คัน</span>
                </div>
              )}
              {property.land_size > 0 && (
                <div className="p-2 border-r border-gray-100 last:border-0">
                  <Maximize className="w-5 h-5 mx-auto text-gold-600 mb-1" />
                  <span className="text-xs text-gray-500 block">ขนาดที่ดิน</span>
                  <span className="text-sm font-bold text-navy-950">{formatThaiNumber(property.land_size)} ตร.ว.</span>
                </div>
              )}
              {property.usable_area > 0 && (
                <div className="p-2">
                  <Maximize className="w-5 h-5 mx-auto text-gold-600 mb-1" />
                  <span className="text-xs text-gray-500 block">พื้นที่ใช้สอย</span>
                  <span className="text-sm font-bold text-navy-950">{formatThaiNumber(property.usable_area)} ตร.ม.</span>
                </div>
              )}
            </div>

            {/* Video Tour Section (if available) */}
            {property.video_url && (
              <PropertyVideoTour
                videoUrl={property.video_url}
                title={property.title}
                coverImage={property.cover_image}
              />
            )}

            {/* 4. Description */}
            <div className="bg-white rounded-2xl p-6 border border-surface-border shadow-card space-y-6">
              <div>
                <h3 className="text-lg font-bold text-navy-950 mb-4 pb-2 border-b border-gray-100">
                  รายละเอียดทรัพย์
                </h3>
                <div className="prose prose-sm max-w-none text-gray-700 leading-relaxed space-y-3 whitespace-pre-line [overflow-wrap:anywhere]">
                  {(property.description || '')
                    .replace(/📌 ข้อมูลรูปแปลงโฉนดที่ดิน \(DOL LandsMaps\):[\s\S]*/gi, '')
                    .replace(/🛡️? ?การันตีความถูกต้องโดย Chantakorn Property:[\s\S]*/gi, '')
                    .trim()}
                </div>
              </div>
            </div>

            {/* Agent Internal Notes (Confidential details visible only to Admins and Agents) */}
            {userProfile && (userProfile.role === 'ADMIN' || userProfile.role === 'AGENT') && (
              <div className="bg-linear-to-br/srgb from-amber-50 to-orange-50/40 border-2 border-amber-300 rounded-2xl p-6 shadow-xs space-y-4 animate-in fade-in">
                <div className="flex items-center justify-between pb-2 border-b border-amber-200">
                  <h3 className="text-sm font-black text-amber-950 flex items-center gap-2">
                    <span className="text-base">🔒</span>
                    <span>บันทึกภายในสำหรับแอดมิน & นายหน้า (Agent Internal Notes)</span>
                  </h3>
                  <span className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded-md font-black uppercase tracking-wider">
                    ความลับเฉพาะเจ้าหน้าที่
                  </span>
                </div>
                
                <div className="space-y-1">
                  <p className="text-xs text-amber-900 font-bold">
                    📝 ประวัติการต่อรองราคา สภาพทรัพย์จริง และรายละเอียดเจ้าของทรัพย์ (ไม่แสดงต่อบุคคลทั่วไป):
                  </p>
                  <div className="bg-white rounded-xl p-4 border border-amber-200 text-xs font-semibold text-navy-950 whitespace-pre-line [overflow-wrap:anywhere] leading-relaxed inset-shadow-sm">
                    {property.internal_notes ? property.internal_notes : '(ไม่มีข้อมูลบันทึกข้อความภายใน)'}
                  </div>
                </div>

                <div className="flex justify-between items-center text-[10px] text-amber-700 font-medium">
                  <span>ผู้รับผิดชอบทรัพย์: <strong className="text-amber-950 font-bold">{property.agent?.name || 'Chantakorn Admin'}</strong></span>
                  <span>* ข้อมูลนี้ถูกปิดกั้นความปลอดภัยและแสดงให้เฉพาะพนักงานเห็นเท่านั้น</span>
                </div>
              </div>
            )}

            {/* 5. Property Information Specifications */}
            <PropertySpecs property={property} />

            {/* 5.1 Official Cadastral Land Parcel Map & DOL LandsMaps Verification */}
            <LandsMapsParcelViewer property={property} />

            {/* 6. Features & Amenities */}
            {property.features && property.features.length > 0 && (
              <div className="bg-white rounded-2xl p-6 border border-surface-border shadow-card">
                <h3 className="text-lg font-bold text-navy-950 mb-4 pb-2 border-b border-gray-100">
                  สิ่งอำนวยความสะดวกและจุดเด่น
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {property.features.map((feat, idx) => (
                    <div key={idx} className="flex items-center space-x-2.5 text-xs sm:text-sm text-gray-800">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>{feat}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 7. Location & Interactive Map */}
            <div className="bg-white rounded-2xl p-6 border border-surface-border shadow-card">
              <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-100">
                <h3 className="text-lg font-bold text-navy-950">
                  ทำเลที่ตั้งและสถานที่สำคัญใกล้เคียง
                </h3>
                <span className="text-xs text-gray-500 flex items-center">
                  <MapPin className="w-3.5 h-3.5 text-gold-600 mr-1" />
                  {property.district}, จ.สงขลา
                </span>
              </div>

              {/* Map View */}
              {coordinates ? (
                <div className="h-80 sm:h-96 w-full rounded-2xl overflow-hidden mb-6 border border-gray-200 shadow-xs relative">
                  <GooglePropertyMap
                    properties={[property]}
                    selectedProperty={property}
                    zoom={15}
                    height="100%"
                    showDistrictPills={false}
                  />
                </div>
              ) : (
                <p role="status" className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">ทรัพย์นี้ยังไม่มีพิกัดที่ใช้งานได้ กรุณาสอบถามตำแหน่งกับทีมงาน</p>
              )}

              {/* Nearby Landmarks Grid */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold text-navy-900 uppercase tracking-wider">
                    สถานที่สำคัญใกล้เคียง
                  </h4>
                  {nearbyAmenities.length > 0 && <span className="text-[11px] text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">ระยะทางและเวลาโดยประมาณ</span>}
                </div>
                {nearbyAmenities.length > 0 ? (
                  <>
                    <p className="mb-3 text-[11px] leading-relaxed text-slate-500">ระยะทางตรงจากพิกัดทรัพย์ เวลาเดินทางเป็นการประมาณ อาจแตกต่างจากเส้นทางและสภาพจราจรจริง</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {nearbyAmenities.map((item, i) => (
                        <div key={i} className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs hover:border-gold-300 transition-colors">
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center space-x-1.5">
                              {item.categoryLabel && (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-sm bg-navy-100 text-navy-800 shrink-0">
                                  {item.categoryLabel}
                                </span>
                              )}
                              <span className="text-navy-950 font-medium truncate">{item.title}</span>
                            </div>
                          </div>
                          <span className="text-gold-700 font-extrabold shrink-0 text-[11px] bg-gold-50 px-2 py-0.5 rounded-md border border-gold-200">
                            {item.distance}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500">{coordinates ? 'ยังไม่มีข้อมูลสถานที่ใกล้เคียงในระยะที่แสดง' : 'ยังคำนวณสถานที่ใกล้เคียงไม่ได้ เนื่องจากไม่มีพิกัดทรัพย์'}</p>
                )}
              </div>
            </div>
          </div>

          {/* Right / Sticky Sidebar Column (4 Cols) */}
          <div className="lg:col-span-4 space-y-6">
            <div className="sticky top-20 space-y-6">
              {/* Certified Agent Profile */}
              <AgentCard key={property.id} agent={property.agent} property={property} />

              {/* Contact / Lead Inquiry Form */}
              <PropertyInquiryForm key={property.id} property={property} bookingRequest={bookingRequest} />
            </div>
          </div>
        </div>

        {/* 8. Related Properties (Bottom) */}
        {relatedProperties.length > 0 && (
          <div className="mt-16 pt-12 border-t border-surface-border">
            <div className="mb-8">
              <span className="text-xs font-bold text-gold-600 uppercase tracking-widest bg-gold-50 px-3.5 py-1 rounded-full border border-gold-200">
                คัดสรรสำหรับคุณ
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-950 mt-2">
                ทรัพย์อื่นที่น่าสนใจ
              </h2>
              <p className="text-xs sm:text-sm text-brand-muted mt-1">
                {property.district ? `ประกาศอื่นในอำเภอ${property.district}` : 'ประกาศอื่นในประเภทเดียวกัน'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {relatedProperties.map((rel) => (
                <PropertyCard
                  key={rel.id}
                  id={rel.id}
                  title={rel.title}
                  type={rel.property_type}
                  status={rel.status}
                  price={rel.price}
                  location={rel.address || `${rel.district}, ${rel.province}`}
                  district={rel.district}
                  province={rel.province}
                  coverImage={rel.cover_image}
                  images={rel.images}
                  bedrooms={rel.bedrooms}
                  bathrooms={rel.bathrooms}
                  landSize={rel.land_size}
                  usableArea={rel.usable_area}
                  featured={rel.featured}
                  video_url={rel.video_url}
                  slug={rel.slug}
                  createdAt={rel.created_at}
                  facingDirection={rel.facing_direction}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Bottom CTA Bar on Mobile */}
      <div className="property-contact-dock md:hidden fixed left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-surface-border p-3 shadow-lg flex items-center space-x-2">
        <a
          href={`tel:${property.agent?.phone?.replace(/[^+0-9]/g, '') || '0816040097'}`}
          className="flex-1 py-2.5 bg-navy-950 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-1"
        >
          <Phone className="w-3.5 h-3.5 text-gold-400" />
          <span>โทรด่วน</span>
        </a>

        <div className="flex-1">
          <SendToLineButton
            property={{
              id: property.id,
              title: property.title,
              price: property.price,
              status: property.status,
              district: property.district,
              province: property.province,
              slug: property.slug
            }}
            variant="card"
            label="ส่งทาง LINE"
          />
        </div>

        <a
          href="#inquiry"
          onClick={() => setBookingRequest(n => n + 1)}
          className="flex-1 py-2.5 bg-linear-to-r/srgb from-gold-400 to-gold-500 text-navy-950 rounded-xl text-xs font-bold flex items-center justify-center space-x-1 shadow-xs"
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>นัดชม</span>
        </a>
      </div>
    </div>
  );
}
