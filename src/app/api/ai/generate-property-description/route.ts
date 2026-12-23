import { NextRequest, NextResponse } from 'next/server';
import { PropertyType, PropertyStatus } from '@/lib/types';
import { requireStaff } from '@/lib/server-auth';
import { readJsonBody } from '@/lib/server-request';

interface GenerateDescriptionRequest {
  title?: string;
  propertyType?: PropertyType;
  status?: PropertyStatus;
  price?: number | string;
  district?: string;
  subdistrict?: string;
  address?: string;
  bedrooms?: number | string;
  bathrooms?: number | string;
  parking?: number | string;
  landSize?: number | string;
  usableArea?: number | string;
  furniture?: string;
  facingDirection?: string;
  features?: string[];
  landmarks?: string[];
  agentName?: string;
  agentPhone?: string;
  agentLine?: string;
  agentFacebook?: string;
  tone?: 'luxury' | 'high_converting' | 'social_media' | 'investor';
  customHighlights?: string;
}

function isDescriptionRequest(value: unknown): value is GenerateDescriptionRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const body = value as Record<string, unknown>;
  const textLimits: Record<string, number> = {
    title: 500, district: 200, subdistrict: 200, address: 1000,
    furniture: 500, facingDirection: 100, agentName: 200, agentPhone: 100,
    agentLine: 200, agentFacebook: 1000, customHighlights: 4000,
  };
  const numericFields = ['price', 'bedrooms', 'bathrooms', 'parking', 'landSize', 'usableArea'];
  const enums: Record<string, string[]> = {
    propertyType: ['house', 'condo', 'land', 'commercial', 'investment', 'consignment'],
    status: ['sale', 'rent'],
    tone: ['luxury', 'high_converting', 'social_media', 'investor'],
  };
  for (const [key, field] of Object.entries(body)) {
    if (Object.hasOwn(textLimits, key)) {
      if (typeof field !== 'string' || field.length > textLimits[key]) return false;
    } else if (numericFields.includes(key)) {
      if (field === '') continue;
      if (typeof field !== 'number' && typeof field !== 'string') return false;
      if (typeof field === 'string' && (field.length > 32 || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(field))) return false;
      const numeric = Number(field);
      if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1e14) return false;
    } else if (key === 'features' || key === 'landmarks') {
      if (!Array.isArray(field) || field.length > 32 || field.some(item => typeof item !== 'string' || item.length > 200)) return false;
    } else if (Object.hasOwn(enums, key)) {
      if (typeof field !== 'string' || !enums[key].includes(field)) return false;
    } else {
      return false;
    }
  }
  return true;
}

