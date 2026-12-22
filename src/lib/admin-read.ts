import { useCallback, useEffect, useRef, useState } from 'react';

// Only reads may time out. Never imply that a write failed while it could still commit.
export async function staffRead<T>(operation: Promise<T>, ms = 25000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('การเชื่อมต่อใช้เวลานาน กรุณาลองโหลดอีกครั้ง')), ms);
  });
  try { return await Promise.race([operation, timeout]); }
  finally { clearTimeout(timer); }
}

/** Independent state per dashboard source, including a last successful snapshot. */
export function useStaffRows<T>(fetchRows: () => Promise<T[]>) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const revision = useRef(0);
  const reload = useCallback(async () => {
    const request = ++revision.current;
    setLoading(true);
    setError('');
    try {
      const next = await staffRead(fetchRows());
      if (request !== revision.current) return;
      setRows(next);
      setUpdatedAt(new Date());
    } catch (cause) {
      if (request === revision.current) setError(cause instanceof Error ? cause.message : 'โหลดข้อมูลไม่สำเร็จ');
    } finally {
      if (request === revision.current) setLoading(false);
    }
  }, [fetchRows]);
  useEffect(() => {
    const requests = revision;
    void reload();
    return () => { requests.current++; };
  }, [reload]);
  return { rows, setRows, loading, error, updatedAt, reload, unavailable: !updatedAt && !loading };
}
