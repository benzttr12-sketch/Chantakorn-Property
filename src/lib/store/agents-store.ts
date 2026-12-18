'use client';

import type { ExtendedAgent } from '@/data/agents';
import type { UserProfile } from '@/lib/types';
import { db } from '@/lib/firebase/client';
import { dataBackend } from '@/lib/backend';
import { collection, getDocs, doc, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';

const LOCAL_KEY = 'chantakorn_featured_agents_v1';
let inMemoryAgents: ExtendedAgent[] = [];
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function publish(agents: ExtendedAgent[]): ExtendedAgent[] {
  inMemoryAgents = clone(agents);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('chantakorn_agents_updated', { detail: clone(agents) }));
  return getAgents();
}

function requireConnection() {
  if (dataBackend === 'firebase' && !db) throw new Error('ระบบฐานข้อมูล Firebase ยังไม่ได้ตั้งค่า');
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

async function persistAgent(agent: ExtendedAgent, syncProfile: boolean) {
  requireConnection();
  validate(agent);
  if (dataBackend === 'firebase') {
    const card = doc(db!, 'agents', agent.id);
    if (!syncProfile) {
      await setDoc(card, clone(agent), { merge: true });
      return;
    }
    if (!agent.user_id || agent.user_id.includes('/')) throw new Error('กรุณาเลือกบัญชีที่เชื่อมโยง');
    // If the member was removed or permissions changed, neither record is changed.
    const batch = writeBatch(db!);
    batch.set(card, clone(agent), { merge: true });
    batch.update(doc(db!, 'profiles', agent.user_id), {
      full_name: agent.name, phone: agent.phone, line_id: agent.line_id,
      facebook: agent.facebook || '', avatar_url: agent.photo_url, bio: agent.bio,
      updated_at: new Date().toISOString(),
    });
    await batch.commit();
  }
}

export function getAgents(): ExtendedAgent[] { return clone(inMemoryAgents); }

export async function fetchAgents(): Promise<ExtendedAgent[]> {
  requireConnection();
  if (dataBackend === 'firebase') {
    const snapshot = await getDocs(collection(db!, 'agents'));
    return publish(snapshot.docs.map(item => normalize({ ...item.data(), id: item.id })));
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

/** Build an unsaved draft. Moving to a different member must not carry over
 * the previous person's photo, contact details or performance figures. */
export function agentFromMember(agent: ExtendedAgent, member: UserProfile): ExtendedAgent {
  const same = agent.user_id === member.id;
  return normalize({
    ...(same ? agent : { id: agent.id, languages: ['ไทย'] }),
    user_id: member.id, name: member.full_name, phone: member.phone || '',
    line_id: member.line_id || '', facebook: member.facebook || '',
    photo_url: member.avatar_url || '', bio: member.bio || '',
    rank: member.role === 'ADMIN' ? 'แอดมิน' : 'นายหน้า',
    title: same ? agent.title : 'ที่ปรึกษาอสังหาริมทรัพย์',
  });
}

export async function updateAgent(agentId: string, updatedFields: Partial<ExtendedAgent>, syncProfile = false): Promise<ExtendedAgent[]> {
  const current = getAgents();
  const index = current.findIndex(agent => agent.id === agentId);
  const updated = normalize({ ...(index >= 0 ? current[index] : {}), ...updatedFields, id: agentId });
  validate(updated);
  const next = [...current];
  if (index >= 0) next[index] = updated;
  else next.push(updated);
  if (dataBackend === 'local') {
    if (syncProfile) throw new Error('การบันทึกพร้อมโปรไฟล์ต้องเชื่อมต่อระบบสมาชิก');
    localWrite(next);
  } else await persistAgent(updated, syncProfile);
  return publish(next);
}

export async function deleteAgent(agentId: string): Promise<ExtendedAgent[]> {
  requireConnection();
  if (!agentId || agentId.length > 120 || agentId.includes('/')) throw new Error('รหัสนายหน้าไม่ถูกต้อง');
  if (dataBackend === 'firebase') await deleteDoc(doc(db!, 'agents', agentId));
  const next = getAgents().filter(agent => agent.id !== agentId);
  if (dataBackend === 'local') localWrite(next);
  return publish(next);
}
