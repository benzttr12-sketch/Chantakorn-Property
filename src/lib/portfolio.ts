export type PortfolioItem = {
  id: string;
  title: string;
  description: string;
  completedOn: string;
  published: boolean;
};
export type PortfolioState = { revision: number; items: PortfolioItem[] };
export const PORTFOLIO_LIMITS = {
  items: 50,
  title: 120,
  description: 1200,
  firstDate: '2000-01-01',
  lastDate: '2100-12-31',
} as const;

export const INITIAL_PORTFOLIO: PortfolioState = {
  revision: 0,
  items: [{
    id: 'completed-2026-12-03',
    title: 'ปิดงานรวดเร็ว ดูแลทุกขั้นตอน',
    description: 'อีกหนึ่งผลงานที่ดำเนินการสำเร็จเรียบร้อย พร้อมให้คำปรึกษาด้านอสังหาริมทรัพย์และประสานงานตามความเหมาะสมของแต่ละกรณี',
    completedOn: '2026-12-03',
    published: true,
  }],
};

export function parsePortfolio(value: unknown): PortfolioState | null {
  if (!value || typeof value !== 'object') return null;
  const { revision, items } = value as Partial<PortfolioState>;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0 ||
    !Array.isArray(items) || items.length > PORTFOLIO_LIMITS.items) return null;
  const clean: PortfolioItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== 'object') return null;
    const { id, title, description, completedOn, published } = item;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id) || seen.has(id) ||
      typeof title !== 'string' || !title.trim() || title.length > PORTFOLIO_LIMITS.title ||
      typeof description !== 'string' || !description.trim() || description.length > PORTFOLIO_LIMITS.description ||
      typeof completedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(completedOn) ||
      typeof published !== 'boolean') return null;
    const date = new Date(completedOn + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== completedOn ||
      completedOn < PORTFOLIO_LIMITS.firstDate || completedOn > PORTFOLIO_LIMITS.lastDate) return null;
    seen.add(id);
    clean.push({ id, title: title.trim(), description: description.trim(), completedOn, published });
  }
  return { revision, items: clean };
}

export function publishedPortfolio(state: PortfolioState): PortfolioItem[] {
  return state.items.filter(item => item.published).sort((a, b) => b.completedOn.localeCompare(a.completedOn) || a.id.localeCompare(b.id));
}

export function portfolioDate(value: string): string {
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z'));
}
