'use client';

import type { Agent, Property, PropertyFilters } from '@/lib/types';
import { auth } from '@/lib/firebase/client';

const requested = (process.env.NEXT_PUBLIC_PROPERTY_STORAGE_BACKEND || 'cloudflare').trim().toLowerCase();
if (requested !== 'firebase' && requested !== 'cloudflare') {
  throw new Error('NEXT_PUBLIC_PROPERTY_STORAGE_BACKEND must be firebase or cloudflare');
}
export const useCloudflarePropertyBackend = requested === 'cloudflare';

function configuredOrigin(): string {
  const raw = (process.env.NEXT_PUBLIC_CLOUDFLARE_API_ORIGIN || '').trim();
  if (!raw) throw new Error('ยังไม่ได้ตั้งค่า Cloudflare API URL สำหรับประกาศ');
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost'))) {
    throw new Error('Cloudflare API ต้องใช้ HTTPS และไม่มี URL Path/Token');
  }
  return url.origin;
}

async function staffToken(): Promise<string> {
  if (!auth) throw new Error('ยังไม่ได้ตั้งค่า Firebase Authentication');
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('กรุณาเข้าสู่ระบบพนักงาน');
  return await user.getIdToken();
}

async function request<T>(path: string, options: RequestInit = {}, staff = false): Promise<T> {
  const previewCatalog = !staff && process.env.NEXT_PUBLIC_PREVIEW_CATALOG === 'true' &&
    path.startsWith('/v1/properties?') && (!options.method || options.method === 'GET');
  const url = previewCatalog
    ? (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/api/preview-catalog' + path.slice('/v1/properties'.length)
    : configuredOrigin() + path;
  const headers = new Headers(options.headers);
  if (staff) headers.set('Authorization', `Bearer ${await staffToken()}`);
  const response = await fetch(url, { ...options, headers, cache: staff ? 'no-store' : 'default' });
  let body: { error?: string } & T;
  try { body = await response.json(); }
  catch { throw new Error('Cloudflare API ตอบกลับไม่ถูกต้อง'); }
  if (!response.ok) throw new Error(body.error || 'Cloudflare API ไม่พร้อมใช้งาน');
  return body;
}

export function absoluteCloudflareMedia(path: string): string {
  if (!/^\/v1\/media\/properties\/[0-9a-f-]{36}$/i.test(path)) {
    throw new Error('รูปภาพไม่ได้อัปโหลดเข้าสู่ R2 อย่างถูกต้อง');
  }
  return configuredOrigin() + path;
}

type PropertyPayload = { data: Property };
function toExistingProperty(row: Property): Property {
  const images = (row.images || []).map(p => p.startsWith('/v1/media/properties/') ? absoluteCloudflareMedia(p) : p);
  const cover = row.cover_image?.startsWith('/v1/media/properties/')
    ? absoluteCloudflareMedia(row.cover_image) : row.cover_image;
  return { ...row, images, cover_image: cover || '', features: row.features || [], furniture: row.furniture || '' };
}

export type CatalogAgent = Agent & { is_public: boolean };

/** Registered catalog agents are independent of Firebase staff profiles. Follow
 * bounded native pages rather than offering profile UIDs that violate the D1 FK. */
export async function cloudflareCatalogAgents(signal?: AbortSignal): Promise<CatalogAgent[]> {
  const agents: CatalogAgent[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < 10; page++) {
    const query = new URLSearchParams({ limit: '100' });
    if (cursor) query.set('cursor', cursor);
    const result = await request<{ data: Array<Record<string, unknown>>; next_cursor: string | null }>(
      `/v1/admin/agents?${query}`, { signal }, true);
    if (!Array.isArray(result.data) || result.data.length > 100 ||
        (result.next_cursor !== null && (typeof result.next_cursor !== 'string' ||
          !/^[A-Za-z0-9_-]{1,96}$/.test(result.next_cursor) || result.next_cursor === cursor)))
      throw new Error('Cloudflare API ส่งรายชื่อนายหน้าไม่ถูกต้อง');
    for (const row of result.data) {
      if (!row || typeof row !== 'object' || typeof row.id !== 'string' ||
          !/^[A-Za-z0-9_-]{1,96}$/.test(row.id) || seen.has(row.id) ||
          typeof row.name !== 'string' || !row.name.trim() ||
          typeof row.title !== 'string' || typeof row.is_public !== 'boolean' ||
          ['phone', 'line_id', 'facebook', 'email', 'photo_url', 'bio'].some(key => row[key] != null && typeof row[key] !== 'string'))
        throw new Error('Cloudflare API ส่งรายชื่อนายหน้าไม่ถูกต้อง');
      seen.add(row.id);
      agents.push({
        id: row.id, name: row.name, title: row.title,
        phone: (row.phone as string) || '', line_id: (row.line_id as string) || '',
        facebook: (row.facebook as string) || '', email: (row.email as string) || '',
        photo_url: (row.photo_url as string) || '', bio: (row.bio as string) || '',
        is_public: row.is_public,
      });
    }
    if (result.next_cursor === null) return agents;
    if (result.next_cursor !== result.data.at(-1)?.id)
      throw new Error('Cloudflare API ส่งรายชื่อนายหน้าไม่ถูกต้อง');
    cursor = result.next_cursor;
  }
  throw new Error('รายชื่อนายหน้าเกินขีดจำกัด กรุณาติดต่อผู้ดูแลระบบ');
}

/** One bounded request; callers control page navigation and abort obsolete searches. */
export async function cloudflarePropertyPage(filters: PropertyFilters = {}, cursor: string | null = null, signal?: AbortSignal) {
  const params = new URLSearchParams({ limit: '24' });
  for (const key of ['type', 'status', 'province', 'district', 'subdistrict', 'minPrice', 'maxPrice',
    'bedrooms', 'bathrooms', 'searchQuery', 'hasVideo', 'featured', 'sortBy'] as const) {
    const value = filters[key];
    if (value !== undefined && value !== '' && value !== 'all' && value !== 'any') params.set(key, String(value));
  }
  if (filters.features?.length) params.set('features', JSON.stringify(filters.features));
  if (cursor) params.set('cursor', cursor);
  const result = await request<{ data: Property[]; next_cursor: string | null }>(
    `/v1/properties?${params}`, { signal });
  if (!Array.isArray(result.data) || result.data.length > 24 ||
      (result.next_cursor !== null && (typeof result.next_cursor !== 'string' || result.next_cursor === cursor)))
    throw new Error('Cloudflare API ส่งข้อมูลหน้าถัดไปไม่ถูกต้อง');
  return { data: result.data.map(toExistingProperty), nextCursor: result.next_cursor };
}

export async function cloudflareListProperties(admin = false): Promise<Property[]> {
  const result: Property[] = [];
  let cursor: string | null = null;
  const visited = new Set<string>();
  // Temporary compatibility bridge for the existing unpaginated Admin UI.
  // Cap strictly at 800 Admin listings or 300 public listings; fail visibly rather than
  // pretending that a partial listing is the whole property catalog.
  for (let page = 0; page < 10; page++) {
    const size = admin ? 80 : 30;
    const path = admin ? '/v1/admin/properties' : '/v1/properties';
    const params = new URLSearchParams({ limit: String(size) });
    if (cursor) params.set('cursor', cursor);
    const response = await request<{ data: Property[]; next_cursor: string | null }>(
      `${path}?${params.toString()}`, {}, admin);
    if (!Array.isArray(response.data) || response.data.length > size ||
        (response.next_cursor !== null && (typeof response.next_cursor !== 'string' ||
          response.next_cursor.length === 0 || response.next_cursor.length > 512))) {
      throw new Error('Cloudflare API ส่งข้อมูลหน้าถัดไปไม่ถูกต้อง');
    }
    result.push(...response.data.map(toExistingProperty));
    if (response.next_cursor === null) return result;
    if (visited.has(response.next_cursor)) throw new Error('Cloudflare API ส่ง cursor ซ้ำ');
    visited.add(response.next_cursor);
    cursor = response.next_cursor;
  }
  throw new Error('รายการประกาศเกินขีดจำกัดของหน้าเดิม ต้องเปลี่ยนไปใช้ Pagination');
}

export type AdminPropertyStatusCounts = {
  all: number; sale: number; rent: number; featured: number; draft: number; published: number;
};
export type AdminPropertyFilters = {
  searchQuery?: string; filter?: string; type?: string; district?: string; sortBy?: string;
};
export type AdminPropertyPage = {
  data: Property[]; total: number; nextCursor: string | null; counts: AdminPropertyStatusCounts;
};
const ADMIN_PAGE_SIZE = 50;

/** One server-filtered, keyset-paginated Admin page; no whole-catalog fallback. */
export async function cloudflareAdminPropertyPage(
  filters: AdminPropertyFilters = {}, cursor: string | null = null, pageSize = ADMIN_PAGE_SIZE,
): Promise<AdminPropertyPage> {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100)
    throw new Error('ขนาดหน้าของรายการประกาศไม่ถูกต้อง');
  const params = new URLSearchParams({ limit: String(pageSize) });
  if (filters.searchQuery?.trim()) params.set('searchQuery', filters.searchQuery.trim());
  if (filters.filter && filters.filter !== 'all') params.set('filter', filters.filter);
  if (filters.type && filters.type !== 'all') params.set('type', filters.type);
  if (filters.district && filters.district !== 'all') params.set('district', filters.district);
  if (filters.sortBy) params.set('sortBy', filters.sortBy);
  if (cursor) params.set('cursor', cursor);
  const response = await request<{ data: Property[]; total: number; next_cursor: string | null;
    counts: Partial<AdminPropertyStatusCounts> }>(
    `/v1/admin/properties?${params.toString()}`, {}, true);
  const counts = response.counts || {};
  const countKeys: (keyof AdminPropertyStatusCounts)[] =
    ['all', 'sale', 'rent', 'featured', 'draft', 'published'];
  if (!Array.isArray(response.data) || response.data.length > pageSize ||
      !Number.isSafeInteger(response.total) || response.total < 0 ||
      (response.next_cursor !== null && (typeof response.next_cursor !== 'string' ||
        !response.next_cursor || response.next_cursor.length > 512)) ||
      countKeys.some(key => !Number.isSafeInteger(counts[key]) || counts[key]! < 0) ||
      counts.all !== response.total) {
    throw new Error('Cloudflare API ส่งข้อมูลหน้าถัดไปไม่ถูกต้อง');
  }
  return {
    data: response.data.map(toExistingProperty),
    total: response.total,
    nextCursor: response.next_cursor,
    counts: counts as AdminPropertyStatusCounts,
  };
}

