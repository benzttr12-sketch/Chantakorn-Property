'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Check,
  Copy,
  ExternalLink,
  Facebook,
  MessageCircle,
  Search,
  Sparkles,
  Video,
} from 'lucide-react';
import StaffPropertyImage from '@/components/admin/StaffPropertyImage';
import FacebookGroupPostPanel from '@/components/admin/FacebookGroupPostPanel';
import FacebookAiDraftButton from '@/components/admin/FacebookAiDraftButton';
import { fetchAdminCatalog } from '@/lib/store/properties-store';
import { generateLocalSocialPost, MarketingChannel, MarketingTone } from '@/lib/automation-engine';
import type { Property } from '@/lib/types';
import { DEFAULT_OFFICIAL_FACEBOOK, formatPrice, formatPropertyCode, getPropertyTypeName } from '@/lib/utils';

const CHANNELS: Array<{ id: MarketingChannel; label: string; icon: typeof Facebook }> = [
  { id: 'facebook', label: 'Facebook', icon: Facebook },
  { id: 'line', label: 'LINE', icon: MessageCircle },
  { id: 'tiktok', label: 'TikTok / Reels', icon: Video },
];

const TONES: Array<{ id: MarketingTone; label: string }> = [
  { id: 'hot_deal', label: 'เน้นข้อมูล' },
  { id: 'luxury', label: 'เรียบหรู' },
  { id: 'friendly', label: 'เป็นกันเอง' },
  { id: 'investor', label: 'นักลงทุน' },
];

