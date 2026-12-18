import Link from 'next/link';
import { ArrowUpRight, MessageCircle, Phone } from 'lucide-react';
import { DEFAULT_OFFICIAL_LINE_URL, DEFAULT_OFFICIAL_PHONE } from '@/lib/utils';

export default function ContactCTA() {
  return (
    <section id="booking-section" aria-labelledby="home-contact-title" className="scroll-mt-36 px-4 pb-10 sm:px-6 md:pb-14 lg:px-8">
      <div className="relative isolate mx-auto flex max-w-[76rem] flex-wrap items-center justify-between gap-6 overflow-hidden rounded-[1.75rem] bg-[#082937] px-6 py-9 sm:px-10 sm:py-12 lg:px-14">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -bottom-80 -z-10 size-[44rem] rounded-full border border-[#cfad6b]/30 shadow-[0_0_0_26px_#082937,0_0_0_27px_#cfad6b36,0_0_0_53px_#082937,0_0_0_54px_#cfad6b24]" />
        <div>
          <p className="mb-3 text-xs font-medium tracking-[0.2em] text-[#ebcd93]">CHANTAKORN PROPERTY</p>
          <h2 id="home-contact-title" className="text-2xl font-semibold leading-snug text-white sm:text-3xl">สนใจทรัพย์หรือต้องการนัดชม?</h2>
          <p className="mt-2 text-sm leading-relaxed text-white/80 sm:text-base">ส่งรหัสทรัพย์หรือบอกทำเลและงบประมาณกับทีมงานได้เลย</p>
          <Link href="/contact" className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[#f4d79c] hover:underline">
            ช่องทางติดต่อทั้งหมด <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <a href={DEFAULT_OFFICIAL_LINE_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-12 grow items-center justify-center gap-2 rounded-full bg-[#f3d298] px-6 py-3 text-sm font-semibold text-[#092532] hover:bg-[#ffe6b9]">
            <MessageCircle size={18} aria-hidden="true" /> คุยทาง LINE
          </a>
          <a href={`tel:${DEFAULT_OFFICIAL_PHONE.replace(/[^+0-9]/g, '')}`} className="inline-flex min-h-12 grow items-center justify-center gap-2 rounded-full border border-white/50 bg-[#092b39] px-5 py-3 text-sm font-medium text-white hover:border-white">
            <Phone size={16} aria-hidden="true" /> {DEFAULT_OFFICIAL_PHONE}
          </a>
        </div>
      </div>
    </section>
  );
}
