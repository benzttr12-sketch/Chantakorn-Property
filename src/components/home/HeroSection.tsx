import Image from 'next/image';
import Link from 'next/link';
import { ArrowDown, ArrowUpRight, Sunrise } from 'lucide-react';
import tropicalHome from '@/assets/images/tropical-home-hero.webp';
import ScrollVideoHero from '@/components/ui/ScrollVideoHero';
import FloatingSearchBox from './FloatingSearchBox';

const heroVideo = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/videos/chantakorn-home-reveal.mp4`;

export default function HeroSection() {
  return (
    <section aria-labelledby="home-hero-title" className="home-hero">
      <ScrollVideoHero
        videoSrc={heroVideo}
        poster={
          <Image
            src={tropicalHome}
            alt=""
            fill
            priority
            placeholder="blur"
            sizes="(min-width: 900px) 54vw, 100vw"
            className="object-cover object-[68%_center]"
          />
        }
      >
        <div className="relative mx-auto w-full max-w-7xl px-4 pb-[4.75rem] pt-20 min-[360px]:px-5 min-[360px]:pt-24 sm:px-6 sm:pb-32 sm:pt-14 lg:px-8 lg:pt-16">
          <p className="hero-reveal mb-3 flex items-center gap-3 text-[10px] font-medium tracking-[0.24em] text-[#ebcd93] sm:mb-4 sm:text-xs">
            <Sunrise className="size-6" strokeWidth={1.4} aria-hidden="true" />
            <span className="h-px w-8 bg-current/70" aria-hidden="true" />
            CHANTAKORN PROPERTY
          </p>
          <h1 id="home-hero-title" className="hero-reveal hero-reveal-heading text-[clamp(2rem,9.6vw,3.5rem)] font-semibold leading-[1.24] tracking-[-0.035em] text-white min-[900px]:text-[clamp(2.55rem,4.55vw,4rem)]">
            บ้านและที่ดิน<br />
            <span className="hero-reveal hero-reveal-accent inline-block text-[#f6d8a1]">หาดใหญ่–สงขลา</span>
          </h1>
          <p className="hero-reveal hero-reveal-description mt-3 max-w-sm text-pretty text-sm leading-relaxed text-white/90 sm:mt-4 sm:text-base lg:text-lg">
            เลือกซื้อ เช่า หรือฝากขายกับทีมงานในพื้นที่
          </p>
          <div className="hero-reveal hero-reveal-actions mt-5 flex flex-wrap gap-1.5 min-[360px]:gap-2.5 sm:mt-7 sm:gap-3">
            <a href="#home-properties" className="hero-cta hero-cta-primary inline-flex min-h-12 items-center justify-center gap-1.5 rounded-full sm:gap-2 bg-[#f3d298] px-2 text-sm font-semibold text-[#092532] hover:bg-[#ffe6b9] min-[360px]:px-4 sm:px-6 sm:text-base">
              ดูทรัพย์แนะนำ <ArrowDown size={17} aria-hidden="true" />
            </a>
            <Link href="/sell" className="hero-cta inline-flex min-h-12 items-center justify-center gap-1.5 rounded-full sm:gap-2 border border-white/45 bg-white/5 px-2 text-sm font-medium text-white hover:border-white hover:bg-white/10 min-[360px]:px-4 sm:px-6 sm:text-base">
              ฝากขายกับเรา <ArrowUpRight size={17} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </ScrollVideoHero>

      <section id="home-search" tabIndex={-1} aria-labelledby="home-search-title" className="hero-reveal hero-reveal-search relative z-10 mx-auto -mt-10 max-w-7xl scroll-mt-8 rounded-3xl px-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#a17b3a] sm:-mt-20 sm:px-6 lg:px-8">
        <FloatingSearchBox />
      </section>
    </section>
  );
}
