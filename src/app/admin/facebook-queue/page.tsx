'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Facebook,
  LayoutGrid,
  ListChecks,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Users,
} from 'lucide-react';
import FacebookQueueCard from '@/components/admin/FacebookQueueCard';
import FacebookPostingMatrix from '@/components/admin/FacebookPostingMatrix';
import FacebookGroupManager from '@/components/admin/FacebookGroupManager';
import { fetchAdminCatalog } from '@/lib/store/properties-store';
import {
  loadFacebookGroupPosts,
  loadFacebookGroups,
  loadFacebookQueueSettings,
  recordFacebookGroupPost,
  saveFacebookGroups,
  saveFacebookQueueSettings,
} from '@/lib/store/facebook-groups-store';
import {
  createFacebookGroup,
  postStatus,
  lastPostedAt,
  type FacebookGroupPostEntry,
  type TeamFacebookGroup,
} from '@/lib/facebook-groups';
import {
  buildDailyPostingQueue,
  buildPostingMatrix,
  clampDailyPostLimit,
  DEFAULT_DAILY_POST_LIMIT,
  MAX_DAILY_POST_LIMIT,
  MIN_DAILY_POST_LIMIT,
  parseBulkFacebookGroups,
  QUEUE_TONES,
  queueItemKey,
  REPOST_COOLDOWN_DAYS,
  type BulkGroupImportResult,
  type QueueItem,
} from '@/lib/facebook-queue';
import type { Property } from '@/lib/types';

type QueueTab = 'queue' | 'matrix' | 'groups';

