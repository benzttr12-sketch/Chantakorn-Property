'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, Loader2, Plus, Trash2, Users } from 'lucide-react';
import { Property } from '@/lib/types';
import {
  canonicalizeFacebookDraft,
  createFacebookGroup,
  type FacebookGroupPostEntry,
  postStatus,
  type TeamFacebookGroup,
} from '@/lib/facebook-groups';
import {
  loadFacebookGroupPosts,
  loadFacebookGroups,
  recordFacebookGroupPost,
  saveFacebookGroups,
} from '@/lib/store/facebook-groups-store';

type RowCopyState = { groupId: string; ok: boolean } | null;

export default function FacebookGroupPostPanel({
  property,
  content,
}: {
  property: Property;
  content: string;
}) {
  const [groups, setGroups] = useState<TeamFacebookGroup[]>([]);
  const [postLog, setPostLog] = useState<FacebookGroupPostEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<RowCopyState>(null);
  const [recordingGroupId, setRecordingGroupId] = useState<string | null>(null);
  const [savingGroups, setSavingGroups] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const activeRef = useRef(false);

  useEffect(() => {
    activeRef.current = true;
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    setCopyState(null);
    setNow(Date.now());

    Promise.all([loadFacebookGroups(), loadFacebookGroupPosts()])
      .then(([loadedGroups, loadedPosts]) => {
        if (!activeRef.current) return;
        setGroups(loadedGroups);
        setPostLog(loadedPosts);
      })
      .catch(error => {
        if (!activeRef.current) return;
        setLoadError(error instanceof Error ? error.message : 'โหลดรายชื่อกลุ่มไม่สำเร็จ กรุณาลองอีกครั้ง');
      })
      .finally(() => {
        if (activeRef.current) setLoading(false);
      });

    return () => {
      activeRef.current = false;
    };
  }, [property.id]);

  const postedCount = groups.filter(
    group => postStatus(postLog, group.id, property.id, now).kind !== 'never',
  ).length;

  const handleCopyAndOpen = async (group: TeamFacebookGroup) => {
    setActionError(null);
    const copyText = canonicalizeFacebookDraft(property, content);
    try {
      await navigator.clipboard.writeText(copyText);
      if (activeRef.current) setCopyState({ groupId: group.id, ok: true });
    } catch {
      if (activeRef.current) setCopyState({ groupId: group.id, ok: false });
    }
    window.open(group.url, '_blank', 'noopener,noreferrer');
  };

  const handleRecordPost = async (groupId: string) => {
    if (recordingGroupId) return;
    setActionError(null);
    setRecordingGroupId(groupId);
    try {
      const nextLog = await recordFacebookGroupPost(groupId, property.id);
      if (!activeRef.current) return;
      setPostLog(nextLog);
      setNow(Date.now());
    } catch (error) {
      if (!activeRef.current) return;
      setActionError(error instanceof Error ? error.message : 'บันทึกการโพสต์ไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      if (activeRef.current) setRecordingGroupId(null);
    }
  };

  const handleAddGroup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingGroups) return;
    setActionError(null);
    let created: TeamFacebookGroup;
    try {
      created = createFacebookGroup(newName, newUrl, groups);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'เพิ่มกลุ่มไม่สำเร็จ');
      return;
    }

    setSavingGroups(true);
    try {
      const saved = await saveFacebookGroups([...groups, created]);
      if (!activeRef.current) return;
      setGroups(saved);
      setNewName('');
      setNewUrl('');
    } catch (error) {
      if (!activeRef.current) return;
      setActionError(error instanceof Error ? error.message : 'บันทึกรายชื่อกลุ่มไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      if (activeRef.current) setSavingGroups(false);
    }
  };

  const handleRemoveGroup = async (group: TeamFacebookGroup) => {
    if (savingGroups) return;
    if (!window.confirm(`ต้องการลบกลุ่ม "${group.name}" ออกจากรายชื่อหรือไม่?`)) return;
    setActionError(null);
    setSavingGroups(true);
    try {
      const saved = await saveFacebookGroups(groups.filter(item => item.id !== group.id));
      if (!activeRef.current) return;
      setGroups(saved);
    } catch (error) {
      if (!activeRef.current) return;
      setActionError(error instanceof Error ? error.message : 'ลบกลุ่มไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      if (activeRef.current) setSavingGroups(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-slate-200 pt-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-navy-950">
            <Users className="h-4 w-4 text-[#1877F2]" />
            โพสต์ลงกลุ่ม Facebook
          </h3>
          {!loading && !loadError && groups.length > 0 && (
            <p className="text-xs font-bold text-slate-600">
              โพสต์ทรัพย์นี้แล้ว {postedCount} จาก {groups.length} กลุ่ม
            </p>
          )}
        </div>
        <p className="text-[11px] leading-relaxed text-slate-500">
          Facebook ไม่อนุญาตให้แอปโพสต์ลงกลุ่มอัตโนมัติ กดปุ่มเพื่อคัดลอกข้อความและเปิดกลุ่ม จากนั้นวางข้อความ แนบรูปที่ดาวน์โหลดไว้ แล้วกดโพสต์
        </p>
      </div>

      {loading && (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          กำลังโหลดรายชื่อกลุ่ม Facebook…
        </p>
      )}

      {loadError && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {loadError}
        </p>
      )}

      {actionError && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {actionError}
        </p>
      )}

      {!loading && !loadError && groups.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-600">
          ยังไม่มีรายชื่อกลุ่ม Facebook กดเปิด &ldquo;จัดการรายชื่อกลุ่ม&rdquo; ด้านล่างเพื่อเพิ่มกลุ่มที่ใช้โพสต์ประจำ
        </p>
      )}

      {!loading && !loadError && groups.length > 0 && (
        <ul aria-label="รายชื่อกลุ่ม Facebook" className="space-y-2">
          {groups.map(group => {
            const status = postStatus(postLog, group.id, property.id, now);
            const isRecording = recordingGroupId === group.id;
            const rowCopy = copyState?.groupId === group.id ? copyState : null;

            return (
              <li
                key={group.id}
                className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3"
              >
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-navy-950">{group.name}</p>
                  <p className="text-[11px] text-slate-500">
                    {status.kind === 'never'
                      ? 'ยังไม่เคยโพสต์ทรัพย์นี้'
                      : `โพสต์ทรัพย์นี้แล้ว ${status.daysAgo} วันก่อน`}
                  </p>
                  {status.kind === 'recent' && (
                    <p role="status" className="rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900">
                      เพิ่งโพสต์ในกลุ่มนี้ โพสต์ซ้ำถี่ๆ อาจถูก Facebook จำกัดการโพสต์
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => handleCopyAndOpen(group)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1877F2] px-3 py-2 text-xs font-bold text-white hover:bg-[#166fe5]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    คัดลอกข้อความและเปิดกลุ่ม
                  </button>
                  <button
                    type="button"
                    disabled={isRecording || Boolean(recordingGroupId)}
                    onClick={() => handleRecordPost(group.id)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-navy-950 hover:bg-slate-100 disabled:cursor-wait disabled:opacity-60"
                  >
                    {isRecording ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                    บันทึกว่าโพสต์แล้ว
                  </button>
                </div>

                {rowCopy?.ok && (
                  <p role="status" className="text-[11px] text-emerald-700">
                    คัดลอกแล้ว เปิดกลุ่มและวางข้อความได้เลย
                  </p>
                )}
                {rowCopy && !rowCopy.ok && (
                  <p role="alert" className="text-[11px] text-red-700">
                    คัดลอกอัตโนมัติไม่ได้ กรุณาคัดลอกข้อความจากด้านบนเอง
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <details className="rounded-2xl border border-slate-200 p-3">
        <summary className="cursor-pointer text-xs font-bold text-navy-950">
          จัดการรายชื่อกลุ่ม ({groups.length})
        </summary>
        <div className="mt-3 space-y-3">
          <form onSubmit={handleAddGroup} className="space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="fb-group-name" className="block text-[11px] font-bold text-slate-700">
                  ชื่อกลุ่ม
                </label>
                <input
                  id="fb-group-name"
                  type="text"
                  value={newName}
                  onChange={event => setNewName(event.target.value)}
                  placeholder="เช่น ซื้อขายบ้านหาดใหญ่"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#1877F2] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="fb-group-url" className="block text-[11px] font-bold text-slate-700">
                  ลิงก์กลุ่ม Facebook
                </label>
                <input
                  id="fb-group-url"
                  type="text"
                  value={newUrl}
                  onChange={event => setNewUrl(event.target.value)}
                  placeholder="https://www.facebook.com/groups/... หรือเลขกลุ่ม"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#1877F2] focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingGroups}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-navy-950 px-3 py-2 text-xs font-bold text-white hover:bg-navy-800 disabled:cursor-wait disabled:opacity-60"
            >
              {savingGroups ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              เพิ่มกลุ่ม
            </button>
          </form>

          {groups.length > 0 && (
            <ul aria-label="แก้ไขรายชื่อกลุ่ม Facebook" className="space-y-1.5 border-t border-slate-100 pt-2">
              {groups.map(group => (
                <li
                  key={group.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-navy-950">{group.name}</p>
                    <p className="truncate text-[11px] text-slate-500">{group.url}</p>
                  </div>
                  <button
                    type="button"
                    disabled={savingGroups}
                    aria-label={`ลบกลุ่ม ${group.name}`}
                    onClick={() => handleRemoveGroup(group)}
                    className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-red-600 hover:bg-red-50 disabled:cursor-wait disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </div>
  );
}
