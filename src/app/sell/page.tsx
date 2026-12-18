'use client';

import React, { useState } from 'react';
import { 
  Building2, 
  Upload, 
  CheckCircle2, 
  Home, 
  User, 
  MessageCircle, 
  ShieldCheck, 
  X,
  Sparkles,
  ExternalLink,
  Copy,
  Check,
} from 'lucide-react';
import { submitInquiry } from '@/lib/store/properties-store';
import { compressMultipleImages } from '@/lib/image-compressor';
import { DISTRICTS_LIST, getSongkhlaSubdistricts } from '@/data/locations';
import { getPropertyTypeName } from '@/lib/utils';
import { arabicDigits, areaSummary, askingPrice, cleanSubdistrict, emptyLand, formatQuantity,
  landLabel, locationLabel, readLandFields, usableSquareMetres, validContactPhone } from '@/lib/consignment-input';
import { getLineOaDirectMessageUrl, generateConsignmentLineMessage, OFFICIAL_LINE_BASIC_ID } from '@/lib/line-inquiry';

export default function SellPage() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [lineId, setLineId] = useState('');
  const [propertyType, setPropertyType] = useState('');
  const province = 'สงขลา';
  const [district, setDistrict] = useState('');
  const [subdistrict, setSubdistrict] = useState('');
  const [expectedPrice, setExpectedPrice] = useState('');
  const [land, setLand] = useState(emptyLand);
  const [usableArea, setUsableArea] = useState('');
  const [description, setDescription] = useState('');
  const [uploadedPhotos, setUploadedPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submittedData, setSubmittedData] = useState<Parameters<typeof generateConsignmentLineMessage>[0] | null>(null);
  const [copiedMessage, setCopiedMessage] = useState(false);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const files = Array.from(input.files || []);
    if (!files.length || uploading) return;
    if (uploadedPhotos.length + files.length > 15 || files.some(file => !file.type.startsWith('image/') || file.size > 50 * 1024 * 1024)) {
      setError('แนบรูปภาพได้สูงสุด 15 รูป รูปละไม่เกิน 50 MB (รองรับภาพถ่ายความละเอียดสูงจากมือถือ)');
      input.value = '';
      return;
    }
    setUploading(true); setError('');
    try {
      const compressed = await compressMultipleImages(files);
      const photos = compressed.map(c => c.dataUrl);
      setUploadedPhotos(current => [...current, ...photos]);
    } catch (err) { setError(err instanceof Error ? err.message : 'เตรียมรูปภาพไม่สำเร็จ'); }
    finally { setUploading(false); input.value = ''; }
  };

  const handleRemovePhoto = (index: number) => {
    setUploadedPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const price = askingPrice(expectedPrice);
  const { squareWah, error: landError, invalid } = readLandFields(land);
  const area = usableSquareMetres(usableArea);
  const invalidArea = !!usableArea.trim() && !area;
  const phoneOk = validContactPhone(phone);
  const locality = cleanSubdistrict(subdistrict);
  const sellValidationItems = [
    { label: 'ชื่อผู้ติดต่อ', done: !!name.trim() },
    { label: 'เบอร์โทรศัพท์', done: phoneOk },
    { label: 'ประเภททรัพย์', done: !!propertyType },
    { label: 'อำเภอ', done: !!district },
    { label: 'ราคาที่ต้องการ', done: !!price },
    ...(landError || squareWah ? [{ label: 'เนื้อที่ดิน', done: !!squareWah }] : []),
    ...(usableArea.trim() ? [{ label: 'พื้นที่ใช้สอย', done: !!area }] : []),
  ];
  const sellPassedCount = sellValidationItems.filter(i => i.done).length;
  const sellPercentage = Math.round((sellPassedCount / sellValidationItems.length) * 100);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || uploading) return;
    function reject(field: string, reason: string) {
      setError(reason);
      document.getElementById('sell-' + field)?.focus();
    }
    if (!name.trim()) return reject('name', 'กรุณาระบุชื่อผู้ติดต่อ');
    if (!phoneOk) return reject('phone', 'กรุณาตรวจเบอร์โทรศัพท์ ตัวเลขต้องครบและไม่มีตัวอักษร');
    if (!propertyType) return reject('type', 'กรุณาเลือกประเภททรัพย์');
    if (!district) return reject('district', 'กรุณาเลือกอำเภอที่ตั้งทรัพย์');
    if (!price) return reject('price', 'กรุณาระบุราคาขายเป็นจำนวนเต็มบาท เช่น 6,900,000 หรือ 6.9 ล้าน');
    if (invalidArea) return reject('usable', 'ตรวจพื้นที่ใช้สอยเป็นตารางเมตร หรือเว้นว่างหากไม่ทราบ');
    if (landError) return reject(invalid || 'rai', landError);

    setError('');
    setSubmitting(true);
    try {
      const saved = await submitInquiry({
        name: name.trim(),
        phone: arabicDigits(phone),
        line_id: lineId.trim(),
        message: description.trim() || 'ขอฝากขาย' + getPropertyTypeName(propertyType),
        inquiry_type: 'consignment_sell',
        status: 'new',
        consignment_details: {
          property_type: propertyType,
          province,
          district,
          subdistrict: locality,
          expected_price: price,
          ...(squareWah ? { land_size: squareWah, land_size_unit: 'sq_wah' as const } : {}),
          ...(area ? { usable_area: area } : {}),
          photos_count: uploadedPhotos.length,
          photos: uploadedPhotos,
        },
      });
      // Show the server receipt, not a second interpretation of the raw inputs.
      const info = saved.consignment_details;
      if (!info) throw new Error('ไม่พบข้อมูลทรัพย์ในใบรับคำขอ กรุณาติดต่อทีมงานเพื่อตรวจสอบ');
      setSubmittedData({
        name: saved.name, phone: saved.phone, line_id: saved.line_id,
        property_type: info.property_type, expected_price: info.expected_price,
        district: info.district, subdistrict: info.subdistrict, province: info.province,
        land_size: info.land_size, land_size_unit: info.land_size_unit, usable_area: info.usable_area,
        description: saved.message,
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งข้อมูลไม่สำเร็จ กรุณาลองอีกครั้ง หรือติดต่อโทร 081-604-0097');
    } finally {
      setSubmitting(false);
    }
  };

  const consignmentMessage = submittedData ? generateConsignmentLineMessage(submittedData) : '';
  const lineOaDirectUrl = consignmentMessage ? getLineOaDirectMessageUrl(consignmentMessage) : 'https://lin.ee/NMSe28T3';

  const handleCopyConsignmentText = async () => {
    if (!consignmentMessage) return;
    try {
      await navigator.clipboard.writeText(consignmentMessage);
      setError('');
      setCopiedMessage(true);
      setTimeout(() => setCopiedMessage(false), 3000);
    } catch {
      setCopiedMessage(false);
      setError('คัดลอกอัตโนมัติไม่ได้ กรุณาเลือกข้อความด้านล่างเพื่อคัดลอก');
    }
  };

  return (
    <div className="bg-surface-bg min-h-screen pb-24">
      {/* Hero Section */}
      <div className="bg-navy-950 text-white py-16 lg:py-20 border-b border-navy-800 relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(#C9A227_1px,transparent_1px)] [background-size:24px_24px] opacity-10" />
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
          <div className="inline-flex items-center space-x-2 px-3.5 py-1.5 rounded-full bg-navy-900 border border-gold-500/30 text-gold-400 text-xs font-semibold mb-4">
            <Building2 className="w-3.5 h-3.5 text-gold-400" />
            <span>บริการรับฝากขายอสังหาริมทรัพย์ หาดใหญ่–สงขลา</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight mb-4">
            ส่งมอบคุณค่าแห่งอสังหาริมทรัพย์ของคุณ <br className="hidden sm:inline" />
            <span className="text-gold-400">สู่มือผู้ซื้อที่มีศักยภาพสูงสุด</span>
          </h1>

          <p className="text-base sm:text-lg text-gray-300 max-w-2xl mx-auto leading-relaxed">
            ไว้วางใจให้ <strong className="text-gold-400 font-semibold">Chantakorn Property</strong> ดูแลอสังหาริมทรัพย์อันทรงคุณค่าของคุณ พร้อมกลยุทธ์การตลาดเจาะกลุ่มผู้ซื้อตัวจริง การวิเคราะห์ราคาตลาด และการดูแลเอกสารสิทธิ์จนถึงวันส่งมอบกรรมสิทธิ์
          </p>

          <div className="mt-8 flex justify-center">
            <a
              href="#consignment-form"
              className="px-8 py-3.5 bg-linear-to-r/srgb from-gold-400 to-gold-500 hover:from-gold-300 hover:to-gold-400 text-navy-950 font-bold text-sm sm:text-base rounded-xl shadow-lg transition-all"
            >
              เริ่มต้นฝากทรัพย์กับเรา
            </a>
          </div>
        </div>
      </div>

      {/* Form Container */}
      <div id="consignment-form" className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 -mt-10 relative z-20">
        <div className="bg-white rounded-3xl p-6 sm:p-10 border border-surface-border shadow-xl">
          {submitted ? (
            <div className="text-center py-8 space-y-6 max-w-2xl mx-auto">
              <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto inset-shadow-sm">
                <CheckCircle2 className="w-12 h-12" />
              </div>
              
              <div className="space-y-2">
                <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-950">
                  บันทึกข้อมูลฝากขายเรียบร้อยแล้ว!
                </h2>
                <p className="text-sm text-gray-600 leading-relaxed">
                  ทีมงานได้รับข้อมูลฝากขายของคุณแล้ว
                  <br />
                  <strong className="text-emerald-700 font-semibold">ท่านสามารถกดปุ่มด้านล่างเพื่อส่งข้อมูลทรัพย์นี้เข้าสู่แชท LINE OA เพื่อคุยกับทีมงานได้ทันที:</strong>
                </p>
              </div>

              {/* Direct LINE OA Action Card */}
              <div className="bg-linear-to-br/srgb from-emerald-50 via-teal-50 to-emerald-50 rounded-2xl p-5 border-2 border-emerald-300 shadow-md text-left space-y-4">
                <div className="flex items-center justify-between border-b border-emerald-200 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-[#06C755] animate-ping" />
                    <span className="font-extrabold text-xs sm:text-sm text-emerald-950">LINE Official Account:</span>
                    <span className="font-mono font-bold text-[#06C755]">{OFFICIAL_LINE_BASIC_ID}</span>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                    พร้อมส่งเข้าแชท 1 คลิก
                  </span>
                </div>

                {submittedData && (
                  <div className="bg-white/90 rounded-xl p-3.5 border border-emerald-200 text-xs text-navy-950 space-y-1.5 inset-shadow-sm">
                    <div className="font-bold flex items-center justify-between">
                      <span>👤 ผู้ติดต่อ: {submittedData.name} ({submittedData.phone})</span>
                      <span className="text-[#059669] font-black">
                        ฿{formatQuantity(submittedData.expected_price || 0)}
                      </span>
                    </div>
                    <div className="text-gray-600">
                      {getPropertyTypeName(submittedData.property_type || '')} · {locationLabel(submittedData)}
                    </div>
                    <div className="font-semibold text-navy-950">
                      {areaSummary(submittedData)}
                    </div>
                  </div>
                )}

                {/* Primary Action Button: 1-Click Send into LINE OA Chat */}
                <div className="space-y-2 pt-1">
                  <a
                    href={lineOaDirectUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full py-4 px-6 bg-linear-to-r/srgb from-emerald-600 via-[#06C755] to-emerald-500 hover:from-emerald-500 hover:to-[#05b34c] text-white font-black text-sm sm:text-base rounded-2xl shadow-lg hover:shadow-xl flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95 group"
                  >
                    <MessageCircle className="w-5 h-5 fill-current group-hover:scale-110 transition-transform" />
                    <span>เปิดแชท LINE OA พร้อมข้อความฝากขาย</span>
                    <ExternalLink className="w-4 h-4 ml-1 opacity-90" />
                  </a>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleCopyConsignmentText}
                      className="py-2.5 px-4 bg-white hover:bg-emerald-50 text-emerald-900 border border-emerald-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copiedMessage ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-emerald-600" />}
                      <span>{copiedMessage ? 'คัดลอกข้อความแล้ว!' : 'คัดลอกข้อความฝากขาย'}</span>
                    </button>

                    <a
                      href="https://lin.ee/NMSe28T3"
                      target="_blank"
                      rel="noreferrer"
                      className="py-2.5 px-4 bg-navy-950 hover:bg-navy-900 text-gold-400 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4 fill-current text-[#06C755]" />
                      <span>เปิดโปรไฟล์ LINE OA</span>
                    </a>
                  </div>
                  {error && (
                    <div>
                      <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>
                      <textarea aria-label="ข้อความฝากขาย" readOnly value={consignmentMessage} rows={6} className="w-full rounded-xl bg-white p-3 text-sm" />
                    </div>
                  )}
                </div>
              </div>

              {/* Reset / Submit Another */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSubmitted(false);
                    setName('');
                    setPhone('');
                    setLineId('');
                    setSubmittedData(null);
                    setCopiedMessage(false);
                    setError('');
                    setPropertyType('');
                    setDistrict('');
                    setSubdistrict('');
                    setExpectedPrice('');
                    setLand(emptyLand);
                    setUsableArea('');
                    setDescription('');
                    setUploadedPhotos([]);
                  }}
                  className="text-xs text-gray-500 hover:text-navy-950 font-semibold underline cursor-pointer"
                >
                  ← ฝากขายอสังหาริมทรัพย์รายการอื่นเพิ่มเติม
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} onChange={() => { if (error) setError(''); }} className="space-y-8">
              <fieldset disabled={submitting} className="min-w-0 space-y-8">

              {/* Real-time Progress Bar Banner */}
              <div className="p-4 sm:p-5 bg-linear-to-r/srgb from-navy-950 via-navy-900 to-navy-950 rounded-2xl text-white space-y-3 shadow-md border border-navy-800">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 text-gold-400" />
                    <span className="text-xs font-bold text-slate-200">ความคืบหน้าการกรอกข้อมูลทรัพย์</span>
                  </div>
                  <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-white/15 text-gold-300 font-mono">
                    {sellPercentage}%
                  </span>
                </div>

                <div className="w-full bg-navy-800 h-2.5 rounded-full overflow-hidden p-0.5 border border-white/10">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      sellPercentage === 100
                        ? 'bg-linear-to-r/srgb from-emerald-500 to-teal-400'
                        : sellPercentage >= 60
                        ? 'bg-linear-to-r/srgb from-gold-500 to-emerald-400'
                        : 'bg-linear-to-r/srgb from-amber-500 to-gold-400'
                    }`}
                    style={{ width: `${sellPercentage}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {sellValidationItems.map((item, idx) => (
                    <span
                      key={idx}
                      className={`text-[10px] px-2 py-0.5 rounded-md flex items-center gap-1 font-medium transition-colors ${
                        item.done
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-white/5 text-slate-400 border border-white/10'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${item.done ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                      <span>{item.label}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Section 1: ข้อมูลผู้ติดต่อ */}
              <div>
                <div className="flex items-center space-x-2 text-navy-950 font-bold text-base pb-3 border-b border-gray-100 mb-4">
                  <User className="w-4 h-4 text-gold-600" />
                  <span>1. ข้อมูลผู้ติดต่อ (เจ้าของทรัพย์หรือตัวแทน)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="sell-name" className="text-xs font-semibold text-gray-700">
                        ชื่อ-นามสกุล ผู้ติดต่อ *
                      </label>
                      {!!name.trim() && (
                        <span className="text-[10px] text-emerald-600 font-bold">✓ ถูกต้อง</span>
                      )}
                    </div>
                    <input
                      type="text"
                      id="sell-name" autoComplete="name" maxLength={120} required
                      placeholder="เช่น คุณสมชาย นวลศรี"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className={`w-full border rounded-xl p-3 text-xs text-gray-900 outline-hidden transition-all ${
                        !!name.trim()
                          ? 'bg-emerald-50/20 border-emerald-300 focus:bg-white focus:ring-2 focus:ring-emerald-400'
                          : 'bg-gray-50 border-gray-200 focus:bg-white focus:ring-2 focus:ring-gold-500'
                      }`}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="sell-phone" className="text-xs font-semibold text-gray-700">
                        เบอร์โทรศัพท์ติดต่อ *
                      </label>
                      {phoneOk && (
                        <span className="text-[10px] text-emerald-600 font-bold">✓ ถูกต้อง</span>
                      )}
                    </div>
                    <input
                      type="tel"
                      id="sell-phone" autoComplete="tel" maxLength={30} required
                      placeholder="081-xxx-xxxx"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className={`w-full border rounded-xl p-3 text-xs text-gray-900 outline-hidden transition-all ${
                        phoneOk
                          ? 'bg-emerald-50/20 border-emerald-300 focus:bg-white focus:ring-2 focus:ring-emerald-400'
                          : 'bg-gray-50 border-gray-200 focus:bg-white focus:ring-2 focus:ring-gold-500'
                      }`}
                    />
                    {phone.trim() && !phoneOk && <p className="mt-1 text-xs text-red-700">กรุณาตรวจเบอร์โทรศัพท์อีกครั้ง</p>}
                  </div>

                  <div>
                    <label htmlFor="sell-line" className="block text-xs font-semibold text-gray-700 mb-1">
                      LINE ID (ถ้ามี)
                    </label>
                    <input
                      type="text" id="sell-line" autoComplete="off" maxLength={120}
                      placeholder="ไอดีไลน์สำหรับการติดต่อ"
                      value={lineId}
                      onChange={(e) => setLineId(e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: ข้อมูลอสังหาริมทรัพย์ */}
              <div>
                <div className="flex items-center space-x-2 text-navy-950 font-bold text-base pb-3 border-b border-gray-100 mb-4">
                  <Home className="w-4 h-4 text-gold-600" />
                  <span>2. รายละเอียดอสังหาริมทรัพย์ที่ต้องการฝากขาย</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
                  <div>
                    <label htmlFor="sell-type" className="block text-xs font-semibold text-gray-700 mb-1">
                      ประเภททรัพย์ *
                    </label>
                    <select
                      id="sell-type" required value={propertyType}
                      onChange={(e) => setPropertyType(e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 font-medium cursor-pointer focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                    >
                      <option value="" disabled>เลือกประเภททรัพย์</option>
                      <option value="house">บ้านเดี่ยว / ทาวน์โฮม</option>
                      <option value="land">ที่ดินเปล่า</option>
                      <option value="condo">คอนโดมิเนียม</option>
                      <option value="commercial">อาคารพาณิชย์</option>
                      <option value="other">อื่น ๆ</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="sell-province" className="block text-xs font-semibold text-gray-700 mb-1">
                      จังหวัด
                    </label>
                    <input
                      type="text"
                      id="sell-province" disabled
                      value={province}
                      className="w-full bg-gray-100 border border-gray-200 rounded-xl p-3 text-xs text-gray-600 cursor-not-allowed"
                    />
                  </div>

                  <div>
                    <label htmlFor="sell-district" className="block text-xs font-semibold text-gray-700 mb-1">
                      อำเภอ / ทำเล *
                    </label>
                    <select
                      id="sell-district" required value={district}
                      onChange={e => { setDistrict(e.target.value); setSubdistrict(''); }}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 font-medium cursor-pointer focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                    >
                      <option value="" disabled>เลือกอำเภอ</option>
                      {DISTRICTS_LIST.map((dist) => (
                        <option key={dist} value={dist}>{dist}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="sell-subdistrict" className="block text-xs font-semibold text-gray-700 mb-1">
                      ตำบล (ถ้าทราบ)
                    </label>
                    <input
                      type="text" id="sell-subdistrict" list="sell-localities" autoComplete="off" maxLength={100} disabled={!district}
                      placeholder={district ? 'พิมพ์หรือเลือกตำบล' : 'เลือกอำเภอก่อน'}
                      value={subdistrict}
                      onChange={(e) => setSubdistrict(e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                    />
                    <datalist id="sell-localities">
                      {getSongkhlaSubdistricts(district).map(sub => <option key={sub} value={sub} />)}
                    </datalist>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
                  <div>
                    <label htmlFor="sell-price" className="block text-xs font-semibold text-gray-700 mb-1">
                      ราคาที่ต้องการขาย (บาท) *
                    </label>
                    <input
                      id="sell-price" type="text" inputMode="decimal" required
                      placeholder="เช่น 6,900,000" value={expectedPrice}
                      onChange={e => setExpectedPrice(e.target.value)}
                      aria-describedby="sell-price-help" aria-invalid={!!expectedPrice.trim() && !price}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-base focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden font-semibold text-navy-950"
                    />
                    <p id="sell-price-help" className={`mt-1.5 text-xs ${price ? 'text-emerald-700' : expectedPrice.trim() ? 'text-red-700' : 'text-gray-500'}`}>
                      {price ? formatQuantity(price) + ' บาท' : 'ใส่จำนวนเต็มบาท เช่น 6,900,000 หรือระบุหน่วย เช่น 6.9 ล้าน'}
                    </p>
                  </div>
                  <div>
                    <label htmlFor="sell-usable" className="block text-xs font-semibold text-gray-700 mb-1">
                      พื้นที่ใช้สอย (ตร.ม.)
                    </label>
                    <input
                      id="sell-usable" type="text" inputMode="decimal" placeholder="เช่น 180.5"
                      value={usableArea} onChange={e => setUsableArea(e.target.value)}
                      aria-invalid={invalidArea} aria-describedby="sell-usable-help"
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-base text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                    />
                    <p id="sell-usable-help" className={`mt-1.5 text-xs ${invalidArea ? 'text-red-700' : 'text-gray-500'}`}>
                      {invalidArea ? 'ระบุจำนวนตารางเมตรมากกว่า 0 ทศนิยมได้ 4 ตำแหน่ง' :
                        area ? formatQuantity(area) + ' ตร.ม.' : 'เว้นว่างได้หากไม่มีสิ่งปลูกสร้างหรือไม่ทราบ'}
                    </p>
                  </div>
                </div>

                <fieldset className="mb-5 min-w-0 rounded-2xl border border-gold-200 bg-gold-50/40 p-4">
                  <legend className="px-1 text-sm font-bold text-navy-950">เนื้อที่ดิน</legend>
                  <div className="grid grid-cols-3 gap-2 sm:gap-4">
                    {([
                      ['rai', 'ไร่', '1'], ['ngan', 'งาน', '3'], ['sqWah', 'ตารางวา', '95'],
                    ] as const).map(([key, label, example]) => (
                      <div key={key} className="min-w-0">
                        <label htmlFor={'sell-' + key} className="mb-1 block text-xs font-semibold text-navy-950">{label}</label>
                        <input
                          id={'sell-' + key} type="text" inputMode={key === 'sqWah' ? 'decimal' : 'numeric'}
                          value={land[key]} placeholder={'เช่น ' + example} autoComplete="off"
                          aria-invalid={invalid === key} aria-describedby="sell-land-help"
                          onChange={e => {
                            const value = e.target.value;
                            setLand(current => ({ ...current, [key]: value }));
                          }}
                          className="w-full min-w-0 rounded-xl border border-gray-200 bg-white px-2 py-2.5 text-center text-base font-semibold text-navy-950 outline-hidden focus:ring-2 focus:ring-gold-500 aria-invalid:border-red-500"
                        />
                      </div>
                    ))}
                  </div>
                  <div id="sell-land-help" aria-live="polite" className="mt-3 text-xs leading-relaxed">
                    {landError ? <p className="font-medium text-red-700">{landError}</p> : squareWah ? (
                      <p className="font-semibold text-emerald-800">
                        {landLabel(squareWah)} · รวม {formatQuantity(squareWah)} ตร.ว. ({formatQuantity(squareWah * 4)} ตร.ม.)
                      </p>
                    ) : <p className="text-gray-600">กรอกเฉพาะช่องที่มีตามโฉนด เช่น 52 ตารางวา ใส่ 52 ในช่องตารางวา เว้นว่างทั้งหมดได้หากไม่ทราบ</p>}
                  </div>
                </fieldset>

                <div>
                  <label htmlFor="sell-description" className="block text-xs font-semibold text-gray-700 mb-1">
                    รายละเอียดเพิ่มเติมเกี่ยวกับทรัพย์
                  </label>
                  <textarea
                    id="sell-description" rows={4} maxLength={4000}
                    placeholder="เช่น จำนวนห้องนอน ห้องน้ำ จุดเด่น สถานที่ใกล้เคียง และข้อมูลโฉนด..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden resize-none"
                  />
                </div>
              </div>

              {/* Section 3: รูปถ่ายและเอกสาร */}
              <div>
                <div className="flex items-center space-x-2 text-navy-950 font-bold text-base pb-3 border-b border-gray-100 mb-4">
                  <Upload className="w-4 h-4 text-gold-600" />
                  <span>3. แนบรูปถ่ายทรัพย์ (ถ้ามี)</span>
                </div>

                {/* Dropzone */}
                <div className="border-2 border-dashed border-gray-300 hover:border-gold-500 rounded-2xl p-6 text-center cursor-pointer transition-colors bg-gray-50 hover:bg-gold-50/20 relative">
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={handlePhotoUpload} disabled={uploading}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                  <Upload className="w-10 h-10 text-gold-600 mx-auto mb-2" />
                  <div className="text-sm font-bold text-navy-950">
                    {uploading ? 'กำลังเตรียมรูปภาพ...' : 'คลิกเพื่อเลือกรูปภาพ'}
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    รองรับ JPG, PNG และ WebP สูงสุด 15 รูป รูปละไม่เกิน 50 MB (ส่งรูปเพิ่มเติมทาง LINE ได้)
                  </p>
                </div>

                {/* Uploaded Previews */}
                {uploadedPhotos.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-3">
                    {uploadedPhotos.map((photo, i) => (
                      <div key={i} className="relative w-20 h-20 rounded-xl overflow-hidden border border-gray-200 group">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo} alt={`Uploaded ${i}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(i)}
                          className="absolute top-1 right-1 w-5 h-5 bg-black/70 text-white rounded-full flex items-center justify-center text-[10px] hover:bg-red-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Submit CTA */}
              <div className="pt-4 border-t border-gray-100">
                {error && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
                <button
                  type="submit"
                  disabled={submitting || uploading}
                  className="w-full py-4 bg-navy-950 hover:bg-navy-900 text-gold-400 font-bold text-base rounded-xl shadow-lg hover:shadow-xl transition-all flex items-center justify-center space-x-2 disabled:opacity-50"
                >
                  <Sparkles className="w-5 h-5 text-gold-400" />
                  <span>{submitting ? 'กำลังบันทึกข้อมูล...' : 'ส่งข้อมูลฝากขาย'}</span>
                </button>
                <p className="text-center text-xs text-gray-500 mt-3 flex items-center justify-center space-x-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>ข้อมูลของท่านจะถูกเก็บเป็นความลับตามนโยบายความเป็นส่วนตัวของ Chantakorn Property</span>
                </p>
              </div>
              </fieldset>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