export async function cloudflarePublicDetail(identifier: string): Promise<Property | null> {
  if (!/^[\p{L}\p{N}_-]{1,120}$/u.test(identifier)) return null;
  try {
    const response = await request<PropertyPayload>(`/v1/properties/${encodeURIComponent(identifier)}`);
    return toExistingProperty(response.data);
  } catch (e) {
    if (e instanceof Error && /not found/i.test(e.message)) return null;
    throw e;
  }
}

export async function cloudflareAdminDetail(id: string): Promise<Property> {
  const response = await request<PropertyPayload>(`/v1/admin/properties/${encodeURIComponent(id)}`, {}, true);
  return toExistingProperty(response.data);
}

const allowed = new Set([
  'title', 'slug', 'description', 'property_type', 'status', 'price', 'province', 'district',
  'subdistrict', 'address', 'latitude', 'longitude', 'bedrooms', 'bathrooms', 'parking',
  'land_size', 'usable_area', 'year_built', 'furniture', 'features', 'featured',
  'published', 'facing_direction', 'feng_shui', 'video_url', 'videos', 'internal_notes', 'agent_id',
]);
function cleanOutgoing(value: Record<string, unknown>): Record<string, unknown> {
  const outgoing: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (!allowed.has(key) || field === undefined) continue;
    outgoing[key] = field;
  }
  if (outgoing.year_built === undefined && Object.prototype.hasOwnProperty.call(value, 'year_built'))
    outgoing.year_built = null;
  if (outgoing.internal_notes === undefined && Object.prototype.hasOwnProperty.call(value, 'internal_notes'))
    outgoing.internal_notes = null;
  return outgoing;
}

