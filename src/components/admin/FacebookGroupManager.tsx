'use client';

import React, { useState } from 'react';
import { ExternalLink, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import type { TeamFacebookGroup } from '@/lib/facebook-groups';
import { MAX_FACEBOOK_GROUPS, type BulkGroupImportResult } from '@/lib/facebook-queue';

export default function FacebookGroupManager({
  groups,
  saving,
  onAddGroup,
  onBulkImport,
  onRemoveGroup,
}: {
  groups: TeamFacebookGroup[];
  saving: boolean;
  onAddGroup: (name: string, url: string) => Promise<void>;
  onBulkImport: (rawText: string) => Promise<BulkGroupImportResult>;
  onRemoveGroup: (group: TeamFacebookGroup) => Promise<void>;
}) {
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkGroupImportResult | null>(null);

  const handleSingleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setBulkResult(null);
    try {
      await onAddGroup(name, url);
      setName('');
      setUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เพิ่มกลุ่มไม่สำเร็จ');
    }
  };

  const handleBulkSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setBulkResult(null);
    if (!bulkText.trim()) {
      setError('กรุณาวางรายชื่อหรือลิงก์กลุ่ม Facebook อย่างน้อย 1 บรรทัด');
      return;
    }
    try {
      const result = await onBulkImport(bulkText);
      setBulkResult(result);
      if (result.added.length > 0 && result.invalid.length === 0 && result.capped.length === 0) {
        setBulkText('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'นำเข้ารายชื่อกลุ่มไม่สำเร็จ');
    }
  };

  const handleDelete = async (group: TeamFacebookGroup) => {
    if (saving) return;
    if (!window.confirm(`ต้องการลบกลุ่ม "${group.name}" ออกจากรายชื่อหรือไม่?`)) return;
    setError(null);
    try {
      await onRemoveGroup(group);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ลบกลุ่มไม่สำเร็จ');
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-navy-950">จัดการรายชื่อกลุ่ม Facebook</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            ใช้ร่วมกันทั้งทีม บันทึกไว้ในระบบหลังบ้าน (สูงสุด {MAX_FACEBOOK_GROUPS} กลุ่ม)
          </p>
        </div>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-bold text-navy-950">
          {groups.length} / {MAX_FACEBOOK_GROUPS} กลุ่ม
        </span>
      </div>

      {/* Mode Switch */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={mode === 'single'}
          onClick={() => {
            setMode('single');
            setError(null);
          }}
          className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition ${
            mode === 'single'
              ? 'bg-navy-950 text-gold-300'
              : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          เพิ่มทีละกลุ่ม
        </button>
        <button
          type="button"
          aria-pressed={mode === 'bulk'}
          onClick={() => {
            setMode('bulk');
            setError(null);
          }}
          className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition ${
            mode === 'bulk'
              ? 'bg-navy-950 text-gold-300'
              : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          วางทีเดียวหลายกลุ่ม
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </p>
      )}

      {bulkResult && (
        <div role="status" className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          <p className="font-bold text-navy-950">
            ผลการนำเข้า: เพิ่มสำเร็จ {bulkResult.added.length} กลุ่ม
            {bulkResult.duplicates.length > 0 ? ` · ซ้ำ ${bulkResult.duplicates.length}` : ''}
            {bulkResult.invalid.length > 0 ? ` · ลิงก์ไม่ถูกต้อง ${bulkResult.invalid.length}` : ''}
            {bulkResult.capped.length > 0 ? ` · เกินขีดจำกัด ${bulkResult.capped.length}` : ''}
          </p>
          {bulkResult.invalid.length > 0 && (
            <p className="text-red-700">
              บรรทัดที่ใช้ไม่ได้: {bulkResult.invalid.slice(0, 5).join(', ')}
              {bulkResult.invalid.length > 5 ? ` และอีก ${bulkResult.invalid.length - 5} บรรทัด` : ''}
            </p>
          )}
        </div>
      )}

      {mode === 'single' ? (
        <form onSubmit={e => void handleSingleSubmit(e)} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="queue-group-name" className="block text-xs font-bold text-slate-700">
                ชื่อกลุ่ม
              </label>
              <input
                id="queue-group-name"
                type="text"
                value={name}
                onChange={event => setName(event.target.value)}
                placeholder="เช่น ซื้อขายบ้านหาดใหญ่"
                className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-navy-950 focus:border-[#1877F2] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="queue-group-url" className="block text-xs font-bold text-slate-700">
                ลิงก์กลุ่ม Facebook หรือเลขกลุ่ม
              </label>
              <input
                id="queue-group-url"
                type="text"
                value={url}
                onChange={event => setUrl(event.target.value)}
                placeholder="https://www.facebook.com/groups/... หรือเลขกลุ่ม"
                className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-navy-950 focus:border-[#1877F2] focus:outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-navy-950 px-5 text-xs font-bold text-white hover:bg-navy-900 disabled:cursor-wait disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 text-gold-300" />}
            เพิ่มกลุ่ม
          </button>
        </form>
      ) : (
        <form onSubmit={e => void handleBulkSubmit(e)} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="space-y-1">
            <label htmlFor="queue-group-bulk" className="block text-xs font-bold text-slate-700">
              วางรายชื่อกลุ่ม (1 กลุ่มต่อ 1 บรรทัด)
            </label>
            <p className="text-[11px] text-slate-500">
              รองรับรูปแบบ <code>ชื่อกลุ่ม | ลิงก์กลุ่ม</code> หรือวางลิงก์/เลขกลุ่มเดี่ยว ๆ เช่น <code>บ้านหาดใหญ่ | https://www.facebook.com/groups/hatyai.home/</code>
            </p>
            <textarea
              id="queue-group-bulk"
              rows={6}
              value={bulkText}
              onChange={event => setBulkText(event.target.value)}
              placeholder={'ซื้อขายบ้านหาดใหญ่ | https://www.facebook.com/groups/hatyai.home/\nที่ดินสงขลา | 123456789012345\nhttps://www.facebook.com/groups/songkhla.property/'}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed text-navy-950 focus:border-[#1877F2] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-navy-950 px-5 text-xs font-bold text-white hover:bg-navy-900 disabled:cursor-wait disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4 text-gold-300" />}
            นำเข้ากลุ่มทั้งหมด
          </button>
        </form>
      )}

      {/* Saved List */}
      {groups.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-500">
          ยังไม่มีกลุ่มที่บันทึกไว้ เพิ่มอย่างน้อย 1 กลุ่มเพื่อเริ่มจัดคิวโพสต์รายวัน
        </p>
      ) : (
        <ul aria-label="รายชื่อกลุ่ม Facebook ที่บันทึกไว้" className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {groups.map(group => (
            <li key={group.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-navy-950">{group.name}</p>
                <a
                  href={group.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-[11px] text-[#1877F2] hover:underline"
                >
                  <span className="truncate">{group.url}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              </div>
              <button
                type="button"
                disabled={saving}
                aria-label={`ลบกลุ่ม ${group.name}`}
                onClick={() => void handleDelete(group)}
                className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-red-600 hover:bg-red-50 disabled:cursor-wait disabled:opacity-60"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
