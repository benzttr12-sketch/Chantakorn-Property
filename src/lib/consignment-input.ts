import { raiNganWahToSqWah, sqWahToRaiNganWah } from '@/lib/landsmaps';
import type { Inquiry } from '@/lib/types';

export type LandFields = { rai: string; ngan: string; sqWah: string };
export const emptyLand: LandFields = { rai: '', ngan: '', sqWah: '' };

export function arabicDigits(input: string) {
  return input.trim().replace(/[๐-๙]/g, digit => String(digit.charCodeAt(0) - 0x0e50));
}

// Do not strip unknown characters or blindly remove punctuation. A malformed
// thousands separator must never turn a typo into a valid asking price.
function decimal(input: string, places: number) {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(input)) return;
  const [integer, fraction = ''] = input.replace(/,/g, '').split('.');
  if (fraction.length > places) return;
  const value = Number(integer + '.' + fraction);
  if (Number.isFinite(value)) return value;
}

export function askingPrice(input: string) {
  const text = arabicDigits(input).replace(/^฿\s*/, '').replace(/\s*บาท$/, '').trim();
  const million = text.endsWith('ล้าน');
  const amount = decimal(million ? text.replace(/\s*ล้าน$/, '') : text, million ? 6 : 2);
  if (amount === undefined) return;
  const price = million ? Math.round(amount * 1_000_000) : amount;
  if (Number.isSafeInteger(price) && price > 0 && price <= 1e12) return price;
}

export function usableSquareMetres(input: string) {
  const text = arabicDigits(input).replace(/\s*(?:ตารางเมตร|ตร\.?\s*ม\.?|m²|m2|sqm)$/i, '');
  const area = decimal(text, 4);
  if (area !== undefined && area > 0 && area <= 1e9) return area;
}

export function validContactPhone(input: string) {
  const phone = arabicDigits(input);
  return phone.length <= 30 && /^\+?[\d() -]+$/.test(phone) &&
    /^\d{7,15}$/.test(phone.replace(/[+() -]/g, ''));
}

export function cleanSubdistrict(input?: string) {
  return (input || '').trim().replace(/^(?:ตำบล|ต\.)\s*/, '').trim();
}

export function readLandFields(fields: LandFields): {
  squareWah?: number; error?: string; invalid?: keyof LandFields;
} {
  if (!Object.values(fields).some(value => value.trim())) return {};
  const read = (raw: string, suffix: RegExp, places = 0) =>
    raw.trim() ? decimal(arabicDigits(raw).replace(suffix, ''), places) : 0;
  const rai = read(fields.rai, /\s*ไร่$/);
  const ngan = read(fields.ngan, /\s*งาน$/);
  const wah = read(fields.sqWah, /\s*(?:ตารางวา|ตร\.?\s*ว\.?)$/, 4);
  if (rai === undefined || !Number.isInteger(rai)) {
    return { invalid: 'rai', error: 'กรอกไร่เป็นจำนวนเต็ม หากมีเศษให้แยกใส่ช่องงานและตารางวา' };
  }
  if (ngan === undefined || ngan > 3) return { invalid: 'ngan', error: 'กรอกงานเป็นจำนวนเต็ม 0–3 งาน โดย 4 งานเท่ากับ 1 ไร่' };
  if (wah === undefined || wah >= 100) {
    return { invalid: 'sqWah', error: 'กรอกตารางวาตั้งแต่ 0 แต่น้อยกว่า 100 ทศนิยมได้ 4 ตำแหน่ง โดย 100 ตารางวาเท่ากับ 1 งาน' };
  }
  try {
    const squareWah = Number(raiNganWahToSqWah(rai, ngan, wah).toFixed(4));
    if (squareWah > 0) return { squareWah };
    return { invalid: 'rai', error: 'ระบุเนื้อที่มากกว่า 0 หรือเว้นว่างทั้งสามช่องถ้าไม่ทราบ' };
  } catch {
    return { invalid: 'rai', error: 'เนื้อที่เกินขนาดที่ระบบรองรับ กรุณาตรวจจำนวนไร่' };
  }
}

const thai = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 4 });
export const formatQuantity = (value: number) => thai.format(value);

export function landLabel(total: number) {
  const { rai, ngan, sqWah } = sqWahToRaiNganWah(total);
  return [rai && formatQuantity(rai) + ' ไร่', ngan && ngan + ' งาน', sqWah && formatQuantity(sqWah) + ' ตร.ว.']
    .filter(Boolean).join(' ');
}

export function areaSummary(info: Pick<NonNullable<Inquiry['consignment_details']>, 'land_size' | 'land_size_unit' | 'usable_area'>) {
  const land = info.land_size;
  const usable = info.usable_area;
  return [
    info.land_size_unit === 'sq_wah' && land && land > 0 && land <= 1e9 && 'เนื้อที่ ' + landLabel(land),
    usable && usable > 0 && Number.isFinite(usable) && 'พื้นที่ใช้สอย ' + formatQuantity(usable) + ' ตร.ม.',
  ].filter(Boolean).join(' · ');
}

export function locationLabel(info: { subdistrict?: string; district?: string; province?: string }) {
  const subdistrict = cleanSubdistrict(info.subdistrict);
  return [subdistrict && 'ต.' + subdistrict, info.district && 'อ.' + info.district, info.province && 'จ.' + info.province]
    .filter(Boolean).join(' ') || 'ไม่ระบุทำเล';
}
