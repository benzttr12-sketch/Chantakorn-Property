/** Validate the complete input before saving a price, including optional thousands separators. */
export function parseAdminPrice(input: string): number | null {
  const trimmed = input.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const value = Number(trimmed.replace(/,/g, ''));
  return Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER ? value : null;
}

/** Select visible records without losing the user's selection outside the current filter. */
export function toggleVisibleSelection(selected: string[], visible: string[]): string[] {
  if (visible.length === 0) return selected;
  const selectedSet = new Set(selected);
  if (visible.every((id) => selectedSet.has(id))) {
    const visibleSet = new Set(visible);
    return selected.filter((id) => !visibleSet.has(id));
  }
  return Array.from(new Set([...selected, ...visible]));
}

/** Wait for every mutation so partial failures can be shown and retried accurately. */
export async function runSelectedOperations(
  ids: string[],
  operation: (id: string) => Promise<unknown>,
): Promise<{ succeeded: string[]; failed: string[] }> {
  const results = await Promise.allSettled(
    ids.map(async (id) => {
      const saved = await operation(id);
      if (saved === false || saved === null) throw new Error('ไม่พบรายการหรือบันทึกไม่สำเร็จ');
      return id;
    }),
  );
  return results.reduce<{ succeeded: string[]; failed: string[] }>(
    (result, item, index) => {
      result[item.status === 'fulfilled' ? 'succeeded' : 'failed'].push(ids[index]);
      return result;
    },
    { succeeded: [], failed: [] },
  );
}

// The catalog accepts Unicode letters and digits, but not Thai combining marks or punctuation.
export function adminSlug(prefix: string, suffix: string): string {
  const base = prefix.replace(/[^\p{L}\p{N}_-]/gu, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return (base || 'property').slice(0, 119 - suffix.length).replace(/-+$/, '') + '-' + suffix;
}

export function savedDraftId(reason: unknown): string | null {
  if (!reason || typeof reason !== 'object' || !('draftId' in reason)) return null;
  return typeof reason.draftId === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(reason.draftId)
    ? reason.draftId : null;
}

/** Copy actual bytes into a new draft. Media URLs belong to the source listing only. */
export async function copyListingPhotos(
  listing: { images: string[]; cover_image: string },
  readPhoto: (url: string) => Promise<string>,
) {
  const sources = Array.from(new Set([...listing.images, listing.cover_image].filter(Boolean)));
  const photos: string[] = [];
  for (const src of sources) photos.push(await readPhoto(src));
  return { images: photos, cover_image: photos[sources.indexOf(listing.cover_image)] || photos[0] || '' };
}
