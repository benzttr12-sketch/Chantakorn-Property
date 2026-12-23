'use client';

import type { ExtendedAgent } from '@/data/agents';
import type { UserProfile } from '@/lib/types';
import { db } from '@/lib/firebase/client';
import { dataBackend, useCloudflareAgentBackend } from '@/lib/backend';
import { cloudflareDeleteAgent, cloudflareListPublicAgents, cloudflareSaveAgent } from '@/lib/cloudflare-agents';
import { collection, getDocs, doc, setDoc, deleteDoc } from 'firebase/firestore';

const LOCAL_KEY = 'chantakorn_featured_agents_v1';
const usesCloudflareAgents = dataBackend !== 'local' && Boolean(useCloudflareAgentBackend);
let inMemoryAgents: ExtendedAgent[] = [];
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function publish(agents: ExtendedAgent[]): ExtendedAgent[] {
  inMemoryAgents = clone(agents);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('chantakorn_agents_updated', { detail: clone(agents) }));
  return getAgents();
}

function requireConnection() {
  if (!usesCloudflareAgents && dataBackend === 'firebase' && !db) throw new Error('ระบบฐานข้อมูล Firebase ยังไม่ได้ตั้งค่า');
}

function normalize(agent: Partial<ExtendedAgent>): ExtendedAgent {
  return {
    id: agent.id || '', user_id: agent.user_id, name: agent.name || '', rank: agent.rank || 'นายหน้า',
    title: agent.title || '', phone: agent.phone || '', line_id: agent.line_id || '', facebook: agent.facebook || '',
    email: agent.email || '', photo_url: agent.photo_url || '', bio: agent.bio || '', specialty: agent.specialty || '',
    zone: agent.zone || '', experienceYears: agent.experienceYears ?? 0, closedDeals: agent.closedDeals ?? 0,
    rating: agent.rating ?? 0, languages: Array.isArray(agent.languages) ? [...agent.languages] : [],
  };
}

function validate(agent: ExtendedAgent) {
  if (!agent.id || agent.id.length > 120 || agent.id.includes('/') || !agent.name.trim() || agent.name.length > 200) throw new Error('กรุณาระบุชื่อนายหน้าและรหัสรายการให้ถูกต้อง');
  // Profile photos may be compressed data URLs from the existing avatar uploader.
  for (const [field, max] of Object.entries({ title: 300, phone: 50, line_id: 200, facebook: 2000, email: 254, photo_url: 700000, bio: 4000, specialty: 1000, zone: 500 })) {
    const value = agent[field as keyof ExtendedAgent];
    if (typeof value !== 'string' || value.length > max) throw new Error('ข้อมูลนายหน้าบางรายการยาวเกินกำหนด');
  }
  if (![agent.experienceYears, agent.closedDeals, agent.rating].every(value => Number.isFinite(value) && value >= 0) || agent.rating > 5 || agent.experienceYears > 100 || agent.closedDeals > 1000000 || agent.languages.length > 10 || agent.languages.some(value => typeof value !== 'string' || value.length > 50)) throw new Error('กรุณาตรวจสอบประสบการณ์ จำนวนงาน และคะแนนของนายหน้า');
}

function localWrite(agents: ExtendedAgent[]) {
  if (typeof window === 'undefined') throw new Error('โหมดทดลองต้องใช้งานผ่านเบราว์เซอร์');
  window.localStorage.setItem(LOCAL_KEY, JSON.stringify(agents));
}

async function persistAgent(agent: ExtendedAgent): Promise<ExtendedAgent> {
  requireConnection();
  validate(agent);
  if (usesCloudflareAgents) {
    const saved = await cloudflareSaveAgent(agent);
    return normalize({ ...saved, id: saved.id || agent.id, user_id: agent.user_id });
  }
  if (dataBackend === 'firebase') {
    await setDoc(doc(db!, 'agents', agent.id), clone(agent), { merge: true });
  }
  return agent;
}