function mediaIdFromUrl(link: string): string | null {
  const match = /\/v1\/media\/properties\/([0-9a-f-]{36})$/i.exec(link);
  return match?.[1] || null;
}

function preparePhotos(photos: string[]): Blob[] {
  return photos.map(encoded => {
    // Only image data URL payloads generated by the existing image compressor.
    // Do not silently hotlink arbitrary remote URLs as fresh R2 listing photos.
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/]+={0,2})$/i.exec(encoded);
    if (!match) throw new Error('กรุณาอัปโหลดรูปภาพใหม่เป็น JPG, PNG หรือ WebP ก่อนใช้ Cloudflare');
    if (match[2].length > Math.ceil((2 * 1024 * 1024) / 3) * 4)
      throw new Error('รูปภาพแต่ละรูปต้องไม่เกิน 2 MB');
    let decoded: string;
    try { decoded = atob(match[2]); }
    catch { throw new Error('ข้อมูลรูปภาพไม่ถูกต้อง กรุณาอัปโหลดรูปใหม่'); }
    if (!decoded.length || decoded.length > 2 * 1024 * 1024)
      throw new Error('รูปภาพแต่ละรูปต้องไม่เกิน 2 MB');
    return new Blob([Uint8Array.from(decoded, c => c.charCodeAt(0))], { type: match[1].toLowerCase() });
  });
}

