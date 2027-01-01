import type { Property } from '@/lib/types';
import {
  MAX_FACEBOOK_GROUPS,
  REPOST_COOLDOWN_DAYS,
  canonicalizeFacebookDraft,
  createFacebookGroup,
  lastPostedAt,
  normalizeFacebookGroupUrl,
  postStatus,
  type FacebookGroupPostEntry,
  type FacebookGroupPostStatus,
  type TeamFacebookGroup,
} from '@/lib/facebook-groups';
import { generateLocalSocialPost, type MarketingTone } from '@/lib/automation-engine';
import { formatPrice } from '@/lib/utils';

export const DEFAULT_DAILY_POST_LIMIT = 10;
export const MIN_DAILY_POST_LIMIT = 1;
export const MAX_DAILY_POST_LIMIT = 50;
export const QUEUE_TONES: readonly MarketingTone[] = ['hot_deal', 'friendly', 'luxury', 'investor'];

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const EMOJI_PATTERN = /[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\uFE0E\uFE0F\u200D\u20E3\u{E0020}-\u{E007F}]/gu;
const CONTACT_LINE_PREFIXES = ['สอบถาม / นัดชม:', 'นัดชมทรัพย์:', 'สนใจสอบถาม:', 'สอบถามข้อมูลทรัพย์:'];
const VARIANT_LABELS = ['มาตรฐาน', 'เน้นทำเล', 'เน้นราคา', 'เน้นขนาดและจุดเด่น'] as const;
const VARIANT_CONTACT_LABELS = [
  null,
  'สอบถามรายละเอียด / นัดชม:',
  'ติดต่อสอบถามเพิ่มเติม:',
  'นัดดูสถานที่จริง / สอบถาม:',
] as const;

export interface FacebookQueueSettings {
  dailyLimit: number;
}

export interface MatrixCell {
  propertyId: string;
  groupId: string;
  status: FacebookGroupPostStatus;
  lastPostedAt: string | null;
  eligibleToday: boolean;
}

export interface MatrixRow {
  property: Property;
  cells: MatrixCell[];
  postedCount: number;
  neverCount: number;
  readyCount: number;
}

export interface QueueMatrixSummary {
  activePropertiesCount: number;
  skippedUnpublishedCount: number;
  groupsCount: number;
  totalCells: number;
  neverCount: number;
  recentCount: number;
  oldCount: number;
  eligibleCount: number;
  postedTodayCount: number;
  dailyLimit: number;
  remainingToday: number;
}

export interface QueueItem {
  key: string;
  property: Property;
  group: TeamFacebookGroup;
  status: FacebookGroupPostStatus;
  lastPostedAt: string | null;
  priorityReason: 'never' | 'repost_ready';
  recommendedTone: MarketingTone;
  variantSeed: number;
}

export interface DailyQueueResult {
  items: QueueItem[];
  totalEligibleCount: number;
  postedTodayCount: number;
  dailyLimit: number;
  remainingToday: number;
}

export interface BulkGroupImportResult {
  added: TeamFacebookGroup[];
  duplicates: string[];
  invalid: string[];
  capped: string[];
}

export interface PostingMatrixResult {
  rows: MatrixRow[];
  summary: QueueMatrixSummary;
}

export interface GroupVariantPostResult {
  text: string;
  tone: MarketingTone;
  variantLabel: string;
  styleIndex: number;
}

export function queueItemKey(propertyId: string, groupId: string): string {
  return `${propertyId}::${groupId}`;
}

export function clampDailyPostLimit(value: unknown): number {
  const num = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isFinite(num)) return DEFAULT_DAILY_POST_LIMIT;
  const rounded = Math.trunc(num);
  if (rounded < MIN_DAILY_POST_LIMIT) return MIN_DAILY_POST_LIMIT;
  if (rounded > MAX_DAILY_POST_LIMIT) return MAX_DAILY_POST_LIMIT;
  return rounded;
}

export function validateQueueSettings(value: unknown): FacebookQueueSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { dailyLimit: DEFAULT_DAILY_POST_LIMIT };
  }
  const record = value as Record<string, unknown>;
  return { dailyLimit: clampDailyPostLimit(record.dailyLimit) };
}

