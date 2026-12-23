'use client';

import type { ExtendedAgent } from '@/data/agents';
import { auth } from '@/lib/firebase/client';

const MAX_AGENT_PAGES = 20;
const AGENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

function configuredOrigin(): string {
  const raw = (process.env.NEXT_PUBLIC_CLOUDFLARE_API_ORIGIN || '').trim();
  if (!raw) throw new Error('ยังไม่ได้ตั้งค่า Cloudflare API URL สำหรับนายหน้า');
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost'))) {
    throw new Error('Cloudflare API ต้องใช้ HTTPS และไม่มี URL Path/Token');
  }
  return url.origin;
}

async function staffToken(): Promise<string> {
  if (!auth) throw new Error('ยังไม่ได้ตั้งค่า Firebase Authentication');
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('กรุณาเข้าสู่ระบบพนักงาน');
  return await user.getIdToken();
}

async function request<T>(path: string, options: RequestInit = {}, staff = false): Promise<T> {
  const url = configuredOrigin() + path;
  const headers = new Headers(options.headers);
  if (staff) headers.set('Authorization', `Bearer ${await staffToken()}`);
  const response = await fetch(url, { ...options, headers, cache: 'no-store' });
  let body: { error?: string } & T;
  try { body = await response.json(); }
  catch { throw new Error('Cloudflare API ตอบกลับไม่ถูกต้อง'); }
  if (!response.ok) throw new Error(body.error || 'Cloudflare API ไม่พร้อมใช้งาน');
  return body;
}

type AgentPage = { data: Partial<ExtendedAgent>[]; next_cursor: string | null };
type AgentPayload = { data: Partial<ExtendedAgent> };

export async function cloudflareListPublicAgents(): Promise<Partial<ExtendedAgent>[]> {
  const rows: Partial<ExtendedAgent>[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_AGENT_PAGES; page += 1) {
    const query: string = cursor ? `?limit=100&cursor=${encodeURIComponent(cursor)}` : '?limit=100';
    const body: AgentPage = await request<AgentPage>(`/v1/agents${query}`);
    if (!Array.isArray(body.data)) throw new Error('ข้อมูลนายหน้าจาก Cloudflare API ไม่ถูกต้อง');
    rows.push(...body.data);
    if (!body.next_cursor) return rows;
    if (seen.has(body.next_cursor)) throw new Error('พบ cursor ซ้ำขณะโหลดรายชื่อนายหน้า');
    seen.add(body.next_cursor);
    cursor = body.next_cursor;
  }
  throw new Error('รายการนายหน้ามีจำนวนหน้าเกินขีดจำกัดที่รองรับ');
}

export async function cloudflareSaveAgent(agent: ExtendedAgent): Promise<Partial<ExtendedAgent>> {
  if (!AGENT_ID_PATTERN.test(agent.id)) {
    throw new Error('รหัสนายหน้าต้องประกอบด้วยตัวอักษรภาษาอังกฤษ ตัวเลข _ หรือ - เท่านั้น');
  }
  const payload = {
    id: agent.id,
    ...(agent.user_id ? { user_id: agent.user_id } : {}),
    name: agent.name,
    rank: agent.rank || 'นายหน้า',
    title: agent.title,
    phone: agent.phone,
    line_id: agent.line_id,
    facebook: agent.facebook,
    email: agent.email,
    photo_url: agent.photo_url,
    bio: agent.bio,
    specialty: agent.specialty,
    zone: agent.zone,
    experienceYears: agent.experienceYears,
    closedDeals: agent.closedDeals,
    rating: agent.rating,
    languages: agent.languages,
    is_public: true,
  };
  const body = await request<AgentPayload>(
    `/v1/admin/agents/${encodeURIComponent(agent.id)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    true,
  );
  if (!body.data || typeof body.data !== 'object') {
    throw new Error('Cloudflare API ตอบกลับข้อมูลนายหน้าไม่ถูกต้อง');
  }
  return body.data;
}

export async function cloudflareDeleteAgent(agentId: string): Promise<void> {
  if (!AGENT_ID_PATTERN.test(agentId)) {
    throw new Error('รหัสนายหน้าไม่ถูกต้อง');
  }
  await request<{ ok?: boolean }>(
    `/v1/admin/agents/${encodeURIComponent(agentId)}`,
    { method: 'DELETE' },
    true,
  );
}
