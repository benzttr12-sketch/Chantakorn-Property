'use client';

import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { UUID } from '@/lib/inquiry-validation';
import { compressImageFromUrl } from '@/lib/image-compressor';
import { fetchRasterPhoto, photoExtension, savePhotoDownload } from '@/lib/property-photo-download';

const raster = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i;

// Inquiry IDs are never property IDs. Resolve private attachments only against
// inquiry_media, checking the owner even when the caller already has staff access.
export async function resolveInquiryPhoto(inquiryId: string, photo: string): Promise<string> {
  if (raster.test(photo)) return photo;
  if (photo.startsWith('https://')) {
    const url = new URL(photo);
    if (!url.username && !url.password) return url.href;
  }
  if (!db || !UUID.test(photo)) throw new Error('ไม่พบรูปแนบ');
  const record = (await getDocFromServer(doc(db, 'inquiry_media', photo))).data();
  if (record?.inquiry_id !== inquiryId || typeof record.data_url !== 'string' || !raster.test(record.data_url)) {
    throw new Error('ไม่พบรูปของคำขอนี้');
  }
  return record.data_url;
}

export async function listingImages(inquiryId: string, photos: string[], selection: string) {
  if (!selection) return [];
  if (!/^(?:[0-9]|1[0-4])(?:,(?:[0-9]|1[0-4])){0,14}$/.test(selection)) {
    throw new Error('รายการรูปไม่ถูกต้อง กรุณากลับไปเลือกรูปอีกครั้ง');
  }
  const indices = selection.split(',').map(Number);
  if (new Set(indices).size !== indices.length || indices.some(index => index >= photos.length)) {
    throw new Error('รายการรูปไม่ถูกต้อง กรุณากลับไปเลือกรูปอีกครั้ง');
  }
  return Promise.all(indices.map(async index => {
    try {
      const src = await resolveInquiryPhoto(inquiryId, photos[index]);
      // Current submissions are already compressed and watermarked.
      if (src.startsWith('data:')) return src;
      return (await compressImageFromUrl(src, { enableWatermark: false })).dataUrl;
    } catch {
      throw new Error('นำเข้ารูปที่ ' + (index + 1) + ' ไม่สำเร็จ กรุณากลับไปเลือกรูปอีกครั้ง');
    }
  }));
}

export async function downloadInquiryPhotos(
  sources: (string | null)[], indices: number[], zip: boolean, signal: AbortSignal,
) {
  const files: Record<string, Uint8Array> = {};
  for (const index of indices) {
    try {
      const src = sources[index];
      if (!src) throw new Error();
      const blob = await fetchRasterPhoto(new URL(src), signal);
      signal.throwIfAborted();
      const name = 'chantakorn-' + String(index + 1).padStart(2, '0') + '.' + photoExtension(blob.type);
      if (!zip) return savePhotoDownload(blob, name);
      files[name] = new Uint8Array(await blob.arrayBuffer());
    } catch {
      throw new Error('ดาวน์โหลดรูปที่ ' + (index + 1) + ' ไม่สำเร็จ กรุณาลองใหม่หรือเลือกเฉพาะรูปที่โหลดได้');
    }
  }
  if (!zip || !indices.length) return;
  const { zipSync } = await import('fflate');
  signal.throwIfAborted();
  const archive = new Uint8Array(zipSync(files, { level: 0 }));
  savePhotoDownload(new Blob([archive], { type: 'application/zip' }), 'chantakorn-photos.zip');
}
