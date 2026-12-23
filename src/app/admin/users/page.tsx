'use client';

import React, { useState } from 'react';
import { staffRead, useStaffRows } from '@/lib/admin-read';
import { 
  Users, 
  ShieldCheck, 
  UserCheck, 
  UserPlus, 
  Mail, 
  Phone, 
  Search, 
  Check, 
  Shield,
  Trash2,
  Pencil,
  X,
  MessageCircle,
  Facebook,
  Star,
  Sparkles
} from 'lucide-react';
import { UserProfile } from '@/lib/types';
import { dataBackend } from '@/lib/backend';
import { 
  fetchUsers,
  updateUserProfile, 
  updateUserRole, 
  addUser, 
  deleteUser 
} from '@/lib/store/properties-store';
import { fetchAgents, updateAgent } from '@/lib/store/agents-store';
import { ExtendedAgent } from '@/data/agents';

export default function AdminUsersPage() {
  const { rows: users, setRows: setUsers, loading, reload, error: readError } = useStaffRows(fetchUsers);
  const isCloudBackend = dataBackend === 'firebase';
  const [busy, setBusy] = useState(false);
  const saving = React.useRef(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'ADMIN' | 'AGENT' | 'USER'>('ALL');
  const [showAddModal, setShowAddModal] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  const [error, setError] = useState('');

  // Edit user state
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLineId, setEditLineId] = useState('');
  const [editFacebook, setEditFacebook] = useState('');

  // New user form state
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLineId, setNewLineId] = useState('');
  const [newFacebook, setNewFacebook] = useState('');
  const [newRole, setNewRole] = useState<'ADMIN' | 'AGENT' | 'USER'>('AGENT');

  function beginSave() {
    if (saving.current || loading || readError) return false;
    saving.current = true;
    setBusy(true);
    setError('');
    setNotification(null);
    return true;
  }

  function endSave() {
    saving.current = false;
    setBusy(false);
  }

  const triggerNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => {
      setNotification(null);
    }, 3500);
  };

  const openEditModal = (user: UserProfile) => {
    setError('');
    setEditingUser(user);
    setEditFullName(user.full_name || '');
    setEditEmail(user.email || '');
    setEditPhone(user.phone || '');
    setEditLineId(user.line_id || '');
    setEditFacebook(user.facebook || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || !editFullName.trim() || !beginSave()) return;
    try {
      const updated = await updateUserProfile(editingUser.id, {
        full_name: editFullName.trim(),
        ...(!isCloudBackend ? { email: editEmail.trim() } : {}),
        phone: editPhone.trim(),
        line_id: editLineId.trim(),
        facebook: editFacebook.trim(),
      });

      setUsers(updated);
      setEditingUser(null);
      triggerNotification(`บันทึกข้อมูล "${editFullName}" สำเร็จ`);
    } catch {
      setError('บันทึกข้อมูลผู้ใช้ไม่สำเร็จ กรุณาตรวจสอบสิทธิ์และลองใหม่');
    } finally { endSave(); }
  };

  const handlePromoteToFeaturedAgent = async (user: UserProfile) => {
    if (!user.full_name?.trim() || !(user.phone?.trim() || user.line_id?.trim() || user.facebook?.trim())) {
      setError('กรุณากรอกชื่อและช่องทางติดต่ออย่างน้อยหนึ่งช่องทางก่อนสร้างบัตรนายหน้า');
      return;
    }
    const newAgent: ExtendedAgent = {
      id: `agent-${user.id}`,
      user_id: user.id,
      name: user.full_name,
      rank: user.role === 'ADMIN' ? 'แอดมิน' : 'นายหน้า',
      title: 'ที่ปรึกษาอสังหาริมทรัพย์',
      phone: user.phone || '',
      line_id: user.line_id || '',
      facebook: user.facebook || '',
      email: '',
      photo_url: user.avatar_url || '',
      bio: user.bio || '',
      specialty: '',
      zone: '',
      experienceYears: 0,
      closedDeals: 0,
      rating: 0,
      languages: ['ไทย'],
    };

    if (!beginSave()) return;
    try {
      const cards = await staffRead(fetchAgents());
      if (cards.some(card => card.user_id === user.id || card.id === newAgent.id)) {
        setError('สมาชิกคนนี้มีบัตรแล้ว กรุณาแก้ไขในหน้านายหน้าแนะนำ');
        return;
      }
      if (!window.confirm(`เผยแพร่บัตรนายหน้าของ ${newAgent.name} บนเว็บไซต์หรือไม่? ข้อมูลที่จะเผยแพร่ได้แก่ ชื่อ รูปประจำตัว คำแนะนำตัว เบอร์โทร LINE และ Facebook ที่มีในโปรไฟล์`)) return;
      await updateAgent(newAgent.id, newAgent);
      triggerNotification(`เพิ่ม "${user.full_name}" เป็นนายหน้าแนะนำบนหน้าเว็บแล้ว`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'เพิ่มนายหน้าแนะนำไม่สำเร็จ กรุณาลองใหม่');
    } finally { endSave(); }
  };

  const handleRoleChange = async (userId: string, newRole: 'ADMIN' | 'AGENT' | 'USER') => {
    const target = users.find(user => user.id === userId);
    if (!target || target.role === newRole) return;
    if (!window.confirm(`เปลี่ยนสิทธิ์ของ ${target.full_name || target.email || userId} จาก ${target.role} เป็น ${newRole} หรือไม่?`)) return;
    if (!beginSave()) return;
    try {
      const updated = await updateUserRole(userId, newRole);
      setUsers(updated);
      const targetUser = updated.find(u => u.id === userId);
      const roleLabel = newRole === 'ADMIN' ? 'ผู้ดูแลระบบ (ADMIN)' : newRole === 'AGENT' ? 'นายหน้า (AGENT)' : 'ผู้ใช้ทั่วไป (USER)';
      triggerNotification(`อัปเดตสิทธิ์ของ "${targetUser?.full_name}" เป็น ${roleLabel} สำเร็จ`);
    } catch {
      setError('เปลี่ยนสิทธิ์ไม่สำเร็จ กรุณาตรวจสอบสิทธิ์ผู้ดูแลระบบ');
    } finally { endSave(); }
  };

  const handleDeleteUser = async (userId: string, name: string) => {
    const warning = isCloudBackend ? ' การลบโปรไฟล์จะลบสิทธิ์ที่กำหนดไว้ บัญชี Firebase ยังอยู่และสามารถเข้าสู่ระบบใหม่ได้' : '';
    if (window.confirm(`ลบโปรไฟล์ของ "${name}" หรือไม่?${warning}`) && beginSave()) {
      try {
        const updated = await deleteUser(userId);
        setUsers(updated);
        triggerNotification(`ลบโปรไฟล์ "${name}" เรียบร้อยแล้ว`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'ลบโปรไฟล์ไม่สำเร็จ');
      } finally { endSave(); }
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCloudBackend || !newFullName.trim() || !newEmail.trim() || !beginSave()) return;

    const newUser: UserProfile = {
      id: `usr-${Date.now()}`,
      full_name: newFullName.trim(),
      email: newEmail.trim(),
      phone: newPhone.trim() || undefined,
      line_id: newLineId.trim() || undefined,
      facebook: newFacebook.trim() || undefined,
      role: newRole,
    };

    try {
      const updated = await addUser(newUser);
      setUsers(updated);
      setShowAddModal(false);
      setNewFullName('');
      setNewEmail('');
      setNewPhone('');
      setNewLineId('');
      setNewFacebook('');
      setNewRole('AGENT');
      triggerNotification(`เพิ่มสมาชิก "${newUser.full_name}" สำเร็จ`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เพิ่มผู้ใช้ไม่สำเร็จ');
    } finally { endSave(); }
  };

  const filteredUsers = users.filter((u) => {
    if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
    const q = searchQuery.trim().toLowerCase();
    return !q || [u.full_name, u.email, u.phone, u.line_id].some(value => String(value || '').toLowerCase().includes(q));
  });

  const adminCount = users.filter((u) => u.role === 'ADMIN').length;
  const agentCount = users.filter((u) => u.role === 'AGENT').length;
  const generalUserCount = users.filter((u) => u.role === 'USER').length;
  const errorBanner = error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>;
  if (loading) return <p role="status" className="p-6">กำลังโหลดรายชื่อผู้ใช้…</p>;
  if (readError) return (
    <div className="rounded-2xl bg-white p-6 text-center">
      <p role="alert" className="text-red-800">โหลดรายชื่อผู้ใช้ไม่ได้ กรุณาตรวจสอบการเชื่อมต่อและสิทธิ์ผู้ดูแลระบบ</p>
      <button type="button" onClick={() => void reload()} className="mt-4 min-h-11 rounded-xl bg-navy-950 px-5 font-semibold text-white">โหลดรายชื่ออีกครั้ง</button>
    </div>
  );

  return (
    <div className="space-y-6 pb-20">
      {!editingUser && !showAddModal && errorBanner}
      {busy && <p role="status" className="text-sm font-semibold text-navy-900">กำลังบันทึกการเปลี่ยนแปลง…</p>}
      {isCloudBackend && (
        <p className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs font-semibold text-amber-900">
          สำหรับสมาชิกใหม่ ให้สมัครหรือเข้าสู่ระบบบนเว็บไซต์และยืนยันอีเมลก่อน จากนั้นค้นหาอีเมลในตารางเพื่อกำหนดสิทธิ์ การเปลี่ยนอีเมลหรือลบบัญชีต้องทำใน Firebase Authentication
        </p>
      )}
      {/* Notification Toast */}
      {notification && (
        <div className="fixed top-6 right-6 z-50 bg-emerald-900 text-emerald-100 px-5 py-3.5 rounded-2xl shadow-2xl border border-emerald-500/50 flex items-center space-x-2.5 animate-fadeIn">
          <Check className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="text-xs font-semibold">{notification}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white p-6 rounded-2xl border border-surface-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 text-gold-600 font-bold text-xs uppercase tracking-widest mb-1">
            <Shield className="w-4 h-4" />
            <span>ROLE & PERMISSION MANAGEMENT</span>
          </div>
          <h1 className="text-2xl font-extrabold text-navy-950">จัดการสิทธิ์ผู้ดูแลระบบ (Admin & Agents)</h1>
          <p className="text-xs text-brand-muted mt-0.5">
            กำหนดบทบาทผู้ใช้งาน เลือกว่าใครเป็น Admin เพื่อเข้าถึงระบบจัดการทั้งหมด หรือ Agent ดูแลงานขาย
          </p>
        </div>

        {isCloudBackend ? (
          <button type="button" disabled={busy} onClick={() => { setError(''); void reload(); }}
            className="min-h-11 rounded-xl bg-navy-950 px-5 text-sm font-semibold text-gold-400">อัปเดตรายชื่อ</button>
        ) : <button
          disabled={busy} onClick={() => { setError(''); setShowAddModal(true); }}
          className="px-5 py-2.5 bg-navy-950 hover:bg-navy-900 text-gold-400 font-bold text-xs rounded-xl shadow-md flex items-center space-x-2 transition-all self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4 text-gold-400" />
          <span>เพิ่มสมาชิก / แต่งตั้งแอดมิน</span>
        </button>}
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-surface-border shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider block">ผู้ดูแลระบบสูงสุด (ADMIN)</span>
            <div className="text-2xl font-extrabold text-gold-600 mt-1">{adminCount} ท่าน</div>
            <span className="text-[11px] text-gray-400 mt-0.5 block">เข้าถึงและแก้ไขได้ทุกส่วนในระบบ</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-gold-50 text-gold-600 flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-surface-border shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider block">นายหน้า / ตัวแทน (AGENT)</span>
            <div className="text-2xl font-extrabold text-navy-900 mt-1">{agentCount} ท่าน</div>
            <span className="text-[11px] text-gray-400 mt-0.5 block">จัดการทรัพย์ที่ได้รับมอบหมาย</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-navy-900 flex items-center justify-center">
            <UserCheck className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-surface-border shadow-xs flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider block">ลูกค้า / สมาชิกทั่วไป (USER)</span>
            <div className="text-2xl font-extrabold text-gray-700 mt-1">{generalUserCount} ท่าน</div>
            <span className="text-[11px] text-gray-400 mt-0.5 block">บันทึกทรัพย์โปรดและส่งคำขอ</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-gray-100 text-gray-600 flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Filter and Search */}
      <div className="bg-white p-4 rounded-2xl border border-surface-border shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <input
            type="text"
            placeholder="ค้นหาชื่อ อีเมล เบอร์โทร หรือ LINE"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs text-navy-950 focus:outline-hidden focus:ring-2 focus:ring-gold-500"
          />
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
        </div>

        <div className="flex items-center space-x-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          <button
            onClick={() => setRoleFilter('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
              roleFilter === 'ALL' ? 'bg-navy-950 text-gold-400' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            ทั้งหมด ({users.length})
          </button>
          <button
            onClick={() => setRoleFilter('ADMIN')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
              roleFilter === 'ADMIN' ? 'bg-gold-500 text-navy-950 font-bold' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            ยศ: แอดมิน ({adminCount})
          </button>
          <button
            onClick={() => setRoleFilter('AGENT')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
              roleFilter === 'AGENT' ? 'bg-navy-800 text-white font-bold' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            ยศ: นายหน้า ({agentCount})
          </button>
          <button
            onClick={() => setRoleFilter('USER')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
              roleFilter === 'USER' ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            ผู้ใช้ทั่วไป ({generalUserCount})
          </button>
        </div>
      </div>

      {/* Users & Roles Management Table */}
      <div className="bg-white rounded-2xl border border-surface-border shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                <th className="p-4 font-semibold">ผู้ใช้งาน</th>
                <th className="p-4 font-semibold">ข้อมูลติดต่อ</th>
                <th className="p-4 font-semibold">ยศ / บทบาทปัจจุบัน</th>
                <th className="p-4 font-semibold text-center">สิทธิ์ Admin</th>
                <th className="p-4 font-semibold text-center">แต่งตั้งยศ</th>
                <th className="p-4 font-semibold text-right">การจัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-gray-500">
                    ไม่พบรายชื่อผู้ใช้ที่ตรงตามเงื่อนไข
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isAdmin = u.role === 'ADMIN';
                  const isAgent = u.role === 'AGENT';

                  return (
                    <tr key={u.id} className="hover:bg-gray-50/80 transition-colors">
                      {/* Name & Avatar */}
                      <td className="p-4">
                        <div className="flex items-center space-x-3">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm ${
                            isAdmin 
                              ? 'bg-linear-to-br/srgb from-gold-400 to-gold-600 text-navy-950 shadow-xs'
                              : isAgent 
                              ? 'bg-navy-900 text-white' 
                              : 'bg-gray-200 text-gray-700'
                          }`}>
                            {u.full_name?.charAt(0) || 'U'}
                          </div>
                          <div>
                            <div className="font-bold text-navy-950 text-sm flex items-center space-x-1.5">
                              <span>{u.full_name || 'ยังไม่ได้ระบุชื่อ'}</span>
                              {isAdmin && (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-gold-100 text-gold-900 border border-gold-300">
                                  ADMIN
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-gray-400 font-mono">ID: {u.id}</span>
                          </div>
                        </div>
                      </td>

                      {/* Contact Info */}
                      <td className="p-4 text-gray-600">
                        <div className="flex items-center space-x-1.5 text-xs text-gray-900 font-medium">
                          <Mail className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                          <span>{u.email || '-'}</span>
                        </div>
                        {u.phone && (
                          <div className="flex items-center space-x-1.5 text-[11px] text-gray-600 mt-0.5">
                            <Phone className="w-3 h-3 text-gold-600 shrink-0" />
                            <span>{u.phone}</span>
                          </div>
                        )}
                        {u.line_id && (
                          <div className="flex items-center space-x-1.5 text-[11px] text-emerald-600 font-semibold mt-0.5">
                            <MessageCircle className="w-3 h-3 text-emerald-500 shrink-0" />
                            <span>LINE: {u.line_id}</span>
                          </div>
                        )}
                        {u.facebook && (
                          <div className="flex items-center space-x-1.5 text-[11px] text-blue-600 font-medium mt-0.5 truncate max-w-[190px]">
                            <Facebook className="w-3 h-3 text-blue-500 shrink-0" />
                            <span className="truncate">FB: {u.facebook}</span>
                          </div>
                        )}
                      </td>

                      {/* Current Role Badge */}
                      <td className="p-4">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${
                          isAdmin
                            ? 'bg-gold-100 text-gold-900 border border-gold-300'
                            : isAgent
                            ? 'bg-blue-100 text-blue-900 border border-blue-200'
                            : 'bg-gray-100 text-gray-700'
                        }`}>
                          {isAdmin ? '🛡️ ยศ: แอดมิน (ADMIN)' : isAgent ? '👔 ยศ: นายหน้า (AGENT)' : '👤 ผู้ใช้ทั่วไป (USER)'}
                        </span>
                      </td>

                      {/* Quick Toggle Admin Switch */}
                      <td className="p-4 text-center">
                        <button
                          disabled={busy} onClick={() => handleRoleChange(u.id, isAdmin ? 'AGENT' : 'ADMIN')}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                            isAdmin ? 'bg-gold-500' : 'bg-gray-300'
                          }`}
                          title={isAdmin ? 'คลิกเพื่อเปลี่ยนเป็นยศนายหน้า' : 'คลิกเพื่อแต่งตั้งเป็นยศแอดมิน'}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                              isAdmin ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        <span className="block text-[10px] text-gray-500 mt-1">
                          {isAdmin ? 'ยศ: แอดมิน' : 'ยศ: นายหน้า/ทั่วไป'}
                        </span>
                      </td>

                      {/* Role Dropdown Selector */}
                      <td className="p-4 text-center">
                        <select
                          aria-label={`บทบาทของ ${u.full_name || u.email || u.id}`}
                          disabled={busy} value={u.role || 'USER'}
                          onChange={(e) => handleRoleChange(u.id, e.target.value as UserProfile['role'])}
                          className="bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-navy-950 font-bold focus:outline-hidden focus:ring-2 focus:ring-gold-500 cursor-pointer"
                        >
                          <option value="ADMIN">🛡️ ยศ: แอดมิน (ADMIN)</option>
                          <option value="AGENT">👔 ยศ: นายหน้า (AGENT)</option>
                          <option value="USER">👤 ผู้ใช้ทั่วไป (USER)</option>
                        </select>
                      </td>

                      {/* Actions */}
                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end space-x-1.5">
                          <button
                            disabled={busy} onClick={() => handlePromoteToFeaturedAgent(u)}
                            className="px-2 py-1 text-xs font-bold text-navy-950 bg-gold-400/20 hover:bg-gold-400/30 border border-gold-400/40 rounded-lg flex items-center space-x-1 transition-colors"
                            title="แต่งตั้งเป็นนายหน้าแนะนำบนหน้าแรก"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-gold-600" />
                            <span className="hidden sm:inline">ตั้งเป็นนายหน้าแนะนำ</span>
                          </button>
                          <button
                            disabled={busy} onClick={() => openEditModal(u)}
                            className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="แก้ไขข้อมูลผู้ใช้"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            disabled={busy} onClick={() => handleDeleteUser(u.id, u.full_name || u.email || u.id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="ลบโปรไฟล์ผู้ใช้"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Info Guide Box */}
      <div className="bg-navy-950 text-white p-6 rounded-2xl border border-navy-800 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center space-x-2 text-gold-400 font-bold text-sm">
            <ShieldCheck className="w-4 h-4" />
            <span>คำอธิบายสิทธิ์ในระบบ CHANTAKORN PROPERTY</span>
          </div>
          <p className="text-xs text-gray-300 leading-relaxed max-w-2xl">
            • <strong>ADMIN:</strong> มีสิทธิ์สูงสุดในการจัดการทรัพย์ทุกรายการ ดูแลกล่องข้อความผู้ติดต่อ จัดการสมาชิก และปรับแต่งข้อมูลสำนักงาน<br />
            • <strong>AGENT:</strong> มีสิทธิ์เพิ่มและแก้ไขรายการอสังหาริมทรัพย์ที่รับผิดชอบ และดูข้อความนัดหมายเข้าชมทรัพย์<br />
            • <strong>USER:</strong> สิทธิ์สำหรับลูกค้าทั่วไป สามารถค้นหา บันทึกรายการโปรด และส่งคำขอฝากขาย/นัดหมายเข้าชมทรัพย์
          </p>
        </div>
      </div>

      {/* Add User / Assign Admin Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-surface-border animate-fadeIn relative">
            <div className="border-b border-gray-100 pb-4 mb-5">
              <h3 className="text-lg font-bold text-navy-950">เพิ่มผู้ใช้ / แต่งตั้งแอดมินใหม่</h3>
              <p className="text-xs text-brand-muted mt-0.5">
                กรอกข้อมูลและเลือกระดับสิทธิ์ที่ต้องการมอบหมาย
              </p>
            </div>

            <form onSubmit={handleAddUser} className="space-y-4">
              {errorBanner}
              <fieldset disabled={busy} className="min-w-0 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  ชื่อ-นามสกุล *
                </label>
                <input
                  type="text"
                  required
                  placeholder="เช่น คุณกานดา วงศ์สวัสดิ์"
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  อีเมล (สำหรับเข้าสู่ระบบ) *
                </label>
                <input
                  type="email"
                  required
                  placeholder="admin-kanda@chantakornproperty.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  เบอร์โทรศัพท์
                </label>
                <input
                  type="tel"
                  placeholder="081-xxx-xxxx"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center space-x-1">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />
                  <span>LINE ID ของนายหน้า</span>
                </label>
                <input
                  type="text"
                  placeholder="เช่น @930xzcyi หรือ somchai_agent"
                  value={newLineId}
                  onChange={(e) => setNewLineId(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center space-x-1">
                  <Facebook className="w-3.5 h-3.5 text-blue-500" />
                  <span>Facebook Profile / Page ของนายหน้า</span>
                </label>
                <input
                  type="url"
                  placeholder="เช่น https://www.facebook.com/yourprofile"
                  value={newFacebook}
                  onChange={(e) => setNewFacebook(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  ระดับสิทธิ์ในระบบ (Role) *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewRole('ADMIN')}
                    className={`py-2 px-2 text-xs font-bold rounded-xl border transition-all ${
                      newRole === 'ADMIN'
                        ? 'bg-gold-500 text-navy-950 border-gold-500 shadow-xs'
                        : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    🛡️ ยศ: แอดมิน (ADMIN)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewRole('AGENT')}
                    className={`py-2 px-2 text-xs font-bold rounded-xl border transition-all ${
                      newRole === 'AGENT'
                        ? 'bg-navy-900 text-white border-navy-900 shadow-xs'
                        : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    👔 ยศ: นายหน้า (AGENT)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewRole('USER')}
                    className={`py-2 px-2 text-xs font-bold rounded-xl border transition-all ${
                      newRole === 'USER'
                        ? 'bg-gray-800 text-white border-gray-800 shadow-xs'
                        : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    👤 USER
                  </button>
                </div>
                <span className="text-[10px] text-gray-500 mt-1 block">
                  {newRole === 'ADMIN' && 'ผู้ใช้นี้จะสามารถเข้าถึงและแก้ไขทุกส่วนในแดชบอร์ดได้'}
                  {newRole === 'AGENT' && 'ผู้ใช้นี้สามารถจัดการทรัพย์และติดต่อลูกค้าที่ได้รับมอบหมาย'}
                  {newRole === 'USER' && 'สมาชิกทั่วไปสำหรับบันทึกทรัพย์'}
                </span>
              </div>

              <div className="flex items-center space-x-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  disabled={busy} onClick={() => { setError(''); setShowAddModal(false); }}
                  className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-xs font-bold hover:bg-gray-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-navy-950 hover:bg-navy-900 text-gold-400 text-xs font-bold shadow-md"
                >
                  บันทึกผู้ใช้
                </button>
              </div>
              </fieldset>
            </form>
          </div>
        </div>
      )}

      {/* ===== Edit User Modal ===== */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-surface-border animate-fadeIn relative">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-gray-100 pb-4 mb-5">
              <div>
                <h3 className="text-lg font-bold text-navy-950">แก้ไขข้อมูลผู้ใช้</h3>
                <p className="text-xs text-brand-muted mt-0.5">แก้ไขชื่อ-นามสกุล, อีเมล หรือเบอร์โทรศัพท์</p>
              </div>
              <button
                type="button"
                disabled={busy} onClick={() => { setError(''); setEditingUser(null); }}
                className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              {errorBanner}
              <fieldset disabled={busy} className="min-w-0 space-y-4">
              {/* Full Name */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  ชื่อ-นามสกุล *
                </label>
                <input
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                  placeholder="ชื่อ-นามสกุล"
                />
              </div>

              {/* Email */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  {isCloudBackend ? 'อีเมล (เปลี่ยนได้ใน Firebase Authentication)' : 'อีเมล'}
                </label>
                <input
                  type="email"
                  readOnly={isCloudBackend}
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                  placeholder="example@email.com"
                />
              </div>

              {/* Phone */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  เบอร์โทรศัพท์
                </label>
                <input
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                  placeholder="081-xxx-xxxx"
                />
              </div>

              {/* LINE ID */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center space-x-1">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />
                  <span>LINE ID ของนายหน้า</span>
                </label>
                <input
                  type="text"
                  value={editLineId}
                  onChange={(e) => setEditLineId(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-hidden"
                  placeholder="เช่น @930xzcyi หรือ benz_agent"
                />
              </div>

              {/* Facebook */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center space-x-1">
                  <Facebook className="w-3.5 h-3.5 text-blue-500" />
                  <span>Facebook Profile / Page ของนายหน้า</span>
                </label>
                <input
                  type="url"
                  value={editFacebook}
                  onChange={(e) => setEditFacebook(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-hidden"
                  placeholder="เช่น https://www.facebook.com/yourprofile"
                />
              </div>

              {/* Role info (read-only in this modal) */}
              <div className="bg-gray-50 rounded-xl p-3 flex items-center space-x-2 border border-gray-100">
                <Shield className="w-4 h-4 text-gray-400 shrink-0" />
                <span className="text-xs text-gray-600">
                  บทบาทปัจจุบัน:{' '}
                  <strong className="text-navy-950">
                    {editingUser.role === 'ADMIN' ? '🛡️ ADMIN' : editingUser.role === 'AGENT' ? '👔 AGENT' : '👤 USER'}
                  </strong>
                  {' '}(เปลี่ยนสิทธิ์ได้ในตาราง)
                </span>
              </div>

              {/* Buttons */}
              <div className="flex items-center space-x-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  disabled={busy} onClick={() => { setError(''); setEditingUser(null); }}
                  className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-xs font-bold hover:bg-gray-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-navy-950 hover:bg-navy-900 text-gold-400 text-xs font-bold shadow-md flex items-center justify-center space-x-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>บันทึกข้อมูล</span>
                </button>
              </div>
              </fieldset>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
