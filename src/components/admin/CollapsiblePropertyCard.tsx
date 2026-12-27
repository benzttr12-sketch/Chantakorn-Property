'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import StaffPropertyImage from '@/components/admin/StaffPropertyImage';
import {
  Building2,
  Trash2,
  Edit3,
  Eye,
  EyeOff,
  Copy,
  CopyPlus,
  Check,
  ChevronDown,
  Loader2,
  Lock,
  FileText,
  Star,
  MapPin,
  MessageCircle,
  Facebook,
  ClipboardCopy,
  ExternalLink,
  CalendarDays,
  UserRound,
} from 'lucide-react';
import { Property, PropertyStatus } from '@/lib/types';
import {
  formatPrice,
  propertyHref,
  formatThaiDate,
  formatPropertyCode,
  getPropertyTypeName,
} from '@/lib/utils';

interface CollapsiblePropertyCardProps {
  property: Property;
  isSelected: boolean;
  isExpanded: boolean;
  isHighlighted: boolean;
  onToggleSelect: (id: string) => void;
  onToggleExpand: (id: string) => void;
  onStartEditPrice: (property: Property) => void;
  onSaveInlinePrice: (id: string) => void;
  editingPriceId: string | null;
  inlinePriceInput: string;
  setInlinePriceInput: (value: string) => void;
  onCancelEditPrice: () => void;
  inlineUpdatingId: string | null;
  onInlineUpdateStatus: (id: string, newStatus: PropertyStatus) => void;
  onTogglePublished: (property: Property) => void;
  onToggleFeatured: (property: Property) => void;
  onCopyCode: (id: string) => void;
  copiedCodeId: string | null;
  onCopyLink: (property: Property) => void;
  copiedId: string | null;
  onCopySnippet: (property: Property) => void;
  copiedSnippetId?: string | null;
  onOpenLineModal?: (property: Property) => void;
  onOpenFacebookModal?: (property: Property) => void;
  onDuplicate: (property: Property) => void;
  onDeleteConfirm: (id: string) => void;
  onUpdateNotes?: (id: string, notes: string, expectedUpdatedAt?: string) => Promise<void>;
  completionScore: number;
  busy: boolean;
}

const toolClass =
  'flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-navy-950 transition hover:border-gold-300 hover:bg-gold-50 disabled:cursor-not-allowed disabled:opacity-50';

