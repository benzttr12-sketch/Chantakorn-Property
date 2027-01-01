'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  ExternalLink,
  ImageOff,
  Loader2,
  RefreshCw,
  SkipForward,
  Users,
  X,
} from 'lucide-react';
import StaffPropertyImage from '@/components/admin/StaffPropertyImage';
import FacebookAiDraftButton from '@/components/admin/FacebookAiDraftButton';
import type { MarketingTone } from '@/lib/automation-engine';
import { canonicalizeFacebookDraft } from '@/lib/facebook-groups';
import {
  generateGroupVariantPost,
  REPOST_COOLDOWN_DAYS,
  type QueueItem,
} from '@/lib/facebook-queue';
import {
  collectPropertyPhotos,
  downloadPropertyPhotosArchive,
} from '@/lib/property-photo-download';
import { formatPrice, formatPropertyCode, getPropertyTypeName } from '@/lib/utils';

type DownloadState =
  | { status: 'idle' }
  | { status: 'loading'; completed: number; total: number }
  | { status: 'success'; message: string }
  | { status: 'error'; message: string };

const TONE_OPTIONS: Array<{ value: MarketingTone; label: string }> = [
  { value: 'hot_deal', label: 'เน้นข้อมูล' },
  { value: 'friendly', label: 'เป็นกันเอง' },
  { value: 'luxury', label: 'เรียบหรู' },
  { value: 'investor', label: 'นักลงทุน' },
];

