'use client';

import React, { useState } from 'react';
import { useStaffRows } from '@/lib/admin-read';
import Image from 'next/image';
import Link from 'next/link';
import { Users, Plus, Edit3, Trash2, RotateCcw, X, Phone, MapPin, Save, UserPlus, Search, CheckCircle2, ExternalLink } from 'lucide-react';
import type { ExtendedAgent } from '@/data/agents';
import { agentFromMember, fetchAgents, updateAgent, deleteAgent } from '@/lib/store/agents-store';
import { fetchUsers } from '@/lib/store/properties-store';
import { getStoredUser } from '@/lib/auth-helpers';
import { dataBackend } from '@/lib/backend';
import type { UserProfile } from '@/lib/types';
import AvatarEditor from '@/components/profile/AvatarEditor';

function Portrait({ agent }: { agent: ExtendedAgent }) {
  const [failed, setFailed] = useState('');
  return (
    <div className="relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-navy-950 text-2xl font-semibold text-gold-300">
      {agent.photo_url && failed !== agent.photo_url
        ? <Image src={agent.photo_url} alt={agent.name} fill unoptimized className="object-cover" referrerPolicy="no-referrer" onError={() => setFailed(agent.photo_url)} />
        : agent.name.slice(0, 1)}
    </div>
  );
}

