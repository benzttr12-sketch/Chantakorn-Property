'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Copy, Download, ExternalLink, Facebook, FilePenLine, Images, Loader2, X, ZoomIn } from 'lucide-react';
import type { Inquiry } from '@/lib/types';
import { DEFAULT_OFFICIAL_FACEBOOK } from '@/lib/utils';
import { consignmentDraft } from '@/lib/inquiry-listing';
import { downloadInquiryPhotos, resolveInquiryPhoto } from '@/lib/inquiry-media';

const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold disabled:opacity-50';
const secondary = button + ' border-slate-200 bg-white text-navy-950 hover:bg-slate-50';

export default function InquiryPhotos({ inquiry }: { inquiry: Inquiry }) {
  const photos = (inquiry.consignment_details?.photos || []).slice(0, 15);
  const draft = consignmentDraft(inquiry);
  const [open, setOpen] = useState(false);
  const [compose, setCompose] = useState(false);
  const [images, setImages] = useState<(string | null)[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState<'preview' | 'download' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [edited, setEdited] = useState<string>();
  const [copyResult, setCopyResult] = useState<'copied' | 'manual'>();
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const content = edited ?? draft?.post ?? '';
  const all = photos.map((_, i) => i);
  const loadedIndices = images.map((src, i) => (src ? i : -1)).filter(i => i >= 0);

  useEffect(() => () => { request.current?.abort(); }, []);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setLightboxIndex(null);
      } else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && loadedIndices.length > 1) {
        event.preventDefault();
        const pos = loadedIndices.indexOf(lightboxIndex);
        if (pos < 0) return;
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        setLightboxIndex(loadedIndices[(pos + delta + loadedIndices.length) % loadedIndices.length]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [lightboxIndex, loadedIndices]);

  if (!photos.length && !draft) return null;

  function openInNewTab(src: string) {
    if (!src.startsWith('data:')) {
      window.open(src, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(src);
      if (!match) return;
      const binary = atob(match[2]);
      const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
      const blobUrl = URL.createObjectURL(new Blob([bytes], { type: match[1] }));
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch {
      setError('เปิดรูปในแท็บใหม่ไม่สำเร็จ กรุณากดดาวน์โหลดแทน');
    }
  }

  async function load(indices?: number[], zip = false) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(indices ? 'download' : 'preview');
    setError('');
    setNotice('');
    try {
      // Reuse successful reads on retry. One broken attachment must not hide the rest.
      const sources = await Promise.all(photos.map(async (photo, i) => {
        if (images[i]) return images[i];
        if (indices && !indices.includes(i)) return null;
        return resolveInquiryPhoto(inquiry.id, photo).catch(() => null);
      }));
      controller.signal.throwIfAborted();
      setImages(sources);
      if (indices) {
        await downloadInquiryPhotos(sources, indices, zip, controller.signal);
        setNotice(zip ? 'เริ่มดาวน์โหลดไฟล์ ZIP แล้ว กรุณาแตกไฟล์ก่อนแนบรูป' : 'เริ่มดาวน์โหลดรูปแล้ว');
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setOpen(true);
      setError(err instanceof Error ? err.message : 'ดาวน์โหลดไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(null);
      }
    }
  }

  function showPhotos() {
    setOpen(true);
    if (photos.length && (!images.length || images.includes(null))) void load();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopyResult('copied');
    } catch {
      textRef.current?.focus();
      textRef.current?.select();
      setCopyResult('manual');
    }
  }

  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      {draft && <button type="button" aria-expanded={compose}
        onClick={() => { if (!compose) showPhotos(); setCompose(!compose); }}
        className={button + ' border-navy-950 bg-navy-950 text-white hover:bg-navy-900'}>
        <FilePenLine className="h-4 w-4 text-gold-400" />
        {compose ? 'ปิดตัวช่วยโพสต์' : 'เตรียมโพสต์บนเว็บ / Facebook'}
      </button>}
      {photos.length > 0 && <>
        <button type="button" disabled={!!busy} aria-expanded={open} className={secondary}
          onClick={() => open ? setOpen(false) : showPhotos()}>
          <Images className="h-4 w-4" /> {open ? 'ซ่อนรูป' : `ดูรูปที่แนบ (${photos.length})`}
        </button>
        <button type="button" disabled={!!busy} onClick={() => load(all, true)} className={secondary}>
          <Download className="h-4 w-4" /> ดาวน์โหลดรูปทั้งหมด (ZIP)
        </button>
      </>}
    </div>

    {compose && draft && <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <p className="text-sm font-semibold text-navy-950">ลงประกาศบนเว็บไซต์</p>
      <p className="text-xs leading-5 text-slate-600">
        {photos.length ? 'เลือกรูปด้านล่าง ตรวจว่าไม่มีโฉนดหรือข้อมูลส่วนตัว ระบบจะใช้รูปแรกตามลำดับเป็นรูปปก' : 'เพิ่มรูปได้ในหน้าสร้างประกาศ'}
      </p>
      <Link href={`/admin/properties/new?inquiryId=${encodeURIComponent(inquiry.id)}&photos=${selected.join(',')}`}
        prefetch={false} className={button + ' border-gold-400 bg-gold-400 text-navy-950 hover:bg-gold-300'}>
        <FilePenLine className="h-4 w-4" /> สร้างประกาศบนเว็บ{selected.length ? ` (${selected.length} รูป)` : ' (ยังไม่แนบรูป)'}
      </Link>
      <label className="block space-y-2 border-t border-slate-200 pt-3 text-sm font-semibold text-navy-950">
        <span>ข้อความสำหรับ Facebook หรือกลุ่ม · แก้ไขได้</span>
        <textarea rows={8} ref={textRef} value={content}
          onChange={event => { setEdited(event.target.value); setCopyResult(undefined); }}
          className="block w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-normal leading-6" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} disabled={!content.trim()} className={secondary}>
          <Copy className="h-4 w-4" /> {copyResult === 'copied' ? 'คัดลอกแล้ว' : 'คัดลอกข้อความโพสต์'}
        </button>
        <a href={DEFAULT_OFFICIAL_FACEBOOK} target="_blank" rel="noopener noreferrer"
          className={button + ' border-blue-700 bg-blue-700 text-white hover:bg-blue-800'}>
          <Facebook className="h-4 w-4" /> เปิดเพจ Facebook
        </a>
      </div>
      {copyResult === 'manual' && <p role="alert" className="text-xs text-red-700">เลือกข้อความไว้แล้ว กด Ctrl+C หรือเลือกคัดลอกบนมือถือ</p>}
      <p className="text-xs leading-5 text-slate-600">ตรวจราคาและเนื้อที่ก่อนคัดลอก วางข้อความบนเพจ แนบรูปที่ดาวน์โหลด แล้วกดโพสต์ใน Facebook</p>
    </div>}

    {busy && <p role="status" className="flex items-center gap-2 text-sm text-slate-600">
      <Loader2 className="h-4 w-4 animate-spin" />{busy === 'preview' ? 'กำลังโหลดรูป…' : 'กำลังเตรียมไฟล์…'}
    </p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {open && images.length > 0 && <>
      {images.includes(null) && <button type="button" disabled={!!busy} onClick={() => load()} className={secondary}>ลองโหลดรูปที่ขาดอีกครั้ง</button>}
      {draft && <div className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" className={secondary} onClick={() => setSelected(selected.length ? [] : all.filter(i => images[i]))}>
          {selected.length ? 'ล้างที่เลือก' : 'เลือกทุกรูป'}
        </button>
        {selected.length > 0 && <button type="button" disabled={!!busy} onClick={() => load(selected, selected.length > 1)} className={secondary}>
          <Download className="h-4 w-4" /> ดาวน์โหลดที่เลือก ({selected.length} รูป)
        </button>}
      </div>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((src, index) => <li key={index} className="min-w-0">
          {src ? <>
            <button type="button" onClick={() => setLightboxIndex(index)} aria-label={`ดูรูปที่ ${index + 1} แบบเต็มจอ`}
              className="group relative block aspect-[4/3] w-full cursor-pointer overflow-hidden rounded-xl bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500">
              <Image src={src} alt={`รูปที่ลูกค้าแนบ ${index + 1}`} fill unoptimized referrerPolicy="no-referrer" className="object-contain" />
              <span aria-hidden="true" className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-navy-950/75 px-2 py-1 text-[11px] font-semibold text-white opacity-90 transition group-hover:bg-navy-950">
                <ZoomIn className="h-3.5 w-3.5" /> ขยายดู
              </span>
            </button>
            <div className="flex flex-wrap items-center justify-between gap-x-1 text-xs font-medium text-navy-950">
              {draft && <label className="inline-flex min-h-11 cursor-pointer items-center gap-1">
                <input type="checkbox" className="h-4 w-4 accent-navy-950" checked={selected.includes(index)}
                  onChange={event => setSelected(event.target.checked
                    ? [...selected, index].sort((a, b) => a - b) : selected.filter(i => i !== index))} />
                เลือกรูป {index + 1}
              </label>}
              <button type="button" aria-label={`ดาวน์โหลดรูปที่ ${index + 1}`} disabled={!!busy}
                onClick={() => load([index])} className="inline-flex min-h-11 items-center gap-1 text-blue-700 disabled:opacity-50">
                <Download className="h-4 w-4" /> ดาวน์โหลด
              </button>
            </div>
          </> : <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">โหลดรูปที่ {index + 1} ไม่สำเร็จ</p>}
        </li>)}
      </ul>
    </>}

    {lightboxIndex !== null && images[lightboxIndex] && typeof document !== 'undefined' && createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`ดูรูปที่ลูกค้าแนบ ${lightboxIndex + 1} จาก ${photos.length}`}
        onClick={() => setLightboxIndex(null)}
        className="fixed inset-0 z-[120] flex flex-col bg-navy-950/95 p-3 sm:p-6 backdrop-blur-sm"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 pb-3 text-white" onClick={event => event.stopPropagation()}>
          <span className="text-sm font-semibold">รูปที่ลูกค้าแนบ ({lightboxIndex + 1} / {photos.length})</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openInNewTab(images[lightboxIndex]!)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/20"
            >
              <ExternalLink className="h-4 w-4" /> เปิดแท็บใหม่
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => load([lightboxIndex])}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold-400 px-3 text-xs font-bold text-navy-950 hover:bg-gold-300 disabled:opacity-50"
            >
              <Download className="h-4 w-4" /> ดาวน์โหลด
            </button>
            <button
              type="button"
              aria-label="ปิดรูปภาพ"
              onClick={() => setLightboxIndex(null)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center" onClick={event => event.stopPropagation()}>
          <div className="relative h-full w-full">
            <Image
              src={images[lightboxIndex]!}
              alt={`รูปที่ลูกค้าแนบ ${lightboxIndex + 1}`}
              fill
              unoptimized
              referrerPolicy="no-referrer"
              className="object-contain select-none"
            />
          </div>
          {loadedIndices.length > 1 && <>
            <button
              type="button"
              aria-label="รูปก่อนหน้า"
              onClick={() => {
                const pos = loadedIndices.indexOf(lightboxIndex);
                setLightboxIndex(loadedIndices[(pos - 1 + loadedIndices.length) % loadedIndices.length]);
              }}
              className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              aria-label="รูปถัดไป"
              onClick={() => {
                const pos = loadedIndices.indexOf(lightboxIndex);
                setLightboxIndex(loadedIndices[(pos + 1) % loadedIndices.length]);
              }}
              className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>}
        </div>
      </div>,
      document.body,
    )}
  </div>;
}
