'use client';

import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { Property } from '@/lib/types';
import type { TeamFacebookGroup } from '@/lib/facebook-groups';
import { queueItemKey, type MatrixRow } from '@/lib/facebook-queue';
import { formatPropertyCode } from '@/lib/utils';

type MatrixFilter = 'all' | 'has_ready' | 'never_posted';

export default function FacebookPostingMatrix({
  rows,
  groups,
  selectedKey,
  onSelectCell,
}: {
  rows: MatrixRow[];
  groups: TeamFacebookGroup[];
  selectedKey: string | null;
  onSelectCell: (property: Property, group: TeamFacebookGroup) => void;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<MatrixFilter>('all');

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(row => {
      if (filter === 'has_ready' && row.readyCount === 0) return false;
      if (filter === 'never_posted' && row.postedCount > 0) return false;
      if (!q) return true;
      return (
        row.property.title.toLowerCase().includes(q)
        || (row.property.district || '').toLowerCase().includes(q)
        || formatPropertyCode(row.property.id).toLowerCase().includes(q)
      );
    });
  }, [rows, search, filter]);

  const filters: Array<{ id: MatrixFilter; label: string }> = [
    { id: 'all', label: `ทั้งหมด (${rows.length})` },
    { id: 'has_ready', label: 'ยังมีกลุ่มพร้อมโพสต์' },
    { id: 'never_posted', label: 'ยังไม่เคยโพสต์เลย' },
  ];

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-300 bg-slate-100" aria-hidden="true" />
            ยังไม่เคยโพสต์
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-sm border border-amber-300 bg-amber-100" aria-hidden="true" />
            โพสต์ไม่ถึง 7 วัน
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-sm border border-emerald-300 bg-emerald-100" aria-hidden="true" />
            ครบ 7 วันแล้ว โพสต์ซ้ำได้
          </span>
        </div>
        <p className="text-[11px] text-slate-500">กดช่องใดก็ได้เพื่อเปิดการ์ดเตรียมข้อความและรูป</p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="ค้นหาชื่อทรัพย์ อำเภอ หรือรหัส CK…"
            aria-label="ค้นหาทรัพย์ในตารางภาพรวม"
            className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-navy-950 focus:border-[#1877F2] focus:bg-white focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {filters.map(item => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={`min-h-10 rounded-xl px-3 text-xs font-bold transition ${
                filter === item.id
                  ? 'bg-navy-950 text-gold-300'
                  : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {filteredRows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
          ไม่พบทรัพย์ที่ตรงกับเงื่อนไขการค้นหา
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full border-collapse text-left text-xs">
            <thead>
              <tr className="bg-slate-50">
                <th
                  scope="col"
                  className="sticky left-0 z-10 min-w-[200px] border-b border-r border-slate-200 bg-slate-50 px-3 py-3 font-bold text-navy-950"
                >
                  ทรัพย์ ({filteredRows.length})
                </th>
                {groups.map(group => (
                  <th
                    key={group.id}
                    scope="col"
                    title={group.name}
                    className="min-w-[116px] max-w-[160px] border-b border-slate-200 px-2 py-3 text-center font-bold text-navy-950"
                  >
                    <span className="line-clamp-2 leading-tight">{group.name}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.map(row => (
                <tr key={row.property.id} className="hover:bg-slate-50/60">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2.5 align-middle font-normal"
                  >
                    <p className="text-[10px] font-semibold text-slate-400">
                      {formatPropertyCode(row.property.id)} · โพสต์แล้ว {row.postedCount}/{groups.length} กลุ่ม
                    </p>
                    <p className="mt-0.5 line-clamp-1 max-w-[220px] text-xs font-bold text-navy-950" title={row.property.title}>
                      {row.property.title}
                    </p>
                  </th>
                  {row.cells.map((cell, cellIdx) => {
                    const group = groups[cellIdx];
                    const cellKey = queueItemKey(row.property.id, group.id);
                    const isSelected = selectedKey === cellKey;
                    const style = cell.status.kind === 'never'
                      ? {
                        className: 'bg-slate-100 text-slate-600 border-slate-200 hover:border-slate-400',
                        label: 'ยังไม่โพสต์',
                        aria: `${row.property.title} ในกลุ่ม ${group.name}: ยังไม่เคยโพสต์`,
                      }
                      : cell.status.kind === 'recent'
                        ? {
                          className: 'bg-amber-100 text-amber-900 border-amber-300 hover:border-amber-500',
                          label: cell.status.daysAgo === 0 ? 'วันนี้' : `${cell.status.daysAgo} วัน`,
                          aria: `${row.property.title} ในกลุ่ม ${group.name}: โพสต์เมื่อ ${cell.status.daysAgo} วันก่อน (ยังไม่ครบ 7 วัน)`,
                        }
                        : {
                          className: 'bg-emerald-100 text-emerald-900 border-emerald-300 hover:border-emerald-500',
                          label: `${cell.status.daysAgo} วัน`,
                          aria: `${row.property.title} ในกลุ่ม ${group.name}: โพสต์ล่าสุด ${cell.status.daysAgo} วันก่อน (โพสต์ซ้ำได้)`,
                        };

                    return (
                      <td key={cellKey} className="px-2 py-2 text-center align-middle">
                        <button
                          type="button"
                          aria-label={style.aria}
                          aria-pressed={isSelected}
                          onClick={() => onSelectCell(row.property, group)}
                          className={`inline-flex min-h-10 w-full items-center justify-center rounded-lg border px-2 py-1.5 text-[11px] font-bold transition ${style.className} ${
                            isSelected ? 'ring-2 ring-[#1877F2] ring-offset-1' : ''
                          }`}
                        >
                          {style.label}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
