'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Search, Heart, MessageCircle, PhoneCall } from 'lucide-react';
import { DEFAULT_OFFICIAL_LINE_URL } from '@/lib/utils';
import { getFavoriteIds } from '@/lib/store/properties-store';

export default function MobileBottomNav() {
  const rawPathname = usePathname();
  const pathname = rawPathname || '';
  const [favCount, setFavCount] = useState(0);

  useEffect(() => {
    const updateFavs = () => {
      setFavCount(getFavoriteIds().length);
    };
    updateFavs();
    window.addEventListener('favorites-updated', updateFavs);
    window.addEventListener('storage', updateFavs);
    return () => { window.removeEventListener('favorites-updated', updateFavs); window.removeEventListener('storage', updateFavs); };
  }, []);

  const items = [
    { label: 'หน้าแรก', href: '/', icon: Home },
    { label: 'ค้นหา', href: '/properties', icon: Search },
    { label: 'บันทึก', href: '/favorites', icon: Heart, count: favCount },
    { label: 'ติดต่อ', href: '/contact', icon: PhoneCall },
  ];

  return (
    <nav aria-label="เมนูหลักบนมือถือ" className="mobile-bottom-nav md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#081b29]/95 backdrop-blur-md border-t border-navy-800 py-2 px-2 sm:px-6">
      <div className="flex justify-between items-center max-w-sm mx-auto">
        {items.map((item) => {
          const isActive = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-11 min-w-11 flex-col items-center justify-center relative py-1 px-2 rounded-lg transition-colors ${
                isActive ? 'text-[#ffe1a3]' : 'text-gray-200 hover:text-white'
              }`}
            >
              <div className="relative">
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.5]' : 'stroke-2'}`} />
                {item.count !== undefined && item.count > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 bg-red-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center">
                    {item.count}
                  </span>
                )}
              </div>
              <span className={`text-[11px] mt-1 ${isActive ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </Link>
          );
        })}
        {pathname === '/' && (
          <a href={DEFAULT_OFFICIAL_LINE_URL} target="_blank" rel="noopener noreferrer" aria-label="คุยกับเราใน LINE"
            className="flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 py-1 text-[11px] font-semibold text-[#6aefac]">
            <MessageCircle className="size-5 fill-current" aria-hidden="true" />
            LINE
          </a>
        )}
      </div>
    </nav>
  );
}
