import Link from 'next/link';
import { BriefcaseBusiness, Building2, ChevronRight, Facebook, LayoutDashboard, MessageSquare, Settings, Sparkles, UserCheck, Users, type LucideIcon } from 'lucide-react';
import type { UserProfile } from '@/lib/types';

type NavigationItem = { label: string; href: string; icon: LucideIcon; adminOnly?: boolean };
const navigationGroups: Array<{ id: string; label: string; items: NavigationItem[] }> = [
  { id: 'daily', label: 'งานหลัก', items: [
    { label: 'ภาพรวมวันนี้', href: '/admin', icon: LayoutDashboard },
    { label: 'จัดการทรัพย์', href: '/admin/properties', icon: Building2 },
    { label: 'ลูกค้าและนัดชม', href: '/admin/inquiries', icon: MessageSquare },
    { label: 'ช่วยเขียนโพสต์', href: '/admin/automation', icon: Sparkles },
    { label: 'คิวโพสต์ Facebook', href: '/admin/facebook-queue', icon: Facebook },
  ] },
  { id: 'team', label: 'เว็บไซต์และทีม', items: [
    ...(process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true' ? [] : [
      { label: 'จัดการผลงาน', href: '/admin/portfolio', icon: BriefcaseBusiness, adminOnly: true },
    ]),
    { label: 'นายหน้าแนะนำ', href: '/admin/agents', icon: UserCheck },
    { label: 'สมาชิกและสิทธิ์', href: '/admin/users', icon: Users, adminOnly: true },
    { label: 'ตั้งค่า LINE', href: '/admin/settings', icon: Settings },
  ] },
];

function isActivePath(pathname: string, href: string) {
  return href === '/admin' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function getAdminPageTitle(pathname: string): string {
  if (pathname.startsWith('/admin/properties/new')) return 'เพิ่มหรือแก้ไขทรัพย์';
  if (pathname.startsWith('/admin/profile')) return 'โปรไฟล์ของฉัน';
  return navigationGroups.flatMap((group) => group.items).find((item) => isActivePath(pathname, item.href))?.label || 'พื้นที่ทำงาน';
}

export default function AdminNavigation({ pathname, role, pendingCount, onNavigate }: { pathname: string; role: UserProfile['role']; pendingCount: number; onNavigate: () => void }) {
  return (
    <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-5 pt-3" aria-label="ส่วนงานหลังบ้าน">
      {navigationGroups.map((group) => {
        const items = group.items.filter((item) => !item.adminOnly || role === 'ADMIN');
        if (!items.length) return null;
        return (
          <div key={group.id} className="space-y-1">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {group.label}
            </p>
            {items.map((item) => {
              const active = isActivePath(pathname, item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? pathname === item.href ? 'page' : 'location' : undefined}
                  className={`flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-400 ${active ? 'bg-white/10 text-gold-300' : 'text-slate-300 hover:bg-white/5 hover:text-white'}`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.href === '/admin/inquiries' && pendingCount > 0 ? (
                    <span className="rounded-md bg-gold-400 px-1.5 py-0.5 text-[10px] font-bold text-navy-950" aria-label={`${pendingCount} รายการใหม่`}>
                      {pendingCount}
                    </span>
                  ) : active ? (
                    <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  ) : null}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}