const UPLOAD_BATCH_SIZE = 20;
const uploadSessionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Short-lived, property-scoped intent; the Worker consumes one slot per file. */
async function createUploadSession(propertyId: string, uploads: number): Promise<string> {
  const response = await request<{
    session_id?: unknown; owner_id?: unknown; expires_at?: unknown; max_uploads?: unknown;
  }>(`/v1/media/properties/${encodeURIComponent(propertyId)}/sessions?uploads=${uploads}`, { method: 'POST' }, true);
  const expires = typeof response.expires_at === 'string' ? Date.parse(response.expires_at) : NaN;
  if (typeof response.session_id !== 'string' || !uploadSessionIdPattern.test(response.session_id) ||
      response.owner_id !== propertyId || typeof response.max_uploads !== 'number' ||
      !Number.isInteger(response.max_uploads) || response.max_uploads < uploads ||
      !Number.isFinite(expires) || expires <= Date.now()) {
    throw new Error('Cloudflare API ส่งข้อมูล upload session ไม่ถูกต้อง');
  }
  return response.session_id;
}

async function createThumbnailBlob(source: Blob): Promise<Blob | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return null;
  }
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(source);
    const maxWidth = 640;
    const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

async function uploadPhotos(propertyId: string, photos: Blob[]) {
  const paths: { id: string; path: string }[] = [];
  // One bounded session per batch; each file must present that session header.
  for (let offset = 0; offset < photos.length; offset += UPLOAD_BATCH_SIZE) {
    const batch = photos.slice(offset, offset + UPLOAD_BATCH_SIZE);
    if (!batch.length) continue;
    const sessionId = await createUploadSession(propertyId, batch.length);
    for (const blob of batch) {
      const response = await request<{ media_id: string; media_path: string }>(
        `/v1/media/properties/${encodeURIComponent(propertyId)}`,
        { method: 'POST', headers: { 'Content-Type': blob.type, 'X-Upload-Session': sessionId }, body: blob }, true);
      paths.push({ id: response.media_id, path: response.media_path });
      // Best-effort 640px JPEG thumbnail for fast listing cards; never blocks upload.
      try {
        const thumb = await createThumbnailBlob(blob);
        if (thumb && thumb.size > 0 && thumb.size <= 250 * 1024) {
          await request(
            `/v1/media/properties/${encodeURIComponent(propertyId)}/${encodeURIComponent(response.media_id)}/thumb`,
            { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: thumb }, true);
        }
      } catch { /* Full-resolution fallback remains available. */ }
    }
  }
  return paths;
}