export function getAgents(): ExtendedAgent[] { return clone(inMemoryAgents); }

const AGENT_READ_TIMEOUT_MS = 6_000;
let agentsInFlight: Promise<ExtendedAgent[]> | null = null;

function withAgentTimeout<T>(promise: Promise<T>): Promise<T> {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('โหลดข้อมูลนายหน้าเกินเวลาที่กำหนด')), AGENT_READ_TIMEOUT_MS);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function fetchAgents(): Promise<ExtendedAgent[]> {
  requireConnection();
  if (usesCloudflareAgents) {
    const rows = await cloudflareListPublicAgents();
    return publish(rows.map(item => normalize(item)));
  }
  if (dataBackend === 'firebase') {
    if (agentsInFlight) return (await agentsInFlight).map(item => clone(item));
    const pending = (async () => {
      const snapshot = await withAgentTimeout(getDocs(collection(db!, 'agents')));
      return publish(snapshot.docs.map(item => normalize({ ...item.data(), id: item.id })));
    })();
    agentsInFlight = pending;
    try {
      return await pending;
    } finally {
      if (agentsInFlight === pending) agentsInFlight = null;
    }
  }
  if (typeof window !== 'undefined') {
    const stored = window.localStorage.getItem(LOCAL_KEY);
    if (stored !== null) {
      const rows = JSON.parse(stored);
      if (!Array.isArray(rows)) throw new Error('ข้อมูลนายหน้าในโหมดทดลองไม่ถูกต้อง');
      return publish(rows.map(normalize));
    }
  }
  return getAgents();
}

/** Reflect real profile fields in the current view. Reading profiles never writes agents. */
export function syncAgentsFromUsers(users: UserProfile[]): ExtendedAgent[] {
  if (!Array.isArray(users)) return getAgents();
  const next = getAgents();
  for (const user of users) {
    if (!['ADMIN', 'AGENT'].includes(user.role)) continue;
    const index = next.findIndex(agent => agent.user_id === user.id || agent.id === user.id || agent.id === `agent-${user.id}` || (!!user.email && agent.email.toLowerCase() === user.email.toLowerCase()));
    // A member becomes featured only after an explicit successful agent save.
    // In particular, reading members must not recreate a deleted featured agent.
    if (index < 0) continue;
    const old = next[index];
    const updated = normalize({ ...old, user_id: user.id, name: user.full_name || old.name,
      phone: user.phone ?? old.phone, email: user.email ?? old.email, line_id: user.line_id ?? old.line_id,
      facebook: user.facebook ?? old.facebook, photo_url: user.avatar_url ?? old.photo_url, bio: user.bio ?? old.bio,
      rank: user.role === 'ADMIN' ? 'แอดมิน' : 'นายหน้า' });
    next[index] = updated;
  }
  return publish(next);
}

export async function updateAgent(agentId: string, updatedFields: Partial<ExtendedAgent>): Promise<ExtendedAgent[]> {
  const current = getAgents();
  const index = current.findIndex(agent => agent.id === agentId);
  const updated = normalize({ ...(index >= 0 ? current[index] : {}), ...updatedFields, id: agentId });
  validate(updated);
  const saved = dataBackend === 'local' ? updated : await persistAgent(updated);
  const next = [...current];
  if (index >= 0) next[index] = saved;
  else next.push(saved);
  if (dataBackend === 'local') localWrite(next);
  return publish(next);
}

export async function deleteAgent(agentId: string): Promise<ExtendedAgent[]> {
  requireConnection();
  if (!agentId || agentId.length > 120 || agentId.includes('/')) throw new Error('รหัสนายหน้าไม่ถูกต้อง');
  if (usesCloudflareAgents) await cloudflareDeleteAgent(agentId);
  else if (dataBackend === 'firebase') await deleteDoc(doc(db!, 'agents', agentId));
  const next = getAgents().filter(agent => agent.id !== agentId);
  if (dataBackend === 'local') localWrite(next);
  return publish(next);
}
