import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, MapPin } from 'lucide-react';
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
            sizes="100vw"
            className="object-cover object-[68%_center]"
          />
        }
      >
        <div className="mx-auto w-full max-w-7xl px-4 pb-16 pt-16 min-[360px]:px-5 sm:px-6 sm:pb-28 sm:pt-14 lg:px-8 lg:pt-16">
          <p className="hero-reveal mb-3 flex items-center gap-2 text-sm font-medium tracking-wide text-[#ffe2a8] sm:mb-4 sm:text-base">
            <span className="h-px w-9 bg-current" aria-hidden="true" />
            <MapPin className="size-4" aria-hidden="true" />
            หาดใหญ่ · สงขลา
          </p>
          <h1 id="home-hero-title" className="hero-reveal hero-reveal-heading text-[clamp(2.25rem,10vw,3.25rem)] font-semibold leading-[1.22] tracking-tight text-white sm:text-[clamp(3rem,5.25vw,4.75rem)]">
            บ้านที่ใช่<br />
            <span className="hero-reveal hero-reveal-accent inline-block text-[#ffe1a3]">ในทำเลที่คุณรัก</span>
          </h1>
          <p className="hero-reveal hero-reveal-description mt-3 text-balance text-sm leading-relaxed text-white/95 sm:mt-4 sm:max-w-lg sm:text-base lg:text-lg">
            ซื้อ ขาย เช่า บ้าน ที่ดิน และคอนโด <span className="inline-block">กับทีมงานในพื้นที่</span>
          </p>
          <div className="hero-reveal hero-reveal-actions mt-5 flex flex-wrap items-center gap-3 min-[360px]:gap-5 sm:mt-7 sm:gap-7">
            <Link href="/properties" className="hero-cta hero-cta-primary inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#f6d491] px-3 text-sm font-semibold text-navy-950 hover:bg-[#ffe6b9] min-[360px]:px-4 sm:px-6 sm:text-base">
              ดูทรัพย์ทั้งหมด <ArrowUpRight className="size-[18px]" aria-hidden="true" />
            </Link>
            <Link href="/sell" className="inline-flex min-h-12 items-center gap-1 rounded-md text-sm font-medium text-white underline decoration-white/60 underline-offset-[6px] hover:decoration-white sm:text-base">
              ฝากขายกับเรา <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </ScrollVideoHero>

      <section id="home-search" tabIndex={-1} aria-labelledby="home-search-title" className="hero-reveal hero-reveal-search relative mx-auto -mt-9 max-w-7xl scroll-mt-8 rounded-3xl px-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#a17b3a] sm:-mt-16 sm:px-6 lg:px-8">
        <FloatingSearchBox />
      </section>
    </section>
  );
}
