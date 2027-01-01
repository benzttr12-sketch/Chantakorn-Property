import type { Property } from '@/lib/types';
import type { MarketingTone } from '@/lib/automation-engine';
import { propertyUrl } from '@/lib/property-link';

export type AiDescriptionTone = 'high_converting' | 'luxury' | 'social_media' | 'investor';

export interface AiDescriptionResponse {
  description?: string;
  socialCaption?: string;
  hashtags?: string[];
}

const EMOJI_PATTERN = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\uFE0E\uFE0F\u200D\u20E3]/gu;

function boundedText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function boundedList(value: unknown, maxItems = 32, maxLength = 200): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const cleaned = value
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.trim().slice(0, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : undefined;
}

function validNonNegativeNumber(value: unknown): number | undefined {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 1e14) return undefined;
  return num;
}

export function mapMarketingToneToAiTone(tone: MarketingTone): AiDescriptionTone {
  switch (tone) {
    case 'luxury':
      return 'luxury';
    case 'friendly':
      return 'social_media';
    case 'investor':
      return 'investor';
    case 'hot_deal':
    default:
      return 'high_converting';
  }
}

/**
 * Build a validated payload matching `/api/ai/generate-property-description`
 * while excluding hidden/private agents and bounding every field.
 */
export function buildAiDescriptionPayload(property: Property, tone: MarketingTone): Record<string, unknown> {
  const publicAgent = property.agent?.is_public === false ? undefined : property.agent;
  const payload: Record<string, unknown> = {
    propertyType: property.property_type,
    status: property.status,
    tone: mapMarketingToneToAiTone(tone),
  };

  const textEntries: Array<[string, string | undefined]> = [
    ['title', boundedText(property.title, 500)],
    ['district', boundedText(property.district, 200)],
    ['subdistrict', boundedText(property.subdistrict, 200)],
    ['address', boundedText(property.address, 1000)],
    ['furniture', boundedText(property.furniture, 500)],
    ['facingDirection', boundedText(property.facing_direction, 100)],
    ['agentName', boundedText(publicAgent?.name, 200)],
    ['agentPhone', boundedText(publicAgent?.phone, 100)],
    ['agentLine', boundedText(publicAgent?.line_id, 200)],
  ];
  for (const [key, value] of textEntries) {
    if (value) payload[key] = value;
  }

  const numericEntries: Array<[string, number | undefined]> = [
    ['price', validNonNegativeNumber(property.price)],
    ['bedrooms', validNonNegativeNumber(property.bedrooms)],
    ['bathrooms', validNonNegativeNumber(property.bathrooms)],
    ['parking', validNonNegativeNumber(property.parking)],
    ['landSize', validNonNegativeNumber(property.land_size)],
    ['usableArea', validNonNegativeNumber(property.usable_area)],
  ];
  for (const [key, value] of numericEntries) {
    if (value !== undefined) payload[key] = value;
  }

  const features = boundedList(property.features);
  if (features) payload.features = features;

  return payload;
}

/**
 * Format the smart-writer response into a clean, emoji-free Facebook draft
 * ending with the canonical production listing link and hashtags.
 */
export function formatAiFacebookPost(
  property: Pick<Property, 'id' | 'slug' | 'published'>,
  response: AiDescriptionResponse,
): string {
  const base = (response.description?.trim() || response.socialCaption?.trim() || '')
    .replace(EMOJI_PATTERN, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!base) return '';

  const parts = [base];
  const publicUrl = propertyUrl(property, 'https://chantakornproperty.com');
  if (!base.includes(publicUrl)) {
    parts.push(`รายละเอียดและรูปเพิ่มเติม: ${publicUrl}`);
  }

  const cleanTags = Array.isArray(response.hashtags)
    ? response.hashtags
      .filter((tag): tag is string => typeof tag === 'string')
      .map(tag => tag.replace(EMOJI_PATTERN, '').trim())
      .filter(tag => tag.startsWith('#') && !base.includes(tag))
    : [];

  if (cleanTags.length > 0) {
    parts.push([...new Set(cleanTags)].join(' '));
  }

  return parts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}
