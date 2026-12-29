'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowDown, ArrowDownRight, ArrowUpRight, Search } from 'lucide-react';
import tropicalHome from '@/assets/images/tropical-home-hero.webp';
import skyline from '@/assets/images/hatyai_city_landmark_1790581484854.jpg';
import landscape from '@/assets/images/cat_songkhla_prime_land_1790581919335.jpg';
import ScrollVideoHero from '@/components/ui/ScrollVideoHero';
import { propertyHref } from '@/components/properties/property-link';
import { toPropertyThumbUrl } from '@/lib/cloudflare-media-url';
import { landLabel } from '@/lib/consignment-input';
import { formatPrice } from '@/lib/utils';
import type { Property } from '@/lib/types';
import FloatingSearchBox from './FloatingSearchBox';
import styles from './HeroSection.module.css';

const heroVideo = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/videos/chantakorn-home-reveal`;

const chapters = [
  {
    category: 'all', label: 'เริ่มต้น', kicker: 'CHANTAKORN PROPERTY',
    heading: 'บ้านและที่ดิน', accent: 'หาดใหญ่–สงขลา',
    caption: 'คุณอยากอยู่ใกล้เมือง หรือมีที่กว้างไว้ปลูกบ้านเอง?',
    action: 'ดูทรัพย์แนะนำ', image: tropicalHome,
  },
  {
    category: 'house', label: 'บ้านในเมือง', kicker: 'HAT YAI',
    heading: 'ถ้าอยากอยู่', accent: 'ในเมืองหาดใหญ่',
    caption: 'จากบ้านไปที่ทำงานหรือโรงเรียนลูก คุณอยากใช้เวลากี่นาที?',
    action: 'ดูบ้านทั้งหมด', image: skyline,
  },
  {
    category: 'land', label: 'ที่ดิน', kicker: 'SONGKHLA',
    heading: 'หรืออยากมี', accent: 'สวนข้างบ้าน',
    caption: 'เลือกที่ดินให้พอทั้งบ้าน ทางรถเข้า และมุมเล็ก ๆ ไว้ปลูกผัก',
    action: 'ดูที่ดินทั้งหมด', image: landscape,
  },
] as const;

// Keep an actual listing in its own frame, separate from the editorial backdrop.
function ListingLink({ property }: { property: Property }) {
  const [failed, setFailed] = useState(false);
  const cover = property.cover_image || property.images?.[0];
  const area = property.land_size > 0 ? landLabel(property.land_size).replace(/(\d) /g, '$1\u00a0') : '';
  const location = [property.subdistrict, property.district].filter(Boolean).join(' · ');
  return (
    <Link href={propertyHref(property)} className={styles.listing} prefetch={false}>
      {cover && !failed && (
        <Image src={toPropertyThumbUrl(cover)} alt="" width={88} height={80} unoptimized onError={() => setFailed(true)} />
      )}
      <span>
        <small>{property.property_type === 'land' ? 'ขายที่ดิน' : 'ขายบ้าน'}{area && ` · ${area}`}</small>
        <strong>{property.price > 0 ? formatPrice(property.price, property.status) : 'สอบถามราคา'}</strong>
        <span>{location || property.province}</span>
      </span>
      <ArrowUpRight size={19} aria-hidden="true" />
    </Link>
  );
}

type HeroProps = {
  properties: Property[];
  onCategory: (category: string) => void;
};

export default function HeroSection({ properties, onCategory }: HeroProps) {
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);

  // Only this much of the page is pinned. The browser owns scrolling, including
  // keyboard navigation, hash links and restoring a previous scroll position.
  function bounds() {
    const scene = stage.current;
    const root = track.current;
    if (!root || !scene) return;
    const distance = root.offsetHeight - scene.offsetHeight;
    if (distance <= 0) return;
    return { distance, top: root.getBoundingClientRect().top - parseFloat(getComputedStyle(scene).top) };
  }

  useEffect(() => {
    const root = track.current;
    if (!root) return;
    let frame = 0;
    let previous = -1;
    function update() {
      frame = 0;
      const range = bounds();
      const progress = range ? Math.max(0, Math.min(1, -range.top / range.distance)) : 0;
      if (progress === previous) return;
      previous = progress;
      root?.style.setProperty('--progress', progress.toFixed(4));
      setCurrent(Math.round(progress * (chapters.length - 1)));
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    observer?.observe(root);
    if (stage.current) observer?.observe(stage.current);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  function jump(index: number) {
    const range = bounds();
    if (range) {
      const start = window.scrollY + range.top;
      window.scrollTo({ top: index === 0 ? 0 : start + range.distance * index / (chapters.length - 1) });
    }
  }

  return (
    <section aria-label="บ้านและที่ดิน หาดใหญ่–สงขลา" className="home-hero">
      <div ref={track} className={styles.track}>
        <div ref={stage} className={styles.stage}>
          {chapters.map(({ category, image, heading, accent, kicker, caption, action }, index) => {
            const Heading = index === 0 ? 'h1' : 'h2';
            const matches = category === 'all' ? [] : properties.filter(property =>
              property.status === 'sale' && property.property_type === category &&
              (category === 'house' ? property.district?.includes('หาดใหญ่') : property.province?.includes('สงขลา'))
            );
            const listing = matches.find(property => property.featured) ?? matches[0];
            return (
              <div key={category} className={styles.scene} data-scene={category} data-active={current === index}>
                {index === 0 ? (
                  <ScrollVideoHero
                    active={current === 0}
                    videoSrc={`${heroVideo}.mp4?v=2`}
                    webmSrc={`${heroVideo}.webm`}
                    poster={<Image src={image} alt="" fill priority placeholder="blur" sizes="100vw" className="object-cover object-[68%_center]" />}
                  />
                ) : (
                  <Image src={image} alt="" fill sizes="100vw" placeholder="blur" className={styles.view} fetchPriority="low" />
                )}
                <div className={styles.content}>
                  <div className={styles.copy}>
                    <p className={styles.kicker} lang="en">{kicker}</p>
                    <Heading id={index === 0 ? 'home-hero-title' : undefined} className={styles.title}>
                      {heading}<br /><span>{accent}</span>
                    </Heading>
                    <p className={styles.caption}>{caption}</p>
                    <div className={styles.actions}>
                      <a href="#home-properties" className="hero-cta hero-cta-primary" onClick={() => onCategory(category)}>
                        {action}<ArrowDownRight size={19} aria-hidden="true" />
                      </a>
                      <a href="#home-search">
                        <Search size={17} aria-hidden="true" />เลือกทำเลและงบ
                      </a>
                    </div>
                  </div>
                  {listing && <ListingLink key={listing.id} property={listing} />}
                </div>
              </div>
            );
          })}
          <nav className={styles.dock} aria-label="เรื่องราวบ้านและที่ดิน">
            <div className={styles.steps}>
              {chapters.map(({ category, label }, index) => (
                <button
                  type="button" key={category} onClick={() => jump(index)}
                  aria-current={current === index ? 'step' : undefined}
                >
                  <span>0{index + 1}</span>{label}
                </button>
              ))}
            </div>
            {current < chapters.length - 1 ? (
              <button type="button" className={styles.next} onClick={() => jump(current + 1)} aria-label="ไปช่วงถัดไป">
                <span>เลื่อนเพื่อสำรวจ</span><ArrowDown size={19} aria-hidden="true" />
              </button>
            ) : (
              <a className={styles.next} href="#home-search" aria-label="ไปที่ช่องค้นหา">
                <span>เริ่มค้นหา</span><ArrowDown size={19} aria-hidden="true" />
              </a>
            )}
          </nav>
        </div>
      </div>
      <section id="home-search" tabIndex={-1} aria-labelledby="home-search-title" className="relative z-10 mx-auto max-w-7xl scroll-mt-8 px-3 py-2 sm:px-6 sm:pt-5 lg:px-8">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <h2 id="home-search-title" className="home-section-title">ค้นหาทรัพย์</h2>
          <Link href="/sell" className="home-section-link">
            ฝากขายกับเรา <ArrowUpRight size={17} aria-hidden="true" />
          </Link>
        </div>
        <FloatingSearchBox />
      </section>
    </section>
  );
}
