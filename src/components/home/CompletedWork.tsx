'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, MessageCircle } from 'lucide-react';
import { apiUrl } from '@/lib/api-url';
import { dataBackend } from '@/lib/backend';
import { INITIAL_PORTFOLIO, parsePortfolio, portfolioDate, publishedPortfolio, type PortfolioItem } from '@/lib/portfolio';

export default function CompletedWork() {
  const [items, setItems] = useState<PortfolioItem[]>(() => dataBackend === 'local' ? publishedPortfolio(INITIAL_PORTFOLIO) : []);
  useEffect(() => {
    if (dataBackend === 'local') return;
    const controller = new AbortController();
    fetch(apiUrl('/api/portfolio'), { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const body = await response.json();
        const state = parsePortfolio({ revision: 0, items: body.items });
        if (!state) throw new Error();
        if (!controller.signal.aborted) setItems(publishedPortfolio(state));
      })
      .catch(() => { if (!controller.signal.aborted) setItems([]); });
    return () => controller.abort();
  }, []);
  if (!items.length) return null;
  return (
    <section id="completed-work" aria-labelledby="completed-work-title" className="scroll-mt-36 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-5">
          <p className="text-xs font-bold tracking-widest text-gold-700">CHANTAKORN PROPERTY</p>
          <h2 id="completed-work-title" className="mt-2 text-2xl font-bold tracking-tight text-navy-950 sm:text-3xl">ผลงานล่าสุด</h2>
          <p className="mt-2 text-sm text-slate-600">ใส่ใจรายละเอียด พร้อมให้คำปรึกษา</p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {items.map(item => (
            <article key={item.id} className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-[#e4ded1] bg-white shadow-sm sm:flex-row">
              <div className="flex flex-col justify-center gap-2 bg-navy-950 p-5 text-[#efe3cb] sm:w-48 sm:shrink-0">
                <CheckCircle2 size={24} aria-hidden="true" className="text-gold-300" />
                <p className="text-xs font-semibold">ปิดงานเรียบร้อย</p>
                <time dateTime={item.completedOn} className="text-lg font-bold">{portfolioDate(item.completedOn)}</time>
              </div>
              <div className="min-w-0 flex-1 p-5 sm:p-6">
                <h3 className="break-words text-xl font-bold text-navy-950">{item.title}</h3>
                <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-slate-600">{item.description}</p>
              </div>
            </article>
          ))}
        </div>
        <a href="https://lin.ee/NMSe28T3" target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-navy-950 px-5 py-2 text-sm font-bold text-[#efe3cb] hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-600"><MessageCircle size={18} aria-hidden="true" /> ติดต่อขอคำปรึกษาทาง LINE</a>
      </div>
    </section>
  );
}
