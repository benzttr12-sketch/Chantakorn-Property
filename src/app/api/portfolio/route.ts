import { requireAdmin } from '@/lib/server-auth';
import { serverFirestore } from '@/lib/server-firestore';
import { readJsonBody } from '@/lib/server-request';
import { INITIAL_PORTFOLIO, parsePortfolio, publishedPortfolio, type PortfolioState } from '@/lib/portfolio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers });
const MAX_BODY_BYTES = 512 * 1024;

function usesProductionPortfolio() {
  const backend = (process.env.NEXT_PUBLIC_DATA_BACKEND || 'firebase').trim().toLowerCase();
  return process.env.VERCEL_ENV === 'production' && backend === 'firebase';
}

function portfolioDocument(db: ReturnType<typeof serverFirestore>) {
  return db.collection('server_public_portfolio').doc('v1');
}

function withoutCaching(response: Response) {
  const responseHeaders = new Headers(response.headers);
  responseHeaders.set('Cache-Control', headers['Cache-Control']);
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}

function readState(data: unknown, exists: boolean): PortfolioState {
  if (!exists) return INITIAL_PORTFOLIO;
  const state = parsePortfolio(data);
  if (!state) throw new Error('Invalid stored portfolio');
  return state;
}

const PUBLIC_CACHE_TTL_MS = 60_000;
const STALE_IF_ERROR_TTL_MS = 30 * 60_000;
const FAILURE_COOLDOWN_MS = 15_000;
const READ_TIMEOUT_MS = 2_500;
let cachedPublicState: { state: PortfolioState; freshUntil: number; staleUntil: number } | null = null;
let publicReadInFlight: Promise<PortfolioState> | null = null;
let failureCooldownUntil = 0;

function recordCachedPublicState(state: PortfolioState) {
  const now = Date.now();
  cachedPublicState = {
    state,
    freshUntil: now + PUBLIC_CACHE_TTL_MS,
    staleUntil: now + STALE_IF_ERROR_TTL_MS,
  };
  failureCooldownUntil = 0;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Portfolio read timeout')), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function readPublicPortfolioState(): Promise<PortfolioState> {
  const now = Date.now();
  if (cachedPublicState && cachedPublicState.freshUntil > now) {
    return cachedPublicState.state;
  }
  if (failureCooldownUntil > now) {
    if (cachedPublicState && cachedPublicState.staleUntil > now) return cachedPublicState.state;
    throw new Error('Portfolio datastore temporarily unavailable');
  }
  if (publicReadInFlight) return publicReadInFlight;
  const pending = (async () => {
    const doc = await withTimeout(portfolioDocument(serverFirestore()).get(), READ_TIMEOUT_MS);
    const state = readState(doc.data(), doc.exists);
    recordCachedPublicState(state);
    return state;
  })();
  publicReadInFlight = pending;
  try {
    return await pending;
  } catch (error) {
    failureCooldownUntil = Date.now() + FAILURE_COOLDOWN_MS;
    if (cachedPublicState && cachedPublicState.staleUntil > Date.now()) {
      return cachedPublicState.state;
    }
    throw error;
  } finally {
    if (publicReadInFlight === pending) publicReadInFlight = null;
  }
}

export async function GET(req: Request) {
  const admin = new URL(req.url).searchParams.get('admin') === '1';
  if (admin) {
    const denied = await requireAdmin(req);
    if (denied) return withoutCaching(denied);
  }
  const persistent = usesProductionPortfolio();
  try {
    let state = INITIAL_PORTFOLIO;
    if (persistent) {
      if (admin) {
        const doc = await withTimeout(portfolioDocument(serverFirestore()).get(), READ_TIMEOUT_MS);
        state = readState(doc.data(), doc.exists);
      } else {
        state = await readPublicPortfolioState();
      }
    }
    return reply(admin ? { ...state, readOnly: !persistent } : { items: publishedPortfolio(state) });
  } catch {
    console.error('Portfolio read failed');
    return reply({ error: 'โหลดผลงานไม่สำเร็จ' }, 503);
  }
}

export async function PUT(req: Request) {
  const denied = await requireAdmin(req);
  if (denied) return withoutCaching(denied);
  if (!usesProductionPortfolio()) return reply({ error: 'บันทึกได้เฉพาะระบบจริง' }, 403);
  if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers.get('content-type') || '')) return reply({ error: 'ข้อมูลไม่ถูกต้อง' }, 400);

  const body = await readJsonBody(req, MAX_BODY_BYTES);
  if (body.error) return withoutCaching(body.error);
  const candidate = parsePortfolio(body.data);
  if (!candidate) return reply({ error: 'ตรวจสอบวันที่และรายละเอียดผลงาน' }, 400);

  try {
    const db = serverFirestore();
    const doc = portfolioDocument(db);
    const result = await db.runTransaction(async transaction => {
      const current = await transaction.get(doc);
      const previous = readState(current.data(), current.exists);
      if (candidate.revision !== previous.revision) return null;
      if (previous.revision === Number.MAX_SAFE_INTEGER) throw new Error('Portfolio revision limit reached');
      const saved = { revision: previous.revision + 1, items: candidate.items };
      transaction.set(doc, saved);
      return saved;
    });
    if (result) {
      recordCachedPublicState(result);
      return reply(result);
    }
    return reply({ error: 'มีการแก้ไขจากอีกหน้าต่าง กรุณาโหลดข้อมูลล่าสุดก่อนบันทึก' }, 409);
  } catch {
    console.error('Portfolio save failed');
    return reply({ error: 'บันทึกผลงานไม่สำเร็จ' }, 503);
  }
}
