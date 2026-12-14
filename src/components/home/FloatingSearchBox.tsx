'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Calculator, ChevronDown, House, MapPin, Search, Wallet } from 'lucide-react';
import { DISTRICTS_LIST } from '@/data/locations';

const tabs = [
  { value: 'sale', label: 'ซื้อ' },
  { value: 'rent', label: 'เช่า' },
  { value: 'consignment', label: 'ขายฝาก / จำนอง' },
] as const;

type SearchTab = (typeof tabs)[number]['value'];

const fieldClass = 'relative min-w-0 rounded-xl border border-[#e1dfd9] bg-[#fdfcf9] hover:border-[#b59b68] focus-within:border-[#a17b3a]';
const labelClass = 'pointer-events-none absolute left-3 top-2 flex items-center gap-1.5 text-xs font-medium text-[#71562b]';
const selectClass = 'block min-h-16 w-full min-w-0 cursor-pointer appearance-none truncate rounded-xl bg-transparent pl-3 pr-8 pb-2 pt-7 text-sm font-medium text-navy-950 xl:text-base';
const arrowClass = 'pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-500';

export default function FloatingSearchBox() {
  const router = useRouter();
  const [tab, setTab] = useState<SearchTab>('sale');
  const [propertyType, setPropertyType] = useState<string>('all');
  const [district, setDistrict] = useState<string>('');
  const [maxPrice, setMaxPrice] = useState<string>('');

  function selectTab(nextTab: SearchTab) {
    if (nextTab === tab) return;
    setTab(nextTab);
    setMaxPrice('');
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams({ status: tab });
    if (propertyType && propertyType !== 'all') {
      params.set('type', propertyType);
    }
    if (district) {
      params.set('district', district);
    }
    if (maxPrice) {
      params.set('maxPrice', maxPrice);
    }

    router.push(`/properties?${params.toString()}`);
  }

  return (
    <div className="grid grid-cols-[1fr_auto] items-center rounded-[1.25rem] bg-white px-3 pb-4 shadow-[0_14px_40px_-16px_rgba(15,32,45,0.22)] ring-1 ring-black/5 min-[360px]:px-4 sm:px-6 sm:pb-6">
      <h2 id="home-search-title" className="sr-only">ค้นหาทรัพย์</h2>
      <div role="group" aria-label="เลือกซื้อ เช่า หรือขายฝาก" className="flex min-w-0 gap-1.5 min-[360px]:gap-3 sm:gap-8">
        {tabs.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => selectTab(value)}
            aria-pressed={tab === value}
            className={`min-h-12 min-w-11 cursor-pointer border-b-[3px] pt-1 text-sm font-semibold transition-colors sm:min-h-14 sm:text-base ${
              tab === value ? 'border-[#bb8d46] text-navy-950' : 'border-transparent text-slate-500 hover:text-navy-950'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <a href="#home-calculators" aria-label="เครื่องมือคำนวณ" title="เครื่องมือคำนวณ" className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg text-xs font-medium text-[#755628] hover:underline sm:gap-2 sm:text-sm">
        <Calculator className="size-[18px]" aria-hidden="true" />
        <span className="hidden min-[360px]:inline sm:hidden">คำนวณ</span>
        <span className="hidden sm:inline">เครื่องมือคำนวณ</span>
        <ArrowRight className="hidden size-4 sm:block" aria-hidden="true" />
      </a>

      {tab === 'consignment' ? (
        <div className="col-span-full mt-3 flex flex-col items-start gap-3 rounded-xl border border-[#eadfc9] bg-[#fdfaf4] p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <p className="text-sm leading-6 text-slate-700">สอบถามเงื่อนไขและขั้นตอนการขายฝากหรือจำนองอสังหาริมทรัพย์กับทีมงาน</p>
          <Link href="/sell" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-navy-950 px-4 py-2 text-sm font-semibold text-gold-300 hover:bg-navy-900">
            ปรึกษาเรื่องขายฝาก
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSearch} className="col-span-full mt-3 grid min-w-0 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-[1fr_1fr_1fr_0.67fr]">
          <div className={fieldClass}>
            <label htmlFor="home-search-type" className={labelClass}><House size={14} aria-hidden="true" /> ประเภททรัพย์</label>
            <select
              id="home-search-type"
              value={propertyType}
              onChange={(e) => setPropertyType(e.target.value)}
              className={selectClass}
            >
              <option value="all">ทุกประเภททรัพย์</option>
              <option value="house">บ้าน / ทาวน์โฮม / พูลวิลล่า</option>
              <option value="land">ที่ดิน</option>
              <option value="condo">คอนโด</option>
              <option value="commercial">อาคารพาณิชย์</option>
              <option value="investment">อสังหาฯ เพื่อการลงทุน</option>
            </select>
            <ChevronDown className={arrowClass} aria-hidden="true" />
          </div>

          <div className={fieldClass}>
            <label htmlFor="home-search-district" className={labelClass}><MapPin size={14} aria-hidden="true" /> ทำเล</label>
            <select
              id="home-search-district"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className={selectClass}
            >
              <option value="">ทุกทำเลในหาดใหญ่–สงขลา</option>
              {DISTRICTS_LIST.map((dist) => (
                <option key={dist} value={dist}>
                  {dist}
                </option>
              ))}
            </select>
            <ChevronDown className={arrowClass} aria-hidden="true" />
          </div>

          <div className={fieldClass}>
            <label htmlFor="home-search-budget" className={labelClass}><Wallet size={14} aria-hidden="true" /> งบประมาณ</label>
            <select
              id="home-search-budget"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              className={selectClass}
            >
              <option value="">ทุกช่วงราคา</option>
              {tab === 'sale' ? (
                <>
                  <option value="2000000">ไม่เกิน 2 ล้านบาท</option>
                  <option value="3500000">ไม่เกิน 3.5 ล้านบาท</option>
                  <option value="5000000">ไม่เกิน 5 ล้านบาท</option>
                  <option value="10000000">ไม่เกิน 10 ล้านบาท</option>
                  <option value="20000000">ไม่เกิน 20 ล้านบาท</option>
                </>
              ) : (
                <>
                  <option value="10000">ไม่เกิน 10,000 บาท/เดือน</option>
                  <option value="20000">ไม่เกิน 20,000 บาท/เดือน</option>
                  <option value="35000">ไม่เกิน 35,000 บาท/เดือน</option>
                  <option value="50000">ไม่เกิน 50,000 บาท/เดือน</option>
                </>
              )}
            </select>
            <ChevronDown className={arrowClass} aria-hidden="true" />
          </div>

          <button
            type="submit"
            className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0b2334] px-3 py-2 text-base font-semibold text-white transition-colors hover:bg-[#163b50]"
          >
            <Search size={19} className="text-[#f6d491]" aria-hidden="true" />
            ค้นหาทรัพย์
          </button>
        </form>
      )}
    </div>
  );
}
