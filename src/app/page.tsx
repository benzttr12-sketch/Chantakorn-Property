import { Calculator, ChevronDown, Compass } from 'lucide-react';
import HeroSection from '@/components/home/HeroSection';
import FeaturedProperties from '@/components/home/FeaturedProperties';
import LandValuationCTA from '@/components/home/LandValuationCTA';
import SmartPropertyMatchmaker from '@/components/home/SmartPropertyMatchmaker';
import FeaturedAgents from '@/components/home/FeaturedAgents';
import ContactCTA from '@/components/home/ContactCTA';
import HomeExperience from '@/components/home/HomeExperience';
import MortgageCalculator from '@/components/tools/MortgageCalculator';

export default function HomePage() {
  return (
    <HomeExperience>
      <HeroSection />
      <div data-home-reveal><FeaturedProperties /></div>

      <section id="completed-work" aria-labelledby="completed-work-title" className="scroll-mt-36 px-4 py-8 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <p className="text-sm font-semibold text-gold-700">Chantakorn Property</p>
          <h2 id="completed-work-title" className="mt-1 text-2xl font-semibold tracking-tight text-navy-950 sm:text-3xl">ผลงานล่าสุด</h2>
          <article className="mt-4 overflow-hidden rounded-3xl border border-[#e4ded1] bg-white shadow-sm sm:flex">
            <div className="flex min-w-0 flex-col justify-center bg-[#eee7d8] p-6 text-navy-950 sm:w-56 sm:shrink-0">
              <p className="text-sm font-medium">วันที่ปิดงาน</p>
              <time dateTime="2026-12-03" className="mt-2 block text-2xl font-bold">3 ธันวาคม 2569</time>
              <p className="mt-3 text-sm font-semibold text-gold-700">ปิดงานเรียบร้อย</p>
            </div>
            <div className="min-w-0 flex-1 p-5 sm:p-7">
              <h3 className="text-xl font-bold text-navy-950 sm:text-2xl">ปิดงานรวดเร็ว ดูแลทุกขั้นตอน</h3>
              <p className="mt-2 leading-relaxed text-slate-600">อีกหนึ่งผลงานที่ดำเนินการสำเร็จเรียบร้อย พร้อมให้คำปรึกษาด้านอสังหาริมทรัพย์และประสานงานตามความเหมาะสมของแต่ละกรณี</p>
              <a href="https://lin.ee/NMSe28T3" target="_blank" rel="noreferrer" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-navy-950 px-4 py-2 text-sm font-bold text-[#efe3cb] hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-600">ติดต่อขอคำปรึกษาทาง LINE</a>
            </div>
          </article>
        </div>
      </section>

      <section
        id="home-calculators"
        aria-labelledby="home-calculators-title"
        className="scroll-mt-36 px-4 py-8 sm:px-6 md:py-10 lg:px-8"
      >
        <div className="mx-auto max-w-7xl rounded-3xl border border-[#e4ded1] bg-[#eeeadf] p-3 sm:p-7">
          <h2 id="home-calculators-title" className="text-2xl font-semibold tracking-tight text-navy-950 sm:text-3xl">
            เครื่องมือคำนวณ
          </h2>
          <div className="mt-5 grid gap-3 lg:grid-cols-2">
            <LandValuationCTA />
            <details className="group min-w-0 rounded-2xl border border-[#ddd6c7] bg-white shadow-sm lg:open:col-span-2">
              <summary className="flex min-h-20 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3.5 hover:bg-gold-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-600 sm:px-5 [&::-webkit-details-marker]:hidden">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#f1eadc] text-[#7b5c28]">
                  <Calculator size={20} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-navy-950">คำนวณขายฝาก–จำนอง</span>
                  <span className="mt-0.5 block text-sm text-slate-600">ประมาณวงเงิน ดอกเบี้ย และค่าธรรมเนียม</span>
                </span>
                <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-gold-700 group-open:rotate-180" />
              </summary>
              <div className="px-2 pb-2 sm:px-4 sm:pb-4">
                <MortgageCalculator initialPrice={3500000} compact />
              </div>
            </details>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-7xl px-4 pb-10 sm:px-6 md:pb-14 lg:px-8">
        <details id="home-matchmaker" className="group rounded-2xl border border-[#e4ded1] bg-white">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-navy-950 hover:bg-gold-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-600 sm:px-5 [&::-webkit-details-marker]:hidden">
            <Compass size={18} aria-hidden="true" className="shrink-0 text-gold-700" />
            <span className="flex-1">ช่วยเลือกทรัพย์ตามทำเลและงบ</span>
            <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-gold-700 group-open:rotate-180" />
          </summary>
          <SmartPropertyMatchmaker />
        </details>
      </div>

      <FeaturedAgents />
      <ContactCTA />
    </HomeExperience>
  );
}
