'use client';

import { usePathname } from 'next/navigation';
import Header from './Header';
import Footer from './Footer';
import MobileBottomNav from './MobileBottomNav';
import FloatingLineButton from './FloatingLineButton';

export default function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '';
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return <>{children}</>;

  return (
    <>
      <Header />
      <main className="grow">{children}</main>
      <Footer />
      <MobileBottomNav />
      <FloatingLineButton />
    </>
  );
}
