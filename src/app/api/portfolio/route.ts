import { requireAdmin } from '@/lib/server-auth';
import { serverFirestore } from '@/lib/server-firestore';
import { INITIAL_PORTFOLIO, parsePortfolio, publishedPortfolio, type PortfolioState } from '@/lib/portfolio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers });
const isPreview = () => process.env.VERCEL_ENV === 'preview' || process.env.NEXT_PUBLIC_DATA_BACKEND === 'local';
const ref = () => serverFirestore().collection('server_public_portfolio').doc('v1');

function readState(data: unknown, exists: boolean): PortfolioState {
  if (!exists) return INITIAL_PORTFOLIO;
  const state = parsePortfolio(data);
  if (!state) throw new Error('Invalid stored portfolio');
  return state;
}

export async function GET(req: Request) {
  const admin = new URL(req.url).searchParams.get('admin') === '1';
  if (admin) {
    const denied = await requireAdmin(req);
    if (denied) return new Response(denied.body, { status: denied.status, headers: { ...Object.fromEntries(denied.headers), ...headers } });
  }
  try {
    const state = isPreview() ? INITIAL_PORTFOLIO : await (async () => {
      const doc = await ref().get();
      return readState(doc.data(), doc.exists);
    })();
    return reply(admin ? { ...state, readOnly: isPreview() } : { items: publishedPortfolio(state) });
  } catch {
    return reply({ error: 'โหลดผลงานไม่สำเร็จ' }, 503);
  }
}

export async function PUT(req: Request) {
  const denied = await requireAdmin(req);
  if (denied) return new Response(denied.body, { status: denied.status, headers: { ...Object.fromEntries(denied.headers), ...headers } });
  if (isPreview() || process.env.VERCEL_ENV !== 'production') return reply({ error: 'บันทึกได้เฉพาะระบบจริง' }, 403);
  if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers.get('content-type') || '')) return reply({ error: 'ข้อมูลไม่ถูกต้อง' }, 400);
  let next: PortfolioState | null = null;
  try {
    if (!req.body) throw new Error();
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 256 * 1024) { await reader.cancel(); return reply({ error: 'ข้อมูลใหญ่เกินกำหนด' }, 413); }
      chunks.push(value);
    }
    next = parsePortfolio(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  } catch { return reply({ error: 'ข้อมูลไม่ถูกต้อง' }, 400); }
  if (!next) return reply({ error: 'ตรวจสอบวันที่และรายละเอียดผลงาน' }, 400);
  const candidate = next;
  try {
    const db = serverFirestore();
    const doc = ref();
    const result = await db.runTransaction(async transaction => {
      const current = await transaction.get(doc);
      const previous = readState(current.data(), current.exists);
      if (candidate.revision !== previous.revision) return null;
      const saved = { revision: previous.revision + 1, items: candidate.items };
      transaction.set(doc, saved);
      return saved;
    });
    return result ? reply(result) : reply({ error: 'มีการแก้ไขจากอีกหน้าต่าง กรุณาโหลดข้อมูลล่าสุดก่อนบันทึก' }, 409);
  } catch { return reply({ error: 'บันทึกผลงานไม่สำเร็จ' }, 503); }
}
