import { arabicDigits, cleanSubdistrict, formatQuantity, landLabel } from '@/lib/consignment-input';
import { DISTRICTS_LIST, getSongkhlaSubdistricts } from '@/data/locations';
import type { Inquiry, PropertyType } from '@/lib/types';
import { DEFAULT_OFFICIAL_LINE, DEFAULT_OFFICIAL_PHONE, getPropertyTypeName } from '@/lib/utils';

const saleTypes: PropertyType[] = ['land', 'house', 'condo', 'commercial', 'investment'];

// The old form accepts either rai or square wah in its unitless land_size field.
// Only transfer measurements with explicit units, never the rest of a private message.
function landMeasurement(message: string) {
  const match = /(?:เนื้อที่|ขนาดที่ดิน)\s*[:：]?\s*(?:(\d+(?:\.\d+)?)\s*ไร่\s*)?(?:(\d+(?:\.\d+)?)\s*งาน\s*)?(?:(\d+(?:\.\d+)?)\s*(?:ตารางวา|ตร\.?ว\.?))?(?=\s|$|[,])/u.exec(arabicDigits(message));
  if (!match) return;
  const [, rai, ngan, wah] = match;
  const squareWah = Number(rai || 0) * 400 + Number(ngan || 0) * 100 + Number(wah || 0);
  if (!Number.isFinite(squareWah) || squareWah <= 0) return;
  if (squareWah > 1e9) return;
  return { label: landLabel(squareWah), squareWah };
}

export function consignmentDraft(inquiry: Inquiry) {
  const info = inquiry.consignment_details;
  if (inquiry.inquiry_type !== 'consignment_sell' || !info) return null;

  const propertyType = saleTypes.find(type => type === info.property_type);
  const province = info.province === 'สงขลา' ? info.province : '';
  const district = province && DISTRICTS_LIST.includes(info.district) ? info.district : '';
  const subdistrict = getSongkhlaSubdistricts(district).find(name => name === cleanSubdistrict(info.subdistrict)) || '';
  const price = Number.isFinite(info.expected_price) && info.expected_price > 0 ? info.expected_price : undefined;
  const area = info.usable_area && Number.isFinite(info.usable_area) && info.usable_area > 0 ? info.usable_area : undefined;
  const total = info.land_size;
  const land = info.land_size_unit === 'sq_wah'
    ? (total && total > 0 && total <= 1e9 && Number.isFinite(total) ? { label: landLabel(total), squareWah: total } : undefined)
    : landMeasurement(inquiry.message || '');
  const title = [
    'ขาย' + getPropertyTypeName(propertyType || 'other'),
    subdistrict && 'ต.' + subdistrict, district && 'อ.' + district, province && 'จ.' + province,
  ].filter(Boolean).join(' ');
  const description = [
    title,
    land && 'เนื้อที่ ' + land.label,
    area && 'พื้นที่ใช้สอย ' + formatQuantity(area) + ' ตร.ม.',
    price && 'ราคา ' + price.toLocaleString('th-TH') + ' บาท',
  ].filter(Boolean).join('\n');
  const post = [
    description, '', 'สอบถามหรือนัดชมทรัพย์กับ Chantakorn Property',
    'โทร ' + DEFAULT_OFFICIAL_PHONE, 'LINE ' + DEFAULT_OFFICIAL_LINE,
    'https://chantakornproperty.com',
  ].join('\n');
  return { propertyType, title, description, post, province, district, subdistrict, price, area, land };
}
