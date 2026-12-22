'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Camera, Trash2, UserRound } from 'lucide-react';
import { compressImageFile } from '@/lib/image-compressor';

type Props = {
  value: string;
  onChange: (value: string) => void;
  onBusy: (busy: boolean) => void;
  disabled?: boolean;
  allowLink?: boolean;
};

export default function AvatarEditor({ value, onChange, onBusy, disabled, allowLink }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState('');
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const pending = revision;
    return () => { pending.current++; };
  }, []);

  async function choose(file?: File) {
    if (!file || disabled || busy) return;
    setError('');
    if (file.size > 10 * 1024 * 1024) {
      setError('รูปต้องมีขนาดไม่เกิน 10 MB');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('กรุณาเลือกไฟล์ JPG, PNG หรือ WebP');
      return;
    }
    const ticket = ++revision.current;
    setBusy(true);
    onBusy(true);
    try {
      const photo = await compressImageFile(file, { maxDimension: 800, targetMaxBytes: 260000, enableWatermark: false });
      if (revision.current === ticket) {
        setFailed('');
        onChange(photo.dataUrl);
      }
    } catch (reason) {
      if (revision.current === ticket) setError(reason instanceof Error ? reason.message : 'เปิดรูปไม่ได้ กรุณาเลือกรูปใหม่');
    } finally {
      if (revision.current === ticket) {
        setBusy(false);
        onBusy(false);
      }
    }
  }

  const embedded = value.startsWith('data:');
  const canPreview = embedded || /^https:\/\//i.test(value) || /^\/(?!\/)/.test(value);
  return (
    <div className="min-w-0 space-y-3" aria-busy={busy}>
      <div id="avatar-dropzone" className={`rounded-2xl border border-dashed p-4 text-center ${dragging ? 'border-gold-500 bg-gold-50' : 'border-slate-300 bg-slate-50'}`}
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); void choose(e.dataTransfer.files?.[0]); }}>
        <div className="relative mx-auto size-28 overflow-hidden rounded-full bg-navy-950 ring-4 ring-white shadow-md">
          {value && canPreview && value !== failed
            ? <Image src={value} alt="ตัวอย่างรูปโปรไฟล์" fill unoptimized className="object-cover" referrerPolicy="no-referrer" onError={() => setFailed(value)} />
            : <UserRound className="mx-auto h-full w-10 text-gold-300" aria-hidden="true" />}
        </div>
        <input ref={picker} type="file" aria-label="เลือกรูปโปรไฟล์" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={disabled || busy}
          onChange={e => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button id="change-avatar-file-btn" type="button" disabled={disabled || busy} onClick={() => picker.current?.click()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-navy-950 px-4 text-sm font-bold text-white disabled:opacity-50">
            <Camera className="size-4 text-gold-300" />{busy ? 'กำลังเตรียมรูป…' : value ? 'เปลี่ยนรูป' : 'เลือกรูป'}
          </button>
          {value && <button id="remove-avatar-btn" type="button" disabled={disabled || busy} onClick={() => { setFailed(''); setError(''); onChange(''); }}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-red-100 bg-white px-3 text-sm text-red-700"><Trash2 className="size-4" />ลบรูป</button>}
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">ลากรูปมาวางได้ · JPG, PNG หรือ WebP ไม่เกิน 10 MB</p>
      </div>
      {allowLink && !embedded && <label className="block text-sm font-semibold text-navy-950">หรือใช้ลิงก์รูปภาพ
        <input type="url" maxLength={2048} placeholder="https://…" value={value} disabled={disabled || busy}
          onChange={e => { setFailed(''); setError(''); onChange(e.target.value.trim()); }}
          className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" />
      </label>}
      {value && (failed === value || !canPreview) && <p role="alert" className="text-sm text-amber-800">แสดงรูปนี้ไม่ได้ กรุณาเลือกไฟล์จากเครื่องหรือลบรูปเดิม</p>}
      {error && <p role="alert" className="break-words text-sm text-red-700">{error}</p>}
    </div>
  );
}
