import { previewCatalogPage } from '@/lib/server-property-catalog';

export async function GET(request: Request) {
  if (process.env.VERCEL_ENV !== 'preview') return new Response(null, { status: 404 });
  const headers = { 'Cache-Control': 'no-store' };
  const params = new URL(request.url).searchParams;
  try {
    return Response.json(await previewCatalogPage(params), { headers });
  } catch {
    return Response.json({ error: 'โหลดรายการทรัพย์ไม่สำเร็จ กรุณาลองอีกครั้ง' }, { status: 503, headers });
  }
}
