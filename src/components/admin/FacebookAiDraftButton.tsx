'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import type { Property } from '@/lib/types';
import type { MarketingTone } from '@/lib/automation-engine';
import { dataBackend } from '@/lib/backend';
import { fetchStaffApi } from '@/lib/staff-api';
import { buildAiDescriptionPayload, formatAiFacebookPost } from '@/lib/facebook-ai-draft';

export default function FacebookAiDraftButton({
  property,
  tone,
  onApply,
}: {
  property: Property;
  tone: MarketingTone;
  onApply: (text: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    activeRef.current = true;
    requestIdRef.current += 1;
    setLoading(false);
    setError(null);
    return () => {
      activeRef.current = false;
      requestIdRef.current += 1;
    };
  }, [property.id]);

  if (process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true' || dataBackend !== 'firebase') {
    return null;
  }

  const handleGenerate = async () => {
    if (loading) return;
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    try {
      const response = await fetchStaffApi('/api/ai/generate-property-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildAiDescriptionPayload(property, tone)),
      });
      const data = await response.json().catch(() => null) as {
        success?: boolean;
        error?: string;
        description?: string;
        socialCaption?: string;
        hashtags?: string[];
      } | null;

      if (!activeRef.current || requestId !== requestIdRef.current) return;

      if (!response.ok || !data?.success) {
        setError(data?.error || 'สร้างข้อความไม่สำเร็จ กรุณาลองอีกครั้ง');
        return;
      }

      const formatted = formatAiFacebookPost(property, data);
      if (!formatted) {
        setError('ระบบไม่ได้ส่งข้อความกลับมา กรุณาลองอีกครั้ง');
        return;
      }

      onApply(formatted);
    } catch (err) {
      if (!activeRef.current || requestId !== requestIdRef.current) return;
      setError(err instanceof Error ? err.message : 'เชื่อมต่อระบบช่วยเขียนไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      if (activeRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={loading}
        onClick={() => void handleGenerate()}
        className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-gold-300 bg-gold-50 px-3 py-1.5 text-xs font-bold text-navy-950 hover:bg-gold-100 disabled:cursor-wait disabled:opacity-60"
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-gold-700" />
        ) : (
          <Sparkles className="h-3.5 w-3.5 text-gold-700" />
        )}
        {loading ? 'กำลังสร้างข้อความ…' : 'สร้างข้อความด้วยระบบช่วยเขียน'}
      </button>
      {error && (
        <p role="alert" className="text-[11px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