async function patch(id: string, expected: string, updates: Record<string, unknown>, coverId?: string | null): Promise<Property> {
  const payload: Record<string, unknown> = { updates, expected_updated_at: expected };
  if (coverId !== undefined) payload.cover_media_id = coverId;
  const response = await request<PropertyPayload>(
    `/v1/admin/properties/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    }, true);
  return toExistingProperty(response.data);
}

/** Draft-only removal; the Worker deletes the D1 row before the R2 object. */
async function removePhoto(propertyId: string, mediaId: string) {
  await request<{ ok: boolean }>(
    `/v1/media/properties/${encodeURIComponent(propertyId)}/${encodeURIComponent(mediaId)}`,
    { method: 'DELETE' }, true);
}

export async function cloudflareCreateProperty(value: Omit<Property, 'id' | 'created_at'>): Promise<Property> {
  const requestedPublished = Boolean(value.published);
  const rawPhotos = [...new Set([...(value.images || []), value.cover_image || ''].filter(Boolean))];
  const preparedPhotos = preparePhotos(rawPhotos);
  // No mutable images or arbitrary URLs accepted in the D1 listing record.
  const input = { ...cleanOutgoing(value as unknown as Record<string, unknown>), published: false };
  const response = await request<PropertyPayload>('/v1/admin/properties', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  }, true);
  let property = toExistingProperty(response.data);
  try {
    const uploaded = await uploadPhotos(property.id, preparedPhotos);
    if (uploaded.length) {
      const chosenIndex = rawPhotos.indexOf(value.cover_image || '');
      const selected = uploaded[chosenIndex >= 0 ? chosenIndex : 0];
      property = await patch(property.id, property.updated_at || '', { featured: Boolean(value.featured) }, selected.id);
    }
    if (requestedPublished) property = await patch(property.id, property.updated_at || '', { published: true });
    return property;
  } catch (e) {
    throw new Error(`สร้างประกาศฉบับร่างไว้แล้ว (${property.id}) แต่ยังดำเนินการต่อไม่สำเร็จ: ${e instanceof Error ? e.message : 'โปรดลองอีกครั้ง'}`);
  }
}

function requireObservedRevision(value: string | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) {
    throw new Error('กรุณาโหลดประกาศใหม่ก่อนบันทึกหรือลบรายการ');
  }
  return value;
}

export async function cloudflareUpdateProperty(id: string, updates: Partial<Property>, expectedUpdatedAt?: string): Promise<Property> {
  const expected = requireObservedRevision(expectedUpdatedAt);
  const property = await cloudflareAdminDetail(id);
  if (property.updated_at !== expected) {
    throw new Error('ประกาศมีการแก้ไขแล้ว กรุณาโหลดใหม่ก่อนบันทึก');
  }
  const existingImageIds = new Set((property.images || []).map(mediaIdFromUrl).filter((x): x is string => Boolean(x)));
  let removedIds: string[] = [];
  if (updates.images) {
    const supplied = new Set(updates.images.map(mediaIdFromUrl).filter((x): x is string => Boolean(x)));
    if ([...supplied].some(x => !existingImageIds.has(x)))
      throw new Error('รูปภาพต้องเป็นรูป R2 ของประกาศนี้หรือรูปที่อัปโหลดใหม่');
    // Only saved photos can be removed; data URLs below are new uploads.
    removedIds = [...existingImageIds].filter(x => !supplied.has(x));
  }
  const newImages = [...new Set((updates.images || []).filter(x => !mediaIdFromUrl(x)))];
  let coverId: string | null | undefined;
  let uploadedCoverIndex = -1;
  if (updates.cover_image !== undefined) {
    coverId = updates.cover_image ? mediaIdFromUrl(updates.cover_image) : null;
    uploadedCoverIndex = newImages.indexOf(updates.cover_image || '');
    if (updates.cover_image && !(coverId && existingImageIds.has(coverId)) && uploadedCoverIndex < 0)
      throw new Error('รูปปกต้องเป็นรูป R2 ของประกาศนี้หรือรูปใหม่ในรายการอัปโหลด');
  }
  if ((newImages.length || removedIds.length) && property.published)
    throw new Error('กรุณายกเลิกการเผยแพร่ประกาศและโหลดใหม่ก่อนเพิ่มหรือลบรูปภาพ แล้วเผยแพร่อีกครั้งหลังตรวจรูป');
  if (removedIds.length) {
    // The Worker refuses to delete the current cover, so fail before uploading.
    const nextCover = updates.cover_image !== undefined
      ? coverId
      : mediaIdFromUrl(property.cover_image || property.images?.[0] || '');
    if (nextCover && removedIds.includes(nextCover))
      throw new Error('รูปปกต้องไม่ใช่รูปที่จะลบ กรุณาเลือกปกใหม่ก่อนบันทึก');
  }
  // Validate the whole batch and cover before the first upload can persist a file.
  const preparedPhotos = preparePhotos(newImages);
  const outgoing = cleanOutgoing(updates as Record<string, unknown>);
  // Removing media is draft-only. Publish only after every requested removal
  // succeeds, so a failed delete cannot leave an accidentally public listing.
  const publishAfterRemoval = removedIds.length > 0 && outgoing.published === true;
  if (publishAfterRemoval) delete outgoing.published;
  const uploaded = await uploadPhotos(id, preparedPhotos);
  if (uploadedCoverIndex >= 0) coverId = uploaded[uploadedCoverIndex].id;
  const needsPatch = Object.keys(outgoing).length > 0 || updates.cover_image !== undefined;
  const saved = needsPatch ? await patch(id, expected, outgoing, coverId) : null;
  if (removedIds.length) {
    for (const mediaId of removedIds) {
      try {
        await removePhoto(id, mediaId);
      } catch (error) {
        throw new Error(`บันทึกข้อมูลแล้ว แต่ลบรูปภาพไม่สำเร็จ กรุณาโหลดใหม่และลบรูปที่เหลือ: ${error instanceof Error ? error.message : 'โปรดลองอีกครั้ง'}`);
      }
    }
    if (publishAfterRemoval) {
      // Use only our own accepted revision, never a fresh read that could
      // silently accept a concurrent staff member's intervening edit.
      const revision = saved ? requireObservedRevision(saved.updated_at) : expected;
      return await patch(id, revision, { published: true });
    }
    return await cloudflareAdminDetail(id);
  }
  if (saved) return saved;
  // Keep the revision the editor actually read, including across image uploads.
  // A later server read must never turn an old form into an accepted overwrite.
  return uploaded.length ? await cloudflareAdminDetail(id) : property;
}

export async function cloudflareDeleteProperty(id: string, expectedUpdatedAt?: string): Promise<boolean> {
  const expected = requireObservedRevision(expectedUpdatedAt);
  await request<{ ok: boolean }>(
    `/v1/admin/properties/${encodeURIComponent(id)}`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected_updated_at: expected }),
    }, true);
  return true;
}
