'use client';

import { useRef, useState } from 'react';
import { Copy, ExternalLink, Facebook, Trash2, X } from 'lucide-react';
import type { Property } from '@/lib/types';
import { generateLocalSocialPost } from '@/lib/automation-engine';
import {
  facebookGroupUrl, facebookListing, GROUP_STORAGE_KEY, parseSavedGroups, type FacebookGroup,
} from '@/lib/facebook-groups';

type Props = { property: Property; draft?: string };

export default function FacebookGroupShare({ property, draft }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [post, setPost] = useState<ReturnType<typeof facebookListing>>(null);
  const [groups, setGroups] = useState<FacebookGroup[]>([]);
  const [target, setTarget] = useState('');
  const [name, setName] = useState('');
  const [feedback, setFeedback] = useState('');
  const [storageError, setStorageError] = useState(false);
  const copyAttempt = useRef(0);
  if (!property.published || !property.id) return null;

  const url = facebookGroupUrl(target);
  const saved = groups.find(group => group.url === url);
  const hasText = Boolean(post?.text.trim());

  function open() {
    setPost(facebookListing(property, draft ?? generateLocalSocialPost(property, 'facebook').fullPost));
    setFeedback('');
    setStorageError(false);
    setTarget('');
    setName('');
    try {
      setGroups(parseSavedGroups(localStorage.getItem(GROUP_STORAGE_KEY)));
    } catch {
      setGroups([]);
      setStorageError(true);
    }
    dialog.current?.showModal();
  }

  function save(next: FacebookGroup[]) {
    try {
      localStorage.setItem(GROUP_STORAGE_KEY, JSON.stringify(next));
      setGroups(next);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }

  async function copy(openingGroup: boolean) {
    if (!post || !hasText) return;
    const attempt = ++copyAttempt.current;
    try {
      await navigator.clipboard.writeText(post.text);
      if (attempt === copyAttempt.current) setFeedback(openingGroup
        ? 'คัดลอกแล้ว วางข้อความในกลุ่มและกดโพสต์บน Facebook'
        : 'คัดลอกข้อความแล้ว');
    } catch {
      if (attempt !== copyAttempt.current) return;
      textarea.current?.focus();
      textarea.current?.select();
      setFeedback('คัดลอกอัตโนมัติไม่ได้ กรุณาคัดลอกข้อความที่เลือกไว้แล้วนำไปวางในกลุ่ม');
    }
  }

  const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#1664ce] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#104fa6]';
  const input = 'w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base text-navy-950 focus:outline-2 focus:outline-blue-600 sm:text-sm';

  return (
    <>
      <button type="button" onClick={open} aria-haspopup="dialog"
        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#1664ce] px-3 py-2 text-xs font-semibold text-white hover:bg-[#104fa6]">
        <Facebook aria-hidden="true" className="size-4" /> แชร์ลงกลุ่ม Facebook
      </button>
      <dialog ref={dialog} aria-label="แชร์ประกาศลงกลุ่ม Facebook"
        onClose={() => { copyAttempt.current += 1; setPost(null); }}
        onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}
        onClick={event => event.stopPropagation()}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto overscroll-contain rounded-3xl bg-white p-0 text-left text-navy-950 shadow-2xl backdrop:bg-navy-950/60">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
          <h2 className="flex items-center gap-2 text-base font-bold"><Facebook aria-hidden="true" className="size-5 text-blue-700" />แชร์ลงกลุ่ม Facebook</h2>
          <button type="button" aria-label="ปิดหน้าต่างแชร์กลุ่ม" className="grid size-10 shrink-0 place-items-center rounded-full bg-slate-100" onClick={() => dialog.current?.close()}><X className="size-5" /></button>
        </div>
        {post && <div className="space-y-4 p-4 sm:p-5">
          <label className="block text-sm font-semibold">
            ข้อความประกาศ
            <textarea ref={textarea} rows={6} className={input + ' mt-2 block font-normal leading-relaxed'}
              value={post.text} onChange={event => {
                copyAttempt.current += 1;
                setFeedback('');
                setPost({ ...post, text: event.target.value });
              }} />
          </label>
          <div className="space-y-2">
            {groups.length > 0 && <label className="block text-sm font-semibold">
              กลุ่มที่บันทึกในเครื่องนี้
              <select value={saved?.url ?? ''} className={input + ' mt-2 block font-normal'}
                onChange={event => { setTarget(event.target.value); setName(''); setFeedback(''); }}>
                <option value="">เลือกกลุ่มหรือใส่ลิงก์ใหม่</option>
                {groups.map(group => <option key={group.url} value={group.url}>{group.name}</option>)}
              </select>
            </label>}
            <label className="block text-sm font-semibold">
              ลิงก์หรือเลขกลุ่ม Facebook
              <input className={input + ' mt-2 block font-normal'} value={target} autoComplete="off" maxLength={2048}
                placeholder="facebook.com/groups/…" onChange={event => { setTarget(event.target.value); setFeedback(''); }} />
            </label>
            {target.trim() && !url && <p role="alert" className="text-xs text-red-700">ใช้ลิงก์กลุ่ม Facebook หรือเลขกลุ่มเท่านั้น</p>}
            {url && !saved && <div className="flex gap-2">
              <input aria-label="ชื่อกลุ่ม" maxLength={80} className={input} placeholder="ชื่อกลุ่ม (ไม่บังคับ)" value={name} onChange={event => setName(event.target.value)} />
              <button type="button" className="shrink-0 rounded-xl bg-blue-50 px-3 text-xs font-semibold text-blue-800"
                onClick={() => { save([{ url, name: name.trim() || url.split('/').at(-2)! }, ...groups]); setName(''); }}>บันทึกในเครื่อง</button>
            </div>}
            {saved && <button type="button" className="inline-flex items-center gap-1 py-1 text-xs text-slate-600 hover:text-red-700"
              onClick={() => save(groups.filter(group => group.url !== url))}>
              <Trash2 className="size-3.5" /> ลบจากกลุ่มที่บันทึก
            </button>}
            {storageError && <p role="alert" className="text-xs text-red-700">บันทึกกลุ่มในเบราว์เซอร์นี้ไม่ได้ ยังเปิดกลุ่มจากลิงก์ได้</p>}
          </div>
          <div className="space-y-2">
            {url && hasText && <a className={primary + ' w-full'} href={url} target="_blank" rel="noopener noreferrer"
              onClick={() => void copy(true)}>
              <ExternalLink className="size-4" /> คัดลอกและเปิดกลุ่ม
            </a>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!hasText} onClick={() => void copy(false)}
                className="inline-flex min-h-11 grow items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 text-sm font-semibold disabled:opacity-50">
                <Copy className="size-4" /> คัดลอกข้อความ
              </button>
              <a className={url ? 'inline-flex min-h-11 grow items-center justify-center gap-1.5 rounded-xl bg-blue-50 px-3 text-sm font-semibold text-blue-800' : primary + ' grow'}
                href={post.shareUrl} target="_blank" rel="noopener noreferrer">
                <Facebook className="size-4" /> แชร์ลิงก์ผ่าน Facebook
              </a>
            </div>
            {feedback && <p role="status" className="text-sm font-medium text-navy-950">{feedback}</p>}
            <p className="text-xs leading-5 text-slate-600">{url
              ? 'เมื่อเปิดกลุ่มแล้ว ให้วางข้อความ แนบรูปที่ต้องการ แล้วกดโพสต์บน Facebook'
              : 'ใส่ลิงก์เพื่อเปิดกลุ่มโดยตรง หรือแชร์เฉพาะลิงก์แล้วเลือกกลุ่มบน Facebook หากมีตัวเลือกนี้'}</p>
          </div>
        </div>}
      </dialog>
    </>
  );
}