export default function FacebookQueueCard({
  item,
  index,
  onRecordPost,
  onSkip,
  recordingKey,
  onCloseSpotlight,
}: {
  item: QueueItem;
  index?: number;
  onRecordPost: (groupId: string, propertyId: string) => Promise<void>;
  onSkip?: (key: string) => void;
  recordingKey: string | null;
  onCloseSpotlight?: () => void;
}) {
  const { property, group, status, key } = item;
  const [toneOverride, setToneOverride] = useState<MarketingTone | undefined>(undefined);
  const [variantStep, setVariantStep] = useState(0);
  const [edited, setEdited] = useState<{ source: string; text: string } | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'error'>('idle');
  const [downloadState, setDownloadState] = useState<DownloadState>({ status: 'idle' });
  const textRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeRef = useRef(true);

  const photos = useMemo(
    () => collectPropertyPhotos(property),
    [property],
  );

  useEffect(() => {
    activeRef.current = true;
    setToneOverride(undefined);
    setVariantStep(0);
    setEdited(null);
    setCopyState('idle');
    setDownloadState({ status: 'idle' });
    return () => {
      activeRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [key]);

  const generated = useMemo(
    () => generateGroupVariantPost(property, group, variantStep, toneOverride),
    [property, group, variantStep, toneOverride],
  );

  const sourceKey = `${key}:${variantStep}:${generated.tone}`;
  const currentText = edited?.source === sourceKey ? edited.text : generated.text;
  const isEdited = edited?.source === sourceKey;
  const isRecording = recordingKey === key;
  const isDownloading = downloadState.status === 'loading';

  const handleCopyAndOpen = async () => {
    const canonical = canonicalizeFacebookDraft(property, currentText);
    try {
      await navigator.clipboard.writeText(canonical);
      if (activeRef.current) setCopyState('ok');
    } catch {
      if (activeRef.current) {
        setCopyState('error');
        textRef.current?.focus();
        textRef.current?.select();
      }
    }
    window.open(group.url, '_blank', 'noopener,noreferrer');
  };

  const handleDownloadPhotos = async () => {
    if (abortRef.current || photos.length === 0) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloadState({ status: 'loading', completed: 0, total: photos.length });
    try {
      const count = await downloadPropertyPhotosArchive(property, {
        signal: controller.signal,
        onProgress: (completed, total) => {
          if (activeRef.current && !controller.signal.aborted) {
            setDownloadState({ status: 'loading', completed, total });
          }
        },
      });
      if (activeRef.current && !controller.signal.aborted) {
        setDownloadState({
          status: 'success',
          message: `เตรียมไฟล์ ZIP ครบ ${count} รูปแล้ว กรุณาแตกไฟล์ก่อนแนบใน Facebook`,
        });
      }
    } catch (error) {
      if (controller.signal.aborted || !activeRef.current) return;
      setDownloadState({
        status: 'error',
        message: error instanceof Error
          ? error.message
          : 'ดาวน์โหลดรูปไม่สำเร็จ กรุณาลองอีกครั้ง',
      });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const handleSwitchVariant = () => {
    setVariantStep(prev => prev + 1);
    setEdited(null);
    setCopyState('idle');
  };

  const handleToneChange = (nextTone: MarketingTone) => {
    setToneOverride(nextTone);
    setEdited(null);
    setCopyState('idle');
  };

  const statusBadge = status.kind === 'never'
    ? {
      label: 'ยังไม่เคยโพสต์',
      className: 'bg-slate-100 text-slate-700 border-slate-200',
    }
    : status.kind === 'recent'
      ? {
        label: status.daysAgo === 0
          ? `โพสต์วันนี้ · ยังไม่ครบ ${REPOST_COOLDOWN_DAYS} วัน`
          : `โพสต์เมื่อ ${status.daysAgo} วันก่อน · ยังไม่ครบ ${REPOST_COOLDOWN_DAYS} วัน`,
        className: 'bg-amber-100 text-amber-900 border-amber-300',
      }
      : {
        label: `โพสต์ล่าสุด ${status.daysAgo} วันก่อน · โพสต์ซ้ำได้`,
        className: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      };

  return (
    <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      {/* Property Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            {photos[0] ? (
              <StaffPropertyImage
                src={photos[0]}
                propertyId={property.id}
                alt={property.title}
                className="object-cover"
              />
            ) : (
              <ImageOff className="h-6 w-6 text-slate-300" />
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {typeof index === 'number' && (
                <span className="inline-flex h-5 items-center rounded-md bg-navy-950 px-1.5 text-[10px] font-bold text-gold-300">
                  #{index + 1}
                </span>
              )}
              <span className="text-[11px] font-semibold text-slate-500">
                {formatPropertyCode(property.id)} · {getPropertyTypeName(property.property_type)}
              </span>
              <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusBadge.className}`}>
                {statusBadge.label}
              </span>
            </div>
            <h3 className="line-clamp-2 text-sm font-extrabold text-navy-950 sm:text-base">
              {property.title}
            </h3>
            <p className="text-xs font-bold text-navy-950">
              {formatPrice(property.price, property.status)}
              <span className="ml-2 font-normal text-slate-500">
                {property.district}, {property.province}
              </span>
            </p>
            <p className="text-[11px] text-slate-500">
              {photos.length > 0 ? `มีรูปพร้อมดาวน์โหลด ${photos.length} รูป` : 'ยังไม่มีรูปสำหรับทรัพย์นี้'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 self-end sm:self-start">
          {onSkip && (
            <button
              type="button"
              disabled={isRecording}
              onClick={() => onSkip(key)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              <SkipForward className="h-3.5 w-3.5" />
              ข้ามรอบนี้
            </button>
          )}
          {onCloseSpotlight && (
            <button
              type="button"
              aria-label="ปิดการ์ดที่เลือก"
              onClick={onCloseSpotlight}
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Cooldown Warning when opened from yellow matrix cell */}
      {status.kind === 'recent' && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p>
            เพิ่งโพสต์ทรัพย์นี้ในกลุ่มนี้ไป {status.daysAgo === 0 ? 'วันนี้' : `${status.daysAgo} วันก่อน`} แนะนำให้รอครบ {REPOST_COOLDOWN_DAYS} วันเพื่อลดความเสี่ยงถูก Facebook จำกัดการโพสต์
          </p>
        </div>
      )}

      {/* Target Group Bar */}
      <div className="flex flex-col gap-2 rounded-xl border border-blue-100 bg-blue-50/70 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-extrabold text-navy-950">
            <Users className="h-4 w-4 shrink-0 text-[#1877F2]" />
            <span className="truncate">กลุ่มเป้าหมาย: {group.name}</span>
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-600">{group.url}</p>
        </div>
        <span className="inline-flex shrink-0 items-center self-start rounded-full border border-blue-200 bg-white px-2.5 py-1 text-[10px] font-bold text-blue-800 sm:self-center">
          สำนวน: {generated.variantLabel}
        </span>
      </div>

      {/* Tone, Variant Switch & Smart Writer */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {TONE_OPTIONS.map(option => {
            const active = generated.tone === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => handleToneChange(option.value)}
                className={`min-h-9 rounded-lg px-2.5 text-xs font-bold transition ${
                  active
                    ? 'bg-navy-950 text-gold-300'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {option.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={handleSwitchVariant}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-navy-950 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            สลับสำนวน
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {isEdited && (
            <button
              type="button"
              onClick={() => {
                setEdited(null);
                setCopyState('idle');
              }}
              className="text-xs font-semibold text-slate-500 hover:text-navy-950"
            >
              คืนข้อความอัตโนมัติ
            </button>
          )}
          <FacebookAiDraftButton
            property={property}
            tone={generated.tone}
            onApply={text => {
              setEdited({ source: sourceKey, text });
              setCopyState('idle');
            }}
          />
        </div>
      </div>

      {/* Editable Post Textarea */}
      <div>
        <label htmlFor={`fb-queue-text-${key}`} className="sr-only">
          ข้อความโพสต์สำหรับ {property.title} ลงกลุ่ม {group.name}
        </label>
        <textarea
          id={`fb-queue-text-${key}`}
          ref={textRef}
          rows={9}
          value={currentText}
          onChange={event => {
            setEdited({ source: sourceKey, text: event.target.value });
            setCopyState('idle');
          }}
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-800 focus:border-[#1877F2] focus:bg-white focus:outline-none sm:text-sm"
        />
      </div>

      {/* Status Messages */}
      {downloadState.status === 'loading' && (
        <p role="status" className="text-xs text-slate-600">
          กำลังเตรียมรูป {downloadState.completed}/{downloadState.total}…
        </p>
      )}
      {downloadState.status === 'success' && (
        <p role="status" className="text-xs font-medium text-emerald-700">
          {downloadState.message}
        </p>
      )}
      {downloadState.status === 'error' && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {downloadState.message}
        </p>
      )}
      {copyState === 'ok' && (
        <p role="status" className="text-xs font-medium text-emerald-700">
          คัดลอกข้อความแล้ว วางในกลุ่ม Facebook และแนบรูปที่ดาวน์โหลดไว้ได้เลย
        </p>
      )}
      {copyState === 'error' && (
        <p role="alert" className="text-xs font-medium text-red-700">
          คัดลอกอัตโนมัติไม่ได้ เลือกข้อความไว้ให้แล้ว กรุณากด Ctrl+C หรือคัดลอกจากเมนูอุปกรณ์
        </p>
      )}

      {/* Action Buttons */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button
          type="button"
          disabled={isDownloading || photos.length === 0}
          onClick={() => void handleDownloadPhotos()}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-navy-950 px-4 text-xs font-bold text-white hover:bg-navy-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isDownloading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4 text-gold-300" />
          )}
          {photos.length > 0 ? `ดาวน์โหลดรูปทั้งหมด (ZIP)` : 'ไม่มีรูปให้ดาวน์โหลด'}
        </button>

        <button
          type="button"
          onClick={() => void handleCopyAndOpen()}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1877F2] px-4 text-xs font-bold text-white hover:bg-[#166fe5]"
        >
          <ExternalLink className="h-4 w-4" />
          คัดลอกข้อความและเปิดกลุ่ม
        </button>

        <button
          type="button"
          disabled={isRecording || Boolean(recordingKey)}
          onClick={() => void onRecordPost(group.id, property.id)}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:cursor-wait disabled:opacity-60"
        >
          {isRecording ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Check className="h-4 w-4 text-emerald-700" />
          )}
          โพสต์แล้ว
        </button>
      </div>
    </article>
  );
}
