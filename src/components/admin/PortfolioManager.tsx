'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Plus, RefreshCw } from 'lucide-react';
import { parsePortfolio, portfolioDate, PORTFOLIO_LIMITS, type PortfolioItem, type PortfolioState } from '@/lib/portfolio';
import { fetchStaffApi } from '@/lib/staff-api';

type LoadedPortfolio = { state: PortfolioState; readOnly: boolean };

const secondaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-navy-950 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-950 disabled:opacity-50';
const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-navy-950 px-4 py-2 text-sm font-bold text-white hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-950 disabled:opacity-50';
const field = 'mt-2 block min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-navy-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-950';

function portfolioRequest(admin: boolean, options: RequestInit) {
  const url = new URL(window.location.origin);
  url.pathname = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/portfolio`;
  if (admin) url.searchParams.set('admin', '1');
  return fetchStaffApi(url, { ...options, cache: 'no-store', redirect: 'error' });
}

function requestError(status: number, fallback: string): string {
  if (status === 401) return 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง';
  if (status === 403) return 'บัญชีนี้ไม่มีสิทธิ์ดำเนินการ หรือระบบนี้เปิดให้อ่านอย่างเดียว';
  if (status === 400) return 'กรุณาตรวจสอบวันที่ ชื่อ และรายละเอียดของผลงาน';
  if (status === 413) return 'ข้อมูลผลงานรวมเกินขนาดที่บันทึกได้';
  return fallback;
}

export default function PortfolioManager() {
  const [portfolio, setPortfolio] = useState<LoadedPortfolio | null>(null);
  const [editor, setEditor] = useState<PortfolioItem | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const saveRequest = useRef<AbortController | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const editorId = editor?.id;

  useEffect(() => {
    const controller = new AbortController();
    const fallback = 'โหลดผลงานไม่สำเร็จ กรุณาลองอีกครั้ง';

    async function loadPortfolio() {
      try {
        const response = await portfolioRequest(true, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            setPortfolio(null);
            setEditor(null);
            setDeleteId(null);
          }
          setError(requestError(response.status, fallback));
          return;
        }
        const payload: unknown = await response.json();
        const state = parsePortfolio(payload);
        const readOnly = (payload as { readOnly?: unknown } | null)?.readOnly;
        if (!state || typeof readOnly !== 'boolean') throw new Error(fallback);
        if (controller.signal.aborted) return;

        setPortfolio({ state, readOnly });
        setEditor(null);
        setDeleteId(null);
        setConflict(false);
      } catch {
        if (!controller.signal.aborted) setError(fallback);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadPortfolio();
    return () => controller.abort();
  }, [loadAttempt]);

  useEffect(() => () => saveRequest.current?.abort(), []);
  useEffect(() => {
    if (editorId) titleInput.current?.focus();
  }, [editorId]);
  useEffect(() => {
    if (deleteId) cancelDelete.current?.focus();
  }, [deleteId]);

  const reload = () => {
    setLoading(true);
    setError('');
    setMessage('');
    setLoadAttempt((attempt) => attempt + 1);
  };

  async function save(items: PortfolioItem[], success: string) {
    if (!portfolio || portfolio.readOnly || conflict || loading || saveRequest.current) return;
    const candidate = parsePortfolio({ revision: portfolio.state.revision, items });
    setMessage('');
    if (!candidate) {
      setError('กรุณาตรวจสอบวันที่ ชื่อ และรายละเอียดของผลงาน');
      return;
    }

    const controller = new AbortController();
    const fallback = 'บันทึกผลงานไม่สำเร็จ กรุณาลองอีกครั้ง';
    saveRequest.current = controller;
    setSaving(true);
    setError('');
    try {
      const response = await portfolioRequest(false, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(candidate),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 409) {
        setConflict(true);
        setError('มีการแก้ไขผลงานจากอีกหน้าต่าง กรุณาโหลดข้อมูลล่าสุดก่อนบันทึก');
        return;
      }
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setPortfolio(null);
          setEditor(null);
          setDeleteId(null);
        }
        setError(requestError(response.status, fallback));
        return;
      }

      const state = parsePortfolio(await response.json());
      if (!state) throw new Error(fallback);
      if (controller.signal.aborted) return;
      setPortfolio({ state, readOnly: false });
      setEditor(null);
      setDeleteId(null);
      setMessage(success);
    } catch {
      if (!controller.signal.aborted) setError(fallback);
    } finally {
      saveRequest.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  function openEditor(item: PortfolioItem) {
    setEditor({ ...item });
    setError('');
    setMessage('');
  }

  function saveEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!portfolio || !editor) return;
    const items = portfolio.state.items;
    const nextItems = items.some((item) => item.id === editor.id)
      ? items.map((item) => item.id === editor.id ? editor : item)
      : [...items, editor];
    void save(nextItems, 'บันทึกผลงานแล้ว');
  }

  const items = portfolio?.state.items ?? [];
  const sortedItems = [...items].sort((left, right) => right.completedOn.localeCompare(left.completedOn) || left.id.localeCompare(right.id));
  const readOnly = portfolio?.readOnly === true;
  const canWrite = Boolean(portfolio) && !readOnly && !loading && !saving && !conflict;
  const actionPending = Boolean(editor || deleteId);
  const atLimit = items.length >= PORTFOLIO_LIMITS.items;

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy-950 sm:text-3xl">จัดการผลงาน</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">เพิ่มและแก้ไขผลงานที่ปิดแล้ว รายการที่เผยแพร่จะแสดงบนหน้าแรกและหน้าผลงาน</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/portfolio" className={secondaryButton}>
            ดูหน้าผลงาน <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <button type="button" onClick={reload} disabled={loading || saving || (actionPending && !conflict)} className={secondaryButton}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> โหลดข้อมูลล่าสุด
          </button>
          {!readOnly && (
            <button
              type="button"
              disabled={!canWrite || actionPending || atLimit}
              onClick={() => openEditor({ id: crypto.randomUUID(), title: '', description: '', completedOn: '', published: false })}
              className={primaryButton}
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> เพิ่มผลงาน
            </button>
          )}
        </div>
      </header>

      {loading && <p role="status" className="text-sm text-slate-600">กำลังโหลดผลงาน…</p>}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {conflict && editor && <p className="text-sm text-slate-600">การโหลดข้อมูลล่าสุดจะล้างข้อมูลที่ยังไม่ได้บันทึก</p>}
      {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{message}</p>}
      {readOnly && <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">สภาพแวดล้อมนี้เปิดให้อ่านอย่างเดียว</p>}

      {editor && (
        <form onSubmit={saveEditor} aria-labelledby="portfolio-editor-title" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 id="portfolio-editor-title" className="text-lg font-bold text-navy-950">{items.some((item) => item.id === editor.id) ? 'แก้ไขผลงาน' : 'เพิ่มผลงานใหม่'}</h2>
          <fieldset disabled={saving || loading} className="mt-4 min-w-0 space-y-4">
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
              <label className="min-w-0 text-sm font-semibold">
                ชื่อผลงาน
                <input ref={titleInput} required maxLength={PORTFOLIO_LIMITS.title} className={field} value={editor.title} onChange={(event) => setEditor({ ...editor, title: event.target.value })} />
              </label>
              <label className="min-w-0 text-sm font-semibold">
                วันที่ปิดงาน
                <input type="date" required min={PORTFOLIO_LIMITS.firstDate} max={PORTFOLIO_LIMITS.lastDate} className={field} value={editor.completedOn} onChange={(event) => setEditor({ ...editor, completedOn: event.target.value })} />
              </label>
            </div>
            <div>
              <label htmlFor="portfolio-description" className="text-sm font-semibold">รายละเอียด</label>
              <textarea id="portfolio-description" required rows={5} maxLength={PORTFOLIO_LIMITS.description} aria-describedby="portfolio-description-help" className={`${field} resize-y`} value={editor.description} onChange={(event) => setEditor({ ...editor, description: event.target.value })} />
              <p id="portfolio-description-help" className="mt-2 text-xs leading-relaxed text-slate-600">กรอกเฉพาะข้อความที่เผยแพร่ได้ หลีกเลี่ยงชื่อ เบอร์โทรศัพท์ และข้อมูลที่ระบุตัวลูกค้า</p>
            </div>
            <label className="flex min-h-11 w-fit items-center gap-3 text-sm font-semibold">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-navy-950" checked={editor.published} onChange={(event) => setEditor({ ...editor, published: event.target.checked })} />
              เผยแพร่บนเว็บไซต์
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={!canWrite} className={primaryButton}>{saving ? 'กำลังบันทึก…' : 'บันทึกผลงาน'}</button>
              <button type="button" className={secondaryButton} onClick={() => setEditor(null)}>ยกเลิก</button>
            </div>
          </fieldset>
        </form>
      )}

      {portfolio && (
        <section aria-labelledby="portfolio-list-title" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-4 sm:px-6">
            <h2 id="portfolio-list-title" className="text-base font-bold text-navy-950">รายการผลงาน</h2>
            <p className="text-sm text-slate-600">{items.length} / {PORTFOLIO_LIMITS.items} รายการ</p>
          </div>
          {!items.length ? (
            <p className="p-6 text-center text-sm text-slate-600">ยังไม่มีผลงาน</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {sortedItems.map((item) => (
                <li key={item.id} className="px-4 py-5 sm:px-6">
                  <article className="flex flex-col gap-3 xl:flex-row xl:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <time dateTime={item.completedOn} className="text-slate-600">{portfolioDate(item.completedOn)}</time>
                        <span className={`rounded-full px-2.5 py-1 font-semibold ${item.published ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>
                          {item.published ? 'เผยแพร่แล้ว' : 'ฉบับร่าง'}
                        </span>
                      </div>
                      <h3 className="mt-2 text-base font-bold break-words text-navy-950">{item.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-line text-slate-600">{item.description}</p>
                    </div>
                    {!readOnly && deleteId !== item.id && (
                      <div className="flex shrink-0 flex-wrap items-start gap-2">
                        <button type="button" disabled={!canWrite || actionPending} onClick={() => openEditor(item)} className={secondaryButton}>แก้ไข</button>
                        <button
                          type="button"
                          disabled={!canWrite || actionPending}
                          onClick={() => void save(
                            items.map((entry) => entry.id === item.id ? { ...entry, published: !item.published } : entry),
                            item.published ? 'ยกเลิกการเผยแพร่ผลงานแล้ว' : 'เผยแพร่ผลงานแล้ว',
                          )}
                          className={secondaryButton}
                        >
                          {item.published ? 'ยกเลิกเผยแพร่' : 'เผยแพร่'}
                        </button>
                        <button type="button" disabled={!canWrite || actionPending} onClick={() => {
                          setDeleteId(item.id);
                          setError('');
                          setMessage('');
                        }} className={`${secondaryButton} text-red-800`}>ลบ</button>
                      </div>
                    )}
                  </article>
                  {deleteId === item.id && (
                    <div role="group" aria-label="ยืนยันการลบผลงาน" className="mt-4 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between">
                      <p className="min-w-0 break-words">ต้องการลบผลงาน “{item.title}” ใช่หรือไม่</p>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <button type="button" ref={cancelDelete} disabled={saving || loading} onClick={() => setDeleteId(null)} className={secondaryButton}>ยกเลิก</button>
                        <button type="button" disabled={!canWrite} onClick={() => void save(items.filter((entry) => entry.id !== item.id), 'ลบผลงานแล้ว')} className="min-h-11 rounded-xl bg-red-800 px-4 py-2 text-sm font-bold text-white hover:bg-red-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800 disabled:opacity-50">ยืนยันการลบ</button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