function hashForSpotlight(propertyId: string, groupId: string): number {
  const input = `${propertyId}::${groupId}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export default function AdminFacebookQueuePage() {
  const [activeTab, setActiveTab] = useState<QueueTab>('queue');
  const [properties, setProperties] = useState<Property[]>([]);
  const [groups, setGroups] = useState<TeamFacebookGroup[]>([]);
  const [postLog, setPostLog] = useState<FacebookGroupPostEntry[]>([]);
  const [dailyLimit, setDailyLimit] = useState<number>(DEFAULT_DAILY_POST_LIMIT);
  const [limitInput, setLimitInput] = useState<string>(String(DEFAULT_DAILY_POST_LIMIT));
  const [savingLimit, setSavingLimit] = useState(false);
  const [savingGroups, setSavingGroups] = useState(false);
  const [recordingKey, setRecordingKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [showBeyondLimit, setShowBeyondLimit] = useState(false);
  const [skippedKeys, setSkippedKeys] = useState<Set<string>>(() => new Set());
  const [selectedPair, setSelectedPair] = useState<{ propertyId: string; groupId: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const revisionRef = useRef(0);

  const loadAll = useCallback(async () => {
    const revision = ++revisionRef.current;
    setLoading(true);
    setError('');
    try {
      const [loadedProps, loadedGroups, loadedPosts, loadedSettings] = await Promise.all([
        fetchAdminCatalog(),
        loadFacebookGroups(),
        loadFacebookGroupPosts(),
        loadFacebookQueueSettings(),
      ]);
      if (revision !== revisionRef.current) return;
      setProperties(loadedProps);
      setGroups(loadedGroups);
      setPostLog(loadedPosts);
      setDailyLimit(loadedSettings.dailyLimit);
      setLimitInput(String(loadedSettings.dailyLimit));
      setNow(Date.now());
    } catch (err) {
      if (revision === revisionRef.current) {
        setError(err instanceof Error ? err.message : 'โหลดข้อมูลคิวโพสต์ไม่สำเร็จ กรุณาลองอีกครั้ง');
      }
    } finally {
      if (revision === revisionRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    return () => {
      revisionRef.current += 1;
    };
  }, [loadAll]);

  const matrix = useMemo(
    () => buildPostingMatrix(properties, groups, postLog, now, dailyLimit),
    [properties, groups, postLog, now, dailyLimit],
  );

  const dailyQueue = useMemo(
    () => buildDailyPostingQueue(properties, groups, postLog, {
      now,
      dailyLimit,
      skippedKeys,
      includeBeyondLimit: showBeyondLimit,
    }),
    [properties, groups, postLog, now, dailyLimit, skippedKeys, showBeyondLimit],
  );

  const spotlightItem: QueueItem | null = useMemo(() => {
    if (!selectedPair) return null;
    const property = properties.find(p => p.id === selectedPair.propertyId);
    const group = groups.find(g => g.id === selectedPair.groupId);
    if (!property || !group) return null;
    const status = postStatus(postLog, group.id, property.id, now);
    const seed = hashForSpotlight(property.id, group.id);
    return {
      key: queueItemKey(property.id, group.id),
      property,
      group,
      status,
      lastPostedAt: lastPostedAt(postLog, group.id, property.id),
      priorityReason: status.kind === 'never' ? 'never' : 'repost_ready',
      recommendedTone: QUEUE_TONES[seed % QUEUE_TONES.length],
      variantSeed: seed,
    };
  }, [selectedPair, properties, groups, postLog, now]);

  const handleSaveDailyLimit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingLimit) return;
    const nextLimit = clampDailyPostLimit(limitInput);
    setSavingLimit(true);
    setError('');
    setFeedback('');
    try {
      const saved = await saveFacebookQueueSettings({ dailyLimit: nextLimit });
      setDailyLimit(saved.dailyLimit);
      setLimitInput(String(saved.dailyLimit));
      setFeedback(`บันทึกจำนวนโพสต์ต่อวันเป็น ${saved.dailyLimit} โพสต์แล้ว`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกจำนวนโพสต์ต่อวันไม่สำเร็จ');
    } finally {
      setSavingLimit(false);
    }
  };

  const handleRecordPost = async (groupId: string, propertyId: string) => {
    const key = queueItemKey(propertyId, groupId);
    if (recordingKey) return;
    setRecordingKey(key);
    setError('');
    setFeedback('');
    try {
      const nextLog = await recordFacebookGroupPost(groupId, propertyId);
      setPostLog(nextLog);
      setNow(Date.now());
      const propTitle = properties.find(p => p.id === propertyId)?.title || 'ทรัพย์';
      const groupName = groups.find(g => g.id === groupId)?.name || 'กลุ่ม';
      setFeedback(`บันทึกแล้วว่าโพสต์ “${propTitle}” ลงกลุ่ม “${groupName}”`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกประวัติการโพสต์ไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setRecordingKey(null);
    }
  };

  const handleSkipItem = (key: string) => {
    setSkippedKeys(prev => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const handleAddGroup = async (name: string, url: string) => {
    const created = createFacebookGroup(name, url, groups);
    setSavingGroups(true);
    setError('');
    setFeedback('');
    try {
      const saved = await saveFacebookGroups([...groups, created]);
      setGroups(saved);
      setFeedback(`เพิ่มกลุ่ม “${created.name}” แล้ว`);
    } finally {
      setSavingGroups(false);
    }
  };

  const handleBulkImport = async (rawText: string): Promise<BulkGroupImportResult> => {
    const result = parseBulkFacebookGroups(rawText, groups);
    if (result.added.length === 0) return result;
    setSavingGroups(true);
    setError('');
    setFeedback('');
    try {
      const saved = await saveFacebookGroups([...groups, ...result.added]);
      setGroups(saved);
      setFeedback(`นำเข้ากลุ่ม Facebook สำเร็จ ${result.added.length} กลุ่ม`);
      return result;
    } finally {
      setSavingGroups(false);
    }
  };

  const handleRemoveGroup = async (group: TeamFacebookGroup) => {
    setSavingGroups(true);
    setError('');
    setFeedback('');
    try {
      const saved = await saveFacebookGroups(groups.filter(item => item.id !== group.id));
      setGroups(saved);
      if (selectedPair?.groupId === group.id) setSelectedPair(null);
      setFeedback(`ลบกลุ่ม “${group.name}” แล้ว`);
    } finally {
      setSavingGroups(false);
    }
  };

  const handleSelectMatrixCell = (property: Property, group: TeamFacebookGroup) => {
    setSelectedPair({ propertyId: property.id, groupId: group.id });
    setActiveTab('matrix');
  };

  const tabs: Array<{ id: QueueTab; label: string; icon: typeof ListChecks; badge?: string }> = [
    {
      id: 'queue',
      label: 'คิววันนี้',
      icon: ListChecks,
      badge: groups.length > 0 ? String(dailyQueue.remainingToday) : undefined,
    },
    {
      id: 'matrix',
      label: 'ตารางภาพรวม',
      icon: LayoutGrid,
    },
    {
      id: 'groups',
      label: 'จัดการกลุ่ม',
      icon: Users,
      badge: String(groups.length),
    },
  ];

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold tracking-wider text-gold-700">คิวโพสต์ FACEBOOK</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-navy-950 sm:text-3xl">
            คิวโพสต์ลงกลุ่ม Facebook
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            ระบบเลือกคู่ทรัพย์กับกลุ่มให้ทุกวัน เว้นระยะโพสต์ซ้ำ {REPOST_COOLDOWN_DAYS} วันต่อกลุ่ม และจำกัดจำนวนต่อวัน
            คุณกดคัดลอก ดาวน์โหลดรูป แล้วไปวางโพสต์ใน Facebook เองได้เลย
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            รีเฟรช
          </button>
          <Link
            href="/admin/automation"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-navy-950 px-4 text-xs font-bold text-white hover:bg-navy-900"
          >
            <Sparkles className="h-4 w-4 text-gold-300" />
            ช่วยเขียนโพสต์เดี่ยว
          </Link>
        </div>
      </header>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <span>{error}</span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold"
          >
            ลองใหม่
          </button>
        </div>
      )}

      {feedback && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{feedback}</span>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">โพสต์แล้ววันนี้</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-navy-950">
            {loading ? '—' : `${matrix.summary.postedTodayCount} / ${dailyLimit}`}
          </p>
          <form onSubmit={e => void handleSaveDailyLimit(e)} className="mt-2 flex items-center gap-1.5">
            <label htmlFor="daily-post-limit" className="shrink-0 text-[11px] text-slate-500">
              เป้า/วัน
            </label>
            <input
              id="daily-post-limit"
              type="number"
              min={MIN_DAILY_POST_LIMIT}
              max={MAX_DAILY_POST_LIMIT}
              value={limitInput}
              onChange={event => setLimitInput(event.target.value)}
              className="w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold text-navy-950"
            />
            <button
              type="submit"
              disabled={savingLimit || loading}
              className="rounded-lg bg-navy-950 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-navy-900 disabled:opacity-50"
            >
              {savingLimit ? '…' : 'บันทึก'}
            </button>
          </form>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">คิวที่เหลือวันนี้</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-navy-950">
            {loading ? '—' : dailyQueue.remainingToday}
          </p>
          <p className="mt-2 text-[11px] text-slate-500">
            {loading ? 'กำลังคำนวณ…' : `จากทั้งหมด ${dailyQueue.totalEligibleCount} คู่ที่พร้อมโพสต์`}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">คู่ที่ยังไม่เคยโพสต์</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-navy-950">
            {loading ? '—' : matrix.summary.neverCount.toLocaleString('th-TH')}
          </p>
          <p className="mt-2 text-[11px] text-slate-500">
            {loading ? 'กำลังคำนวณ…' : `จากทั้งหมด ${matrix.summary.totalCells.toLocaleString('th-TH')} คู่`}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">ทรัพย์พร้อมโพสต์ / กลุ่ม</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-navy-950">
            {loading ? '—' : `${matrix.summary.activePropertiesCount} · ${groups.length}`}
          </p>
          <p className="mt-2 text-[11px] text-slate-500">
            {loading
              ? 'กำลังโหลด…'
              : `${matrix.summary.activePropertiesCount} ทรัพย์ · ${groups.length} กลุ่ม${matrix.summary.skippedUnpublishedCount > 0 ? ` (ข้ามฉบับร่าง ${matrix.summary.skippedUnpublishedCount})` : ''}`}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3" role="tablist" aria-label="มุมมองคิวโพสต์ Facebook">
        {tabs.map(tab => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-xs font-bold transition ${
                active
                  ? 'bg-[#1877F2] text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-navy-950'
                }`}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Content */}
      {loading ? (
        <div role="status" className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-12 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-[#1877F2]" />
          <span>กำลังโหลดข้อมูลทรัพย์ กลุ่ม และประวัติการโพสต์…</span>
        </div>
      ) : groups.length === 0 ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-5">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-navy-950">
              <Facebook className="h-5 w-5 text-[#1877F2]" />
              เริ่มต้นใช้งาน: เพิ่มกลุ่ม Facebook ของทีม
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
              ตอนนี้ในระบบหลังบ้านยังไม่มีรายชื่อกลุ่ม Facebook (มีทรัพย์พร้อมโพสต์แล้ว {matrix.summary.activePropertiesCount} รายการ)
              เพิ่มทีละกลุ่มหรือวางหลายกลุ่มพร้อมกันด้านล่าง เมื่อบันทึกแล้วระบบจะจัดคิวรายวันและตารางภาพรวมให้ทันที
            </p>
          </div>
          <FacebookGroupManager
            groups={groups}
            saving={savingGroups}
            onAddGroup={handleAddGroup}
            onBulkImport={handleBulkImport}
            onRemoveGroup={handleRemoveGroup}
          />
        </div>
      ) : activeTab === 'groups' ? (
        <FacebookGroupManager
          groups={groups}
          saving={savingGroups}
          onAddGroup={handleAddGroup}
          onBulkImport={handleBulkImport}
          onRemoveGroup={handleRemoveGroup}
        />
      ) : activeTab === 'matrix' ? (
        <div className="space-y-5">
          {spotlightItem && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-600">การ์ดงานที่เลือกจากตารางภาพรวม</p>
              <FacebookQueueCard
                key={spotlightItem.key}
                item={spotlightItem}
                onRecordPost={handleRecordPost}
                recordingKey={recordingKey}
                onCloseSpotlight={() => setSelectedPair(null)}
              />
            </div>
          )}
          <FacebookPostingMatrix
            rows={matrix.rows}
            groups={groups}
            selectedKey={spotlightItem?.key ?? null}
            onSelectCell={handleSelectMatrixCell}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {skippedKeys.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
              <span>ข้ามไว้ชั่วคราว {skippedKeys.size} รายการในรอบนี้</span>
              <button
                type="button"
                onClick={() => setSkippedKeys(new Set())}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 font-bold text-navy-950 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                รีเซ็ตรายการที่ข้าม
              </button>
            </div>
          )}

          {dailyQueue.remainingToday === 0 && dailyQueue.totalEligibleCount > 0 && (
            <div role="status" className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div>
                  <p className="font-bold">ครบเป้า {dailyLimit} โพสต์สำหรับวันนี้แล้ว</p>
                  <p className="mt-0.5 text-xs text-amber-900">
                    แนะนำให้พักก่อนเพื่อลดความเสี่ยงบัญชีถูก Facebook จำกัดการโพสต์ หรือกดดูคิวเพิ่มเติมหากต้องการทำต่อ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBeyondLimit(prev => !prev)}
                className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl border border-amber-400 bg-white px-3.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                {showBeyondLimit ? 'ซ่อนคิวเพิ่มเติม' : `แสดงคิวเพิ่มเติม (${dailyQueue.totalEligibleCount})`}
              </button>
            </div>
          )}

          {dailyQueue.items.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-500" />
              <h2 className="mt-3 text-base font-bold text-navy-950">
                {matrix.summary.activePropertiesCount === 0
                  ? 'ยังไม่มีทรัพย์ที่เผยแพร่แล้ว'
                  : dailyQueue.totalEligibleCount === 0
                    ? `ไม่มีคู่ที่รอโพสต์ในวันนี้`
                    : `ทำครบเป้าวันนี้แล้ว`}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
                {matrix.summary.activePropertiesCount === 0
                  ? 'เผยแพร่ทรัพย์อย่างน้อย 1 รายการในหน้าจัดการทรัพย์ก่อน แล้วระบบจะนำมาจัดคิวให้อัตโนมัติ'
                  : dailyQueue.totalEligibleCount === 0
                    ? `ทรัพย์ที่พร้อมโพสต์ทั้งหมดถูกโพสต์ครบในรอบ ${REPOST_COOLDOWN_DAYS} วันล่าสุดแล้ว (หรือถูกข้ามไว้ในรอบนี้)`
                    : 'กลับมาดำเนินการต่อในวันพรุ่งนี้ หรือปรับเป้าจำนวนโพสต์ต่อวันด้านบน'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {dailyQueue.items.map((item, idx) => (
                <FacebookQueueCard
                  key={item.key}
                  item={item}
                  index={idx}
                  onRecordPost={handleRecordPost}
                  onSkip={handleSkipItem}
                  recordingKey={recordingKey}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
