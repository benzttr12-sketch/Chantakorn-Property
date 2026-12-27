import { connection } from 'next/server';
import { Calculator, ChevronDown, Compass } from 'lucide-react';
import HeroSection from '@/components/home/HeroSection';
import FeaturedProperties from '@/components/home/FeaturedProperties';
import CompletedWork from '@/components/home/CompletedWork';
import LandValuationCTA from '@/components/home/LandValuationCTA';
import SmartPropertyMatchmaker from '@/components/home/SmartPropertyMatchmaker';
import FeaturedAgents from '@/components/home/FeaturedAgents';
import ContactCTA from '@/components/home/ContactCTA';
import HomeExperience from '@/components/home/HomeExperience';
import MortgageCalculator from '@/components/tools/MortgageCalculator';

// Preview origins can vary per branch. Use the existing anonymous, published-only
// reader there, leaving production and static exports on their usual data path.
async function previewListings() {
  if (process.env.VERCEL_ENV !== 'preview' || process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true' ||
      process.env.NEXT_PUBLIC_PROPERTY_STORAGE_BACKEND !== 'cloudflare') return undefined;

  await connection();
  const { listPublishedProperties } = await import('@/lib/server-property-catalog');
  try {
    const rows = await listPublishedProperties(200);
    // Never present a bounded slice as the complete catalog.
    if (rows.length < 200) return rows.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  } catch {
    // Fall back to the usual client request and its retry control.
    return undefined;
  }
}

export default async function HomePage() {
  const initialProperties = await previewListings();
  return (
    <HomeExperience>
      <HeroSection />
      <div data-home-reveal><FeaturedProperties initialProperties={initialProperties} /></div>

      <CompletedWork />

      <section
        id="home-calculators"
        aria-labelledby="home-calculators-title"
        className="mx-auto w-full max-w-7xl scroll-mt-36 px-4 pt-8 sm:px-6 md:pt-10 lg:px-8"
      >
        <h2 id="home-calculators-title" className="home-section-title">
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
      </section>

      <div className="mx-auto mt-3 w-full max-w-7xl px-4 pb-8 sm:px-6 md:pb-10 lg:px-8">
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
