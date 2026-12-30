import type { Property } from '@/lib/types';
import { propertyUrl } from '@/lib/property-link';

export type FacebookGroup = { name: string; url: string };
export const GROUP_STORAGE_KEY = 'chantakorn.facebook-groups.v1';

// Keep only the group destination. Never carry over tracking, post IDs or redirects.
export function facebookGroupUrl(input: string): string | null {
  const value = input.trim();
  const root = 'https://www.facebook.com';
  if (/^\d{1,30}$/.test(value)) return `${root}/groups/${value}/`;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    if (url.username || url.password || url.port ||
        !['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com'].includes(url.hostname)) return null;
    const share = /^\/share\/g\/([a-zA-Z0-9_-]{4,100})\/?$/.exec(url.pathname);
    if (share) return `${root}/share/g/${share[1]}/`;
    const group = /^\/groups\/([a-zA-Z0-9._-]{1,100})(?:\/|$)/.exec(url.pathname)?.[1];
    if (!group || !/[a-z0-9]/i.test(group) || /^(feed|discover|create|joins?|groups|search|yourgroups|notifications|pending|invites)$/i.test(group)) return null;
    return `${root}/groups/${group}/`;
  } catch {
    return null;
  }
}

export function parseSavedGroups(raw: string | null): FacebookGroup[] {
  const groups: FacebookGroup[] = [];
  try {
    const items: unknown = JSON.parse(raw || '[]');
    if (!Array.isArray(items)) return [];
    for (const item of items) {
      const url = typeof item?.url === 'string' ? facebookGroupUrl(item.url) : null;
      if (!url || groups.some(group => group.url === url)) continue;
      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '';
      groups.push({ name: name || url.split('/').at(-2)!, url });
    }
  } catch { return []; }
  return groups;
}

// Only published listings can be shared. A branch preview is not a customer URL.
export function facebookListing(property: Pick<Property, 'published' | 'id' | 'slug'>, draft: string) {
  if (!property.published || !property.id?.trim()) return null;
  const url = propertyUrl(property, 'https://chantakornproperty.com');
  const localUrl = typeof window === 'undefined' ? url : propertyUrl(property, window.location.origin);
  return {
    text: draft.replaceAll(localUrl, url),
    shareUrl: 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url),
  };
}
