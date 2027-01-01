'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, ExternalLink, Facebook, Loader2, X } from 'lucide-react';
import { Property } from '@/lib/types';
import { generateLocalSocialPost, MarketingTone } from '@/lib/automation-engine';
import { DEFAULT_OFFICIAL_FACEBOOK, formatPrice, formatPropertyCode, getPropertyTypeName } from '@/lib/utils';
import FacebookGroupShare from '@/components/properties/FacebookGroupShare';
import StaffPropertyImage from '@/components/admin/StaffPropertyImage';
import FacebookGroupPostPanel from '@/components/admin/FacebookGroupPostPanel';
import FacebookAiDraftButton from '@/components/admin/FacebookAiDraftButton';
import { fetchPropertyPhoto, propertyPhotoFilename, savePhotoDownload } from '@/lib/property-photo-download';

type PhotoDownload = { status: 'loading'; completed: number; total: number }
  | { status: 'success' | 'error'; message: string };

const TONES: { value: MarketingTone; label: string }[] = [
  { value: 'hot_deal', label: 'เน้นข้อมูล' },
  { value: 'luxury', label: 'เรียบหรู' },
  { value: 'friendly', label: 'เป็นกันเอง' },
  { value: 'investor', label: 'นักลงทุน' },
];

/**
 * Prepare a Facebook page or group post: generates a ready-to-paste post from
 * the property data (same offline engine as the marketing toolbox), lets the
 * staff copy it, open the official page or saved Facebook groups, and record
 * which group received the listing. Publishing stays manual so the staff stays
 * in control and complies with Facebook's platform policies.
 */
