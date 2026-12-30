export interface FacebookGroup {
  id: string;
  name: string;
  url: string;
}

export interface FacebookGroupPostEntry {
  groupId: string;
  propertyId: string;
  postedAt: string;
  postedBy?: string;
}

export type FacebookGroupPostStatus =
  | { kind: 'never' }
  | { kind: 'recent'; daysAgo: number }
  | { kind: 'old'; daysAgo: number };

export const MAX_FACEBOOK_GROUPS = 100;
export const MAX_POST_LOG_ENTRIES = 500;
export const REPOST_COOLDOWN_DAYS = 7;

const MAX_GROUP_NAME_LENGTH = 120;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const ALLOWED_FACEBOOK_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'mbasic.facebook.com',
]);

const GROUP_KEY_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

function generateGroupId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

/**
 * Normalize a Facebook group URL to `https://www.facebook.com/groups/<key>/`.
 * Returns null for non-group URLs, disallowed hosts, invalid schemes, or empty strings.
 */
export function normalizeFacebookGroupUrl(input: string): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    if (!/^https?:\/\//i.test(trimmed)) return null;
  } else {
    candidate = `https://${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (!ALLOWED_FACEBOOK_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  const match = /^\/groups\/([^/]+)(?:\/|$)/.exec(parsed.pathname);
  if (!match) return null;

  const key = match[1];
  if (!GROUP_KEY_PATTERN.test(key)) return null;

  return `https://www.facebook.com/groups/${key}/`;
}

/**
 * Validate and create a new FacebookGroup entry, enforcing non-empty name,
 * valid group URL, uniqueness, and maximum list size.
 */
export function createFacebookGroup(
  name: string,
  url: string,
  existing: FacebookGroup[],
): FacebookGroup {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName) {
    throw new Error('กรุณากรอกชื่อกลุ่ม Facebook');
  }
  if (cleanName.length > MAX_GROUP_NAME_LENGTH) {
    throw new Error(`ชื่อกลุ่มต้องยาวไม่เกิน ${MAX_GROUP_NAME_LENGTH} ตัวอักษร`);
  }

  const normalizedUrl = normalizeFacebookGroupUrl(url);
  if (!normalizedUrl) {
    throw new Error('ลิงก์กลุ่มไม่ถูกต้อง ต้องเป็นลิงก์ facebook.com/groups/…');
  }

  if (existing.some(group => group.url === normalizedUrl)) {
    throw new Error('กลุ่มนี้อยู่ในรายชื่อแล้ว');
  }

  if (existing.length >= MAX_FACEBOOK_GROUPS) {
    throw new Error(`เพิ่มกลุ่มได้สูงสุด ${MAX_FACEBOOK_GROUPS} กลุ่ม`);
  }

  return {
    id: generateGroupId(),
    name: cleanName,
    url: normalizedUrl,
  };
}

/**
 * Defensively parse stored Facebook groups: drop invalid items,
 * re-normalize URLs, deduplicate by URL (and ID), and cap at MAX_FACEBOOK_GROUPS.
 */
export function validateFacebookGroups(value: unknown): FacebookGroup[] {
  if (!Array.isArray(value)) return [];
  const result: FacebookGroup[] = [];
  const seenUrls = new Set<string>();
  const seenIds = new Set<string>();

  for (const item of value) {
    if (result.length >= MAX_FACEBOOK_GROUPS) break;
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || typeof record.name !== 'string' || typeof record.url !== 'string') {
      continue;
    }
    const id = record.id.trim();
    const name = record.name.trim();
    const url = normalizeFacebookGroupUrl(record.url);
    if (!id || !name || name.length > MAX_GROUP_NAME_LENGTH || !url) continue;
    if (seenUrls.has(url) || seenIds.has(id)) continue;
    seenUrls.add(url);
    seenIds.add(id);
    result.push({ id, name, url });
  }

  return result;
}

/**
 * Defensively parse stored post log entries, requiring valid strings and parseable ISO dates.
 */
export function validatePostLog(value: unknown): FacebookGroupPostEntry[] {
  if (!Array.isArray(value)) return [];
  const result: FacebookGroupPostEntry[] = [];

  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (
      typeof record.groupId !== 'string' ||
      typeof record.propertyId !== 'string' ||
      typeof record.postedAt !== 'string'
    ) {
      continue;
    }
    const groupId = record.groupId.trim();
    const propertyId = record.propertyId.trim();
    const postedAt = record.postedAt.trim();
    if (!groupId || !propertyId || !postedAt) continue;
    if (Number.isNaN(Date.parse(postedAt))) continue;

    const entry: FacebookGroupPostEntry = { groupId, propertyId, postedAt };
    if (typeof record.postedBy === 'string' && record.postedBy.trim()) {
      entry.postedBy = record.postedBy.trim();
    }
    result.push(entry);
  }

  return result
    .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt))
    .slice(0, MAX_POST_LOG_ENTRIES);
}

/**
 * Append a post log entry, sort newest first, and keep at most MAX_POST_LOG_ENTRIES entries.
 */
export function appendPostLog(
  log: FacebookGroupPostEntry[],
  entry: FacebookGroupPostEntry,
): FacebookGroupPostEntry[] {
  return [...log, entry]
    .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt))
    .slice(0, MAX_POST_LOG_ENTRIES);
}

/** Return the most recent postedAt timestamp for a (groupId, propertyId) pair, or null. */
export function lastPostedAt(
  log: FacebookGroupPostEntry[],
  groupId: string,
  propertyId: string,
): string | null {
  let latest: string | null = null;
  let latestTime = -Infinity;

  for (const entry of log) {
    if (entry.groupId !== groupId || entry.propertyId !== propertyId) continue;
    const time = Date.parse(entry.postedAt);
    if (Number.isNaN(time)) continue;
    if (time > latestTime) {
      latestTime = time;
      latest = entry.postedAt;
    }
  }

  return latest;
}

/** Classify how recently a property was posted to a group relative to `now`. */
export function postStatus(
  log: FacebookGroupPostEntry[],
  groupId: string,
  propertyId: string,
  now: number = Date.now(),
): FacebookGroupPostStatus {
  const latest = lastPostedAt(log, groupId, propertyId);
  if (!latest) return { kind: 'never' };

  const diffMs = Math.max(0, now - Date.parse(latest));
  const daysAgo = Math.floor(diffMs / MS_PER_DAY);

  if (daysAgo < REPOST_COOLDOWN_DAYS) {
    return { kind: 'recent', daysAgo };
  }
  return { kind: 'old', daysAgo };
}
