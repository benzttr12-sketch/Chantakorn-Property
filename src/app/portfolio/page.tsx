import type { Metadata } from 'next';
import CompletedWork from '@/components/home/CompletedWork';

export const metadata: Metadata = {
  title: 'ผลงาน',
  description: 'รวมผลงานด้านอสังหาริมทรัพย์ที่ดำเนินการเสร็จแล้วของ Chantakorn Property',
};

export default function PortfolioPage() {
  return <CompletedWork fullPage />;
}
