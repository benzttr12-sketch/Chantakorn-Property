'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { MessageCircle } from 'lucide-react';
import { DEFAULT_OFFICIAL_LINE_URL } from '@/lib/utils';

export default function FloatingLineButton() {
  const pathname = usePathname() || '/';
  const isHome = pathname === '/';
  // Detail pages already have a mobile LINE action next to the booking link.
  const isDetail = pathname.startsWith('/properties/') && pathname !== '/properties/';
  const [showingHero, setShowingHero] = useState(isHome);

  useEffect(() => {
    if (!isHome) return;
    const hero = document.querySelector('.home-hero');
    if (!hero || typeof IntersectionObserver === 'undefined') {
      setShowingHero(false);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setShowingHero(entry.isIntersecting));
    observer.observe(hero);
    return () => observer.disconnect();
  }, [isHome]);

  // On the homepage the full dock needs a wide side gutter to clear the search
  // and listing controls. Narrower layouts have LINE in the header or bottom nav.
  if (isHome && showingHero) return null;

  return (
    <aside aria-label="ช่องทางติดต่อ LINE" className={`mobile-line-dock fixed right-5 z-40 ${isHome ? 'hidden min-[106rem]:block' : isDetail ? 'hidden md:block' : ''}`}>
      <a
        href={DEFAULT_OFFICIAL_LINE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center bg-[#06C755] hover:bg-[#05b34c] text-white shadow-float hover:shadow-2xl transition-all duration-300 transform hover:-translate-y-1 rounded-full h-12 w-12 justify-center md:h-auto md:w-auto md:px-4 md:py-3 md:space-x-2.5 md:justify-start"
        title="แชทคุยกับเราใน LINE Official Account"
      >
        {/* Pulsing radar ring (desktop only) */}
        <span className="relative hidden md:flex h-3 w-3">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
          <span className="relative inline-flex rounded-full h-3 w-3 bg-white"></span>
        </span>

        {/* LINE Icon */}
        <div className="flex items-center justify-center">
          <MessageCircle className="w-6 h-6 md:w-5 md:h-5 fill-current" />
        </div>

        <div className="hidden md:flex flex-col text-left pr-1">
          <span className="text-xs font-bold leading-none">คุยกับเราใน LINE</span>
          <span className="text-[10px] text-white/90 leading-tight">LINE Official Account</span>
        </div>
      </a>
    </aside>
  );
}
