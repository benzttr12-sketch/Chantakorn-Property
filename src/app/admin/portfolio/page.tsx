import PortfolioManager from '@/components/admin/PortfolioManager';

export default function AdminPortfolioPage() {
  if (process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true') {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-bold text-navy-950">จัดการผลงาน</h1>
        <p className="text-sm text-slate-600">การจัดการผลงานเปิดให้ใช้บนเว็บไซต์ที่เชื่อมต่อระบบหลังบ้าน</p>
      </div>
    );
  }

  return <PortfolioManager />;
}