export default function AdminAgentsPage() {
  const cards = useStaffRows(fetchAgents);
  const members = useStaffRows(fetchUsers);
  const { rows: agents, setRows: setAgents, loading } = cards;
  const { setRows: setUsers } = members;
  const users: UserProfile[] = members.error || members.loading ? [] : members.rows;
  const [editingAgent, setEditingAgent] = useState<ExtendedAgent | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncLinkedProfile, setSyncLinkedProfile] = useState(false);

  const [imageBusy, setImageBusy] = useState(false);
  const [query, setQuery] = useState('');
  const memberError = !!members.error;
  const actionsDisabled = busy || loading || !!cards.error;
  const account = getStoredUser();
  const linked = users.find(user => user.id === editingAgent?.user_id);
  const canSync = linked && dataBackend === 'firebase' && (account?.role === 'ADMIN' || account?.id === linked.id);
  const visible = agents.filter(agent => [agent.name, agent.zone, agent.phone, agent.specialty].join(' ').toLowerCase().includes(query.trim().toLowerCase()));

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3500);
  };

  function refresh() {
    setError('');
    void cards.reload();
    void members.reload();
  }

  function openCard(agent?: ExtendedAgent) {
    setIsCreating(!agent);
    setSyncLinkedProfile(false);
    setImageBusy(false);
    setError('');
    setNotification(null);
    setEditingAgent(agent ? { ...agent } : {
      id: `agent-${Date.now()}`, name: '', rank: 'นายหน้า', title: 'ที่ปรึกษาอสังหาริมทรัพย์',
      phone: '', line_id: '', facebook: '', email: '', photo_url: '', bio: '',
      specialty: '', zone: '', experienceYears: 0, closedDeals: 0, rating: 0, languages: ['ไทย'],
    });
  }

  function selectMember(id: string) {
    if (!editingAgent) return;
    setSyncLinkedProfile(false);
    setError('');
    if (!id) {
      // Undo an import, restoring the saved card or a clean new draft.
      const original = agents.find(agent => agent.id === editingAgent.id);
      if (!original) openCard();
      else setEditingAgent({ ...original, user_id: '' });
      return;
    }
    const member = users.find(user => user.id === id);
    if (!member) return;
    const duplicate = agents.find(agent => agent.user_id === id && agent.id !== editingAgent.id);
    if (duplicate) {
      setError('สมาชิกคนนี้มีบัตรนายหน้าแล้ว กรุณาแก้ไขบัตรเดิม');
      return;
    }
    setEditingAgent(agentFromMember(editingAgent, member));
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAgent || busy || imageBusy) return;
    const card = { ...editingAgent };
    for (const key of ['name', 'title', 'phone', 'line_id', 'email', 'facebook', 'zone', 'specialty', 'bio', 'photo_url'] as const) {
      card[key] = card[key]?.trim() || '';
    }
    if (!card.name || !(card.phone || card.line_id || card.facebook)) {
      setError('กรุณากรอกชื่อ และอย่างน้อยหนึ่งช่องทางติดต่อจากเบอร์โทรศัพท์ LINE หรือ Facebook');
      return;
    }
    if (syncLinkedProfile && !canSync) {
      setError('กรุณาตรวจสอบบัญชีที่เชื่อมโยงอีกครั้ง');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const updated = await updateAgent(card.id, card, syncLinkedProfile);
      setAgents(updated);
      if (syncLinkedProfile) {
        setUsers(old => old.map(user => user.id === card.user_id ? {
          ...user, full_name: card.name, phone: card.phone, line_id: card.line_id,
          facebook: card.facebook, avatar_url: card.photo_url, bio: card.bio,
        } : user));
      }
      setQuery('');
      showNotification(syncLinkedProfile ? 'บันทึกบัตรนายหน้าและโปรไฟล์แล้ว' : 'บันทึกบัตรนายหน้าบนเว็บไซต์แล้ว');
      setEditingAgent(null);
      setIsCreating(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'บันทึกนายหน้าไม่สำเร็จ กรุณาตรวจสอบสิทธิ์และลองใหม่');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (busy || !confirm(`ต้องการลบนายหน้า "${name}" ออกจากรายการแนะนำหรือไม่? บัญชีสมาชิกยังคงอยู่`)) return;
    setBusy(true);
    setError('');
    try {
      setAgents(await deleteAgent(id));
      showNotification('ลบนายหน้าออกจากรายการแนะนำแล้ว');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'ลบนายหน้าไม่สำเร็จ กรุณาลองใหม่');
    } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 text-navy-950">
      <div className="flex flex-wrap items-center justify-between gap-5 rounded-3xl bg-linear-to-br from-navy-950 to-[#11454a] p-6 text-white sm:p-8">
        <div>
          <Link href="/about#about-team" className="inline-flex items-center gap-2 text-sm font-semibold text-gold-300">ดูหน้าทีมงาน <ExternalLink className="size-4" /></Link>
          <h1 className="mt-2 text-2xl font-bold sm:text-3xl">นายหน้าแนะนำ</h1>
          <p className="mt-2 text-sm leading-6 text-slate-200">จัดการรูปและข้อมูลติดต่อที่แสดงบนหน้าแรกและหน้าทีมงาน</p>
        </div>
        <button type="button" onClick={() => openCard()} disabled={actionsDisabled} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold-300 px-5 text-sm font-bold text-navy-950 disabled:opacity-60"><Plus className="size-4" />เพิ่มนายหน้าใหม่</button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-11 min-w-0 flex-1 basis-56 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3">
          <Search className="size-4 shrink-0 text-slate-500" />
          <input type="search" className="w-full min-w-0 bg-transparent py-2 text-sm" placeholder="ค้นหาชื่อ เบอร์โทร หรือพื้นที่" aria-label="ค้นหานายหน้า" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <span className="inline-flex items-center gap-2 text-sm text-slate-600"><Users className="size-4" />{visible.length} จาก {agents.length} คน</span>
        <button type="button" onClick={refresh} disabled={busy || loading || !!editingAgent} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold"><RotateCcw className="size-4" />อัปเดตรายการ</button>
      </div>
      {notification && <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800"><CheckCircle2 className="size-4" />{notification}</p>}
      {error && !editingAgent && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {cards.error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">โหลดบัตรนายหน้าไม่ได้ กรุณากดอัปเดตรายการก่อนแก้ไข</p>}
      {memberError && !editingAgent && <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">โหลดบัญชีที่เชื่อมกับบัตรไม่ได้ <button type="button" disabled={busy} onClick={() => void members.reload()} className="font-semibold underline">โหลดบัญชีอีกครั้ง</button></p>}
      {loading && <p role="status">กำลังโหลดบัตรนายหน้า…</p>}
      {!loading && !cards.error && !error && !visible.length && <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">{query ? 'ไม่พบข้อมูลที่ค้นหา' : 'ยังไม่มีนายหน้าแนะนำ'}</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        {visible.map(agent => {
          const owner = users.find(user => user.id === agent.user_id);
          return (
            <article key={agent.id} className="flex min-w-0 flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
              <div className="flex items-center gap-4">
                <Portrait agent={agent} />
                <div className="min-w-0">
                  <p className="break-words text-xs font-medium text-gold-700">{agent.title || agent.rank}</p>
                  <h2 className="mt-1 break-words text-lg font-bold">{agent.name}</h2>
                  {agent.zone && <p className="mt-1 flex items-start gap-1 text-sm text-slate-600"><MapPin className="mt-1 size-3.5 shrink-0" /><span className="break-words">{agent.zone}</span></p>}
                </div>
              </div>
              <p className="my-4 break-words rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600">{owner ? 'เชื่อมกับบัญชี ' + owner.full_name : agent.user_id ? 'ยังตรวจสอบบัญชีที่เชื่อมไม่ได้' : 'บัตรอิสระ · ไม่ได้เชื่อมบัญชี'}</p>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 break-all text-sm">
                {agent.phone && <span className="inline-flex items-center gap-2"><Phone className="size-4 text-gold-600" />{agent.phone}</span>}
                {agent.line_id && <span className="text-emerald-800">LINE · {agent.line_id}</span>}
                {agent.facebook && <span className="text-blue-800">Facebook</span>}
              </div>
              {agent.specialty && <p className="mt-3 break-words text-sm leading-6 text-slate-600">{agent.specialty}</p>}
              <div className="mt-auto flex gap-2 pt-5">
                <button type="button" disabled={actionsDisabled} onClick={() => openCard(agent)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-navy-950 px-4 text-sm font-semibold text-white"><Edit3 className="size-4 text-gold-300" />แก้ไขข้อมูล</button>
                <button type="button" disabled={actionsDisabled} onClick={() => handleDelete(agent.id, agent.name)} aria-label={`ลบบัตรของ ${agent.name}`} className="flex size-11 items-center justify-center rounded-xl border border-red-100 text-red-700"><Trash2 className="size-4" /></button>
              </div>
            </article>
          );
        })}
      </div>

      {/* EDIT / CREATE MODAL */}
      {editingAgent && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div role="dialog" aria-modal="true" aria-labelledby="agent-heading" className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white p-4 sm:px-6">
              <h3 id="agent-heading" className="text-lg font-bold">{isCreating ? 'เพิ่มนายหน้าใหม่' : 'แก้ไขบัตรนายหน้า'}</h3>
              <button type="button" aria-label="ปิดหน้าต่าง" disabled={busy} onClick={() => { setEditingAgent(null); setError(''); }} className="rounded-full p-2 text-slate-600 hover:bg-slate-100"><X className="size-5" /></button>
            </div>
            <form onSubmit={handleSave} aria-busy={busy || imageBusy} className="space-y-5 p-4 sm:p-6">
              <fieldset disabled={busy || imageBusy} className="min-w-0 space-y-3 rounded-2xl border border-amber-100 bg-amber-50/60 p-4">
                <label htmlFor="linked-member" className="flex items-center gap-2 text-sm font-bold"><UserPlus className="size-4" />บัญชีที่เชื่อมกับบัตรนี้</label>
                <select id="linked-member" value={editingAgent.user_id || ''} disabled={memberError || members.loading} onChange={e => selectMember(e.target.value)}
                  className="min-h-11 w-full min-w-0 rounded-xl border border-amber-200 bg-white px-3 text-sm">
                  <option value="">ไม่เชื่อมบัญชี</option>
                  {editingAgent.user_id && !linked && <option value={editingAgent.user_id}>ยังตรวจสอบบัญชีที่เชื่อมไม่ได้</option>}
                  {users.map(user => {
                    const used = agents.some(row => row.id !== editingAgent.id && row.user_id === user.id);
                    return <option key={user.id} value={user.id} disabled={used}>{user.full_name} · {user.email || user.phone || 'สมาชิก'}{used ? ' (มีบัตรแล้ว)' : ''}</option>;
                  })}
                </select>
                {members.loading ? <p role="status" className="text-xs">กำลังตรวจสอบบัญชี…</p>
                  : memberError ? <p role="alert" className="text-xs text-amber-900">โหลดบัญชีไม่ได้ <button type="button" className="font-semibold underline" onClick={() => void members.reload()}>โหลดบัญชีอีกครั้ง</button></p>
                  : <p className="text-xs leading-5 text-slate-700">การเลือกบัญชีจะนำชื่อ รูป และข้อมูลติดต่อมาใส่ในแบบฟอร์ม กรุณาตรวจก่อนเผยแพร่ การเปลี่ยนคนจะล้างข้อมูลของคนเดิมในแบบฟอร์ม</p>}
                {linked && <button type="button" className="min-h-10 rounded-xl border border-amber-200 bg-white px-3 text-sm font-medium" onClick={() => selectMember(linked.id)}>ดึงข้อมูลล่าสุดจากโปรไฟล์</button>}
              </fieldset>
              <AvatarEditor key={editingAgent.user_id || editingAgent.id} value={editingAgent.photo_url}
                onChange={photo_url => setEditingAgent(previous => previous && { ...previous, photo_url })}
                onBusy={setImageBusy} disabled={busy} allowLink />
              <p className="text-xs leading-5 text-slate-600">ใส่อย่างน้อยหนึ่งช่องทางติดต่อ · โทรศัพท์ LINE หรือ Facebook</p>
              <fieldset disabled={busy} className="min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="agent-field-1" className="block text-xs font-bold text-navy-950 mb-1">
                    ชื่อ - นามสกุล (พร้อมชื่อเล่น) *
                  </label>
                  <input id="agent-field-1"
                    type="text"
                    required
                    value={editingAgent.name}
                    onChange={(e) => setEditingAgent({ ...editingAgent, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    placeholder="เช่น คุณฉันทากร นวลจันทร์ (เบนซ์)"
                  />
                </div>

                <div>
                  <label htmlFor="agent-field-2" className="block text-xs font-bold text-navy-950 mb-1">
                    ป้ายตำแหน่งบนบัตร
                  </label>
                  <select id="agent-field-2"
                    value={editingAgent.rank || 'นายหน้า'}
                    onChange={(e) => setEditingAgent({ ...editingAgent, rank: e.target.value as ExtendedAgent['rank'] })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                  >
                    <option value="แอดมิน">แอดมิน (Admin / ผู้บริหาร)</option>
                    <option value="นายหน้า">นายหน้า (Agent / ที่ปรึกษา)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="agent-field-3" className="block text-xs font-bold text-navy-950 mb-1">
                    ชื่อตำแหน่งทางการ (Title)
                  </label>
                  <input id="agent-field-3"
                    type="text"
                    value={editingAgent.title}
                    onChange={(e) => setEditingAgent({ ...editingAgent, title: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    placeholder="เช่น กรรมการผู้จัดการ & หัวหน้าฝ่ายที่ปรึกษา"
                  />
                </div>

                <div>
                  <label htmlFor="agent-field-4" className="block text-xs font-bold text-navy-950 mb-1">
                    เบอร์โทรศัพท์ติดต่อ
                  </label>
                  <input id="agent-field-4"
                    type="tel"
                    value={editingAgent.phone}
                    onChange={(e) => setEditingAgent({ ...editingAgent, phone: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-mono text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    placeholder="081-604-0097"
                  />
                </div>

                <div>
                  <label htmlFor="agent-field-5" className="block text-xs font-bold text-navy-950 mb-1">
                    LINE Official หรือ LINE ID
                  </label>
                  <input id="agent-field-5"
                    type="text"
                    value={editingAgent.line_id}
                    onChange={(e) => setEditingAgent({ ...editingAgent, line_id: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    placeholder="@930xzcyi"
                  />
                </div>

                <div>
                  <label htmlFor="agent-field-6" className="block text-xs font-bold text-navy-950 mb-1">
                    อีเมลติดต่อ
                  </label>
                  <input id="agent-field-6"
                    type="email"
                    value={editingAgent.email}
                    onChange={(e) => setEditingAgent({ ...editingAgent, email: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    placeholder="contact@chantakornproperty.com"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="agent-field-7" className="block text-xs font-bold text-navy-950 mb-1">
                    ลิงก์ Facebook (Facebook Profile / Page URL)
                  </label>
                  <input id="agent-field-7"
                    type="text"
                    value={editingAgent.facebook || ''}
                    onChange={(e) => setEditingAgent({ ...editingAgent, facebook: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    placeholder="https://www.facebook.com/..."
                  />
                </div>

                <div>
                  <label htmlFor="agent-field-8" className="block text-xs font-bold text-navy-950 mb-1">
                    พื้นที่รับผิดชอบ (Zone)
                  </label>
                  <input id="agent-field-8"
                    type="text"
                    value={editingAgent.zone}
                    onChange={(e) => setEditingAgent({ ...editingAgent, zone: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    placeholder="เช่น โซน ม.อ. – คอหงส์ – ปุณณกัณฑ์"
                  />
                </div>

                <div>
                  <label htmlFor="agent-field-9" className="block text-xs font-bold text-navy-950 mb-1">
                    ความเชี่ยวชาญเฉพาะทาง (Specialty)
                  </label>
                  <input id="agent-field-9"
                    type="text"
                    value={editingAgent.specialty}
                    onChange={(e) => setEditingAgent({ ...editingAgent, specialty: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    placeholder="เช่น คอนโดปล่อยเช่า, บ้านเดี่ยว, ที่ดินจัดสรร"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                  <div>
                    <label htmlFor="agent-field-10" className="block text-[11px] font-bold text-slate-700 mb-1">
                      ประสบการณ์ (ปี)
                    </label>
                  <input id="agent-field-10"
                      type="number"
                      min="0"
                      value={editingAgent.experienceYears}
                      onChange={(e) => setEditingAgent({ ...editingAgent, experienceYears: Number(e.target.value) })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    />
                  </div>

                  <div>
                    <label htmlFor="agent-field-11" className="block text-[11px] font-bold text-slate-700 mb-1">
                      ปิดการขาย (รายการ)
                    </label>
                  <input id="agent-field-11"
                      type="number"
                      min="0"
                      value={editingAgent.closedDeals}
                      onChange={(e) => setEditingAgent({ ...editingAgent, closedDeals: Number(e.target.value) })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    />
                  </div>

                  <div>
                    <label htmlFor="agent-field-12" className="block text-[11px] font-bold text-slate-700 mb-1">
                      คะแนนรีวิว (Rating)
                    </label>
                  <input id="agent-field-12"
                      type="number"
                      step="0.1"
                      min="0"
                      max="5"
                      value={editingAgent.rating}
                      onChange={(e) => setEditingAgent({ ...editingAgent, rating: Number(e.target.value) })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="agent-field-13" className="block text-xs font-bold text-navy-950 mb-1">
                    ประวัติและคำแนะนำตัว (Bio)
                  </label>
                  <textarea id="agent-field-13"
                    rows={3}
                    value={editingAgent.bio}
                    onChange={(e) => setEditingAgent({ ...editingAgent, bio: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-navy-950 focus:ring-2 focus:ring-gold-400 outline-hidden resize-none"
                    placeholder="เขียนแนะนำตัว ความเชี่ยวชาญ และความตั้งใจในการดูแลลูกค้า..."
                  />
                </div>
              </div>

              </fieldset>
              {linked && canSync && <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
                <input type="checkbox" disabled={busy} checked={syncLinkedProfile} onChange={e => setSyncLinkedProfile(e.target.checked)} className="mt-1 size-4 shrink-0" />
                <span>อัปเดตโปรไฟล์ของ {linked.full_name} ด้วย
                  <span className="mt-1 block text-xs leading-5 text-slate-600">แทนที่ชื่อ รูป โทรศัพท์ LINE Facebook และคำแนะนำตัว รวมถึงช่องที่เว้นว่าง สิทธิ์และอีเมลเข้าสู่ระบบจะคงเดิม</span>
                </span>
              </label>}
              {error && <p role="alert" className="break-words rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-end space-x-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { setEditingAgent(null); setError(''); }}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={busy || imageBusy}
                  className="px-6 py-2.5 rounded-xl bg-navy-950 hover:bg-navy-900 text-gold-400 text-xs font-black shadow-md flex items-center space-x-2 transition-all cursor-pointer"
                >
                  <Save className="w-4 h-4 text-gold-400" />
                  <span>{busy ? 'กำลังบันทึก…' : imageBusy ? 'กำลังเตรียมรูป…' : syncLinkedProfile ? 'บันทึกทั้งสองที่' : 'บันทึกข้อมูลนายหน้า'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
