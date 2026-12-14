import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import AboutTeam from '@/components/about/AboutTeam';

export default function FeaturedAgents() {
  return (
    <section
      id="home-agents"
      aria-labelledby="home-agents-title"
      className="scroll-mt-36 border-t border-[#e5dfd2] py-8 md:py-10"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id="home-agents-title" className="home-section-title">
            นายหน้าแนะนำ
          </h2>
          <Link href="/about#about-team" className="home-section-link">
            ดูทีมงานทั้งหมด <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <AboutTeam compact />
      </div>
    </section>
  );
}