function PostHelperContent() {
  const searchParams = useSearchParams();
  const initialPropId = searchParams?.get('propertyId') || '';

  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedPropertyId, setSelectedPropertyId] = useState(initialPropId);
  const [channel, setChannel] = useState<MarketingChannel>('facebook');
  const [tone, setTone] = useState<MarketingTone>('hot_deal');
  const [edited, setEdited] = useState<{ key: string; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetchAdminCatalog()
      .then((rows) => {
        if (!active) return;
        setProperties(rows);
        if (!initialPropId && rows[0]) setSelectedPropertyId(rows[0].id);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'โหลดรายการทรัพย์ไม่สำเร็จ');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [initialPropId]);

  const filteredProperties = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return properties;
    return properties.filter((p) =>
      p.title.toLowerCase().includes(q)
      || (p.district || '').toLowerCase().includes(q)
      || formatPropertyCode(p.id).toLowerCase().includes(q),
    );
  }, [properties, search]);

  const selectedProperty = useMemo(
    () => properties.find((p) => p.id === selectedPropertyId) || filteredProperties[0] || null,
    [properties, filteredProperties, selectedPropertyId],
  );

  const generated = useMemo(
    () => (selectedProperty ? generateLocalSocialPost(selectedProperty, channel, tone) : null),
    [selectedProperty, channel, tone],
  );

  const draftKey = `${selectedProperty?.id || ''}:${channel}:${tone}`;
  const postText = edited?.key === draftKey ? edited.text : generated?.fullPost || '';

  const handleCopy = async () => {
    if (!postText.trim()) return;
    try {
      await navigator.clipboard.writeText(postText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* fallback: user can select text inside textarea */
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-gold-700">ช่วยเขียนโพสต์</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-navy-950 sm:text-3xl">
            ร่างข้อความโพสต์ Facebook / LINE
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            เลือกทรัพย์ เลือกช่องทาง แล้วคัดลอกไปโพสต์หรือส่งให้ลูกค้าได้ทันที
          </p>
        </div>
        <Link
          href="/admin/facebook-queue"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 text-xs font-bold text-[#1877F2] hover:bg-blue-100"
        >
          <Facebook className="h-4 w-4" />
          เปิดคิวโพสต์ Facebook รายวัน
        </Link>
      </header>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          กำลังโหลดรายการทรัพย์…
        </div>
      ) : properties.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          ยังไม่มีรายการทรัพย์ในระบบ
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Step 1: Select Property */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:col-span-5">
            <h2 className="text-sm font-bold text-navy-950">1. เลือกทรัพย์ ({filteredProperties.length})</h2>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาชื่อทรัพย์ อำเภอ หรือรหัส CK…"
                className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-navy-950 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-gold-400"
              />
            </div>
            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {filteredProperties.map((prop) => {
                const active = selectedProperty?.id === prop.id;
                return (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => setSelectedPropertyId(prop.id)}
                    className={`flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition ${
                      active
                        ? 'border-navy-950 bg-navy-950 text-white shadow-xs'
                        : 'border-slate-200 bg-white text-navy-950 hover:border-gold-300 hover:bg-gold-50/40'
                    }`}
                  >
                    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                      {prop.cover_image ? (
                        <StaffPropertyImage src={prop.cover_image} propertyId={prop.id} alt={prop.title} className="object-cover" />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-[10px] font-medium ${active ? 'text-gold-300' : 'text-slate-400'}`}>
                        {formatPropertyCode(prop.id)} · {getPropertyTypeName(prop.property_type)}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-xs font-bold">{prop.title}</p>
                      <p className={`mt-0.5 text-xs font-semibold ${active ? 'text-gold-200' : 'text-slate-600'}`}>
                        {formatPrice(prop.price, prop.status)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Step 2 & 3: Channel, Tone & Editable Draft */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:col-span-7">
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-navy-950">2. เลือกช่องทางและโทนภาษา</h2>
              <div className="flex flex-wrap gap-2">
                {CHANNELS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={channel === id}
                    onClick={() => setChannel(id)}
                    className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 text-xs font-bold transition ${
                      channel === id
                        ? 'border-navy-950 bg-navy-950 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-slate-400">โทน:</span>
                {TONES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={tone === item.id}
                    onClick={() => setTone(item.id)}
                    className={`min-h-8 rounded-lg px-3 text-xs font-semibold transition ${
                      tone === item.id
                        ? 'bg-gold-500 text-navy-950'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="generated-post-text" className="flex items-center gap-1.5 text-sm font-bold text-navy-950">
                  <Sparkles className="h-4 w-4 text-gold-600" />
                  3. ข้อความพร้อมโพสต์ (แก้ไขได้)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedProperty && channel === 'facebook' && (
                    <FacebookAiDraftButton
                      property={selectedProperty}
                      tone={tone}
                      onApply={(text) => setEdited({ key: draftKey, text })}
                    />
                  )}
                  {edited?.key === draftKey && (
                    <button
                      type="button"
                      onClick={() => setEdited(null)}
                      className="text-xs font-semibold text-slate-500 hover:text-navy-950"
                    >
                      คืนค่าข้อความเดิม
                    </button>
                  )}
                </div>
              </div>
              <textarea
                id="generated-post-text"
                rows={13}
                value={postText}
                onChange={(e) => setEdited({ key: draftKey, text: e.target.value })}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-navy-950 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-gold-400"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                disabled={!postText.trim()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-navy-950 px-5 text-xs font-bold text-white hover:bg-navy-900 disabled:opacity-50"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4 text-gold-300" />}
                {copied ? 'คัดลอกเรียบร้อยแล้ว' : 'คัดลอกข้อความ'}
              </button>
              <a
                href={DEFAULT_OFFICIAL_FACEBOOK}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 text-xs font-bold text-blue-800 hover:bg-blue-100"
              >
                <Facebook className="h-4 w-4" />
                เปิดเพจ Facebook
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href={`https://line.me/R/msg/text/?${encodeURIComponent(postText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
              >
                <MessageCircle className="h-4 w-4" />
                แชร์เข้า LINE
              </a>
            </div>

            {selectedProperty && channel === 'facebook' && (
              <FacebookGroupPostPanel property={selectedProperty} content={postText} />
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export default function AdminAutomationPage() {
  return (
    <Suspense fallback={<p role="status" className="p-8 text-center text-sm text-slate-500">กำลังโหลดเครื่องมือช่วยเขียนโพสต์…</p>}>
      <PostHelperContent />
    </Suspense>
  );
}