export function bangkokDayKey(timestampMs: number): string {
  return new Date(timestampMs + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

export function countPostsToday(log: FacebookGroupPostEntry[], now: number = Date.now()): number {
  const today = bangkokDayKey(now);
  let count = 0;
  for (const entry of log) {
    if (!entry || typeof entry.postedAt !== 'string') continue;
    const parsed = Date.parse(entry.postedAt);
    if (Number.isNaN(parsed)) continue;
    if (bangkokDayKey(parsed) === today) count += 1;
  }
  return count;
}

export function isQueueEligibleProperty(property: Property): boolean {
  return Boolean(property && property.published === true && typeof property.id === 'string' && property.id.trim());
}

function hashPair(propertyId: string, groupId: string): number {
  const input = `${propertyId}::${groupId}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createdTimestamp(property: Property): number {
  if (typeof property.created_at !== 'string') return 0;
  const parsed = Date.parse(property.created_at);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function sortActiveProperties(properties: Property[]): Property[] {
  return [...properties].sort((a, b) => {
    const timeDiff = createdTimestamp(b) - createdTimestamp(a);
    if (timeDiff !== 0) return timeDiff;
    const featuredDiff = Number(Boolean(b.featured)) - Number(Boolean(a.featured));
    if (featuredDiff !== 0) return featuredDiff;
    return a.id.localeCompare(b.id);
  });
}

function stripEmoji(text: string): string {
  return text.replace(EMOJI_PATTERN, '').replace(/[ \t]{2,}/g, ' ').trim();
}

export function buildPostingMatrix(
  properties: Property[],
  groups: TeamFacebookGroup[],
  postLog: FacebookGroupPostEntry[],
  now: number = Date.now(),
  dailyLimit: number = DEFAULT_DAILY_POST_LIMIT,
): PostingMatrixResult {
  const safeLimit = clampDailyPostLimit(dailyLimit);
  const eligibleProperties = properties.filter(isQueueEligibleProperty);
  const skippedUnpublishedCount = properties.length - eligibleProperties.length;
  const activeProperties = sortActiveProperties(eligibleProperties);

  let neverCount = 0;
  let recentCount = 0;
  let oldCount = 0;

  const rows: MatrixRow[] = activeProperties.map(property => {
    let postedCount = 0;
    let rowNeverCount = 0;
    let readyCount = 0;

    const cells: MatrixCell[] = groups.map(group => {
      const status = postStatus(postLog, group.id, property.id, now);
      const latest = lastPostedAt(postLog, group.id, property.id);
      const eligibleToday = status.kind !== 'recent';

      if (status.kind === 'never') {
        neverCount += 1;
        rowNeverCount += 1;
        readyCount += 1;
      } else if (status.kind === 'recent') {
        recentCount += 1;
        postedCount += 1;
      } else {
        oldCount += 1;
        postedCount += 1;
        readyCount += 1;
      }

      return {
        propertyId: property.id,
        groupId: group.id,
        status,
        lastPostedAt: latest,
        eligibleToday,
      };
    });

    return {
      property,
      cells,
      postedCount,
      neverCount: rowNeverCount,
      readyCount,
    };
  });

  const postedTodayCount = countPostsToday(postLog, now);
  const remainingToday = Math.max(0, safeLimit - postedTodayCount);

  return {
    rows,
    summary: {
      activePropertiesCount: activeProperties.length,
      skippedUnpublishedCount,
      groupsCount: groups.length,
      totalCells: activeProperties.length * groups.length,
      neverCount,
      recentCount,
      oldCount,
      eligibleCount: neverCount + oldCount,
      postedTodayCount,
      dailyLimit: safeLimit,
      remainingToday,
    },
  };
}

function orderWithDiversity<T extends { property: Property; group: TeamFacebookGroup }>(
  orderedCandidates: T[],
  pickedPropertyCounts: Map<string, number>,
  pickedGroupCounts: Map<string, number>,
  initialPrev: { propertyId: string; groupId: string } | null,
): { ordered: T[]; lastPicked: { propertyId: string; groupId: string } | null } {
  const remaining = orderedCandidates.map((item, rank) => ({ item, rank }));
  const ordered: T[] = [];
  let prev = initialPrev;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestScore: [number, number, number, number, number] | null = null;

    for (let i = 0; i < remaining.length; i += 1) {
      const { item, rank } = remaining[i];
      const sameProp = prev !== null && item.property.id === prev.propertyId ? 1 : 0;
      const sameGroup = prev !== null && item.group.id === prev.groupId ? 1 : 0;
      const propPicked = pickedPropertyCounts.get(item.property.id) ?? 0;
      const groupPicked = pickedGroupCounts.get(item.group.id) ?? 0;
      const score: [number, number, number, number, number] = [
        sameProp,
        sameGroup,
        propPicked,
        groupPicked,
        rank,
      ];

      if (
        bestScore === null
        || score[0] < bestScore[0]
        || (score[0] === bestScore[0] && score[1] < bestScore[1])
        || (score[0] === bestScore[0] && score[1] === bestScore[1] && score[2] < bestScore[2])
        || (score[0] === bestScore[0] && score[1] === bestScore[1] && score[2] === bestScore[2] && score[3] < bestScore[3])
        || (score[0] === bestScore[0] && score[1] === bestScore[1] && score[2] === bestScore[2] && score[3] === bestScore[3] && score[4] < bestScore[4])
      ) {
        bestScore = score;
        bestIdx = i;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    ordered.push(chosen.item);
    pickedPropertyCounts.set(chosen.item.property.id, (pickedPropertyCounts.get(chosen.item.property.id) ?? 0) + 1);
    pickedGroupCounts.set(chosen.item.group.id, (pickedGroupCounts.get(chosen.item.group.id) ?? 0) + 1);
    prev = { propertyId: chosen.item.property.id, groupId: chosen.item.group.id };
  }

  return { ordered, lastPicked: prev };
}

export function buildDailyPostingQueue(
  properties: Property[],
  groups: TeamFacebookGroup[],
  postLog: FacebookGroupPostEntry[],
  options: {
    now?: number;
    dailyLimit?: number;
    skippedKeys?: ReadonlySet<string>;
    includeBeyondLimit?: boolean;
  } = {},
): DailyQueueResult {
  const now = options.now ?? Date.now();
  const dailyLimit = clampDailyPostLimit(options.dailyLimit ?? DEFAULT_DAILY_POST_LIMIT);
  const skippedKeys = options.skippedKeys;
  const postedTodayCount = countPostsToday(postLog, now);
  const remainingToday = Math.max(0, dailyLimit - postedTodayCount);

  const activeProperties = sortActiveProperties(properties.filter(isQueueEligibleProperty));
  const postedCountByProperty = new Map<string, number>();

  for (const property of activeProperties) {
    let postedGroups = 0;
    for (const group of groups) {
      if (postStatus(postLog, group.id, property.id, now).kind !== 'never') {
        postedGroups += 1;
      }
    }
    postedCountByProperty.set(property.id, postedGroups);
  }

  const tierNever: QueueItem[] = [];
  const tierOld: QueueItem[] = [];

  for (const property of activeProperties) {
    for (const group of groups) {
      const key = queueItemKey(property.id, group.id);
      if (skippedKeys?.has(key)) continue;

      const status = postStatus(postLog, group.id, property.id, now);
      if (status.kind === 'recent') continue;

      const latest = lastPostedAt(postLog, group.id, property.id);
      const variantSeed = hashPair(property.id, group.id);
      const item: QueueItem = {
        key,
        property,
        group,
        status,
        lastPostedAt: latest,
        priorityReason: status.kind === 'never' ? 'never' : 'repost_ready',
        recommendedTone: QUEUE_TONES[variantSeed % QUEUE_TONES.length],
        variantSeed,
      };

      if (status.kind === 'never') tierNever.push(item);
      else tierOld.push(item);
    }
  }

  tierNever.sort((a, b) => {
    const coverageDiff = (postedCountByProperty.get(a.property.id) ?? 0) - (postedCountByProperty.get(b.property.id) ?? 0);
    if (coverageDiff !== 0) return coverageDiff;
    const featuredDiff = Number(Boolean(b.property.featured)) - Number(Boolean(a.property.featured));
    if (featuredDiff !== 0) return featuredDiff;
    const timeDiff = createdTimestamp(b.property) - createdTimestamp(a.property);
    if (timeDiff !== 0) return timeDiff;
    const propDiff = a.property.id.localeCompare(b.property.id);
    if (propDiff !== 0) return propDiff;
    return a.group.name.localeCompare(b.group.name);
  });

  tierOld.sort((a, b) => {
    const aTime = a.lastPostedAt ? Date.parse(a.lastPostedAt) : 0;
    const bTime = b.lastPostedAt ? Date.parse(b.lastPostedAt) : 0;
    if (aTime !== bTime) return aTime - bTime;
    const propDiff = a.property.id.localeCompare(b.property.id);
    if (propDiff !== 0) return propDiff;
    return a.group.name.localeCompare(b.group.name);
  });

  const pickedPropertyCounts = new Map<string, number>();
  const pickedGroupCounts = new Map<string, number>();
  const neverOrdered = orderWithDiversity(tierNever, pickedPropertyCounts, pickedGroupCounts, null);
  const oldOrdered = orderWithDiversity(tierOld, pickedPropertyCounts, pickedGroupCounts, neverOrdered.lastPicked);
  const ranked = [...neverOrdered.ordered, ...oldOrdered.ordered];

  return {
    items: options.includeBeyondLimit ? ranked : ranked.slice(0, remainingToday),
    totalEligibleCount: ranked.length,
    postedTodayCount,
    dailyLimit,
    remainingToday,
  };
}

function recordedSpecTag(property: Property): string {
  if (typeof property.land_size === 'number' && Number.isFinite(property.land_size) && property.land_size > 0) {
    return `${property.land_size} ตร.ว.`;
  }
  if (typeof property.usable_area === 'number' && Number.isFinite(property.usable_area) && property.usable_area > 0) {
    return `${property.usable_area} ตร.ม.`;
  }
  if (
    ['house', 'condo', 'commercial', 'investment'].includes(property.property_type)
    && typeof property.bedrooms === 'number'
    && Number.isFinite(property.bedrooms)
    && property.bedrooms > 0
  ) {
    return `${property.bedrooms} ห้องนอน`;
  }
  return '';
}

function rotateContactLabel(lines: string[], replacement: string | null): string[] {
  if (!replacement) return lines;
  return lines.map(line => {
    for (const prefix of CONTACT_LINE_PREFIXES) {
      if (line.startsWith(prefix)) {
        return `${replacement}${line.slice(prefix.length)}`;
      }
    }
    return line;
  });
}

export function generateGroupVariantPost(
  property: Property,
  group: TeamFacebookGroup,
  variantIndex: number = 0,
  toneOverride?: MarketingTone,
): GroupVariantPostResult {
  const seed = hashPair(property.id, group.id);
  const step = Math.abs(Math.trunc(Number.isFinite(variantIndex) ? variantIndex : 0));
  const tone = toneOverride ?? QUEUE_TONES[(seed + step) % QUEUE_TONES.length];
  const styleIndex = (seed + step) % 4;

  const generated = generateLocalSocialPost(property, 'facebook', tone);
  const canonical = canonicalizeFacebookDraft(property, generated.fullPost);
  const lines = canonical.split('\n');

  if (lines.length > 0 && styleIndex === 1) {
    const location = stripEmoji(property.district || property.province || '');
    if (location && !lines[0].startsWith(`ทำเล${location}`)) {
      lines[0] = `ทำเล${location} | ${lines[0]}`;
    }
  } else if (lines.length > 0 && styleIndex === 2) {
    if (typeof property.price === 'number' && Number.isFinite(property.price) && property.price > 0) {
      const priceText = formatPrice(property.price, property.status);
      if (priceText && !lines[0].includes(priceText)) {
        lines[0] = `${lines[0]} (${priceText})`;
      }
    }
  } else if (lines.length > 0 && styleIndex === 3) {
    const spec = recordedSpecTag(property);
    if (spec && !lines[0].includes(spec)) {
      lines[0] = `${lines[0]} · ${spec}`;
    }
  }

  const rotated = rotateContactLabel(lines, VARIANT_CONTACT_LABELS[styleIndex]);
  const text = rotated
    .map(line => (line === '' ? '' : stripEmoji(line)))
    .join('\n')
    .replace(/\*\*/g, '')
    .trim();

  return {
    text,
    tone,
    variantLabel: VARIANT_LABELS[styleIndex],
    styleIndex,
  };
}

function splitGroupLine(line: string): { name: string; target: string } {
  if (line.includes('|')) {
    const index = line.indexOf('|');
    return {
      name: line.slice(0, index).trim(),
      target: line.slice(index + 1).trim(),
    };
  }
  if (line.includes('\t')) {
    const index = line.indexOf('\t');
    return {
      name: line.slice(0, index).trim(),
      target: line.slice(index + 1).trim(),
    };
  }
  const dashMatch = /^(.*?)\s+-\s+((?:https?:\/\/|(?:www\.|m\.|web\.|mbasic\.)?facebook\.com\/|\d{1,30}$).*)$/i.exec(line);
  if (dashMatch) {
    return {
      name: dashMatch[1].trim(),
      target: dashMatch[2].trim(),
    };
  }
  return { name: '', target: line.trim() };
}

function deriveGroupName(normalizedUrl: string): string {
  const parts = normalizedUrl.split('/').filter(Boolean);
  return parts.at(-1) || normalizedUrl;
}

export function parseBulkFacebookGroups(
  rawText: string,
  existing: TeamFacebookGroup[],
): BulkGroupImportResult {
  const result: BulkGroupImportResult = {
    added: [],
    duplicates: [],
    invalid: [],
    capped: [],
  };
  if (typeof rawText !== 'string' || !rawText.trim()) return result;

  const currentList = [...existing];
  const lines = rawText.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const { name, target } = splitGroupLine(line);
    const normalizedUrl = normalizeFacebookGroupUrl(target);
    if (!normalizedUrl) {
      result.invalid.push(line);
      continue;
    }

    if (currentList.some(group => group.url === normalizedUrl)) {
      result.duplicates.push(line);
      continue;
    }

    if (currentList.length >= MAX_FACEBOOK_GROUPS) {
      result.capped.push(line);
      continue;
    }

    try {
      const created = createFacebookGroup(name || deriveGroupName(normalizedUrl), normalizedUrl, currentList);
      currentList.push(created);
      result.added.push(created);
    } catch {
      result.invalid.push(line);
    }
  }

  return result;
}

export { MAX_FACEBOOK_GROUPS, REPOST_COOLDOWN_DAYS };
