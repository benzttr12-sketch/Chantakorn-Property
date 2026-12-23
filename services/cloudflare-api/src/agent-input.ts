import { agents } from './db/schema.ts';

export type DbAgent = typeof agents.$inferSelect;

export type PublicAgentPayload = {
  id: string;
  name: string;
  rank: string;
  title: string;
  phone: string;
  line_id: string;
  facebook: string;
  email: string;
  photo_url: string;
  bio: string;
  specialty: string;
  zone: string;
  experienceYears: number;
  closedDeals: number;
  rating: number;
  languages: string[];
};

export type AdminAgentPayload = PublicAgentPayload & { is_public: boolean };

export type NormalizedAgentInput = {
  userId: string | null;
  name: string;
  rank: string;
  title: string;
  phone: string;
  lineId: string;
  facebook: string;
  email: string;
  photoUrl: string;
  bio: string;
  specialty: string;
  zone: string;
  experienceYears: number;
  closedDeals: number;
  rating: number;
  languagesJson: string;
  isPublic: boolean;
};

export type ParsedAgentInput =
  | { ok: true; fields: NormalizedAgentInput }
  | { ok: false; error: string };

const AGENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const DATA_IMAGE_PATTERN = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

const ALLOWED_FIELDS = new Set([
  'id', 'user_id', 'name', 'rank', 'title', 'phone', 'line_id', 'facebook',
  'email', 'photo_url', 'bio', 'specialty', 'zone', 'experienceYears',
  'closedDeals', 'rating', 'languages', 'is_public',
]);

export function validAgentId(id: string): boolean {
  return AGENT_ID_PATTERN.test(id);
}

export function parseAgentListQuery(query: URLSearchParams): { ok: true; limit: number; cursor: string | null } | { ok: false; error: string } {
  for (const key of query.keys()) {
    if (!['limit', 'cursor'].includes(key) || query.getAll(key).length !== 1) {
      return { ok: false, error: 'Invalid agent query' };
    }
  }
  const rawLimit = query.get('limit') ?? '100';
  const limit = Number(rawLimit);
  const cursor = query.get('cursor');
  if (!/^[1-9]\d{0,2}$/.test(rawLimit) || limit > 100 ||
      (cursor !== null && !validAgentId(cursor))) {
    return { ok: false, error: 'Invalid agent query' };
  }
  return { ok: true, limit, cursor };
}

function cleanText(value: unknown, max: number, fallback = ''): string | null {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' || value.length > max || CONTROL_CHARS.test(value)) return null;
  return value.trim();
}

function validPhotoUrl(value: string): boolean {
  if (!value) return true;
  if (DATA_IMAGE_PATTERN.test(value)) return true;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost');
  } catch {
    return false;
  }
}

export function parseAgentInput(input: unknown, expectedId?: string): ParsedAgentInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Expected a JSON object' };
  }
  const body = input as Record<string, unknown>;
  for (const key of Object.keys(body)) {
    if (!ALLOWED_FIELDS.has(key)) return { ok: false, error: `Unsupported agent field: ${key}` };
  }
  if ('id' in body && body.id !== undefined) {
    if (typeof body.id !== 'string' || !validAgentId(body.id) || (expectedId && body.id !== expectedId)) {
      return { ok: false, error: 'Invalid agent ID' };
    }
  }

  const name = cleanText(body.name, 200);
  if (!name) return { ok: false, error: 'Agent name is required (max 200 characters)' };

  const rank = cleanText(body.rank, 100, 'นายหน้า');
  const title = cleanText(body.title, 300, '');
  const phone = cleanText(body.phone, 50, '');
  const lineId = cleanText(body.line_id, 200, '');
  const facebook = cleanText(body.facebook, 2000, '');
  const email = cleanText(body.email, 254, '');
  const photoUrl = cleanText(body.photo_url, 700_000, '');
  const bio = cleanText(body.bio, 4000, '');
  const specialty = cleanText(body.specialty, 1000, '');
  const zone = cleanText(body.zone, 500, '');
  const userId = cleanText(body.user_id, 128, '');

  if (
    rank === null || title === null || phone === null || lineId === null ||
    facebook === null || email === null || photoUrl === null || bio === null ||
    specialty === null || zone === null || userId === null
  ) {
    return { ok: false, error: 'Agent text field exceeds limit or contains invalid characters' };
  }
  if (!validPhotoUrl(photoUrl)) {
    return { ok: false, error: 'Invalid agent photo URL' };
  }

  const experienceYears = body.experienceYears === undefined ? 0 : body.experienceYears;
  const closedDeals = body.closedDeals === undefined ? 0 : body.closedDeals;
  const rating = body.rating === undefined ? 0 : body.rating;
  if (
    typeof experienceYears !== 'number' || !Number.isFinite(experienceYears) || experienceYears < 0 || experienceYears > 100 ||
    typeof closedDeals !== 'number' || !Number.isInteger(closedDeals) || closedDeals < 0 || closedDeals > 1_000_000 ||
    typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 5
  ) {
    return { ok: false, error: 'Invalid agent metrics' };
  }

  const rawLanguages = body.languages === undefined ? [] : body.languages;
  if (
    !Array.isArray(rawLanguages) ||
    rawLanguages.length > 10 ||
    rawLanguages.some(item => typeof item !== 'string' || item.length > 50 || CONTROL_CHARS.test(item))
  ) {
    return { ok: false, error: 'Invalid agent languages' };
  }
  const languages = rawLanguages.map(item => item.trim()).filter(Boolean);

  const isPublic = body.is_public === undefined ? true : body.is_public;
  if (typeof isPublic !== 'boolean') {
    return { ok: false, error: 'Invalid is_public flag' };
  }

  return {
    ok: true,
    fields: {
      userId: userId || null,
      name,
      rank: rank || 'นายหน้า',
      title,
      phone,
      lineId,
      facebook,
      email,
      photoUrl,
      bio,
      specialty,
      zone,
      experienceYears,
      closedDeals,
      rating,
      languagesJson: JSON.stringify(languages),
      isPublic,
    },
  };
}

function parseLanguagesJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 10)
      : [];
  } catch {
    return [];
  }
}

export function serializeAgent(row: DbAgent, includeVisibility: true): AdminAgentPayload;
export function serializeAgent(row: DbAgent, includeVisibility: false): PublicAgentPayload;
export function serializeAgent(row: DbAgent, includeVisibility: boolean): PublicAgentPayload | AdminAgentPayload {
  const base: PublicAgentPayload = {
    id: row.id,
    name: row.name,
    rank: row.rank || 'นายหน้า',
    title: row.title || '',
    phone: row.phone || '',
    line_id: row.lineId || '',
    facebook: row.facebook || '',
    email: row.email || '',
    photo_url: row.photoUrl || '',
    bio: row.bio || '',
    specialty: row.specialty || '',
    zone: row.zone || '',
    experienceYears: row.experienceYears ?? 0,
    closedDeals: row.closedDeals ?? 0,
    rating: row.rating ?? 0,
    languages: parseLanguagesJson(row.languagesJson),
  };
  return includeVisibility ? { ...base, is_public: row.isPublic === true } : base;
}