export default function CollapsiblePropertyCard({
  property,
  isSelected,
  isExpanded,
  isHighlighted,
  onToggleSelect,
  onToggleExpand,
  onStartEditPrice,
  onSaveInlinePrice,
  editingPriceId,
  inlinePriceInput,
  setInlinePriceInput,
  onCancelEditPrice,
  inlineUpdatingId,
  onInlineUpdateStatus,
  onTogglePublished,
  onToggleFeatured,
  onCopyCode,
  copiedCodeId,
  onCopyLink,
  copiedId,
  onCopySnippet,
  copiedSnippetId,
  onOpenLineModal,
  onOpenFacebookModal,
  onDuplicate,
  onDeleteConfirm,
  onUpdateNotes,
  completionScore,
  busy,
}: CollapsiblePropertyCardProps) {
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [notesInput, setNotesInput] = useState(property.internal_notes || '');
  const [notesRevision, setNotesRevision] = useState(property.updated_at);
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSuccess, setNotesSuccess] = useState(false);
  const [notesError, setNotesError] = useState('');
  const updating = busy || inlineUpdatingId !== null;
  const detailId = `property-tools-${property.id}`;

  useEffect(() => {
    if (!isEditingNotes) setNotesInput(property.internal_notes || '');
  }, [property.internal_notes, isEditingNotes]);

  const handleSaveNotes = async () => {
    if (!onUpdateNotes || savingNotes) return;
    setSavingNotes(true);
    setNotesError('');
    setNotesSuccess(false);
    try {
      await onUpdateNotes(property.id, notesInput.trim(), notesRevision);
      setIsEditingNotes(false);
      setNotesSuccess(true);
    } catch (err) {
      setNotesError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อมูลได้');
    } finally {
      setSavingNotes(false);
    }
  };

  return (
    <article
      className={`min-w-0 overflow-hidden rounded-3xl border bg-white shadow-xs transition ${isSelected ? 'border-gold-500 ring-2 ring-gold-400/20' : isHighlighted ? 'border-emerald-400 ring-2 ring-emerald-100' : 'border-slate-200'}`}
    >
      <div className="relative aspect-[16/9] bg-slate-100">
        {property.cover_image ? (
          <StaffPropertyImage
            src={property.cover_image}
            propertyId={property.id}
            alt={property.title}
            className="object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
            <Building2 className="h-6 w-6" />
            ยังไม่มีรูปทรัพย์
          </div>
        )}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3.5">
          <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl bg-white/95 px-3 text-xs font-semibold text-navy-950 shadow-xs">
            <input
              type="checkbox"
              checked={isSelected}
              disabled={updating}
              onChange={() => onToggleSelect(property.id)}
              aria-label={`เลือกทรัพย์ ${formatPropertyCode(property.id)}`}
              className="h-4 w-4 accent-navy-950"
            />
            เลือก
          </label>
          <div className="flex flex-wrap justify-end gap-1.5">
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold shadow-xs ${property.published ? 'bg-emerald-600 text-white' : 'bg-navy-950/90 text-white'}`}
            >
              {property.published ? 'เผยแพร่แล้ว' : 'แบบร่าง'}
            </span>
            {property.featured && (
              <span className="flex items-center gap-1 rounded-full bg-gold-400 px-2.5 py-1 text-xs font-semibold text-navy-950 shadow-xs">
                <Star className="h-3 w-3 fill-current" />
                ทรัพย์เด่น
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3.5 p-4 sm:p-5">
        <div>
          <div className="mb-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-500">
            <span>
              {getPropertyTypeName(property.property_type)} ·{' '}
              {property.status === 'rent' ? 'ให้เช่า' : 'ขาย'}
            </span>
            <button
              type="button"
              onClick={() => onCopyCode(property.id)}
              className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-slate-50 px-2 font-mono text-navy-950"
              aria-label={`คัดลอกรหัส ${formatPropertyCode(property.id)}`}
            >
              {formatPropertyCode(property.id)}
              {copiedCodeId === property.id ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3 w-3 text-slate-400" />
              )}
            </button>
          </div>
          <h2 className="line-clamp-2 text-base font-bold leading-snug text-navy-950 sm:text-lg">
            <Link
              href={propertyHref(property)}
              target="_blank"
              rel="noreferrer"
              className="break-words hover:text-gold-700"
            >
              {property.title}
            </Link>
          </h2>
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-500 sm:text-sm">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="break-words">
              {[property.subdistrict, property.district, property.province]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </p>
        </div>

        {/* Inline Price Editor */}
        {editingPriceId === property.id ? (
          <div className="rounded-2xl border border-gold-200 bg-gold-50 p-3">
            <label
              htmlFor={`price-${property.id}`}
              className="mb-1.5 block text-xs font-semibold text-navy-950"
            >
              ราคา (บาท)
            </label>
            <input
              id={`price-${property.id}`}
              type="text"
              inputMode="decimal"
              autoFocus
              value={inlinePriceInput}
              onChange={(event) => setInlinePriceInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') onSaveInlinePrice(property.id);
                if (event.key === 'Escape' && inlineUpdatingId === null) onCancelEditPrice();
              }}
              disabled={inlineUpdatingId !== null}
              className="min-h-11 w-full rounded-xl border border-gold-300 bg-white px-3 text-base font-semibold text-navy-950 focus:outline-hidden focus:ring-2 focus:ring-gold-400"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                { value: -100000, label: '−1 แสน' },
                { value: 100000, label: '+1 แสน' },
                { value: 500000, label: '+5 แสน' },
              ].map((adjustment) => (
                <button
                  key={adjustment.value}
                  type="button"
                  disabled={inlineUpdatingId !== null}
                  onClick={() => {
                    const current = Number(inlinePriceInput.replace(/,/g, '').trim());
                    if (Number.isFinite(current))
                      setInlinePriceInput(String(Math.max(0, current + adjustment.value)));
                  }}
                  className="min-h-8 rounded-lg border border-gold-200 bg-white px-2.5 text-xs font-medium text-navy-950 disabled:opacity-50"
                >
                  {adjustment.label}
                </button>
              ))}
            </div>
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                onClick={() => onSaveInlinePrice(property.id)}
                disabled={inlineUpdatingId !== null}
                className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-navy-950 px-3 text-xs font-semibold text-white disabled:opacity-50"
              >
                {inlineUpdatingId === property.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                บันทึกราคา
              </button>
              <button
                type="button"
                onClick={onCancelEditPrice}
                disabled={inlineUpdatingId !== null}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-600 disabled:opacity-50"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3.5 py-2.5">
            <p className="text-lg font-bold tracking-tight text-navy-950 sm:text-xl">
              {formatPrice(property.price, property.status)}
            </p>
            <button
              type="button"
              disabled={updating}
              onClick={() => onStartEditPrice(property)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-navy-950 hover:border-gold-300 disabled:opacity-50"
            >
              <Edit3 className="h-3.5 w-3.5" />
              แก้ราคา
            </button>
          </div>
        )}

        {/* Primary 1-Click Actions: Edit, Publish/Draft, Featured, Delete */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Link
            href={`/admin/properties/new?id=${encodeURIComponent(property.id)}`}
            className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-navy-950 px-2.5 text-xs font-semibold text-white hover:bg-navy-900"
          >
            <Edit3 className="h-3.5 w-3.5 shrink-0 text-gold-300" />
            แก้ไข
          </Link>
          <button
            type="button"
            disabled={updating}
            onClick={() => onTogglePublished(property)}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition disabled:opacity-50 ${
              property.published
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
            }`}
          >
            {property.published ? (
              <>
                <EyeOff className="h-3.5 w-3.5 shrink-0" />
                ซ่อน (ร่าง)
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5 shrink-0" />
                เผยแพร่
              </>
            )}
          </button>
          <button
            type="button"
            disabled={updating}
            aria-pressed={property.featured}
            onClick={() => onToggleFeatured(property)}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition disabled:opacity-50 ${
              property.featured
                ? 'border-gold-400 bg-gold-100 text-navy-950 hover:bg-gold-200'
                : 'border-slate-200 bg-white text-slate-600 hover:border-gold-300 hover:bg-gold-50'
            }`}
          >
            <Star className={`h-3.5 w-3.5 shrink-0 ${property.featured ? 'fill-gold-500 text-gold-600' : 'text-slate-400'}`} />
            ทรัพย์เด่น
          </button>
          <button
            type="button"
            disabled={updating}
            onClick={() => onDeleteConfirm(property.id)}
            className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            ลบ
          </button>
        </div>

        {/* Share & View Row */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            disabled={updating || !property.published || !onOpenLineModal}
            onClick={() => onOpenLineModal?.(property)}
            title={property.published ? 'ส่งถึงผู้ติดตาม LINE OA' : 'เผยแพร่ทรัพย์ก่อนส่ง LINE'}
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
            ส่ง LINE
          </button>
          <button
            type="button"
            disabled={!onOpenFacebookModal}
            onClick={() => onOpenFacebookModal?.(property)}
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-40"
          >
            <Facebook className="h-3.5 w-3.5 shrink-0" />
            โพสต์ FB
          </button>
          <button
            type="button"
            onClick={() => onCopyLink(property)}
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-navy-950 hover:bg-slate-100"
          >
            {copiedId === property.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 text-slate-400" />}
            {copiedId === property.id ? 'คัดลอกแล้ว' : 'ลิงก์'}
          </button>
          <Link
            href={propertyHref(property)}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-navy-950 hover:bg-slate-100"
          >
            <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
            ดูหน้าเว็บ
          </Link>
        </div>

        {/* Compact Expandable Drawer: Sale/Rent status, Duplicate, Copy text, Team Notes */}
        <button
          type="button"
          onClick={() => onToggleExpand(property.id)}
          aria-expanded={isExpanded}
          aria-controls={detailId}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-xl px-2 text-xs font-medium text-slate-500 hover:bg-slate-50 hover:text-navy-950"
        >
          <span className="flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 shrink-0" />
            เพิ่มเติม & บันทึกทีม
            {property.internal_notes && (
              <span className="h-1.5 w-1.5 rounded-full bg-gold-500" aria-label="มีบันทึกภายใน" />
            )}
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
          />
        </button>

        {isExpanded && (
          <div id={detailId} className="space-y-4 border-t border-slate-100 pt-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <label htmlFor={`status-${property.id}`} className="font-semibold">
                สถานะขาย / เช่า
              </label>
              <select
                id={`status-${property.id}`}
                value={property.status}
                disabled={updating}
                onChange={(event) =>
                  onInlineUpdateStatus(property.id, event.target.value as PropertyStatus)
                }
                className="min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-navy-950 disabled:opacity-50"
              >
                <option value="sale">ขาย</option>
                <option value="rent">ให้เช่า</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => onCopySnippet(property)} className={toolClass}>
                {copiedSnippetId === property.id ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                ) : (
                  <ClipboardCopy className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                )}
                <span>{copiedSnippetId === property.id ? 'คัดลอกแล้ว' : 'คัดลอกข้อความ'}</span>
              </button>
              <button
                type="button"
                disabled={updating}
                onClick={() => onDuplicate(property)}
                className={toolClass}
              >
                <CopyPlus className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>คัดลอกเป็นร่าง</span>
              </button>
            </div>

            <dl className="space-y-1.5 rounded-2xl bg-slate-50 p-3 text-xs text-slate-500">
              <div className="flex items-start justify-between gap-2">
                <dt className="flex items-center gap-1.5">
                  <UserRound className="h-3.5 w-3.5" />
                  ผู้ดูแล
                </dt>
                <dd className="break-words text-right font-medium text-navy-950">
                  {property.agent?.name || 'ยังไม่ได้ระบุ'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5" />
                  วันที่ลง
                </dt>
                <dd>{formatThaiDate(property.created_at)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt>ความครบถ้วนของข้อมูล</dt>
                <dd className="font-semibold text-navy-950">{completionScore}%</dd>
              </div>
            </dl>

            <section className="rounded-2xl border border-gold-200 bg-gold-50/50 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-navy-950">
                  <Lock className="h-3.5 w-3.5 text-gold-700" />
                  บันทึกภายในทีม
                </h3>
                {!isEditingNotes && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingNotes(true);
                      setNotesRevision(property.updated_at);
                      setNotesSuccess(false);
                      setNotesError('');
                    }}
                    className="min-h-8 rounded-lg bg-white px-2.5 text-xs font-semibold text-navy-950"
                  >
                    {property.internal_notes ? 'แก้ไขบันทึก' : 'เพิ่มบันทึก'}
                  </button>
                )}
              </div>
              {notesSuccess && (
                <p role="status" className="mb-2 text-xs text-emerald-700">
                  บันทึกเรียบร้อยแล้ว
                </p>
              )}
              {notesError && (
                <p role="alert" className="mb-2 text-xs text-red-600">
                  {notesError}
                </p>
              )}
              {isEditingNotes ? (
                <div className="space-y-2">
                  <label htmlFor={`notes-${property.id}`} className="sr-only">
                    บันทึกภายในทีม
                  </label>
                  <textarea
                    id={`notes-${property.id}`}
                    rows={3}
                    autoFocus
                    value={notesInput}
                    onChange={(event) => setNotesInput(event.target.value)}
                    disabled={savingNotes}
                    placeholder="ข้อตกลงเจ้าของทรัพย์หรือข้อมูลที่ทีมต้องทราบ"
                    className="w-full rounded-xl border border-gold-200 bg-white p-2.5 text-xs text-navy-950 focus:outline-hidden focus:ring-2 focus:ring-gold-400"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleSaveNotes}
                      disabled={savingNotes}
                      className="flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-navy-950 px-3 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {savingNotes && <Loader2 className="h-3.5 w-3.5 animate-spin" />}บันทึก
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingNotes(false);
                        setNotesError('');
                      }}
                      disabled={savingNotes}
                      className="min-h-9 rounded-xl bg-white px-3 text-xs text-slate-600"
                    >
                      ยกเลิก
                    </button>
                  </div>
                </div>
              ) : (
                <p className="whitespace-pre-line break-words text-xs leading-relaxed text-navy-950">
                  {property.internal_notes || 'ยังไม่มีบันทึกภายใน'}
                </p>
              )}
            </section>
          </div>
        )}
      </div>
    </article>
  );
}
