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
            sizes="(min-width: 900px) 78vw, 100vw"
            className="object-cover object-[68%_center]"
          />
        }
      >
        <div className="relative mx-auto w-full max-w-7xl px-4 pb-24 pt-10 min-[360px]:px-5 sm:px-6 sm:pb-32 sm:pt-11 lg:px-8">
          <p className="hero-reveal mb-2 flex items-center gap-2.5 text-[10px] font-medium tracking-[0.22em] text-[#ffe2a7] sm:mb-3 sm:text-xs">
            <Sunrise className="size-5 sm:size-6" strokeWidth={1.5} aria-hidden="true" />
            <span className="h-px w-7 bg-current/70" aria-hidden="true" />
            CHANTAKORN PROPERTY
          </p>
          <h1 id="home-hero-title" className="hero-reveal hero-reveal-heading text-[clamp(2rem,9.2vw,3rem)] font-semibold leading-[1.22] tracking-[-0.035em] text-white lg:text-[clamp(3rem,4.3vw,3.75rem)]">
            บ้านและที่ดิน<br />
            <span className="hero-reveal hero-reveal-accent inline-block text-[#ffdc9e]">หาดใหญ่–สงขลา</span>
          </h1>
          <div className="hero-reveal hero-reveal-actions mt-4 flex flex-wrap items-center gap-3 sm:mt-5 sm:gap-6">
            <a href="#home-properties" className="hero-cta hero-cta-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#f6d394] px-4 text-sm font-semibold text-[#092532] hover:bg-[#ffe6b9] sm:min-h-12 sm:px-6 sm:text-base">
              ดูทรัพย์แนะนำ <ArrowDown size={17} aria-hidden="true" />
            </a>
            <Link href="/sell" className="hero-cta inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-1 text-sm font-medium text-white underline-offset-[6px] hover:underline sm:text-base">
              ฝากขายกับเรา <ArrowUpRight size={17} className="text-[#ffdc9e]" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </ScrollVideoHero>

      <section id="home-search" tabIndex={-1} aria-labelledby="home-search-title" className="hero-reveal hero-reveal-search relative z-10 mx-auto -mt-16 max-w-7xl scroll-mt-8 rounded-2xl px-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#a17b3a] sm:-mt-24 sm:px-6 lg:px-8">
        <FloatingSearchBox />
      </section>
    </section>
  );
}
