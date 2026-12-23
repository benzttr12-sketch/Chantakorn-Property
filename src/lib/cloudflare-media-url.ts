const CLOUDFLARE_PROPERTY_MEDIA_PATH = /^\/v1\/media\/properties\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Returns a thumbnail variant URL (`?variant=thumb`) for Cloudflare Worker
 * property media paths so listing cards and gallery strips download ~30-50 KB
 * instead of full 1920px originals. Non-Cloudflare URLs are returned unchanged.
 */
export function toPropertyThumbUrl(url: string): string {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  if (url.startsWith('/v1/media/properties/')) {
    const [pathname, search = ''] = url.split('?');
    if (!CLOUDFLARE_PROPERTY_MEDIA_PATH.test(pathname)) return url;
    const params = new URLSearchParams(search);
    params.set('variant', 'thumb');
    return `${pathname}?${params.toString()}`;
  }
  try {
    const parsed = new URL(url);
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && CLOUDFLARE_PROPERTY_MEDIA_PATH.test(parsed.pathname)) {
      parsed.searchParams.set('variant', 'thumb');
      return parsed.toString();
    }
  } catch {
    return url;
  }
  return url;
}