export default function FacebookPostModal({ isOpen, property, onClose }: {
  isOpen: boolean;
  property: Property | null;
  onClose: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [tone, setTone] = useState<MarketingTone>('hot_deal');
  const [edited, setEdited] = useState<{ source: string; text: string } | null>(null);
  const [copyResult, setCopyResult] = useState<{ key: string; ok: boolean } | null>(null);
  const [photoDownload, setPhotoDownload] = useState<PhotoDownload | null>(null);
  const activeRef = useRef(false);
  const copyAttempt = useRef(0);
  const downloadRequest = useRef<AbortController | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const photos = useMemo(
    () => [...new Set([property?.cover_image, ...(property?.images || [])]
      .filter((photo): photo is string => typeof photo === 'string' && photo.trim().length > 0))],
    [property?.cover_image, property?.images],
  );
  const photoKey = useMemo(() => JSON.stringify([property?.id, photos]), [property?.id, photos]);
  const downloading = photoDownload?.status === 'loading';

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    activeRef.current = true;
    copyAttempt.current += 1;
    return () => { activeRef.current = false; copyAttempt.current += 1; };
  }, [isOpen, property?.id]);

  useEffect(() => {
    setPhotoDownload(null);
    return () => {
      downloadRequest.current?.abort();
      downloadRequest.current = null;
    };
  }, [isOpen, photoKey]);

  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const post = useMemo(
    () => (isOpen && property ? generateLocalSocialPost(property, 'facebook', tone) : null),
    [isOpen, property, tone],
  );
  const source = `${property?.id || ''}:${tone}:${post?.fullPost || ''}`;
  const content = edited?.source === source ? edited.text : post?.fullPost || '';
  const copyKey = `${source}\u0000${content}`;
  const copied = copyResult?.key === copyKey && copyResult.ok;
  const copyFailed = copyResult?.key === copyKey && !copyResult.ok;

  if (!isOpen || !mounted || !property) return null;

  const handleCopy = async () => {
    const attempt = ++copyAttempt.current;
    try {
      await navigator.clipboard.writeText(content);
      if (activeRef.current && attempt === copyAttempt.current) setCopyResult({ key: copyKey, ok: true });
    } catch {
      if (!activeRef.current || attempt !== copyAttempt.current) return;
      setCopyResult({ key: copyKey, ok: false });
      textRef.current?.focus();
      textRef.current?.select();
    }
  };

  const handleDownload = async (indices: number[], archive = false) => {
    if (downloadRequest.current || indices.length === 0) return;
    const controller = new AbortController();
    downloadRequest.current = controller;
    setPhotoDownload({ status: 'loading', completed: 0, total: indices.length });
    let currentIndex = indices[0];
    try {
      const files: Record<string, Uint8Array> = {};
      for (const [completed, index] of indices.entries()) {
        currentIndex = index;
        const blob = await fetchPropertyPhoto(photos[index], property.id, controller.signal);
        controller.signal.throwIfAborted();
        const filename = propertyPhotoFilename(property.id, index, blob.type);
        if (archive) files[filename] = new Uint8Array(await blob.arrayBuffer());
        else savePhotoDownload(blob, filename);
        controller.signal.throwIfAborted();
        setPhotoDownload({ status: 'loading', completed: completed + 1, total: indices.length });
      }
      if (archive) {
        const { zipSync } = await import('fflate');
        controller.signal.throwIfAborted();
        // Photos are already compressed; store them without recompressing their bytes.
        const zip = new Uint8Array(zipSync(files, { level: 0 }));
        savePhotoDownload(new Blob([zip], { type: 'application/zip' }), `${formatPropertyCode(property.id)}-facebook-photos.zip`);
      }
      setPhotoDownload({ status: 'success', message: archive
        ? `เตรียมไฟล์ ZIP ครบ ${indices.length} รูปแล้ว กรุณาแตกไฟล์ก่อนแนบใน Facebook`
        : `เริ่มดาวน์โหลดรูปที่ ${indices[0] + 1} แล้ว` });
    } catch {
      if (controller.signal.aborted) return;
      setPhotoDownload({ status: 'error', message: `ดาวน์โหลดรูปที่ ${currentIndex + 1} ไม่สำเร็จ กรุณาลองอีกครั้ง หากเป็นรูปจากเว็บไซต์ภายนอก เว็บไซต์นั้นอาจไม่อนุญาตให้ดาวน์โหลด` });
    } finally {
      if (downloadRequest.current === controller) downloadRequest.current = null;
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/60 p-4 flex items-center justify-center" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="facebook-post-title"
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white shadow-2xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="bg-[#1877F2] text-white p-5 flex justify-between items-start">
          <div>
            <h2 id="facebook-post-title" className="font-extrabold text-lg flex items-center gap-2">
              <Facebook className="w-5 h-5" />
              เตรียมโพสต์ทรัพย์ลง Facebook
            </h2>
            <p className="text-sm mt-1 opacity-90">ตรวจรูปและรายละเอียดก่อนแชร์ไปยังเพจหรือกลุ่ม</p>
          </div>
          <button type="button" aria-label="ปิดหน้าต่างโพสต์ Facebook" onClick={onClose} className="p-2 rounded-full hover:bg-white/20"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-bold text-navy-950 truncate">{property.title}</p>
            <p className="text-sm font-bold text-navy-950 mt-1">{formatPropertyCode(property.id)} · {getPropertyTypeName(property.property_type)} · {formatPrice(property.price, property.status)}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {property.status === 'rent' ? 'ให้เช่า' : 'ขาย'} · {property.district}, {property.province}
              {property.published ? '' : ' · ยังไม่เผยแพร่ (ลิงก์ในโพสต์ยังไม่เห็นสาธารณะ)'}
            </p>
          </div>

          {property.published && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-100 bg-blue-50/60 p-3">
              <p className="text-xs text-slate-700">ใช้ข้อความที่แก้ไขไว้ด้านล่าง และเลือกกลุ่มก่อนโพสต์</p>
              <FacebookGroupShare key={property.id} property={property} draft={content} />
            </div>
          )}

          {photos.length > 0 ? <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-navy-950">รูปทรัพย์สำหรับโพสต์ · {photos.length} รูป</p>
              <button
                type="button"
                disabled={downloading}
                onClick={() => handleDownload(photos.map((_, index) => index), true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-navy-950 px-3 py-2 text-xs font-bold text-white hover:bg-navy-800 disabled:cursor-wait disabled:opacity-60"
              >
                {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                ดาวน์โหลดรูปทั้งหมด (ZIP)
              </button>
            </div>
            <ul aria-label="รูปทรัพย์สำหรับโพสต์" className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
              {photos.map((photo, index) => <li key={photo}>
                <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  <StaffPropertyImage src={photo} propertyId={property.id} alt={`${property.title} — ${index === 0 ? 'รูปปก' : `รูปที่ ${index + 1}`}`} className="object-contain" />
                </div>
                <p className="mt-1 text-center text-[11px] text-slate-500">{index === 0 ? 'รูปปกสำหรับลิงก์' : `รูปที่ ${index + 1}`}</p>
                <button
                  type="button"
                  aria-label={`ดาวน์โหลดรูปที่ ${index + 1}`}
                  disabled={downloading}
                  onClick={() => handleDownload([index])}
                  className="mt-1 flex w-full items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-2 text-xs font-bold text-navy-950 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" /> ดาวน์โหลดรูป
                </button>
              </li>)}
            </ul>
            {photoDownload?.status === 'loading' && <p role="status" className="text-xs text-slate-600">กำลังเตรียมรูป {photoDownload.completed}/{photoDownload.total}…</p>}
            {photoDownload?.status === 'success' && <p role="status" className="text-xs text-emerald-700">{photoDownload.message}</p>}
            {photoDownload?.status === 'error' && <p role="alert" className="text-xs text-red-700">{photoDownload.message}</p>}
            <p className="text-[11px] text-slate-500">ดาวน์โหลดรูปลงเครื่อง แล้วแนบรูปใน Facebook พร้อมข้อความโพสต์ หากดาวน์โหลดทั้งหมด ให้แตกไฟล์ ZIP ก่อนเลือกรูป</p>
          </div> : <p role="status" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">ทรัพย์นี้ยังไม่มีรูป กรุณาเพิ่มรูปในหน้าจัดการทรัพย์ก่อนโพสต์</p>}

          <div className="space-y-2">
            <span className="text-xs font-bold text-navy-950">เลือกโทนโพสต์:</span>
            <div className="flex flex-wrap gap-2">
              {TONES.map(t => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setTone(t.value)}
                  aria-pressed={tone === t.value}
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    tone === t.value
                      ? 'bg-navy-950 text-gold-400 shadow-md'
                      : 'bg-white border border-slate-200 text-slate-600 hover:border-gold-400'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="facebook-post-content" className="block text-xs font-bold text-navy-950">ข้อความโพสต์ · แก้ไขได้ก่อนคัดลอก</label>
            <FacebookAiDraftButton
              property={property}
              tone={tone}
              onApply={text => setEdited({ source, text })}
            />
          </div>
          <p className="text-[11px] text-slate-500">ข้อความกระชับ ไม่มีอิโมจิ แยกราคา ทำเล และจุดเด่นให้อ่านง่าย</p>
          <textarea
            id="facebook-post-content"
            ref={textRef}
            value={content}
            onChange={event => setEdited({ source, text: event.target.value })}
            rows={14}
            className="w-full p-4 rounded-2xl border border-slate-200 text-xs leading-relaxed text-slate-700 bg-slate-50 font-medium"
          />

          <details className="rounded-2xl border border-slate-200 p-3">
            <summary className="cursor-pointer text-xs font-bold text-navy-950">ตัวอย่างข้อความแบบเน้นหัวข้อ</summary>
            <div aria-label="ตัวอย่างข้อความโพสต์" className="mt-3 space-y-1 break-words text-xs leading-relaxed text-slate-700">
              {content.split('\n').map((line, index) => {
                const labelEnd = line.indexOf(':');
                return <p key={index} className={line ? '' : 'h-2'}>
                  {index === 0 || line.startsWith('ราคา:') ? <strong className="font-bold text-navy-950">{line}</strong>
                    : labelEnd > 0 && labelEnd <= 24 ? <><strong className="font-bold text-navy-950">{line.slice(0, labelEnd + 1)}</strong>{line.slice(labelEnd + 1)}</>
                    : line}
                </p>;
              })}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">ข้อความที่คัดลอกใช้หัวข้อแยกบรรทัด ตัวหนาใช้แสดงในตัวอย่างนี้</p>
          </details>

          {post && post.hashtags.length > 0 && (
            <p className="text-[11px] text-gray-400">ตรวจราคา พื้นที่ และช่องทางติดต่อก่อนโพสต์</p>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex-1 py-3 rounded-xl border border-slate-300 text-sm font-bold text-navy-950 hover:bg-slate-50 flex items-center justify-center gap-2"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              {copied ? 'คัดลอกแล้ว วางบน Facebook ได้เลย' : 'คัดลอกข้อความโพสต์'}
            </button>
            <a
              href={DEFAULT_OFFICIAL_FACEBOOK}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-[2] py-3 rounded-xl bg-[#1877F2] hover:bg-[#166fe5] text-white font-bold text-sm flex items-center justify-center gap-2"
            >
              <ExternalLink className="w-4 h-4" />
              เปิด Facebook เพจเพื่อโพสต์
            </a>
          </div>
          {copyFailed && <p role="alert" className="text-xs text-red-700">คัดลอกอัตโนมัติไม่ได้ เลือกข้อความไว้ให้แล้ว กรุณากด Ctrl+C หรือคัดลอกจากเมนูของอุปกรณ์</p>}
          <p className="text-[11px] text-gray-500">ดาวน์โหลดรูป เปิด Facebook วางข้อความ แนบรูปที่บันทึกไว้ ตรวจรายละเอียด แล้วกดเผยแพร่บนเพจ</p>

          <FacebookGroupPostPanel property={property} content={content} />
        </div>
      </section>
    </div>,
    document.body,
  );
}
