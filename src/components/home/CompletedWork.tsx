'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, MessageCircle } from 'lucide-react';
import { dataBackend } from '@/lib/backend';
import { INITIAL_PORTFOLIO, parsePortfolio, portfolioDate, publishedPortfolio, type PortfolioItem } from '@/lib/portfolio';
import { DEFAULT_OFFICIAL_LINE_URL } from '@/lib/utils';

type LoadResult =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; items: PortfolioItem[] };

// Preview GET /api/portfolio serves the bundled portfolio without accessing production.
const usesDemoPortfolio = dataBackend === 'local' || process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true' ||
  process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview';

export default function CompletedWork({ fullPage = false }: { fullPage?: boolean }) {
  const [portfolio, setPortfolio] = useState<LoadResult>(() => usesDemoPortfolio
    ? { status: 'ready', items: publishedPortfolio(INITIAL_PORTFOLIO) }
    : { status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (usesDemoPortfolio) return;
    const controller = new AbortController();
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
    fetch(`${basePath}/api/portfolio`, { cache: 'no-store', credentials: 'omit', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const body = await response.json();
        const state = parsePortfolio({ revision: 0, items: body.items });
        if (!state) throw new Error();
        if (!controller.signal.aborted) setPortfolio({ status: 'ready', items: publishedPortfolio(state) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setPortfolio({ status: 'error' });
      });
    return () => controller.abort();
  }, [attempt]);

  const Heading = fullPage ? 'h1' : 'h2';
  const CardHeading = fullPage ? 'h2' : 'h3';
  const items = portfolio.status === 'ready' ? portfolio.items : [];
  const visibleItems = fullPage ? items : items.slice(0, 4);
  const empty = portfolio.status === 'ready' && !items.length;

  return (
    <section id="completed-work" aria-labelledby="completed-work-title" className={`scroll-mt-36 ${fullPage ? 'py-10 sm:py-14' : 'border-y border-[#eae5da] bg-[#fffcf6] py-8 sm:py-10'}`}>
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Heading id="completed-work-title" className={fullPage ? 'text-3xl font-bold tracking-tight text-navy-950 sm:text-4xl' : 'home-section-title'}>
            {fullPage ? 'ผลงาน' : 'ผลงานล่าสุด'}
          </Heading>
          {!fullPage && (
            <Link href="/portfolio" className="home-section-link">
              ดูผลงานทั้งหมด <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </div>

        {(portfolio.status !== 'ready' || empty) && (
          <div className="rounded-2xl border border-[#e4ded1] bg-white p-5 text-sm text-slate-700">
            <p role="status">
              {portfolio.status === 'loading' && 'กำลังโหลดผลงาน…'}
              {portfolio.status === 'error' && 'โหลดผลงานไม่สำเร็จ'}
              {empty && 'ยังไม่มีผลงานที่เผยแพร่'}
            </p>
            {portfolio.status === 'error' && (
              <button
                type="button"
                onClick={() => {
                  setPortfolio({ status: 'loading' });
                  setAttempt(value => value + 1);
                }}
                className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-[#d6b77b] px-4 font-semibold text-navy-950 hover:bg-gold-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-600"
              >
                ลองอีกครั้ง
              </button>
            )}
          </div>
        )}

        {visibleItems.length > 0 && (
          <div className={`grid gap-4 ${visibleItems.length > 1 ? 'lg:grid-cols-2' : ''}`}>
            {visibleItems.map(item => (
              <article key={item.id} className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-[#e4ded1] bg-white shadow-sm sm:flex-row">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0b2334] px-5 py-4 text-[#ffe1a3] sm:w-48 sm:shrink-0 sm:flex-col sm:items-start sm:justify-center sm:p-6">
                  <p className="flex items-center gap-2 text-xs font-semibold">
                    <CheckCircle2 size={17} aria-hidden="true" className="shrink-0 text-gold-300" />
                    ปิดงานเรียบร้อย
                  </p>
                  <time dateTime={item.completedOn} className="text-sm font-semibold text-white sm:text-lg">{portfolioDate(item.completedOn)}</time>
                </div>
                <div className="min-w-0 flex-1 p-5 sm:p-6">
                  <CardHeading className="text-xl font-bold text-navy-950 [overflow-wrap:anywhere]">{item.title}</CardHeading>
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-600 [overflow-wrap:anywhere]">{item.description}</p>
                </div>
              </article>
            ))}
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-3">
          <a
            href={DEFAULT_OFFICIAL_LINE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-navy-950 px-4 py-2 text-sm font-bold text-[#efe3cb] hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-600"
          >
            <MessageCircle size={18} aria-hidden="true" className="shrink-0" /> ติดต่อขอคำปรึกษาทาง LINE
          </a>
        </div>
      </div>
    </section>
  );
}