export async function POST(req: NextRequest) {
  const denied = await requireStaff(req);
  if (denied) return denied;

  try {
    const parsedBody = await readJsonBody(req, 32 * 1024);
    if (parsedBody.error) return parsedBody.error;
    if (!isDescriptionRequest(parsedBody.data)) {
      return NextResponse.json({ success: false, error: 'ข้อมูลรายละเอียดทรัพย์ไม่ถูกต้องหรือยาวเกินกำหนด' }, { status: 400 });
    }
    const body = parsedBody.data;

    const {
      title = '',
      propertyType = 'house',
      status = 'sale',
      price = '',
      district = 'หาดใหญ่',
      subdistrict = '',
      address = '',
      bedrooms = 0,
      bathrooms = 0,
      parking = 0,
      landSize = 0,
      usableArea = 0,
      furniture = '',
      facingDirection = '',
      features = [],
      landmarks = [],
      agentName = 'คุณฉันทากร (เบนซ์)',
      agentPhone = '081-604-0097',
      agentLine = '@930xzcyi',
      tone = 'high_converting',
      customHighlights = '',
    } = body;

    const typeNames: Record<string, string> = {
      house: 'บ้าน / ทาวน์โฮม',
      condo: 'คอนโด',
      land: 'ที่ดิน',
      commercial: 'อาคารพาณิชย์',
      investment: 'ทรัพย์ลงทุน',
      consignment: 'ทรัพย์ขายฝาก-จำนอง',
    };

    const actionText = status === 'rent' ? 'ให้เช่า' : 'ขาย';
    const typeLabel = typeNames[propertyType] || 'บ้าน';
    const numPrice = Number(price);
    const formattedPrice = numPrice > 0
      ? `${numPrice.toLocaleString('th-TH')} บาท${status === 'rent' ? '/เดือน' : ''}`
      : 'สอบถามราคา';

    const locationShort = [subdistrict ? `ต.${subdistrict}` : '', district ? `อ.${district}` : '', 'จ.สงขลา']
      .filter(Boolean)
      .join(' ');
    const cleanTitle = title.trim();
    const headline = cleanTitle
      || `${actionText}${typeLabel} ${subdistrict || district}${numPrice > 0 ? ` ราคา ${formattedPrice}` : ''}`;

    const toneIntro: Record<NonNullable<GenerateDescriptionRequest['tone']>, string> = {
      high_converting: `${actionText}${typeLabel}ทำเลดี พร้อมนัดชมและช่วยดูแลสินเชื่อครบจบ`,
      luxury: `${typeLabel}คัดพิเศษ ทำเลเด่น บรรยากาศน่าอยู่ เหมาะสำหรับพักอาศัยระยะยาว`,
      social_media: `${actionText}${typeLabel}น่าสนใจ โซน${subdistrict || district} เข้าชมได้ทุกวัน`,
      investor: `${typeLabel}ทำเลศักยภาพ โซน${subdistrict || district} เหมาะทั้งปล่อยเช่าและถือลงทุน`,
    };

    const formatLandSize = (sqw: number): string => {
      if (sqw >= 400) {
        const rai = Math.floor(sqw / 400);
        const rem = sqw % 400;
        const ngan = Math.floor(rem / 100);
        const wah = +(rem % 100).toFixed(1);
        const parts = [rai ? `${rai} ไร่` : '', ngan ? `${ngan} งาน` : '', wah ? `${wah} ตร.ว.` : ''].filter(Boolean);
        return `${parts.join(' ')} (${sqw} ตร.ว.)`;
      }
      return `${sqw} ตร.ว.`;
    };

    const specBullets: string[] = [];
    const roomParts: string[] = [];
    if (Number(bedrooms) > 0) roomParts.push(`${bedrooms} ห้องนอน`);
    if (Number(bathrooms) > 0) roomParts.push(`${bathrooms} ห้องน้ำ`);
    if (Number(parking) > 0) roomParts.push(`จอดรถ ${parking} คัน`);
    if (roomParts.length > 0) specBullets.push(`• ${roomParts.join(' · ')}`);
    if (Number(landSize) > 0) specBullets.push(`• ที่ดิน ${formatLandSize(Number(landSize))}`);
    if (Number(usableArea) > 0) specBullets.push(`• พื้นที่ใช้สอย ${usableArea} ตร.ม.`);
    if (furniture.trim()) specBullets.push(`• เฟอร์นิเจอร์: ${furniture.trim()}`);
    if (facingDirection.trim()) specBullets.push(`• ทิศหน้าทรัพย์: ${facingDirection.trim()}`);

    const cleanFeatures = features.map(f => f.trim()).filter(Boolean).slice(0, 6);
    const cleanLandmarks = landmarks.map(l => l.trim()).filter(Boolean).slice(0, 5);
    const cleanHighlights = customHighlights.trim();

    const blocks = [
      headline,
      toneIntro[tone] || toneIntro.high_converting,
      '',
      `ราคา${actionText}: ${formattedPrice}`,
      `ทำเล: ${locationShort}${address.trim() ? ` (${address.trim()})` : ''}`,
      specBullets.length > 0 ? `\nรายละเอียด\n${specBullets.join('\n')}` : '',
      cleanFeatures.length > 0 ? `\nจุดเด่น\n${cleanFeatures.map(f => `• ${f}`).join('\n')}` : '',
      cleanLandmarks.length > 0 ? `\nสถานที่ใกล้เคียง\n${cleanLandmarks.map(l => `• ${l}`).join('\n')}` : '',
      cleanHighlights ? `\nเพิ่มเติม\n${cleanHighlights}` : '',
      `\nสนใจนัดชม / สอบถาม\nโทร: ${agentPhone} (${agentName})\nLINE: ${agentLine}`,
    ];

    const description = blocks.filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const compactSpec = [roomParts.join(' '), Number(landSize) > 0 ? `ที่ดิน ${formatLandSize(Number(landSize))}` : '', Number(usableArea) > 0 ? `${usableArea} ตร.ม.` : '']
      .filter(Boolean)
      .join(' · ');

    const keyPoints = [
      `${actionText}${typeLabel} โซน${subdistrict || district} ราคา ${formattedPrice}`,
      compactSpec || `เอกสารสิทธิ์ชัดเจน พร้อมนัดชมสถานที่จริง`,
      cleanFeatures[0] || `ช่วยดูแลสินเชื่อและขั้นตอนโอนฟรี`,
    ];

    const socialCaption = [
      headline,
      compactSpec ? compactSpec : '',
      `ทำเล: ${locationShort}`,
      `ราคา${actionText}: ${formattedPrice}`,
      `สนใจนัดชม โทร ${agentPhone} (${agentName}) | LINE: ${agentLine}`,
    ].filter(Boolean).join('\n');

    return NextResponse.json({
      success: true,
      source: 'smart-template-engine',
      headline,
      description,
      keyPoints,
      socialCaption,
      hashtags: ['#อสังหาหาดใหญ่', '#บ้านหาดใหญ่', '#ที่ดินสงขลา', '#ChantakornProperty'],
    });
  } catch (error) {
    console.error('Error generating property description:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการสร้างคำบรรยาย',
      },
      { status: 500 }
    );
  }
}
