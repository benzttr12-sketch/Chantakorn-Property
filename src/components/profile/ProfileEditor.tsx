'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { User, ArrowRight, LogOut, LayoutDashboard, Save, Heart, BadgeCheck, Users } from 'lucide-react';
import AvatarEditor from '@/components/profile/AvatarEditor';
import { auth } from '@/lib/firebase/client';
import { dataBackend } from '@/lib/backend';
import { onAuthStateChanged } from 'firebase/auth';
import { getStoredUser, linkedAgentCards, updateCurrentUserProfile, logoutUser, syncFirebaseUserProfile } from '@/lib/auth-helpers';
import { UserProfile } from '@/lib/types';
import { staffRead } from '@/lib/admin-read';

interface ProfileEditorProps {
  isAdminView?: boolean;
}

export default function ProfileEditor({ isAdminView = false }: ProfileEditorProps) {
  const router = useRouter();
  const request = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [cardsLoading, setCardsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [draft, setDraft] = useState<Partial<UserProfile>>({});
  const [cards, setCards] = useState<{ id: string; name: string }[]>([]);
  const [cardId, setCardId] = useState('');
  const [cardError, setCardError] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const loadCards = React.useCallback(async (id: string, current: number) => {
    setCardsLoading(true);
    setCardError(false);
    try {
      const rows = await staffRead(linkedAgentCards(id));
      if (current === request.current) setCards(rows);
    } catch {
      if (current === request.current) setCardError(true);
    } finally {
      if (current === request.current) setCardsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (dataBackend !== 'firebase' || !auth) {
      setUserProfile(getStoredUser());
      setLoading(false);
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, async user => {
      const current = request.current + 1;
      request.current = current;
      setUserProfile(null);
      setDraft({});
      setCards([]);
      setCardsLoading(false);
      setCardId('');
      setCardError(false);
      setSuccessMessage('');
      setErrorMessage('');
      setImageBusy(false);
      setSaving(false);
      setLoading(!!user);
      if (!user) return;
      try {
        const profile = await syncFirebaseUserProfile(user);
        if (current !== request.current) return;
        setUserProfile(profile);
        if (profile.role !== 'USER') void loadCards(profile.id, current);
      } catch {
        if (current === request.current) setErrorMessage('โหลดโปรไฟล์ไม่ได้ กรุณาลองอีกครั้ง');
      } finally {
        if (current === request.current) setLoading(false);
      }
    });
    const session = request;
    return () => { session.current++; unsubscribe(); };
  }, [attempt, loadCards]);

  if (loading) return <p role="status" className="py-20 text-center text-sm text-slate-500">กำลังโหลดโปรไฟล์…</p>;

  if (!userProfile && errorMessage) return (
    <div className="mx-auto my-12 max-w-md rounded-3xl bg-white p-8 text-center shadow">
      <p role="alert" className="font-semibold text-navy-950">{errorMessage}</p>
      <button type="button" className="mt-4 min-h-11 rounded-xl bg-navy-950 px-5 font-semibold text-white"
        onClick={() => { setLoading(true); setAttempt(previous => previous + 1); }}>โหลดโปรไฟล์อีกครั้ง</button>
    </div>
  );

  // If user is not logged in at all
  if (!userProfile) {
    return (
      <div className="max-w-md mx-auto my-12 p-8 bg-white rounded-3xl border border-surface-border shadow-xl text-center">
        <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-gold-50 border border-gold-200 text-gold-600 flex items-center justify-center">
          <User className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-extrabold text-navy-950">ยังไม่ได้เข้าสู่ระบบ</h2>
        <p className="mt-2 text-xs text-brand-muted leading-relaxed">
          กรุณาเข้าสู่ระบบก่อนเพื่อดูและแก้ไขข้อมูลส่วนตัวของคุณ หรือลงทะเบียนสมาชิกใหม่
        </p>
        <div className="mt-6 space-y-2.5">
          <Link
            id="profile-login-btn"
            href={`/login?redirect=${encodeURIComponent(isAdminView ? '/admin/profile' : '/profile')}`}
            className="w-full py-3 px-4 bg-navy-950 hover:bg-navy-900 text-gold-400 font-bold text-xs sm:text-sm rounded-xl shadow-md transition-all flex items-center justify-center space-x-2"
          >
            <span>เข้าสู่ระบบทันที</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/register"
            className="w-full py-2.5 px-4 bg-gray-50 hover:bg-gray-100 text-gray-700 font-semibold text-xs rounded-xl transition-all block"
          >
            สมัครสมาชิกใหม่
          </Link>
        </div>
      </div>
    );
  }

  const staff = userProfile.role !== 'USER';
  const role = userProfile.role === 'ADMIN' ? 'ผู้ดูแลระบบ' : staff ? 'นายหน้า' : 'สมาชิก';
  const profile = { ...userProfile, ...draft };
  const changes: Partial<UserProfile> = {};
  const labels = { full_name: 'ชื่อ', phone: 'โทรศัพท์', line_id: 'LINE', facebook: 'Facebook', bio: 'แนะนำตัว', avatar_url: 'รูปโปรไฟล์' };
  type Field = keyof typeof labels;
  const edited = (Object.keys(labels) as Field[]).filter(key => {
    const next = draft[key]?.trim();
    if (next === undefined || next === (userProfile[key] || '')) return false;
    changes[key] = next;
    return true;
  });
  function change(key: Field, value: string) {
    setDraft(previous => ({ ...previous, [key]: value }));
    setSuccessMessage('');
    setErrorMessage('');
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!userProfile || saving || imageBusy || !edited.length) return;
    if (!profile.full_name?.trim()) { setErrorMessage('กรุณาระบุชื่อและนามสกุล'); return; }
    const current = request.current;
    setSaving(true);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      const updated = await updateCurrentUserProfile(changes, { expectedUserId: userProfile.id, agentId: cardId });
      if (current !== request.current) return;
      setUserProfile(updated);
      setDraft({});
      if (cardId && changes.full_name) setCards(old => old.map(card => card.id === cardId ? { ...card, name: updated.full_name } : card));
      setSuccessMessage(cardId ? 'บันทึกโปรไฟล์และบัตรนายหน้าแล้ว' : 'บันทึกโปรไฟล์ส่วนตัวแล้ว');
      setCardId('');
    } catch (err) {
      if (current === request.current) setErrorMessage(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      if (current === request.current) setSaving(false);
    }
  }
  const input = 'mt-1.5 block min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal text-navy-950 outline-hidden focus:border-gold-500 focus:ring-2 focus:ring-gold-200';
  return (
    <div className="mx-auto max-w-5xl space-y-5 text-navy-950">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-linear-to-br from-navy-950 to-[#11454a] p-6 text-white sm:p-8">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold-300"><BadgeCheck className="size-4" />{role}</span>
          <h1 className="mt-2 text-2xl font-bold sm:text-3xl">โปรไฟล์ส่วนตัว</h1>
          <p className="mt-2 text-sm leading-6 text-slate-200">จัดการรูปและข้อมูลติดต่อของคุณ</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {staff && !isAdminView && <Link id="goto-admin-btn" href="/admin" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold-300 px-4 text-sm font-bold text-navy-950"><LayoutDashboard className="size-4" />แผงควบคุม</Link>}
          <button type="button" id="profile-logout-btn" disabled={saving} onClick={async () => { await logoutUser(); router.push('/'); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/30 px-4 text-sm"><LogOut className="size-4" />ออกจากระบบ</button>
        </div>
      </div>
      <form onSubmit={save} aria-busy={saving || imageBusy} className="grid items-start gap-5 md:grid-cols-[minmax(16rem,0.8fr)_minmax(0,1.6fr)]">
        <div className="min-w-0 space-y-4 rounded-3xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold">รูปประจำตัว</h2>
          <AvatarEditor key={userProfile.id} value={profile.avatar_url || ''} onChange={url => change('avatar_url', url)} onBusy={setImageBusy} disabled={saving} />
          <div className="border-t border-slate-100 pt-4 text-center">
            <p className="break-words text-lg font-bold">{profile.full_name}</p>
            <p className="mt-1 break-all text-sm text-slate-600">{userProfile.email}</p>
            <p className="mt-1 text-xs text-slate-500">{auth?.currentUser?.emailVerified ? 'ยืนยันอีเมลแล้ว' : 'อีเมลสำหรับเข้าสู่ระบบ'}</p>
          </div>
          <div className="grid gap-2 text-sm font-semibold">
            {staff && <Link href="/admin/agents" className="flex min-h-11 items-center gap-2 rounded-xl bg-navy-50 px-3"><Users className="size-4" />จัดการบัตรนายหน้า</Link>}
            <Link href="/favorites" className="flex min-h-11 items-center gap-2 rounded-xl bg-slate-50 px-3"><Heart className="size-4" />ทรัพย์ที่บันทึกไว้</Link>
            {staff && <Link href="/admin/properties" className="flex min-h-11 items-center gap-2 rounded-xl bg-slate-50 px-3"><LayoutDashboard className="size-4" />จัดการทรัพย์</Link>}
          </div>
        </div>
        <fieldset disabled={saving} className="min-w-0 space-y-5 rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
          <h2 className="text-lg font-bold">ข้อมูลติดต่อ</h2>
          <div className="grid gap-4 text-sm font-semibold sm:grid-cols-2">
            <label className="sm:col-span-2">ชื่อและนามสกุล *
              <input id="profile-fullname-input" required maxLength={200} autoComplete="name" className={input} value={profile.full_name || ''} onChange={e => change('full_name', e.target.value)} />
            </label>
            <label>เบอร์โทรศัพท์
              <input id="profile-phone-input" type="tel" autoComplete="tel" maxLength={50} className={input} value={profile.phone || ''} onChange={e => change('phone', e.target.value)} />
            </label>
            <label>LINE ID หรือ LINE OA
              <input id="profile-line-input" maxLength={200} className={input} value={profile.line_id || ''} onChange={e => change('line_id', e.target.value)} />
            </label>
            <label className="sm:col-span-2">Facebook
              <input id="profile-facebook-input" maxLength={2000} placeholder="ชื่อผู้ใช้หรือลิงก์เพจ" className={input} value={profile.facebook || ''} onChange={e => change('facebook', e.target.value)} />
            </label>
            <label className="sm:col-span-2">แนะนำตัว
              <textarea id="profile-bio-input" maxLength={4000} rows={4} className={input} value={profile.bio || ''} onChange={e => change('bio', e.target.value)} />
            </label>
          </div>
          {staff && <div className="space-y-2 rounded-2xl border border-amber-100 bg-amber-50/70 p-4 text-sm leading-6">
            <p className="font-semibold">บัตรนายหน้าบนหน้าแรกและหน้าทีมงาน</p>
            {cards.map(card => <label key={card.id} className="flex cursor-pointer items-start gap-2 break-words"><input type="checkbox" className="mt-1 size-4 shrink-0" checked={cardId === card.id} onChange={e => setCardId(e.target.checked ? card.id : '')} />อัปเดตบัตรของ {card.name} ด้วย</label>)}
            <p className="text-xs leading-5 text-slate-600">{cardsLoading ? 'กำลังตรวจสอบบัตรนายหน้า…' : cardError ? 'ตรวจสอบบัตรไม่ได้ในขณะนี้ ยังบันทึกโปรไฟล์ส่วนตัวได้' : cardId ? 'ช่องที่จะแสดงต่อสาธารณะ ' + (edited.map(key => labels[key]).join(' · ') || 'ยังไม่มีการแก้ไข') : cards.length ? 'หากไม่เลือก ข้อมูลบนบัตรสาธารณะจะคงเดิม' : 'บันทึกเฉพาะโปรไฟล์ส่วนตัว จัดการการเชื่อมบัญชีได้ที่หน้าบัตรนายหน้า'}</p>
            {cardError && <button type="button" className="min-h-10 font-semibold underline" disabled={saving}
              onClick={() => void loadCards(userProfile.id, request.current)}>ตรวจสอบบัตรอีกครั้ง</button>}
          </div>}
          {errorMessage && <p role="alert" className="break-words rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorMessage}</p>}
          <div role="status" className="text-sm font-medium text-emerald-800">{successMessage || (imageBusy ? 'กำลังเตรียมรูป…' : edited.length ? 'ยังไม่ได้บันทึกการเปลี่ยนแปลง' : '')}</div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={!edited.length || imageBusy} onClick={() => { setDraft({}); setCardId(''); setErrorMessage(''); setSuccessMessage(''); }} className="min-h-11 rounded-xl px-4 text-sm font-semibold text-slate-600 disabled:opacity-40">คืนค่าเดิม</button>
            <button type="submit" id="save-profile-btn" disabled={saving || imageBusy || !edited.length} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-navy-950 px-5 text-sm font-bold text-white disabled:opacity-50">
              <Save className="size-4 text-gold-300" />{saving ? 'กำลังบันทึก…' : cardId ? 'บันทึกโปรไฟล์และบัตรนายหน้า' : 'บันทึกการเปลี่ยนแปลง'}
            </button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}
