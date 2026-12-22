import { previewCatalog } from '@/lib/server-property-catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    return await previewCatalog(new URL(request.url).searchParams);
  } catch {
    return Response.json({ error: 'โหลดข้อมูลทรัพย์ไม่สำเร็จ' }, { status: 503 });
  }
}
