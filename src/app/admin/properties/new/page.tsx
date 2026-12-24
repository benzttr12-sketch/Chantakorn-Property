'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { 
  ArrowLeft, 
  Upload, 
  Check, 
  MapPin, 
  Home, 
  Bed, 
  Bath, 
  Car, 
  Maximize, 
  Sparkles,
  CheckCircle2,
  X,
  Star,
  Image as ImageIcon,
  Loader2,
  UserCheck,
  Phone,
  MessageCircle,
  ShieldCheck,
  Compass,
  Wand2,
  HelpCircle,
  FileText,
  ExternalLink,
  Eye,
  Facebook,
  ShieldAlert,
  Video,
  Film,
  CheckCheck,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { 
  createProperty, 
  updateProperty, 
  fetchAdminPropertyById,
  fetchInquiryById,
  fetchUsers 
} from '@/lib/store/properties-store';
import { consignmentDraft } from '@/lib/inquiry-listing';
import { formatQuantity, landLabel } from '@/lib/consignment-input';
import { listingImages } from '@/lib/inquiry-media';
import { getAgents } from '@/lib/store/agents-store';
import { fetchStaffApi } from '@/lib/staff-api';
import { loadStaffPropertyPhotos } from '@/lib/property-media';
import { cloudflareCatalogAgents, useCloudflarePropertyBackend } from '@/lib/cloudflare-properties';
import StaffPropertyImage from '@/components/admin/StaffPropertyImage';
import { propertyHref } from '@/components/properties/property-link';
import { PropertyType, PropertyStatus, UserProfile, Agent, AgentRank, FacingDirection } from '@/lib/types';

import { 
  slugify, 
  formatPrice, 
  formatThaiBahtReadable, 
  numberToThaiBahtWords, 
  parseGoogleMapsCoordinates, 
  isValidLatLng,
  DEFAULT_OFFICIAL_FACEBOOK
} from '@/lib/utils';
import { 
  DISTRICTS_LIST, 
  getSongkhlaSubdistricts, 
  getSongkhlaCoordinates 
} from '@/data/locations';
import { getStoredUser } from '@/lib/auth-helpers';
import { 
  compressMultipleImages, 
  compressImageFromUrl,
  parseVideoUrl, 
  formatBytes,
  MAX_UPLOAD_IMAGE_SIZE_BYTES,
  WatermarkOptions
} from '@/lib/image-compressor';
import { calculateNearbyLandmarks } from '@/lib/nearby-landmarks';
import { calculateFengShui, formatFengShuiText, ALL_FACING_DIRECTIONS, FENG_SHUI_DIRECTIONS } from '@/lib/feng-shui';
import { parseRawPropertyText, generateProfessionalDescription } from '@/lib/property-text-parser';
import SmartDescriptionGeneratorModal, { PropertySpecsForAI } from '@/components/admin/SmartDescriptionGeneratorModal';
import VoiceDictationBar from '@/components/ui/VoiceDictationBar';
import PropertyFormProgress, { FormValidationItem } from '@/components/admin/PropertyFormProgress';

type AssignableAgent = UserProfile & { catalog_title?: string; catalog_public?: boolean };

function PropertyEditor() {
  const router = useRouter();
  const params = useSearchParams();
  const editId = params?.get('id');
  const inquiryId = editId ? null : params?.get('inquiryId');
  const photoSelection = params?.get('photos') || '';
  const [loading, setLoading] = useState(Boolean(editId || inquiryId));
  const [needsType, setNeedsType] = useState(false);
  const [error, setError] = useState('');
  const [editorLoaded, setEditorLoaded] = useState(!editId && !inquiryId);
  const [editorRevision, setEditorRevision] = useState<string | undefined>();
  const [editorPropertyId, setEditorPropertyId] = useState<string | null>(null);
  const [slugEdited, setSlugEdited] = useState(Boolean(editId));
  const [published, setPublished] = useState(!inquiryId);

  // Form State
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [propertyType, setPropertyType] = useState<PropertyType>('house');
  const [status, setStatus] = useState<PropertyStatus>('sale');
  const [price, setPrice] = useState('');
  const [province, setProvince] = useState('สงขลา');
  const [district, setDistrict] = useState('หาดใหญ่');
  const [subdistrict, setSubdistrict] = useState('ควนลัง');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('7.0084');
  const [longitude, setLongitude] = useState('100.4705');
  const [bedrooms, setBedrooms] = useState('0');
  const [bathrooms, setBathrooms] = useState('0');
  const [parking, setParking] = useState('0');
  const [landSize, setLandSize] = useState('');
  const [usableArea, setUsableArea] = useState('');
  const [yearBuilt, setYearBuilt] = useState('');
  const [furniture, setFurniture] = useState('');
  const [description, setDescription] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  // ตั้งค่าลายน้ำอัตโนมัติบนรูปที่อัปโหลด
  const [watermarkEnabled, setWatermarkEnabled] = useState(true);
  const [watermarkPosition, setWatermarkPosition] = useState<WatermarkOptions['position']>('bottom-right');
  const [compressionProgress, setCompressionProgress] = useState<{
    current: number;
    total: number;
    currentName?: string;
    originalSize?: string;
    compressedSize?: string;
    percentSaved?: number;
  } | null>(null);

  const [selectedFeatures, setSelectedFeatures] = useState<string[]>([]);
  const [featured, setFeatured] = useState(false);
  const [createdSuccessData, setCreatedSuccessData] = useState<{
    id: string;
    title: string;
    slug: string;
    price: number;
    published: boolean;
  } | null>(null);

  const savedDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!createdSuccessData) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    savedDialogRef.current?.querySelector<HTMLAnchorElement>('a[href]')?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); router.push('/admin/properties'); }
      if (event.key !== 'Tab') return;
      const links = savedDialogRef.current?.querySelectorAll<HTMLAnchorElement>('a[href]');
      if (!links?.length) return;
      const first = links[0];
      const last = links[links.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handleKey);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', handleKey); if (previousFocus?.isConnected) previousFocus.focus(); };
  }, [createdSuccessData, router]);

  // Auto-calculated nearby landmarks based on pinned coordinates
  const hasCoordinates = Boolean(latitude.trim() && longitude.trim()) && isValidLatLng(Number(latitude), Number(longitude));
  const autoLandmarks = hasCoordinates
    ? calculateNearbyLandmarks(Number(latitude), Number(longitude), { limit: 8 })
    : [];

  const handleAppendLandmarksToDescription = () => {
    if (!autoLandmarks.length) return;
    const landmarkText = `\n\n📍 สถานที่สำคัญใกล้เคียง (คำนวณจากพิกัดอัตโนมัติ):\n` +
      autoLandmarks.map(item => `• ${item.title}: ${item.combinedText}`).join('\n');
    setDescription(prev => (prev ? `${prev.trim()}${landmarkText}` : landmarkText.trim()));
  };

  // Facing Direction & Automated Feng Shui Engine
  const [facingDirection, setFacingDirection] = useState<FacingDirection | 'auto'>('auto');

  const autoFengShui = calculateFengShui(
    facingDirection === 'auto' ? undefined : facingDirection,
    {
      lat: Number(latitude),
      lng: Number(longitude),
      propertyId: editId || '',
      propertyType
    }
  );

  const handleAppendFengShuiToDescription = () => {
    if (!autoFengShui) return;
    const fengShuiText = `\n\n` + formatFengShuiText(autoFengShui);
    setDescription(prev => (prev ? `${prev.trim()}${fengShuiText}` : fengShuiText.trim()));
  };

  // Staff (Agent & Admin) List & Specific Contact Channels
  const [eligibleStaff, setEligibleStaff] = useState<AssignableAgent[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffError, setStaffError] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [editableAgentPhone, setAgentPhone] = useState<string>('081-604-0097');
  const [editableAgentLine, setAgentLine] = useState<string>('@930xzcyi');
  const [editableAgentFacebook, setAgentFacebook] = useState<string>('');
  const [editableAgentPhoto, setAgentPhoto] = useState('');
  // D1 saves a registered agent relationship, never a contact override. Derive
  // these values on every render so late listing/agent responses cannot restore
  // stale embedded contact data or overwrite the selected agent's contacts.
  const selectedCatalogAgent = useCloudflarePropertyBackend
    ? eligibleStaff.find(agent => agent.id === selectedAgentId) : undefined;
  const agentPhone = useCloudflarePropertyBackend ? selectedCatalogAgent?.phone || '' : editableAgentPhone;
  const agentLine = useCloudflarePropertyBackend ? selectedCatalogAgent?.line_id || '' : editableAgentLine;
  const agentFacebook = useCloudflarePropertyBackend ? selectedCatalogAgent?.facebook || '' : editableAgentFacebook;
  const agentPhoto = useCloudflarePropertyBackend ? selectedCatalogAgent?.avatar_url || '' : editableAgentPhoto;
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [uploadingImages, setUploadingImages] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // AI Smart Description Generator State
  const [showAiDescModal, setShowAiDescModal] = useState(false);
  const [quickAiGenerating, setQuickAiGenerating] = useState(false);
  const [aiGenSuccessToast, setAiGenSuccessToast] = useState<string | null>(null);

  const getPropertySpecsForAI = (): PropertySpecsForAI => {
    const chosenAgent = eligibleStaff.find(s => s.id === selectedAgentId);
    return {
      title,
      propertyType,
      status,
      price,
      district,
      subdistrict,
      address,
      bedrooms,
      bathrooms,
      parking,
      landSize,
      usableArea,
      furniture,
      facingDirection: facingDirection !== 'auto' ? facingDirection : undefined,
      features: selectedFeatures,
      landmarks: autoLandmarks?.map(l => `${l.title} (${l.combinedText})`) || [],
      agentName: chosenAgent?.full_name || 'คุณฉันทากร (เบนซ์)',
      agentPhone: agentPhone || chosenAgent?.phone || '081-604-0097',
      agentLine: agentLine || chosenAgent?.line_id || '@930xzcyi',
      agentFacebook: agentFacebook || chosenAgent?.facebook || DEFAULT_OFFICIAL_FACEBOOK,
    };
  };

  const handleQuickAiGenerate = async () => {
    setQuickAiGenerating(true);
    setAiGenSuccessToast(null);
    try {
      const specs = getPropertySpecsForAI();
      const res = await fetchStaffApi('/api/ai/generate-property-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...specs,
          tone: 'high_converting',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'ไม่สามารถสร้างคำบรรยายได้');
      }
      if (data.description) {
        setDescription(data.description);
        setAiGenSuccessToast('✨ AI ร่างคำบรรยายทรัพย์ระดับพรีเมียมเรียบร้อยแล้ว!');
        setTimeout(() => setAiGenSuccessToast(null), 5000);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการสร้างคำบรรยาย');
    } finally {
      setQuickAiGenerating(false);
    }
  };

  // Google Maps URL & Coordinates Auto-converter State
  const [mapsInput, setMapsInput] = useState('');
  const [mapsParsing, setMapsParsing] = useState(false);
  const [mapsMessage, setMapsMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showMapPreview, setShowMapPreview] = useState(true);
  const [mapToolsOpen, setMapToolsOpen] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);

  // Smart Auto-Fill from LINE/Facebook/Raw text state
  const [smartText, setSmartText] = useState('');
  const [smartMessage, setSmartMessage] = useState<{ type: 'success' | 'info'; text: string } | null>(null);
  const [showSmartBox, setShowSmartBox] = useState(false);

  // สกัดข้อมูลจากข้อความดิบอัตโนมัติ 1-Click
  const handleApplySmartText = (customInput?: string) => {
    const raw = (customInput !== undefined ? customInput : smartText).trim();
    if (!raw) {
      setSmartMessage({ type: 'info', text: 'กรุณาวางข้อความจาก LINE หรือโพสต์ Facebook ก่อนกดถอดรหัส' });
      return;
    }

    const parsed = parseRawPropertyText(raw);
    let filledCount = 0;

    if (parsed.title) { setTitle(parsed.title); handleTitleChange(parsed.title); filledCount++; }
    if (parsed.propertyType) { setPropertyType(parsed.propertyType); filledCount++; }
    if (parsed.status) { setStatus(parsed.status); filledCount++; }
    if (parsed.price) { setPrice(String(parsed.price)); filledCount++; }
    if (parsed.district) {
      handleDistrictChange(parsed.district);
      filledCount++;
      if (parsed.subdistrict) {
        setSubdistrict(parsed.subdistrict);
        const coords = getSongkhlaCoordinates(parsed.district, parsed.subdistrict);
        setLatitude(coords.lat.toFixed(6));
        setLongitude(coords.lng.toFixed(6));
      }
    }
    if (parsed.bedrooms !== undefined) { setBedrooms(String(parsed.bedrooms)); filledCount++; }
    if (parsed.bathrooms !== undefined) { setBathrooms(String(parsed.bathrooms)); filledCount++; }
    if (parsed.parking !== undefined) { setParking(String(parsed.parking)); filledCount++; }
    if (parsed.landSize !== undefined) { setLandSize(String(parsed.landSize)); filledCount++; }
    if (parsed.usableArea !== undefined) { setUsableArea(String(parsed.usableArea)); filledCount++; }
    if (parsed.facingDirection) { setFacingDirection(parsed.facingDirection); filledCount++; }
    if (parsed.features && parsed.features.length > 0) {
      setSelectedFeatures(prev => Array.from(new Set([...prev, ...parsed.features!])));
      filledCount++;
    }

    // Polished Description Generation
    const polished = generateProfessionalDescription({
      title: parsed.title || title,
      propertyType: parsed.propertyType || propertyType,
      status: parsed.status || status,
      price: parsed.price || price,
      district: parsed.district || district,
      subdistrict: parsed.subdistrict || subdistrict,
      bedrooms: parsed.bedrooms !== undefined ? parsed.bedrooms : bedrooms,
      bathrooms: parsed.bathrooms !== undefined ? parsed.bathrooms : bathrooms,
      parking: parsed.parking !== undefined ? parsed.parking : parking,
      landSize: parsed.landSize !== undefined ? parsed.landSize : landSize,
      usableArea: parsed.usableArea !== undefined ? parsed.usableArea : usableArea,
      furniture,
      facingDirection: parsed.facingDirection || (facingDirection !== 'auto' ? facingDirection : undefined),
      features: parsed.features && parsed.features.length > 0 ? parsed.features : selectedFeatures,
      rawNotes: raw
    });
    setDescription(polished);

    setSmartMessage({
      type: 'success',
      text: `✨ ถอดรหัสสำเร็จ! ระบบสกัดข้อมูลสำคัญ ${filledCount} รายการ กรุณาตรวจข้อมูลและอัปโหลดรูปทรัพย์จริงก่อนบันทึก`
    });
  };

  // แปลงพิกัดจากข้อความ/ลิงก์ Google Maps โดยอัตโนมัติ
  const handleConvertMapsInput = async (inputOverride?: string) => {
    const rawVal = (inputOverride !== undefined ? inputOverride : mapsInput).trim();
    if (!rawVal) {
      setMapsMessage({ type: 'error', text: 'กรุณาวางลิงก์ Google Maps หรือตัวเลขพิกัด' });
      return;
    }

    setMapsParsing(true);
    setMapsMessage(null);

    try {
      // 1. ตรวจสอบพิกัดแบบทันทีด้วย parseGoogleMapsCoordinates บน client-side
      const directParsed = parseGoogleMapsCoordinates(rawVal);
      if (directParsed) {
        setLatitude(directParsed.lat.toFixed(6));
        setLongitude(directParsed.lng.toFixed(6));
        const sourceLabel = 
          directParsed.sourceType === 'embed' ? 'จากโค้ด iframe' :
          directParsed.sourceType === 'url' ? 'จากลิงก์ Google Maps' :
          directParsed.sourceType === 'dms' ? 'จากพิกัดองศา-ลิปดา (DMS)' : 'จากตัวเลขพิกัด';
        setMapsMessage({
          type: 'success',
          text: `แปลงพิกัดสำเร็จ (${sourceLabel}): ละติจูด ${directParsed.lat.toFixed(6)}, ลองจิจูด ${directParsed.lng.toFixed(6)}`
        });
        setMapsParsing(false);
        return;
      }

      // 2. ถ้าเป็นลิงก์ย่อ เช่น maps.app.goo.gl หรือลิงก์เว็บ ส่งให้เซิร์ฟเวอร์ resolve
      if (/https?:\/\//i.test(rawVal) || /goo\.gl|google\.com/i.test(rawVal)) {
        const res = await fetch('/api/resolve-maps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: rawVal }),
        });

        const data = await res.json();
        if (res.ok && data.success && data.lat && data.lng) {
          setLatitude(Number(data.lat).toFixed(6));
          setLongitude(Number(data.lng).toFixed(6));
          setMapsMessage({
            type: 'success',
            text: `แปลงพิกัดสำเร็จจาก Google Maps: ละติจูด ${Number(data.lat).toFixed(6)}, ลองจิจูด ${Number(data.lng).toFixed(6)}`
          });
        } else {
          setMapsMessage({
            type: 'error',
            text: data.error || 'ไม่พบพิกัดในลิงก์นี้ กรุณาคัดลอกพิกัดตัวเลข (เช่น 7.0084, 100.4747) หรือแชร์พิกัดจาก Google Maps'
          });
        }
      } else {
        setMapsMessage({
          type: 'error',
          text: 'ไม่สามารถแยกพิกัดได้ กรุณาวางลิงก์ Google Maps (เช่น https://maps.app.goo.gl/...), โค้ด iframe หรือพิกัด เช่น 7.0084, 100.4747'
        });
      }
    } catch (err: unknown) {
      setMapsMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการแปลงพิกัด'
      });
    } finally {
      setMapsParsing(false);
    }
  };

  // ดึงพิกัดจากอุปกรณ์ปัจจุบัน (GPS)
  const handleGetDeviceGps = () => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setMapsMessage({ type: 'error', text: 'เบราว์เซอร์ของคุณไม่รองรับการดึงพิกัด GPS' });
      return;
    }
    setGpsLoading(true);
    setMapsMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setLatitude(lat.toFixed(6));
        setLongitude(lng.toFixed(6));
        setMapsMessage({
          type: 'success',
          text: `ดึงพิกัด GPS จากอุปกรณ์สำเร็จ: ละติจูด ${lat.toFixed(6)}, ลองจิจูด ${lng.toFixed(6)}`
        });
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        setMapsMessage({
          type: 'error',
          text: `ไม่สามารถดึงพิกัด GPS ได้: ${err.message || 'โปรดตรวจสอบการอนุญาตตำแหน่ง'}`
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // List of available subdistricts for current district
  const availableSubdistricts = getSongkhlaSubdistricts(district);

  // 1. Load Staff Members (Only ADMIN and AGENT)
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function loadStaff() {
      setStaffLoading(true);
      setStaffError('');
      try {
        const current = getStoredUser();
        if (current) {
          setCurrentUserRole(current.role || 'USER');
        }

        if (useCloudflarePropertyBackend) {
          const agents = await cloudflareCatalogAgents(controller.signal);
          if (!active) return;
          // Catalog agent IDs are the foreign keys accepted by D1. Do not infer
          // them from a Firebase UID, email, name, or a browser-only profile.
          const registered: AssignableAgent[] = agents.map(agent => ({
            id: agent.id, full_name: agent.name, role: 'AGENT',
            catalog_title: agent.title, catalog_public: agent.is_public, phone: agent.phone, line_id: agent.line_id,
            facebook: agent.facebook, email: agent.email,
            avatar_url: agent.photo_url, bio: agent.bio,
          }));
          setEligibleStaff(registered);
          if (!registered.length) setStaffError('ยังไม่มีนายหน้าที่ลงทะเบียนสำหรับประกาศ กรุณาติดต่อผู้ดูแลระบบ');
          if (!editId && registered.length) {
            const chosen = registered.find(agent => agent.id === current?.id) || registered[0];
            setSelectedAgentId(chosen.id);
            setAgentPhone(chosen.phone || '');
            setAgentLine(chosen.line_id || '');
            setAgentFacebook(chosen.facebook || '');
            setAgentPhoto(chosen.avatar_url || '');
          }
          return;
        }

        const users = await fetchUsers();
        if (!active) return;
        const customAgents = getAgents();

        // Convert custom agents to staff list if not already present
        const staffOnly = users.filter(u => u.role === 'ADMIN' || u.role === 'AGENT');
        
        customAgents.forEach(agent => {
          const alreadyExists = staffOnly.some(s => 
            s.id === agent.id || 
            s.id === agent.user_id || 
            (agent.email && s.email && s.email.toLowerCase() === agent.email.toLowerCase()) ||
            s.full_name.trim() === agent.name.trim()
          );

          if (!alreadyExists) {
            staffOnly.push({
              id: agent.id,
              full_name: agent.name,
              role: agent.rank === 'แอดมิน' ? 'ADMIN' : 'AGENT',
              email: agent.email,
              phone: agent.phone,
              line_id: agent.line_id,
              facebook: agent.facebook,
              avatar_url: agent.photo_url,
              bio: agent.bio
            });
          }
        });

        // Also ensure current user is represented if they are staff
        if (current && (current.role === 'ADMIN' || current.role === 'AGENT')) {
          if (!staffOnly.some(s => s.id === current.id || s.email === current.email)) {
            staffOnly.unshift(current);
          }
        }

        // Fallback default staff if empty
        if (staffOnly.length === 0) {
          staffOnly.push({
            id: 'admin-benz',
            full_name: 'คุณฉันทากร นวลจันทร์ (เบนซ์)',
            role: 'ADMIN',
            email: 'benzttr12@gmail.com',
            phone: '081-604-0097',
            line_id: '@930xzcyi',
            facebook: DEFAULT_OFFICIAL_FACEBOOK,
            avatar_url: '',
          });
        }

        setEligibleStaff(staffOnly);

        // Pre-select current user as default if not in edit mode
        if (!editId && staffOnly.length > 0) {
          let chosen = staffOnly[0];
          if (current) {
            const matchCurrent = staffOnly.find(s => s.id === current.id || s.email === current.email);
            if (matchCurrent) {
              chosen = matchCurrent;
            }
          }
          setSelectedAgentId(chosen.id);
          setAgentPhone(chosen.phone || '081-604-0097');
          setAgentLine(chosen.line_id || '@930xzcyi');
          setAgentFacebook(chosen.facebook || (chosen.role === 'ADMIN' ? DEFAULT_OFFICIAL_FACEBOOK : ''));
        }
      } catch (err) {
        if (active) setStaffError(err instanceof Error ? err.message : 'โหลดรายชื่อนายหน้าไม่สำเร็จ กรุณาลองใหม่');
      } finally {
        if (active) setStaffLoading(false);
      }
    }
    void loadStaff();
    return () => { active = false; controller.abort(); };
  }, [editId]);

  // Handle manual selection of agent from dropdown
  const handleSelectAgent = (agentId: string) => {
    setSelectedAgentId(agentId);
    const target = eligibleStaff.find(s => s.id === agentId);
    if (target) {
      setAgentPhone(target.phone || (useCloudflarePropertyBackend ? '' : '081-604-0097'));
      setAgentLine(target.line_id || (useCloudflarePropertyBackend ? '' : '@930xzcyi'));
      setAgentFacebook(target.facebook || (!useCloudflarePropertyBackend && target.role === 'ADMIN' ? DEFAULT_OFFICIAL_FACEBOOK : ''));
      setAgentPhoto(target.avatar_url || '');
    }
  };

  // Only a staff-side read populates the form. Never persist the inquiry or
  // put customer text, contact details or media bytes in navigation state.
  useEffect(() => {
    if (!inquiryId) return;
    let active = true;
    fetchInquiryById(inquiryId).then(async inquiry => {
      if (!active) return;
      const draft = inquiry && consignmentDraft(inquiry);
      if (!inquiry || !draft) throw new Error('ไม่พบคำขอฝากขายนี้');
      const photos = await listingImages(inquiryId, inquiry.consignment_details?.photos || [], photoSelection);
      if (!active) return;
      setTitle(draft.title);
      setSlug(`${slugify(draft.title)}-${Date.now()}`);
      setDescription(draft.description);
      if (draft.propertyType) setPropertyType(draft.propertyType);
      setNeedsType(!draft.propertyType);
      setPrice(String(draft.price ?? ''));
      setUsableArea(String(draft.area ?? ''));
      setLandSize(String(draft.land?.squareWah ?? ''));
      setDistrict(draft.district);
      setSubdistrict(draft.subdistrict);
      setLatitude('');
      setLongitude('');
      setImages(photos);
      setCoverImage(photos[0] || '');
      setEditorLoaded(true);
    }).catch(err => {
      if (active) setError(err instanceof Error ? err.message : 'เปิดคำขอฝากขายไม่สำเร็จ');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [inquiryId, photoSelection]);

  // 2. Load Property Data if in Edit Mode
  useEffect(() => {
    if (!editId) return;
    let active = true;
    setLoading(true);
    fetchAdminPropertyById(editId).then(async property => {
      if (!active) return;
      if (!property) throw new Error('ไม่พบรายการที่ต้องการแก้ไข');
      const photos = useCloudflarePropertyBackend ? property : await loadStaffPropertyPhotos(property);
      if (!active) return;
      setTitle(property.title);
      setEditorPropertyId(property.id);
      setEditorRevision(property.updated_at);
      setSlug(property.slug);
      setPropertyType(property.property_type);
      setStatus(property.status);
      setPrice(String(property.price ?? ''));
      setProvince(property.province || 'สงขลา');
      setDistrict(property.district || 'หาดใหญ่');
      setSubdistrict(property.subdistrict || 'ควนลัง');
      setAddress(property.address || '');
      setLatitude(String(property.latitude ?? '7.0084'));
      setLongitude(String(property.longitude ?? '100.4705'));
      setBedrooms(String(property.bedrooms ?? '0'));
      setBathrooms(String(property.bathrooms ?? '0'));
      setParking(String(property.parking ?? '0'));
      setLandSize(String(property.land_size ?? '0'));
      setUsableArea(String(property.usable_area ?? '0'));
      setYearBuilt(property.year_built == null ? '' : String(property.year_built));
      setFurniture(property.furniture || '');
      setDescription(property.description || '');
      setInternalNotes(property.internal_notes || '');
      setCoverImage(photos.cover_image || photos.images[0] || '');
      setImages(photos.images);
      setVideoUrl(property.video_url || '');
      setSelectedFeatures(property.features || []);
      setFeatured(property.featured || false);
      if (property.facing_direction) {
        setFacingDirection(property.facing_direction as FacingDirection);
      } else {
        setFacingDirection('auto');
      }
      setSelectedAgentId(property.agent_id || property.agent?.id || '');
      setAgentPhone(property.agent?.phone || '081-604-0097');
      setAgentLine(property.agent?.line_id || '@930xzcyi');
      setAgentFacebook(property.agent?.facebook || '');
      setAgentPhoto(property.agent?.photo_url || '');
      setPublished(property.published);
      setEditorLoaded(true);
    }).catch(err => { 
      if (active) setError(err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ'); 
    }).finally(() => { 
      if (active) setLoading(false); 
    });
    return () => { active = false; };
  }, [editId]);

  // Handle District Change & Auto-fill Center Coordinates & Default Subdistrict
  const handleDistrictChange = (newDistrict: string) => {
    setDistrict(newDistrict);
    if (inquiryId) {
      setSubdistrict('');
      setLatitude('');
      setLongitude('');
      return;
    }
    const subList = getSongkhlaSubdistricts(newDistrict);
    if (subList.length > 0) {
      setSubdistrict(subList[0]);
    } else {
      setSubdistrict('');
    }
    const coords = getSongkhlaCoordinates(newDistrict);
    setLatitude(coords.lat.toFixed(4));
    setLongitude(coords.lng.toFixed(4));
  };

  // Handle Subdistrict Change & update coords if available
  const handleSubdistrictChange = (newSub: string) => {
    setSubdistrict(newSub);
    if (inquiryId) return;
    const coords = getSongkhlaCoordinates(district, newSub);
    setLatitude(coords.lat.toFixed(4));
    setLongitude(coords.lng.toFixed(4));
  };

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!slugEdited) {
      const generated = slugify(val);
      setSlug(generated ? `${generated}-${Math.floor(1000 + Math.random() * 9000)}` : `property-${Date.now()}`);
    }
  };

  const generateRandomSlug = () => {
    const prefix = propertyType === 'house' ? 'house' : propertyType === 'condo' ? 'condo' : propertyType === 'land' ? 'land' : 'property';
    const distCode = district === 'หาดใหญ่' ? 'hatyai' : district === 'เมืองสงขลา' ? 'mueang' : 'songkhla';
    const code = Math.random().toString(36).substring(2, 7);
    setSlug(`${prefix}-${distCode}-${code}`);
    setSlugEdited(true);
  };

  const featureOptions = [
    'เครื่องปรับอากาศ',
    'ที่จอดรถส่วนตัว',
    'สวนหย่อมส่วนตัว',
    'สระว่ายน้ำ',
    'ห้องครัวบิวท์อิน',
    'กล้องวงจรปิด CCTV',
    'ระบบรักษาความปลอดภัย 24 ชม.',
    'ติดถนนใหญ่',
    'ใกล้มหาวิทยาลัยสงขลานครินทร์ (ม.อ.)',
    'ใกล้เซ็นทรัลหาดใหญ่',
    'ใกล้สนามบินหาดใหญ่',
    'ใกล้โรงพยาบาลสงขลานครินทร์'
  ];

  const toggleFeature = (f: string) => {
    if (selectedFeatures.includes(f)) {
      setSelectedFeatures(selectedFeatures.filter(item => item !== f));
    } else {
      setSelectedFeatures([...selectedFeatures, f]);
    }
  };

  // Image Processing with Auto-Compression (up to 100MB per file)
  const processFiles = async (files: File[]) => {
    const validFiles = files.filter(f => f.type.startsWith('image/'));
    if (!validFiles.length) {
      setError('กรุณาเลือกไฟล์รูปภาพที่ถูกต้อง (JPG, PNG, WebP, HEIC/HEIF)');
      return;
    }
    const oversized = validFiles.filter(f => f.size > MAX_UPLOAD_IMAGE_SIZE_BYTES);
    if (oversized.length > 0) {
      setError(`ไฟล์ ${oversized.map(f => f.name).join(', ')} มีขนาดเกิน 100MB กรุณาเลือกไฟล์ที่มีขนาดไม่เกิน 100MB`);
      return;
    }
    if (images.length + validFiles.length > 60) {
      setError('สามารถเพิ่มรูปภาพได้สูงสุด 60 รูปต่อประกาศ');
      return;
    }

    setUploadingImages(true);
    setError('');
    setCompressionProgress({
      current: 0,
      total: validFiles.length,
    });

    try {
      const results = await compressMultipleImages(validFiles, (curr, total, item) => {
        setCompressionProgress({
          current: curr,
          total,
          currentName: item.name,
          originalSize: item.originalSizeFormatted,
          compressedSize: item.compressedSizeFormatted,
          percentSaved: item.percentSaved,
        });
      }, {
        enableWatermark: watermarkEnabled,
        position: watermarkPosition,
      });

      const newPhotos = results.map(r => r.dataUrl);
      setImages(prev => {
        const updated = [...prev, ...newPhotos];
        if (!coverImage && updated.length > 0) {
          setCoverImage(updated[0]);
        }
        return updated;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการประมวลผลและบีบอัดรูปภาพ');
    } finally {
      setUploadingImages(false);
      setTimeout(() => setCompressionProgress(null), 4000);
    }
  };

  // Video File Upload Handler (MP4, WebM, MOV — โหมด local เก็บ data URL ใน localStorage ได้จำกัด)
  const handleVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setError('กรุณาเลือกไฟล์วิดีโอที่ถูกต้อง (MP4, WebM, MOV)');
      return;
    }
    // โหมด local เก็บไฟล์ใน localStorage (จำกัด ~5MB) — วิดีโอ base64 ขยาย ~1.4 เท่า
    const LOCAL_VIDEO_LIMIT_BYTES = 5 * 1024 * 1024;
    if (file.size > LOCAL_VIDEO_LIMIT_BYTES) {
      setError(`ไฟล์วิดีโอ "${file.name}" มีขนาด ${formatBytes(file.size)} — โหมดท้องถิ่นรองรับไฟล์แนบสูงสุด 5MB สำหรับคลิปสั้น แนะนำอัปโหลดขึ้น YouTube แล้ววางลิงก์แทน (รองรับทุกขนาด ไม่ใช้พื้นที่เว็บ)`);
      return;
    }

    setUploadingVideo(true);
    setError('');
    try {
      const reader = new FileReader();
      reader.onload = () => {
        const videoDataUrl = String(reader.result);
        setVideoUrl(videoDataUrl);
        setUploadingVideo(false);
      };
      reader.onerror = () => {
        setError('ไม่สามารถอ่านไฟล์วิดีโอได้');
        setUploadingVideo(false);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      setError('เกิดข้อผิดพลาดในการโหลดวิดีโอ');
      setUploadingVideo(false);
    }
    e.target.value = '';
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) processFiles(files);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) processFiles(files);
  };

  const handleAddImageUrl = async () => {
    const url = imageUrlInput.trim();
    if (!/^https:\/\//i.test(url)) {
      setError('กรุณาระบุ URL รูปภาพที่ขึ้นต้นด้วย https://');
      return;
    }
    if (images.length >= 60) { setError('แนบรูปได้ไม่เกิน 60 รูป'); return; }
    setError('');
    setUploadingImages(true);
    try {
      // พยายามดาวน์โหลด → บีบอัด + ใส่ลายน้ำเหมือนรูปที่อัปโหลด
      const result = await compressImageFromUrl(url, {
        enableWatermark: watermarkEnabled,
        position: watermarkPosition,
      });
      setImages(prev => {
        const updated = [...prev, result.dataUrl];
        if (!coverImage && updated.length > 0) setCoverImage(updated[0]);
        return updated;
      });
      setImageUrlInput('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'โหลดรูปไม่สำเร็จ กรุณาดาวน์โหลดแล้วอัปโหลดจากเครื่อง');
    } finally {
      setUploadingImages(false);
    }
  };

  const handleRemoveImage = (idx: number) => {
    const remaining = images.filter((_, i) => i !== idx);
    setImages(remaining);
    if (coverImage === images[idx]) setCoverImage(remaining[0] || '');
  };

  // Find the selected Agent User Profile
  const currentAssignedStaff = eligibleStaff.find(s => s.id === selectedAgentId) ||
    (useCloudflarePropertyBackend ? undefined : eligibleStaff[0]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || loading || createdSuccessData) return;

    // Check required validation items
    if (!title.trim() || title.trim().length < 5) {
      setError('กรุณาระบุชื่อประกาศอย่างน้อย 5 ตัวอักษร');
      handleScrollToSection('section-1-basic');
      return;
    }
    if (!Number.isFinite(Number(price)) || Number(price) <= 0) { 
      setError('กรุณาระบุราคาที่ถูกต้องมากกว่า 0 บาท'); 
      handleScrollToSection('section-1-basic');
      return; 
    }
    if (!slug.trim() || /[/?#\\]/.test(slug)) { 
      setError('ชื่อสำรองของลิงก์ต้องไม่ว่างและไม่มีอักขระพิเศษ / ? # \\');
      handleScrollToSection('section-1-basic');
      return; 
    }
    if (needsType) {
      setError('กรุณาเลือกประเภททรัพย์');
      handleScrollToSection('section-1-basic');
      return;
    }
    if (!district || !subdistrict) {
      setError('กรุณาเลือกอำเภอและตำบลในจังหวัดสงขลา');
      handleScrollToSection('section-2-location');
      return;
    }
    if (!images.length || !coverImage) { 
      setError('กรุณาเพิ่มรูปภาพอย่างน้อย 1 รูปสำหรับหน้าปก'); 
      handleScrollToSection('section-4-images');
      return; 
    }
    if (!selectedAgentId || (useCloudflarePropertyBackend && (staffLoading || staffError || !currentAssignedStaff))) {
      setError(staffError || 'กรุณาเลือกนายหน้าผู้ดูแลทรัพย์ที่ลงทะเบียนแล้ว');
      handleScrollToSection('section-6-agent');
      return;
    }
    if (!hasCoordinates) {
      setError('พิกัดละติจูดหรือลองจิจูดไม่ถูกต้อง'); 
      handleScrollToSection('section-2-map-tools');
      return; 
    }

    // Permission enforcement: only ADMIN and AGENT
    const current = getStoredUser();
    if (current && current.role === 'USER') {
      setError('ขออภัย เฉพาะสมาชิกที่มียศ "แอดมิน" หรือ "นายหน้า" เท่านั้นที่สามารถบันทึกข้อมูลทรัพย์สินได้');
      return;
    }

    setError('');

    setSubmitting(true);
    try {
      // Build resolved Agent details based on strictly Admin / Agent profile
      const agentProfile = currentAssignedStaff;
      const resolvedRank: AgentRank = (agentProfile?.role === 'ADMIN' ? 'แอดมิน' : 'นายหน้า');
      const resolvedAgent: Agent = {
        id: agentProfile?.id || 'admin-benz',
        name: agentProfile?.full_name || 'คุณฉันทากร นวลจันทร์ (เบนซ์)',
        rank: resolvedRank,
        title: agentProfile?.catalog_title || resolvedRank,
        phone: useCloudflarePropertyBackend ? agentPhone : agentPhone.trim() || agentProfile?.phone || '081-604-0097',
        line_id: useCloudflarePropertyBackend ? agentLine : agentLine.trim() || agentProfile?.line_id || '@930xzcyi',
        facebook: useCloudflarePropertyBackend ? agentFacebook : agentFacebook.trim() || agentProfile?.facebook || (resolvedRank === 'แอดมิน' ? DEFAULT_OFFICIAL_FACEBOOK : ''),
        email: agentProfile?.email || (useCloudflarePropertyBackend ? '' : 'chantakorn@chantakornproperty.com'),
        photo_url: agentProfile?.avatar_url || agentPhoto,
        bio: agentProfile?.bio || (resolvedRank === 'แอดมิน'
          ? 'ผู้ดูแลระบบและที่ปรึกษาอสังหาริมทรัพย์ Chantakorn Property ดูแลลูกค้าทุกท่านอย่างซื่อตรงและโปร่งใส'
          : 'ตัวแทนนายหน้าอสังหาริมทรัพย์มืออาชีพ พร้อมดูแลพานัดชมทรัพย์และอำนวยความสะดวกทุกขั้นตอน'),
      };

      const propertyData = {
        title: title.trim(),
        slug: slug.trim(),
        description: description || 'อสังหาริมทรัพย์คุณภาพ คัดสรรโดย Chantakorn Property พร้อมพาชมและดูแลสินเชื่อฟรี',
        property_type: propertyType,
        status,
        price: Number(price),
        province,
        district,
        subdistrict,
        address: address || `${subdistrict ? `ต.${subdistrict} ` : ''}อ.${district} จ.${province}`,
        latitude: Number(latitude),
        longitude: Number(longitude),
        facing_direction: (facingDirection === 'auto' ? autoFengShui.direction : facingDirection),
        feng_shui: autoFengShui,
        bedrooms: Number(bedrooms) || 0,
        bathrooms: Number(bathrooms) || 0,
        parking: Number(parking) || 0,
        land_size: Number(landSize) || 0,
        usable_area: Number(usableArea) || 0,
        year_built: yearBuilt.trim() && Number.isFinite(Number(yearBuilt)) ? Number(yearBuilt) : undefined,
        furniture,
        features: selectedFeatures,
        cover_image: coverImage || images[0],
        images,
        video_url: videoUrl.trim() || undefined,
        featured,
        published,
        internal_notes: internalNotes.trim() || undefined,
        agent_id: resolvedAgent.id,
        agent: resolvedAgent,
      };

      if (editId) {
        await updateProperty(editId, propertyData, editorRevision);
        router.push('/admin/properties');
      } else {
        const created = await createProperty(propertyData);
        setCreatedSuccessData({
          id: created.id,
          title: created.title,
          slug: created.slug,
          price: created.price,
          published: created.published,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกข้อมูลไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 text-center space-y-3">
        <Loader2 className="w-8 h-8 text-gold-500 animate-spin mx-auto" />
        <p className="text-sm font-semibold text-gray-700">กำลังโหลดข้อมูลทรัพย์...</p>
      </div>
    );
  }

  if (!editorLoaded) {
    return (
      <div className="p-8 bg-red-50 text-red-700 rounded-2xl border border-red-200 text-center space-y-3">
        <p className="font-bold">{error || 'ไม่สามารถเปิดรายการนี้ได้'}</p>
        <Link href={inquiryId ? '/admin/inquiries' : '/admin/properties'} className="text-xs font-bold underline">
          {inquiryId ? 'กลับไปเลือกคำขอฝากขาย' : 'กลับหน้ารายการทรัพย์'}
        </Link>
      </div>
    );
  }

  // Comprehensive Real-time Validation Engine & Progress Tracking
  const validationItems: FormValidationItem[] = [
    {
      id: 'val-title',
      fieldKey: 'title',
      targetElementId: 'section-1-basic',
      label: 'หัวข้อประกาศ (Title)',
      isRequired: true,
      isValid: title.trim().length >= 10,
      isWarning: title.trim().length > 0 && title.trim().length < 10,
      message: !title.trim() 
        ? 'ยังไม่ได้ระบุชื่อประกาศ' 
        : title.trim().length < 10 
        ? `ชื่อประกาศสั้นเกินไป (${title.trim().length}/10 ตัวอักษร)` 
        : 'ชื่อประกาศสมบูรณ์และชัดเจน',
      currentValuePreview: title.trim() || undefined,
    },
    {
      id: 'val-slug',
      fieldKey: 'slug',
      targetElementId: 'section-1-basic',
      label: 'ชื่อสำรองของลิงก์ (Slug)',
      isRequired: true,
      isValid: Boolean(slug.trim() && !/[/?#\\]/.test(slug)),
      message: !slug.trim() 
        ? 'ยังไม่ได้ระบุชื่อสำรองของลิงก์'
        : /[/?#\\]/.test(slug) 
        ? 'ห้ามมีอักขระพิเศษ / ? # \\' 
        : 'ชื่อสำรองของลิงก์ถูกต้อง',
      currentValuePreview: slug.trim() ? `/${slug.trim()}` : undefined,
    },
    {
      id: 'val-price',
      fieldKey: 'price',
      targetElementId: 'section-1-basic',
      label: 'ราคาขาย/เช่า (Price)',
      isRequired: true,
      isValid: Boolean(price && Number(price) > 0),
      message: !price || Number(price) <= 0 
        ? 'ต้องระบุราคามากกว่า 0 บาท' 
        : `${formatPrice(Number(price), status)} (${numberToThaiBahtWords(Number(price))})`,
      currentValuePreview: Number(price) > 0 ? formatThaiBahtReadable(Number(price)) : undefined,
    },
    {
      id: 'val-location',
      fieldKey: 'district_subdistrict',
      targetElementId: 'section-2-location',
      label: 'ทำเลอำเภอ & ตำบล (สงขลา)',
      isRequired: true,
      isValid: Boolean(district && subdistrict),
      message: !district || !subdistrict 
        ? 'ต้องเลือกอำเภอและตำบล' 
        : `ต.${subdistrict} อ.${district} จ.สงขลา`,
      currentValuePreview: `${district} / ${subdistrict}`,
    },
    {
      id: 'val-coordinates',
      fieldKey: 'coordinates',
      targetElementId: 'section-2-map-tools',
      label: 'พิกัดแผนที่ (Latitude & Longitude)',
      isRequired: false,
      isValid: hasCoordinates,
      message: !hasCoordinates
        ? 'พิกัดยังไม่ถูกต้อง' 
        : `พิกัด ${Number(latitude).toFixed(4)}, ${Number(longitude).toFixed(4)}`,
      currentValuePreview: `${latitude}, ${longitude}`,
    },
    {
      id: 'val-images',
      fieldKey: 'images',
      targetElementId: 'section-4-images',
      label: 'รูปภาพทรัพย์สิน',
      isRequired: true,
      isValid: images.length > 0,
      isWarning: images.length > 0 && images.length < 3,
      message: images.length === 0 
        ? 'ต้องมีรูปภาพอย่างน้อย 1 รูปสำหรับหน้าปก' 
        : images.length < 3 
        ? `อัปโหลดแล้ว ${images.length} รูป (แนะนำ 3 รูปขึ้นไป)` 
        : `มีรูปภาพครบถ้วนสมบูรณ์ (${images.length} รูป)`,
      currentValuePreview: `${images.length} รูปภาพ`,
    },
    {
      id: 'val-agent',
      fieldKey: 'agent',
      targetElementId: 'section-6-agent',
      label: 'นายหน้าผู้รับผิดชอบทรัพย์',
      isRequired: true,
      isValid: Boolean(selectedAgentId && (!useCloudflarePropertyBackend || currentAssignedStaff)),
      message: !selectedAgentId || (useCloudflarePropertyBackend && !currentAssignedStaff)
        ? 'ต้องเลือกนายหน้าผู้ดูแล' 
        : `นายหน้า: ${eligibleStaff.find(s => s.id === selectedAgentId)?.full_name || 'คุณฉันทากร'}`,
      currentValuePreview: eligibleStaff.find(s => s.id === selectedAgentId)?.full_name,
    },
    {
      id: 'val-area',
      fieldKey: 'area',
      targetElementId: 'section-3-specs',
      label: 'ขนาดพื้นที่ใช้สอยหรือที่ดิน',
      isRequired: false,
      isValid: Boolean(Number(usableArea) > 0 || Number(landSize) > 0),
      message: (Number(usableArea) <= 0 && Number(landSize) <= 0) 
        ? 'ยังไม่ได้ระบุขนาดที่ดินหรือพื้นที่ใช้สอย' 
        : `พท.ใช้สอย ${usableArea || 0} ตร.ม. / ที่ดิน ${landSize || 0} ตร.ว.`,
      currentValuePreview: `${usableArea ? `${usableArea} ตร.ม.` : ''} ${landSize ? `${landSize} ตร.ว.` : ''}`.trim() || undefined,
    },
    {
      id: 'val-description',
      fieldKey: 'description',
      targetElementId: 'section-3-specs',
      label: 'รายละเอียดทรัพย์เชิงลึก',
      isRequired: false,
      isValid: description.trim().length >= 40,
      isWarning: description.trim().length > 0 && description.trim().length < 40,
      message: description.trim().length === 0 
        ? 'ยังไม่มีคำบรรยายทรัพย์ (สามารถใช้ AI ช่วยเขียนได้ทันที)' 
        : description.trim().length < 40 
        ? `คำบรรยายสั้นไป (${description.trim().length}/40 ตัวอักษร)` 
        : `คำบรรยายครบถ้วน (${description.trim().length} ตัวอักษร)`,
      currentValuePreview: description.trim() ? `${description.trim().slice(0, 35)}...` : undefined,
    },
    {
      id: 'val-features',
      fieldKey: 'features',
      targetElementId: 'section-3-specs',
      label: 'สิ่งอำนวยความสะดวก & จุดเด่น',
      isRequired: false,
      isValid: selectedFeatures.length > 0,
      message: selectedFeatures.length === 0 
        ? 'ยังไม่ได้เลือกสิ่งอำนวยความสะดวก' 
        : `เลือกแล้ว ${selectedFeatures.length} รายการ`,
      currentValuePreview: `${selectedFeatures.length} จุดเด่น`,
    },
  ];

  const requiredItems = validationItems.filter(i => i.isRequired);
  const recommendedItems = validationItems.filter(i => !i.isRequired);

  const requiredPassedCount = requiredItems.filter(i => i.isValid).length;
  const recommendedPassedCount = recommendedItems.filter(i => i.isValid).length;

  // Percentage calculation: required accounts for 75%, recommended accounts for 25%
  const completionPercentage = Math.round(
    (requiredPassedCount / requiredItems.length) * 75 +
    (recommendedPassedCount / recommendedItems.length) * 25
  );

  const revealFormElement = (element: HTMLElement) => {
    let parent: HTMLElement | null = element;
    while (parent) {
      if (parent.tagName === 'DETAILS') (parent as HTMLDetailsElement).open = true;
      parent = parent.parentElement;
    }
  };

  const handleScrollToSection = (targetElementId: string) => {
    const el = document.getElementById(targetElementId);
    if (el) {
      revealFormElement(el);
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary')?.focus({ preventScroll: true });
      el.classList.add('ring-4', 'ring-gold-400/60', 'transition-all');
      setTimeout(() => {
        el.classList.remove('ring-4', 'ring-gold-400/60');
      }, 2000);
    }
  };

  return (
    <div className="space-y-6 pb-24">
      {error && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-xs sm:text-sm text-red-700 flex items-center space-x-2 animate-in fade-in">
          <X className="w-4 h-4 text-red-600 shrink-0 cursor-pointer" onClick={() => setError('')} />
          <span>{error}</span>
        </div>
      )}

      {inquiryId && <div className="space-y-1 rounded-2xl border border-gold-200 bg-gold-50 p-4 text-sm text-navy-950">
        <p className="font-bold">สร้างประกาศจากคำขอฝากขาย · นำเข้า {images.length} รูป</p>
        <p>ตรวจประเภททรัพย์ ราคา เนื้อที่ และรูปภาพ ระบุตำบลและพิกัดจริงก่อนบันทึก</p>
        <p>หากพร้อมลงเว็บไซต์ ให้เลือก “เผยแพร่ประกาศบนเว็บไซต์ทันที” ในส่วนที่ 6 แล้วกดบันทึกและเผยแพร่</p>
      </div>}

      {currentUserRole === 'USER' && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 p-4 text-xs sm:text-sm text-amber-900 flex items-start space-x-3 shadow-xs">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-bold text-amber-950">จำกัดสิทธิ์การลงประกาศทรัพย์สิน (Role Restricted)</h4>
            <p className="text-xs text-amber-800 leading-relaxed">
              ขออภัย เฉพาะสมาชิกที่มียศ <strong>แอดมิน (ADMIN)</strong> และ <strong>นายหน้า (AGENT)</strong> เท่านั้นที่สามารถลงประกาศหรือแก้ไขข้อมูลทรัพย์สินได้ หากคุณต้องการลงทรัพย์ กรุณาติดต่อแอดมินเพื่อปรับยศบัญชีของคุณ
            </p>
          </div>
        </div>
      )}

      {/* Sticky Section Jump Navigation Bar with Real-time Progress */}
      <div className="sticky top-16 z-20 bg-white/95 backdrop-blur-md p-2.5 rounded-2xl border border-gray-200 shadow-xs flex items-center justify-between gap-3 overflow-x-auto text-xs">
        <div className="flex items-center space-x-1 sm:space-x-2 shrink-0">
          {[
            { id: 'section-1-basic', label: '1. ข้อมูล & ราคา', isValid: title.trim().length >= 10 && Boolean(price && Number(price) > 0) && Boolean(slug.trim()) },
            { id: 'section-2-location', label: '2. ทำเล (สงขลา)', isValid: Boolean(district && subdistrict) },
            { id: 'section-3-specs', label: '3. สเปก & คำอธิบาย', isValid: Boolean(usableArea || landSize) && description.trim().length >= 30 },
            { id: 'section-4-images', label: `4. รูปภาพ (${images.length})`, isValid: images.length > 0 },
            { id: 'section-5-video', label: videoUrl ? '5. วิดีโอพาทัวร์ (มี)' : '5. วิดีโอพาทัวร์', isValid: true },
            { id: 'section-6-agent', label: '6. นายหน้าผู้ดูแล', isValid: Boolean(selectedAgentId) },
          ].map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => handleScrollToSection(sec.id)}
              className="px-3 py-1.5 rounded-xl font-semibold text-navy-950 hover:bg-gold-50 hover:text-gold-700 bg-gray-50 border border-gray-200/80 transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${sec.isValid ? 'bg-emerald-500' : 'bg-amber-400'}`} />
              <span>{sec.label}</span>
            </button>
          ))}
        </div>
        <span className={`hidden md:inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums ${requiredPassedCount === requiredItems.length ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
          {requiredPassedCount === requiredItems.length ? 'พร้อมบันทึก' : `ครบ ${completionPercentage}%`}
        </span>
      </div>

      {/* Top Header & Fast Actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between bg-white p-5 sm:p-6 rounded-2xl border border-surface-border shadow-xs gap-4">
        <div className="flex items-center space-x-3">
          <Link
            href="/admin/properties"
            className="p-2 text-gray-500 hover:text-navy-950 hover:bg-gray-100 rounded-xl transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-navy-950">
              {editId ? 'แก้ไขอสังหาริมทรัพย์' : 'เพิ่มอสังหาริมทรัพย์ใหม่'}
            </h1>
            <p className="text-xs text-brand-muted">
              {editId ? 'ปรับปรุงข้อมูลประกาศทรัพย์ให้ทันสมัย' : 'เลือกประเภท กรอกชื่อ-ราคา ทำเล รูปภาพ แล้วกดบันทึกได้ทันที'}
            </p>
          </div>
        </div>

        {/* Quick Save Button at Top */}
        <div className="flex items-center space-x-2 self-end sm:self-center">
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            className="flex items-center space-x-2 px-5 py-2.5 bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold rounded-xl text-xs shadow-md transition-all active:scale-95 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>กำลังบันทึก...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{editId ? 'บันทึกการแก้ไข' : published ? 'บันทึกและเผยแพร่' : 'บันทึกฉบับร่าง'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Smart Auto-Fill from LINE/Facebook/Raw text */}
      {!editId && (
        <div className="bg-white rounded-2xl p-5 border border-gold-300 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded-lg bg-gold-100 text-gold-800 flex items-center justify-center font-bold text-sm">
                ⚡
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-navy-950 flex items-center space-x-1.5">
                  <span>กรอกจากข้อความที่มีอยู่</span>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    ประหยัดเวลา
                  </span>
                </h3>
                <p className="text-[11px] text-gray-500">
                  วางข้อความจาก LINE หรือโพสต์เดิม ระบบจะช่วยแยกข้อมูลลงช่องให้อัตโนมัติ
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowSmartBox(value => !value)}
              aria-expanded={showSmartBox}
              aria-controls="property-smart-text"
              aria-label={showSmartBox ? 'ซ่อนตัวช่วยกรอกจากข้อความ' : 'เปิดตัวช่วยกรอกจากข้อความ'}
              className="text-gray-400 hover:text-navy-950 p-1 rounded-lg"
            >
              {showSmartBox ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>

          {showSmartBox && (
            <div id="property-smart-text" className="space-y-2.5 pt-1">
              <textarea
                rows={3}
                value={smartText}
                onChange={(e) => setSmartText(e.target.value)}
                placeholder="วางข้อความที่นี่ เช่น: ขายบ้านเดี่ยว 2 ชั้น ควนลัง หาดใหญ่ 3 ห้องนอน 2 ห้องน้ำ ที่จอดรถ 2 คัน 54 ตรว. 165 ตรม. ราคา 3.89 ล้าน ใกล้สนามบินหาดใหญ่ แอร์ 3 ตัว ทิศใต้..."
                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-navy-950 outline-hidden focus:bg-white focus:ring-2 focus:ring-gold-500 leading-relaxed font-mono"
              />

              {smartMessage && (
                <div className={`p-2.5 rounded-xl text-xs flex items-center space-x-2 ${
                  smartMessage.type === 'success' 
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                    : 'bg-blue-50 text-blue-800 border border-blue-200'
                }`}>
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>{smartMessage.text}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => handleApplySmartText()}
                    className="px-4 py-2 bg-navy-950 hover:bg-navy-900 text-gold-400 font-bold text-xs rounded-xl shadow-xs flex items-center space-x-1.5 transition-all cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-gold-400" />
                    <span>กรอกลงฟอร์มอัตโนมัติ</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        if (navigator.clipboard) {
                          const clip = await navigator.clipboard.readText();
                          if (clip) {
                            setSmartText(clip);
                            handleApplySmartText(clip);
                          }
                        }
                      } catch {
                        // clipboard permission denied or not available
                      }
                    }}
                    className="px-3 py-2 bg-gold-500 hover:bg-gold-400 text-navy-950 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center space-x-1"
                    title="วางข้อความที่คัดลอกไว้จากคลิปบอร์ดแล้วกรอกลงฟอร์มทันที"
                  >
                    <span>วางจากคลิปบอร์ด</span>
                  </button>
                </div>

                {smartText && (
                  <button
                    type="button"
                    onClick={() => { setSmartText(''); setSmartMessage(null); }}
                    className="text-xs text-gray-400 hover:text-red-500 transition-colors"
                  >
                    ล้างข้อความ
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} onInvalidCapture={event => {
        const control = event.target as HTMLElement;
        revealFormElement(control);
        control.focus();
      }} className="space-y-6">
        {/* Section 1: Basic Information & Price */}
        <div id="section-1-basic" className="bg-white rounded-2xl p-6 border border-surface-border shadow-xs space-y-5 scroll-mt-28">
          <h3 className="font-bold text-navy-950 text-base border-b border-gray-100 pb-3 flex items-center space-x-2">
            <Home className="w-4 h-4 text-gold-600" />
            <span>1. ข้อมูลประกาศและราคา</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* 1-Click Status & Property Type */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                สถานะประกาศ *
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStatus('sale')}
                  className={`min-h-11 rounded-xl text-xs font-bold transition-all ${
                    status === 'sale' ? 'bg-navy-950 text-gold-400 shadow-xs' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  สำหรับขาย
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('rent')}
                  className={`min-h-11 rounded-xl text-xs font-bold transition-all ${
                    status === 'rent' ? 'bg-navy-950 text-gold-400 shadow-xs' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  สำหรับเช่า
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                ประเภทอสังหาริมทรัพย์ *
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {([
                  { id: 'house', label: 'บ้าน / ทาวน์โฮม' },
                  { id: 'land', label: 'ที่ดิน' },
                  { id: 'commercial', label: 'อาคารพาณิชย์' },
                  { id: 'condo', label: 'คอนโด' },
                  { id: 'investment', label: 'ลงทุน' },
                  { id: 'consignment', label: 'ขายฝาก/จำนอง' },
                ] as const).map((item) => {
                  const active = !needsType && propertyType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => { setPropertyType(item.id); setNeedsType(false); }}
                      className={`min-h-10 rounded-xl px-2.5 text-xs font-bold transition-all border ${
                        active
                          ? 'bg-gold-500 text-navy-950 border-gold-500 shadow-xs'
                          : 'bg-gray-50 text-gray-700 border-gray-200 hover:border-gold-300 hover:bg-gold-50/50'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              {needsType && (
                <p className="mt-1 text-[11px] font-semibold text-rose-600">กรุณาเลือกประเภททรัพย์ก่อนบันทึก</p>
              )}
            </div>

            {/* Title */}
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                  <span>ชื่อหัวข้อประกาศ (Title) *</span>
                  {title.trim().length >= 10 ? (
                    <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                      <Check className="w-3 h-3 text-emerald-600" />
                      <span>ข้อมูลครบ</span>
                    </span>
                  ) : title.trim().length > 0 ? (
                    <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded-full border border-amber-200">
                      สั้นเกินไป ({title.trim().length}/10)
                    </span>
                  ) : (
                    <span className="text-[10px] bg-rose-100 text-rose-800 font-bold px-2 py-0.5 rounded-full border border-rose-200">
                      จำเป็น
                    </span>
                  )}
                </label>
                <span className={`text-[11px] font-mono ${title.trim().length >= 10 ? 'text-emerald-600 font-bold' : 'text-slate-400'}`}>
                  {title.trim().length} ตัวอักษร
                </span>
              </div>
              <input
                type="text"
                required
                placeholder="เช่น ขายบ้านเดี่ยว 2 ชั้น ทำเลควนลัง หาดใหญ่ ใกล้สนามบิน"
                value={title}
                onChange={(e) => handleTitleChange(e.target.value)}
                className={`w-full border rounded-xl p-3.5 text-sm text-gray-900 outline-hidden font-semibold transition-all ${
                  title.trim().length >= 10
                    ? 'bg-emerald-50/20 border-emerald-300 focus:bg-white focus:ring-2 focus:ring-emerald-400'
                    : title.trim().length > 0
                    ? 'bg-amber-50/20 border-amber-300 focus:bg-white focus:ring-2 focus:ring-amber-400'
                    : 'bg-gray-50 border-gray-200 focus:bg-white focus:ring-2 focus:ring-gold-500'
                }`}
              />
            </div>

            {/* Price */}
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                  <span>ราคา (บาท) *</span>
                  {Number(price) > 0 ? (
                    <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                      <Check className="w-3 h-3 text-emerald-600" />
                      <span>ระบุแล้ว</span>
                    </span>
                  ) : (
                    <span className="text-[10px] bg-rose-100 text-rose-800 font-bold px-2 py-0.5 rounded-full border border-rose-200">
                      จำเป็น (&gt; 0)
                    </span>
                  )}
                </label>
              </div>
              <input
                type="number" 
                step="any"
                required
                placeholder={status === 'rent' ? 'เช่น 12000 (บาท/เดือน)' : 'เช่น 3890000'}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className={`w-full border rounded-xl p-3.5 text-navy-950 font-bold text-base outline-hidden transition-all ${
                  Number(price) > 0
                    ? 'bg-emerald-50/20 border-emerald-300 focus:bg-white focus:ring-2 focus:ring-emerald-400'
                    : 'bg-gray-50 border-gray-200 focus:bg-white focus:ring-2 focus:ring-gold-500'
                }`}
              />

              {/* Thai Baht Word and Readable Preview */}
              {Number(price) > 0 && (
                <div className="mt-2 p-2.5 bg-gold-50/80 border border-gold-200 rounded-xl text-xs space-y-1 animate-in fade-in">
                  <div className="flex items-center justify-between font-bold text-gold-950">
                    <span className="text-sm">{formatThaiBahtReadable(Number(price))}</span>
                    <span className="text-[11px] text-navy-900 bg-gold-200/80 px-2 py-0.5 rounded-sm font-mono font-bold">
                      {formatPrice(Number(price), status)}
                    </span>
                  </div>
                  <div className="text-[11px] text-gray-600">
                    คำอ่าน: <span className="font-semibold text-navy-900">{numberToThaiBahtWords(Number(price))}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Technical Slug tucked in collapsible details (auto-generated from title) */}
            <details className="sm:col-span-2 group rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2 min-w-0">
                  <span>ตั้งค่าลิงก์สำรอง (Slug)</span>
                  <span className="truncate font-mono text-[11px] font-normal text-slate-400">
                    {slug.trim() ? `/${slug.trim()}` : 'สร้างอัตโนมัติจากชื่อประกาศ'}
                  </span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-3 pt-3 border-t border-slate-200/80">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                    <span>ชื่อสำรองของลิงก์ (Slug) *</span>
                    {slug.trim() && !/[/?#\\]/.test(slug) ? (
                      <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>ถูกต้อง</span>
                      </span>
                    ) : (
                      <span className="text-[10px] bg-rose-100 text-rose-800 font-bold px-2 py-0.5 rounded-full border border-rose-200">
                        จำเป็น
                      </span>
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={generateRandomSlug}
                    className="text-[11px] text-gold-600 hover:text-gold-700 font-semibold flex items-center space-x-1 cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>สุ่มใหม่</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  placeholder="modern-house-hatyai-01"
                  value={slug}
                  onChange={(e) => { setSlugEdited(true); setSlug(e.target.value); }}
                  className={`w-full border rounded-xl p-3 text-xs text-gray-900 outline-hidden font-mono transition-all ${
                    slug.trim() && !/[/?#\\]/.test(slug)
                      ? 'bg-white border-emerald-300 focus:ring-2 focus:ring-emerald-400'
                      : 'bg-white border-gray-200 focus:ring-2 focus:ring-gold-500'
                  }`}
                />
                <p className="mt-1 text-[11px] text-gray-500">
                  ระบบสร้างลิงก์ให้อัตโนมัติ ไม่จำเป็นต้องแก้ไข (ประกาศเดิมควรเก็บชื่อเดิมไว้เพื่อให้ลิงก์เก่ายังเปิดได้)
                </p>
                {/[/?#\\]/.test(slug) && (
                  <p className="text-[11px] text-rose-600 font-semibold mt-1">
                    ✕ ห้ามมีเครื่องหมาย / ? # หรือ \ ในชื่อสำรองของลิงก์
                  </p>
                )}
              </div>
            </details>
          </div>
        </div>

        <PropertyFormProgress
          items={validationItems}
          overallPercentage={completionPercentage}
          requiredPassedCount={requiredPassedCount}
          totalRequired={requiredItems.length}
          recommendedPassedCount={recommendedPassedCount}
          totalRecommended={recommendedItems.length}
          onScrollToSection={handleScrollToSection}
        />

        {/* Section 2: Songkhla Districts & Subdistricts (เพิ่มอำเภอ ตำบล ทั้งหมดในสงขลา) */}
        <div id="section-2-location" className="bg-white rounded-2xl p-6 border border-surface-border shadow-xs space-y-4 scroll-mt-28">
          <div className="border-b border-gray-100 pb-3 flex items-center justify-between">
            <h3 className="font-bold text-navy-950 text-base flex items-center space-x-2">
              <MapPin className="w-4 h-4 text-gold-600" />
              <span>2. ทำเลที่ตั้ง</span>
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Province */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                จังหวัด
              </label>
              <input
                type="text"
                readOnly
                value={province}
                className="w-full bg-gray-100/80 border border-gray-200 rounded-xl p-3 text-xs text-gray-700 font-semibold cursor-not-allowed"
              />
            </div>

            {/* District (อำเภอ) - All 16 Songkhla Districts */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                อำเภอ (ทั้งหมด 16 อำเภอ) *
              </label>
              <select
                value={district}
                onChange={(e) => handleDistrictChange(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-navy-950 font-bold focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
              >
                {!district && <option value="" disabled>เลือกอำเภอ</option>}
                {DISTRICTS_LIST.map((dist) => (
                  <option key={dist} value={dist}>อำเภอ{dist}</option>
                ))}
              </select>
            </div>

            {/* Subdistrict (ตำบล) - Filtered to District */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                ตำบล (ในอำเภอ{district}) *
              </label>
              {availableSubdistricts.length > 0 ? (
                <select
                  value={subdistrict}
                  onChange={(e) => handleSubdistrictChange(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-navy-950 font-medium focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                >
                  {!subdistrict && <option value="" disabled>เลือกตำบล</option>}
                  {availableSubdistricts.map((sub) => (
                    <option key={sub} value={sub}>ตำบล{sub}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  placeholder="ระบุตำบล"
                  value={subdistrict}
                  onChange={(e) => setSubdistrict(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
                />
              )}
            </div>

            {/* Specific Address / Road */}
            <div className="sm:col-span-3">
              <label className="block text-xs font-bold text-gray-700 mb-1">
                ที่อยู่โดยละเอียด / ซอย / ถนน / จุดสังเกตใกล้เคียง
              </label>
              <input
                type="text"
                placeholder="เช่น ซอย 12 ถนนเพชรเกษม ใกล้บิ๊กซีเอ็กซ์ตร้า หาดใหญ่"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
              />
            </div>

          </div>

          <details id="section-2-map-tools" onToggle={event => setMapToolsOpen(event.currentTarget.open)} className="group rounded-xl border border-slate-200 bg-slate-50/50 p-4 scroll-mt-28">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-navy-950 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2"><MapPin className="h-4 w-4 text-gold-600" />แผนที่และข้อมูลทำเลเพิ่มเติม</span>
              <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {/* Google Maps Converter Box */}
            <div className="sm:col-span-3 bg-linear-to-br/srgb from-amber-50/40 via-white to-gold-50/30 border border-gold-300/90 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-xl bg-gold-500 text-navy-950 flex items-center justify-center font-bold shadow-xs">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-navy-950 flex items-center gap-1.5">
                      <span>แปลงพิกัดจาก Google Maps อัตโนมัติ</span>
                      <span className="bg-gold-100 text-gold-900 text-[10px] font-semibold px-2 py-0.5 rounded-full border border-gold-300">
                        สะดวกมาก
                      </span>
                    </h4>
                    <p className="text-[11px] text-gray-600 mt-0.5">
                      วางลิงก์ที่แชร์จากแอป Google Maps (เช่น maps.app.goo.gl), ลิงก์บนเว็บ, โค้ด iframe หรือตัวเลขพิกัด ระบบจะดึงและแปลงค่าพิกัดให้ทันที
                    </p>
                  </div>
                </div>

                {/* Direct Google Maps open link */}
                {hasCoordinates && (
                  <a
                    href={`https://www.google.com/maps?q=${latitude},${longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center space-x-1 px-3 py-1.5 bg-white hover:bg-gold-50 text-navy-950 border border-gold-300 rounded-xl text-[11px] font-semibold transition-colors shadow-xs self-start sm:self-auto"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-gold-600" />
                    <span>เปิดดูหมุดจริงบน Google Maps</span>
                  </a>
                )}
              </div>

              {/* Input + Action Button */}
              <div className="relative flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={mapsInput}
                    placeholder="วางลิงก์ Google Maps เช่น https://maps.app.goo.gl/... หรือ 7.0084, 100.4747 หรือ <iframe>..."
                    onChange={(e) => {
                      const val = e.target.value;
                      setMapsInput(val);
                      if (val.trim()) {
                        handleConvertMapsInput(val);
                      }
                    }}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text');
                      if (pasted) {
                        setMapsInput(pasted);
                        handleConvertMapsInput(pasted);
                      }
                    }}
                    className="w-full bg-white border border-gold-300/90 rounded-xl py-2.5 pl-3 pr-8 text-xs text-navy-950 placeholder-gray-400 focus:outline-hidden focus:ring-2 focus:ring-gold-500 font-medium"
                  />
                  {mapsInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setMapsInput('');
                        setMapsMessage(null);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={mapsParsing}
                  onClick={() => handleConvertMapsInput()}
                  className="px-4 py-2.5 bg-navy-950 hover:bg-navy-900 disabled:opacity-50 text-gold-400 rounded-xl text-xs font-bold transition-colors flex items-center justify-center space-x-1.5 shadow-xs whitespace-nowrap cursor-pointer"
                >
                  {mapsParsing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-gold-400" />
                      <span>กำลังแปลงพิกัด...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-3.5 h-3.5 text-gold-400" />
                      <span>แปลงค่าพิกัด</span>
                    </>
                  )}
                </button>
              </div>

              {/* Status Feedback Message */}
              {mapsMessage && (
                <div
                  className={`p-2.5 rounded-xl text-xs flex items-center space-x-2 animate-in fade-in ${
                    mapsMessage.type === 'success'
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border border-red-200 text-red-800'
                  }`}
                >
                  {mapsMessage.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <HelpCircle className="w-4 h-4 text-red-600 shrink-0" />
                  )}
                  <span className="font-medium text-[11px] leading-relaxed">{mapsMessage.text}</span>
                </div>
              )}

              {/* Quick Tools */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleGetDeviceGps}
                  disabled={gpsLoading}
                  className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg text-[11px] font-semibold text-gray-700 hover:text-navy-950 flex items-center space-x-1 transition-colors cursor-pointer"
                >
                  {gpsLoading ? (
                    <Loader2 className="w-3 h-3 animate-spin text-gold-600" />
                  ) : (
                    <Compass className="w-3 h-3 text-gold-600" />
                  )}
                  <span>ดึงพิกัด GPS จากอุปกรณ์</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const c = getSongkhlaCoordinates(district, subdistrict);
                    setLatitude(c.lat.toFixed(6));
                    setLongitude(c.lng.toFixed(6));
                    setMapsMessage({
                      type: 'success',
                      text: `รีเซ็ตพิกัดเป็นจุดศูนย์กลาง อ.${district} ต.${subdistrict} (${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}) สำเร็จ`
                    });
                  }}
                  className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg text-[11px] font-semibold text-gray-700 hover:text-navy-950 flex items-center space-x-1 transition-colors cursor-pointer"
                >
                  <MapPin className="w-3 h-3 text-gold-600" />
                  <span>รีเซ็ตพิกัดศูนย์กลาง อ.{district}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowMapPreview(!showMapPreview)}
                  className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg text-[11px] font-semibold text-gray-700 hover:text-navy-950 flex items-center space-x-1 transition-colors cursor-pointer sm:ml-auto"
                >
                  <Eye className="w-3 h-3 text-gold-600" />
                  <span>{showMapPreview ? 'ซ่อนพรีวิวแผนที่' : 'แสดงพรีวิวแผนที่'}</span>
                </button>
              </div>

              {/* Map Preview Iframe */}
              {mapToolsOpen && showMapPreview && hasCoordinates && (
                <div className="mt-2 rounded-xl overflow-hidden border border-gold-200 bg-gray-100 relative inset-shadow-sm">
                  <div className="p-2 bg-gray-50 border-b border-gray-200 flex items-center justify-between text-[11px] text-gray-600 px-3">
                    <span className="font-semibold text-navy-950 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-gold-600" />
                      พรีวิวหมุดตำแหน่งบน Google Maps: ({Number(latitude).toFixed(4)}, {Number(longitude).toFixed(4)})
                    </span>
                    <span className="text-[10px] text-gray-400">อัปเดตตามค่าละติจูดและลองจิจูดแบบเรียลไทม์</span>
                  </div>
                  <iframe
                    title="Google Maps Location Preview"
                    width="100%"
                    height="200"
                    loading="lazy"
                    className="border-0 w-full"
                    src={`https://maps.google.com/maps?q=${latitude},${longitude}&hl=th&z=15&output=embed`}
                  />
                </div>
              )}
            </div>

            {/* Editable Lat & Lng Numeric Fields */}
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                พิกัดละติจูด (Latitude)
              </label>
              <input
                type="text"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-xs font-mono font-bold text-navy-950 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                พิกัดลองจิจูด (Longitude)
              </label>
              <input
                type="text"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-xs font-mono font-bold text-navy-950 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                สถานะความถูกต้องพิกัด
              </label>
              <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs flex items-center justify-between text-navy-950">
                <span className="font-semibold text-[11px]">
                  {hasCoordinates ? 'พิกัดสมบูรณ์ พร้อมแสดงผล' : 'พิกัดไม่ถูกต้อง'}
                </span>
                <span className={`w-2.5 h-2.5 rounded-full ${hasCoordinates ? 'bg-emerald-500' : 'bg-red-500'}`} />
              </div>
            </div>
          </div>

          {/* Auto-Discovered Nearby Landmarks Box */}
          {hasCoordinates && (
            <div className="mt-4 p-4 rounded-xl bg-linear-to-br/srgb from-slate-50 to-gold-50/30 border border-gold-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <div className="flex items-center space-x-2">
                  <Sparkles className="w-4 h-4 text-gold-600 shrink-0" />
                  <h4 className="text-xs font-bold text-navy-950">
                    สถานที่สำคัญใกล้เคียงที่ค้นพบอัตโนมัติจากหมุดพิกัด ({Number(latitude).toFixed(4)}, {Number(longitude).toFixed(4)})
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={handleAppendLandmarksToDescription}
                  className="px-3 py-1.5 bg-navy-950 hover:bg-navy-900 text-gold-400 text-[11px] font-bold rounded-lg shadow-xs flex items-center space-x-1.5 transition-all cursor-pointer self-start sm:self-auto"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>เเทรกสถานที่ใกล้เคียงลงในคำอธิบายประกาศ 1-Click</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {autoLandmarks.map((lm, idx) => (
                  <div key={idx} className="p-2.5 bg-white rounded-lg border border-slate-200 text-xs flex flex-col justify-between shadow-2xs">
                    <div className="flex items-center space-x-1.5 mb-1">
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-sm bg-navy-100 text-navy-800 shrink-0">
                        {lm.categoryLabel}
                      </span>
                      <span className="font-semibold text-navy-950 truncate">{lm.title}</span>
                    </div>
                    <span className="text-gold-700 font-extrabold text-[11px]">
                      {lm.combinedText}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Automated Feng Shui & Auspicious Direction Engine */}
          <div className="mt-4 p-5 rounded-xl bg-linear-to-br/srgb from-navy-950 via-navy-900 to-navy-950 text-white border border-gold-500/30 shadow-md relative overflow-hidden">
            {/* Background subtle glow */}
            <div className="absolute -right-8 -bottom-8 w-40 h-40 bg-gold-500/10 rounded-full blur-2xl pointer-events-none" />

            <div className="relative z-10 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-gold-500/20 border border-gold-400/40 flex items-center justify-center text-gold-400 font-bold text-lg shrink-0">
                    ☯
                  </div>
                  <div>
                    <div className="flex items-center space-x-2">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-gold-400 bg-gold-950/80 px-2 py-0.5 rounded-full border border-gold-500/30">
                        ศาสตร์ฮวงจุ้ย & ทิศทรัพย์มงคล
                      </span>
                      <span className="text-[11px] text-emerald-400 font-semibold flex items-center">
                        <Check className="w-3.5 h-3.5 mr-0.5" />
                        คำนวณอัตโนมัติ
                      </span>
                    </div>
                    <h4 className="text-base sm:text-lg font-extrabold text-white mt-0.5">
                      ระบบวิเคราะห์ฮวงจุ้ยประจำทรัพย์ (Feng Shui Engine)
                    </h4>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAppendFengShuiToDescription}
                  className="px-3.5 py-2 bg-gold-500 hover:bg-gold-400 text-navy-950 text-xs font-bold rounded-xl shadow-xs flex items-center space-x-1.5 transition-all cursor-pointer self-start sm:self-auto hover:shadow-gold-500/20"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>แทรกบทวิเคราะห์ฮวงจุ้ยลงในคำอธิบาย 1-Click</span>
                </button>
              </div>

              {/* Direction Selector & Live Result */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                <div className="md:col-span-5 space-y-2">
                  <label className="block text-xs font-semibold text-gray-300">
                    กำหนดทิศหน้าทรัพย์ (Facing Direction)
                  </label>
                  <select
                    value={facingDirection}
                    onChange={(e) => setFacingDirection(e.target.value as FacingDirection | 'auto')}
                    className="w-full bg-navy-800/90 border border-gold-500/40 rounded-xl p-3 text-xs font-semibold text-gold-300 outline-hidden focus:ring-2 focus:ring-gold-500"
                  >
                    <option value="auto">🌟 คำนวณอัตโนมัติจากพิกัดและทำเล (แนะนำ)</option>
                    {ALL_FACING_DIRECTIONS.map((dir) => {
                      const meta = FENG_SHUI_DIRECTIONS[dir];
                      return (
                        <option key={dir} value={dir}>
                          {meta.shortName} — {meta.element} ({meta.degrees}°)
                        </option>
                      );
                    })}
                  </select>
                  <p className="text-[11px] text-gray-400">
                    {facingDirection === 'auto'
                      ? `ระบบคำนวณทิศที่เหมาะสมที่สุดจากพิกัด: ${autoFengShui.direction} (${autoFengShui.element})`
                      : `เลือกกำหนดทิศเอง: ${autoFengShui.direction} (${autoFengShui.degrees}°)`}
                  </p>
                </div>

                {/* Score & Energy Preview Card */}
                <div className="md:col-span-7 bg-white/5 border border-white/10 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center space-x-2">
                      <span className="text-xl sm:text-2xl font-black text-gold-400">
                        {autoFengShui.direction}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-md bg-gold-500/20 text-gold-300 font-semibold border border-gold-500/30">
                        {autoFengShui.element}
                      </span>
                    </div>
                    <p className="text-xs text-emerald-400 font-medium mt-1">
                      {autoFengShui.grade}
                    </p>
                    <p className="text-[11px] text-gray-300 mt-0.5 line-clamp-1">
                      {autoFengShui.meaning}
                    </p>
                  </div>

                  <div className="text-right bg-white/10 px-3.5 py-2 rounded-xl border border-white/10 shrink-0">
                    <span className="text-[10px] text-gray-400 block uppercase">คะแนนมงคล</span>
                    <span className="text-2xl font-black text-gold-400">{autoFengShui.score}</span>
                    <span className="text-xs text-gray-300 font-normal">/100</span>
                  </div>
                </div>
              </div>

              {/* Energy Highlights Pills */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs">
                <div className="bg-navy-800/60 p-2.5 rounded-lg border border-white/5">
                  <span className="text-gold-400 font-bold block mb-0.5">🍃 พลังงานลม (ชี่ลม)</span>
                  <span className="text-gray-300 text-[11px] leading-tight block">{autoFengShui.windEnergy}</span>
                </div>
                <div className="bg-navy-800/60 p-2.5 rounded-lg border border-white/5">
                  <span className="text-gold-400 font-bold block mb-0.5">☀️ พลังสุริยัน & หยินหยาง</span>
                  <span className="text-gray-300 text-[11px] leading-tight block">{autoFengShui.sunEnergy}</span>
                </div>
                <div className="bg-navy-800/60 p-2.5 rounded-lg border border-white/5">
                  <span className="text-gold-400 font-bold block mb-0.5">🎨 สี & เลขมงคล</span>
                  <span className="text-gray-300 text-[11px] leading-tight block">
                    สี: {autoFengShui.luckyColors.slice(0, 2).join(', ')} | เลข: {autoFengShui.auspiciousNumbers}
                  </span>
                </div>
              </div>
            </div>
          </div>
            </div>
          </details>
        </div>

        {/* Section 3: Property Specs & Features */}
        <div id="section-3-specs" className="bg-white rounded-2xl p-6 border border-surface-border shadow-xs space-y-5 scroll-mt-28">
          <h3 className="font-bold text-navy-950 text-base border-b border-gray-100 pb-3 flex items-center space-x-2">
            <Maximize className="w-4 h-4 text-gold-600" />
            <span>3. รายละเอียดและสิ่งอำนวยความสะดวก</span>
          </h3>

          {/* Land Size + Instant ไร่ / งาน / ตร.ว. Converter */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  เนื้อที่ดินรวม (ตร.ว.)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="เช่น 60 หรือ 400"
                  value={landSize}
                  onChange={(e) => setLandSize(e.target.value)}
                  className="w-full bg-white border border-gray-200 rounded-xl p-3 text-sm font-bold text-navy-950 focus:ring-2 focus:ring-gold-500 outline-hidden"
                />
              </div>
              <div className="sm:col-span-7">
                <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                  หรือกรอกเป็น ไร่ – งาน – ตร.ว. (คำนวณให้อัตโนมัติ)
                </span>
                {(() => {
                  const totalSqw = Math.max(0, Number(landSize) || 0);
                  const curRai = Math.floor(totalSqw / 400);
                  const curNgan = Math.floor((totalSqw % 400) / 100);
                  const curWah = +(totalSqw % 100).toFixed(2);
                  const updateFromThai = (r: number, n: number, w: number) => {
                    const next = Math.max(0, r) * 400 + Math.max(0, n) * 100 + Math.max(0, w);
                    setLandSize(next > 0 ? String(+next.toFixed(2)) : '');
                  };
                  return (
                    <div className="grid grid-cols-3 gap-2">
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          aria-label="จำนวนไร่"
                          value={totalSqw > 0 ? curRai : ''}
                          placeholder="0"
                          onChange={(e) => updateFromThai(Number(e.target.value) || 0, curNgan, curWah)}
                          className="w-full bg-white border border-gray-200 rounded-xl py-2.5 pl-3 pr-9 text-xs font-bold text-navy-950"
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">ไร่</span>
                      </div>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          max="3"
                          aria-label="จำนวนงาน"
                          value={totalSqw > 0 ? curNgan : ''}
                          placeholder="0"
                          onChange={(e) => updateFromThai(curRai, Number(e.target.value) || 0, curWah)}
                          className="w-full bg-white border border-gray-200 rounded-xl py-2.5 pl-3 pr-10 text-xs font-bold text-navy-950"
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">งาน</span>
                      </div>
                      <div className="relative">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          aria-label="จำนวนตารางวา"
                          value={totalSqw > 0 ? curWah : ''}
                          placeholder="0"
                          onChange={(e) => updateFromThai(curRai, curNgan, Number(e.target.value) || 0)}
                          className="w-full bg-white border border-gray-200 rounded-xl py-2.5 pl-3 pr-10 text-xs font-bold text-navy-950"
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">ตร.ว.</span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
            {Number(landSize) > 0 && Number(landSize) <= 1e9 && (
              <p className="text-xs text-gold-800 font-semibold">
                สรุปขนาดที่ดิน: {landLabel(Number(landSize))} · เท่ากับ {formatQuantity(Number(landSize) * 4)} ตร.ม.
              </p>
            )}
          </div>

          {/* Building / Room Specs: always open for buildings, collapsible for empty land */}
          <details open={propertyType !== 'land'} className="group rounded-2xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-xs font-bold text-navy-950 [&::-webkit-details-marker]:hidden">
              <span>{propertyType === 'land' ? 'ข้อมูลอาคาร / ห้อง (กรอกเฉพาะกรณีมีสิ่งปลูกสร้างบนที่ดิน)' : 'ข้อมูลห้องและตัวอาคาร'}</span>
              <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-slate-100 p-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center space-x-1">
                  <Bed className="w-3.5 h-3.5 text-gold-600" />
                  <span>ห้องนอน</span>
                </label>
                <input
                  type="number"
                  min="0"
                  value={bedrooms}
                  onChange={(e) => setBedrooms(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-semibold text-navy-950"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center space-x-1">
                  <Bath className="w-3.5 h-3.5 text-gold-600" />
                  <span>ห้องน้ำ</span>
                </label>
                <input
                  type="number"
                  min="0"
                  value={bathrooms}
                  onChange={(e) => setBathrooms(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-semibold text-navy-950"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center space-x-1">
                  <Car className="w-3.5 h-3.5 text-gold-600" />
                  <span>ที่จอดรถ</span>
                </label>
                <input
                  type="number"
                  min="0"
                  value={parking}
                  onChange={(e) => setParking(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-semibold text-navy-950"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  พื้นที่ใช้สอย (ตร.ม.)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={usableArea}
                  onChange={(e) => setUsableArea(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-semibold text-navy-950"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  ปีที่สร้างเสร็จ
                </label>
                <input
                  type="text"
                  placeholder="เช่น 2566"
                  value={yearBuilt}
                  onChange={(e) => setYearBuilt(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-semibold text-navy-950"
                />
              </div>

              <div className="col-span-2 sm:col-span-3">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  สภาพเฟอร์นิเจอร์และการตกแต่ง
                </label>
                <input
                  type="text"
                  placeholder="เช่น แต่งครบพร้อมอยู่, บ้านเปล่า, บิ้วท์อินบางส่วน"
                  value={furniture}
                  onChange={(e) => setFurniture(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-navy-950"
                />
              </div>
            </div>
          </details>

          {/* Description with AI Assistant Toolbar */}
          <div className="space-y-2 pt-2 border-t border-gray-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="block text-xs font-bold text-gray-800">
                  คำอธิบายรายละเอียดทรัพย์
                </label>
                <span className="text-[11px] text-gray-500">
                  เขียนจุดเด่น ฟังก์ชัน สิ่งอำนวยความสะดวก หรือให้ AI ร่างให้อัตโนมัติจากสเปก
                </span>
              </div>

              {/* AI Generator Action Buttons */}
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={handleQuickAiGenerate}
                  disabled={quickAiGenerating}
                  className="px-3 py-1.5 bg-linear-to-r/srgb from-gold-400 via-gold-500 to-amber-500 hover:from-gold-300 hover:to-gold-400 text-navy-950 font-black text-xs rounded-xl shadow-xs flex items-center space-x-1.5 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                  title="ใช้ AI วิเคราะห์สเปกปัจจุบันและร่างคำบรรยายให้อัตโนมัติทันที"
                >
                  {quickAiGenerating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-navy-950" />
                      <span>AI กำลังเขียน...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-navy-950 stroke-[2.5]" />
                      <span>✨ ให้ AI ร่างคำบรรยาย 1-Click</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowAiDescModal(true)}
                  className="px-3 py-1.5 bg-navy-950 hover:bg-navy-900 text-gold-400 font-bold text-xs rounded-xl shadow-xs flex items-center space-x-1.5 transition-all cursor-pointer"
                  title="ปรับแต่งโทนการเขียน (พรีเมียม / ปิดการขาย / โซเชียล / ลงทุน) หรือระบุจุดเน้นเพิ่มเติม"
                >
                  <Wand2 className="w-3.5 h-3.5 text-gold-400" />
                  <span>ปรับแต่งสไตล์ AI</span>
                </button>
              </div>
            </div>

            {aiGenSuccessToast && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs rounded-xl flex items-center justify-between font-semibold animate-fadeIn">
                <span className="flex items-center space-x-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>{aiGenSuccessToast}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setAiGenSuccessToast(null)}
                  className="text-emerald-600 hover:text-emerald-900 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Voice Dictation Bar for Hands-free Input */}
            <VoiceDictationBar
              onAppendText={(spokenText) => {
                setDescription((prev) => {
                  if (!prev.trim()) return spokenText;
                  const endsWithNewline = prev.endsWith('\n');
                  const sep = endsWithNewline ? '' : ' ';
                  return prev + sep + spokenText;
                });
              }}
              currentText={description}
              targetFieldName="คำอธิบายทรัพย์"
            />

            <textarea
              rows={7}
              placeholder="จุดเด่นของทรัพย์ เส้นทางการเดินทาง สถานที่สำคัญใกล้เคียง สิ่งอำนวยความสะดวกในโครงการ... หรือกดปุ่ม '🎙️ พิมพ์ด้วยเสียง' หรือ '✨ ให้ AI ร่างคำบรรยาย 1-Click' ด้านบน"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3.5 text-xs text-gray-900 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden leading-relaxed font-sans"
            />

            <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1">
              <span>จำนวนตัวอักษร: <strong className="font-mono text-navy-950">{description.length}</strong> ตัวอักษร</span>
              {description && (
                <button
                  type="button"
                  onClick={() => setDescription('')}
                  className="text-gray-400 hover:text-red-600 transition-colors"
                >
                  ล้างคำอธิบาย
                </button>
              )}
            </div>
          </div>

          {/* Features Checkboxes */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-2">
              จุดเด่น / สิ่งอำนวยความสะดวก (เลือกได้หลายข้อ)
            </label>
            <div className="flex flex-wrap gap-2">
              {featureOptions.map((feat) => {
                const active = selectedFeatures.includes(feat);
                return (
                  <button
                    key={feat}
                    type="button"
                    onClick={() => toggleFeature(feat)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center space-x-1.5 ${
                      active
                        ? 'bg-navy-950 text-gold-400 border border-navy-900 shadow-xs'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200 border border-transparent'
                    }`}
                  >
                    <div className={`w-3.5 h-3.5 rounded-sm flex items-center justify-center text-[10px] ${
                      active ? 'bg-gold-500 text-navy-950' : 'bg-white border border-gray-300'
                    }`}>
                      {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                    <span>{feat}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Section 4: Property Images (รองรับสูงสุด 100MB พร้อมระบบบีบอัดอัตโนมัติ Full HD) */}
        <div id="section-4-images" className="bg-white rounded-2xl p-6 border border-surface-border shadow-xs space-y-5 scroll-mt-28">
          <div className="border-b border-gray-100 pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-navy-950 text-base flex items-center space-x-2">
                <ImageIcon className="w-4 h-4 text-gold-600" />
                <span>4. รูปภาพทรัพย์</span>
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                เลือกรูปภาพที่มีความคมชัดสูง ระบบจะช่วยบีบอัดให้อัตโนมัติทันทีเพื่อให้เว็บโหลดเร็วและประหยัดพื้นที่
              </p>
            </div>
            <div className="flex items-center space-x-2">

              {images.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setImages([]);
                    setCoverImage('');
                  }}
                  className="text-[11px] font-semibold text-red-600 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 rounded-xl border border-red-200 transition-colors"
                  title="ล้างรูปทั้งหมด"
                >
                  ล้างรูปทั้งหมด
                </button>
              )}
              <span className="text-xs font-bold text-navy-950 bg-gray-100 px-2.5 py-1 rounded-lg">
                {images.length} รูป
              </span>
            </div>
          </div>

          <p className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            รองรับ JPG, PNG และ WebP สูงสุด 100MB ต่อไฟล์ ระบบย่อรูปและใส่ลายน้ำตามที่เลือกให้อัตโนมัติ
          </p>

          {/* Watermark Settings */}
          <div className="bg-navy-950 border border-navy-800 rounded-2xl p-4 text-xs space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-gold-400" />
                <span className="font-bold text-white">ลายน้ำอัตโนมัติ (Watermark)</span>
                <span className="bg-gold-500/20 text-gold-300 text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-gold-500/30">
                  CHANTAKORN PROPERTY
                </span>
              </div>
              <label className="flex items-center space-x-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={watermarkEnabled}
                  onChange={(e) => setWatermarkEnabled(e.target.checked)}
                  className="w-4 h-4 accent-gold-500 cursor-pointer"
                />
                <span className="font-semibold text-gray-300">{watermarkEnabled ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}</span>
              </label>
            </div>
            {watermarkEnabled && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-gray-400 font-medium">ตำแหน่งลายน้ำ:</span>
                {([
                  { value: 'bottom-right', label: '↘ ล่างขวา' },
                  { value: 'bottom-left', label: '↙ ล่างซ้าย' },
                  { value: 'top-right', label: '↗ บนขวา' },
                  { value: 'top-left', label: '↖ บนซ้าย' },
                  { value: 'center', label: '◉ กลางภาพ' },
                ] as const).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setWatermarkPosition(opt.value)}
                    className={`px-3 py-1.5 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                      watermarkPosition === opt.value
                        ? 'bg-gold-500 text-navy-950 shadow-xs'
                        : 'bg-navy-800 text-gray-300 hover:bg-navy-700 border border-navy-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <span className="text-[10px] text-gray-500 w-full sm:w-auto sm:ml-1">
                  ใช้กับรูปที่อัปโหลด/เพิ่มจากลิงก์ครั้งถัดไป — ข้อความลายน้ำ: ชื่อบริษัท + เบอร์ติดต่อ + เว็บไซต์
                </span>
              </div>
            )}
          </div>

          {/* Real-time Compression Progress Indicator */}
          {compressionProgress && (
            <div className="bg-emerald-50 border-2 border-emerald-400 rounded-2xl p-4 text-xs text-emerald-950 space-y-2.5 shadow-xs animate-in fade-in duration-300">
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center space-x-2 text-emerald-950">
                  <Loader2 className="w-4 h-4 text-emerald-600 animate-spin" />
                  <span>กำลังบีบอัดรูปภาพอัตโนมัติ: รูปที่ {compressionProgress.current} จาก {compressionProgress.total}</span>
                </span>
                <span className="text-emerald-800 bg-emerald-200 px-2.5 py-0.5 rounded-full text-xs font-black">
                  {Math.round((compressionProgress.current / compressionProgress.total) * 100)}%
                </span>
              </div>
              <div className="w-full bg-emerald-200 h-2.5 rounded-full overflow-hidden">
                <div 
                  className="bg-emerald-600 h-full transition-all duration-300 rounded-full"
                  style={{ width: `${(compressionProgress.current / compressionProgress.total) * 100}%` }}
                />
              </div>
              {compressionProgress.currentName && (
                <div className="flex flex-wrap items-center justify-between text-[11px] text-emerald-900 pt-0.5 font-medium">
                  <span className="truncate max-w-xs">{compressionProgress.currentName}</span>
                  <span>
                    ขนาด: <strong className="text-gray-700">{compressionProgress.originalSize}</strong> ➔ <strong className="text-emerald-700">{compressionProgress.compressedSize}</strong> (ประหยัด {compressionProgress.percentSaved}%)
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Upload Zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-2xl p-6 text-center transition-all ${
              isDragOver 
                ? 'border-gold-500 bg-gold-50/60' 
                : 'border-gray-300 hover:border-gold-400 bg-gray-50/50 hover:bg-white'
            }`}
          >
            <input
              type="file"
              id="property-image-upload"
              multiple
              accept="image/jpeg,image/png,image/webp,image/jpg"
              onChange={handleFileInputChange}
              disabled={uploadingImages}
              className="sr-only"
            />
            <label
              htmlFor="property-image-upload"
              className="cursor-pointer flex flex-col items-center justify-center space-y-2.5"
            >
              {uploadingImages ? (
                <div className="flex flex-col items-center space-y-2 py-4">
                  <Loader2 className="w-8 h-8 text-gold-600 animate-spin" />
                  <p className="text-xs font-bold text-navy-950">กำลังบีบอัดและปรับคุณภาพรูปภาพ...</p>
                </div>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-full bg-gold-100 text-gold-700 flex items-center justify-center shadow-xs">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-navy-950 bg-gold-100 hover:bg-gold-200 px-4 py-2 rounded-xl transition-colors inline-block shadow-xs">
                      คลิกเลือกไฟล์รูปภาพจากเครื่อง
                    </span>
                    <span className="text-xs text-gray-500 block mt-2">
                      หรือลากไฟล์รูปภาพมาวางที่นี่ (รองรับ JPG, PNG, WebP สูงสุด <strong>100MB ต่อไฟล์</strong> ระบบจะบีบอัดให้อัตโนมัติ)
                    </span>
                  </div>
                </>
              )}
            </label>
          </div>

          {/* URL Input */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              placeholder="วางลิงก์รูปทรัพย์ https://…"
              value={imageUrlInput}
              onChange={(e) => setImageUrlInput(e.target.value)}
              className="min-w-0 flex-1 bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-sm text-gray-900 focus:ring-2 focus:ring-gold-500 outline-hidden"
            />
            <button
              type="button"
              onClick={handleAddImageUrl}
              className="px-4 py-2 bg-navy-950 text-gold-400 rounded-xl text-xs font-bold hover:bg-navy-900 transition-colors shrink-0"
            >
              เพิ่มรูปจากลิงก์
            </button>
          </div>

          {/* Image Gallery */}
          {images.length > 0 && (
            <div className="space-y-2.5 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-navy-950 block">
                  รูปภาพทั้งหมด ({images.length} รูป) — คลิกปุ่มเพื่อตั้งเป็นรูปปกหลัก:
                </span>
                <span className="text-[11px] text-emerald-700 font-semibold flex items-center space-x-1">
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>บีบอัดอัตโนมัติเรียบร้อย</span>
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                {images.map((img, i) => {
                  const isCover = (coverImage === img) || (!coverImage && i === 0);
                  return (
                    <div 
                      key={i} 
                      className={`relative rounded-xl overflow-hidden border-2 transition-all group aspect-[4/3] bg-gray-100 ${
                        isCover ? 'border-gold-500 ring-2 ring-gold-400/40 shadow-md' : 'border-gray-200 hover:border-gray-400'
                      }`}
                    >
                      <StaffPropertyImage
                        src={img} 
                        propertyId={editorPropertyId}
                        alt={`Property ${i + 1}`} 
                        className="object-cover"
                      />
                      
                      {isCover ? (
                        <div className="absolute top-1.5 left-1.5 bg-gold-500 text-navy-950 text-[10px] font-black px-2 py-0.5 rounded-sm shadow-xs flex items-center space-x-1 z-10">
                          <Star className="w-3 h-3 fill-current" />
                          <span>หน้าปก</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCoverImage(img)}
                          className="absolute bottom-1.5 left-1.5 right-1.5 min-h-9 bg-black/75 hover:bg-gold-500 hover:text-navy-950 text-white text-[10px] font-bold py-1 rounded-sm transition-colors text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-400 z-10"
                        >
                          ตั้งเป็นหน้าปก
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemoveImage(i)}
                        title="ลบรูปภาพนี้"
                        className="absolute top-1.5 right-1.5 w-6 h-6 bg-black/75 hover:bg-red-600 text-white rounded-full flex items-center justify-center text-xs transition-colors shadow-sm z-10"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Section 5: Property Video Tour (วิดีโอพาทัวร์อสังหาริมทรัพย์) */}
        <details id="section-5-video" className="group bg-white rounded-2xl p-5 sm:p-6 border border-surface-border shadow-xs scroll-mt-28">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-navy-950 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2"><Video className="h-4 w-4 text-gold-600" />5. วิดีโอพาทัวร์ <span className="text-xs font-normal text-slate-500">(ไม่บังคับ{videoUrl ? ' · เพิ่มแล้ว' : ''})</span></span>
            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <p>วางลิงก์ YouTube, TikTok, Facebook หรือ MP4 หรือแนบคลิปสั้นไม่เกิน 5MB</p>
              {videoUrl && <button type="button" onClick={() => setVideoUrl('')} className="min-h-11 rounded-lg px-3 font-medium text-red-600 hover:bg-red-50">ลบวิดีโอ</button>}
            </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 7 Cols: Video inputs */}
            <div className="lg:col-span-7 space-y-4">
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1.5 flex items-center justify-between">
                  <span>วางลิงก์วิดีโอ (YouTube / TikTok / Facebook / MP4 URL)</span>
                  <span className="text-[10px] text-gray-400 font-normal">ระบบจะตรวจจับอัตโนมัติ</span>
                </label>
                <div className="relative">
                  <input
                    type="url"
                    value={videoUrl.startsWith('data:video/') ? '' : videoUrl}
                    onChange={(e) => setVideoUrl(e.target.value)}
                    placeholder="เช่น https://www.youtube.com/watch?v=... หรือ https://youtu.be/..."
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 pr-24 text-xs text-navy-950 focus:bg-white focus:ring-2 focus:ring-red-500 outline-hidden transition-all shadow-xs"
                  />
                  {videoUrl && !videoUrl.startsWith('data:video/') && (
                    <button
                      type="button"
                      onClick={() => setVideoUrl('')}
                      className="absolute right-2.5 top-2.5 text-xs text-gray-400 hover:text-red-600 px-2 py-1 rounded-sm bg-gray-100 hover:bg-red-50 transition-colors"
                    >
                      ล้างลิงก์
                    </button>
                  )}
                </div>
              </div>

              {/* Or Direct Video File Upload */}
              <div className="pt-2 border-t border-gray-100">
                <span className="block text-xs font-bold text-navy-950 mb-2">
                  หรือเลือกอัปโหลดไฟล์คลิปวิดีโอจากเครื่อง (คลิปสั้นสูงสุด 5MB):
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="file"
                    id="property-video-file-upload"
                    accept="video/mp4,video/webm,video/quicktime,video/ogg"
                    onChange={handleVideoFileUpload}
                    disabled={uploadingVideo}
                    className="sr-only"
                  />
                  <label
                    htmlFor="property-video-file-upload"
                    className="cursor-pointer inline-flex items-center space-x-2 px-4 py-2.5 bg-navy-950 hover:bg-navy-900 text-white rounded-xl text-xs font-bold shadow-xs transition-all"
                  >
                    {uploadingVideo ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-gold-400" />
                        <span>กำลังโหลดไฟล์วิดีโอ...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4 text-gold-400" />
                        <span>เลือกไฟล์วิดีโอจากเครื่อง</span>
                      </>
                    )}
                  </label>

                  {videoUrl.startsWith('data:video/') && (
                    <span className="text-xs text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl flex items-center space-x-1.5">
                      <Check className="w-3.5 h-3.5" />
                      <span>แนบไฟล์วิดีโอจากเครื่องเรียบร้อย</span>
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-gray-500 mt-1.5">
                  รองรับนามสกุล .mp4, .webm, .mov (คลิปสั้นสูงสุด 5MB สำหรับโหมดท้องถิ่น — คลิปเต็มแนะนำอัปโหลด YouTube แล้ววางลิงก์ด้านบน)
                </p>
              </div>
            </div>

            {/* Right 5 Cols: Live Video Preview */}
            <div className="lg:col-span-5">
              <span className="block text-xs font-bold text-navy-950 mb-2">
                ตัวอย่างการแสดงผลวิดีโอ (Live Preview):
              </span>

              {videoUrl ? (
                (() => {
                  const parsed = parseVideoUrl(videoUrl);
                  return (
                    <div className="rounded-2xl overflow-hidden border border-gray-200 bg-black aspect-video shadow-md relative group">
                      {parsed?.type === 'youtube' && parsed.embedUrl && (
                        <iframe
                          src={parsed.embedUrl}
                          title="YouTube Tour Preview"
                          className="w-full h-full border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      )}

                      {parsed?.type === 'direct' && (
                        <video controls preload="metadata" className="w-full h-full object-contain">
                          <source src={parsed.url} />
                          เบราว์เซอร์ไม่รองรับการเล่นวิดีโอนี้
                        </video>
                      )}

                      {(parsed?.type === 'tiktok' || parsed?.type === 'facebook' || parsed?.type === 'other') && (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center text-white bg-slate-900 space-y-2">
                          <Film className="w-8 h-8 text-gold-400" />
                          <p className="text-xs font-bold">{parsed?.title || 'วิดีโอจากแพลตฟอร์มภายนอก'}</p>
                          <a
                            href={parsed?.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] bg-gold-500 text-navy-950 px-3 py-1 rounded-lg font-bold"
                          >
                            เปิดดูวิดีโอ
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : (
                <div className="aspect-video rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50 flex flex-col items-center justify-center p-4 text-center text-gray-400 space-y-2">
                  <Film className="w-8 h-8 text-gray-300" />
                  <p className="text-xs font-medium">ยังไม่มีวิดีโอพาทัวร์</p>
                  <p className="text-[10px] text-gray-400 max-w-xs">
                    วางลิงก์ YouTube หรืออัปโหลดไฟล์วิดีโอเพื่อแสดงตัวอย่างที่นี่
                  </p>
                </div>
              )}
            </div>
          </div>
          </div>
        </details>

        {/* Section 6: Responsible Agent (นายหน้าที่รับผิดชอบทรัพย์นี้ - อ้างอิงจากสมาชิกที่มียศ นายหน้า และ แอดมิน เท่านั้น และให้ใส่วิธีติดต่อของนายหน้าคนนั้นเอง) */}
        <div id="section-6-agent" className="bg-white rounded-2xl p-6 border border-surface-border shadow-xs space-y-5 scroll-mt-28">
          <div className="border-b border-gray-100 pb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-navy-950 text-base flex items-center space-x-2">
              <UserCheck className="w-4 h-4 text-gold-600" />
              <span>6. นายหน้าผู้ดูแล</span>
            </h3>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-200 rounded-full text-[11px] font-bold flex items-center space-x-1">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                <span>จำกัดสิทธิ์: ยศแอดมิน & ยศนายหน้า</span>
              </span>
            </div>
          </div>

          <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-900 leading-relaxed flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">นโยบายช่องทางติดต่อนายหน้าผู้ลงทรัพย์:</p>
              <p className="text-blue-800 text-[11px] mt-0.5">
                {useCloudflarePropertyBackend
                  ? 'ข้อมูลติดต่อใช้จากนายหน้าที่เลือก หากต้องแก้ไข กรุณาให้ผู้ดูแลปรับข้อมูลนายหน้าก่อน'
                  : <>เวลานายหน้าหรือแอดมินท่านใดลงข้อมูลทรัพย์ ให้ใส่ <strong>LINE</strong> และ <strong>Facebook</strong> ของนายหน้าคนนั้นเอง เพื่อให้ผู้ซื้อ/ผู้เช่าสามารถคลิกแชทหรือโทรติดต่อตรงกับนายหน้าผู้ดูแลได้ทันที</>}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 7 cols: Inputs for Agent Contact Channels */}
            <div className="lg:col-span-7 space-y-4">
              {/* Agent Picker */}
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1.5 flex items-center justify-between">
                  <span>เลือกนายหน้าผู้ดูแลประกาศนี้ *</span>
                  <span className="text-[10px] font-normal text-brand-muted">{useCloudflarePropertyBackend ? 'นายหน้าที่ลงทะเบียนสำหรับประกาศ' : 'สมาชิกที่มียศ แอดมิน หรือ นายหน้า เท่านั้น'}</span>
                </label>
                <select
                  value={selectedAgentId}
                  onChange={(e) => handleSelectAgent(e.target.value)}
                  disabled={staffLoading || Boolean(staffError)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs font-bold text-navy-950 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden transition-all shadow-xs"
                >
                  <option value="">{staffLoading ? 'กำลังโหลดรายชื่อนายหน้า...' : 'เลือกนายหน้าผู้ดูแล'}</option>
                  {useCloudflarePropertyBackend && selectedAgentId && !currentAssignedStaff && <option value={selectedAgentId}>นายหน้าเดิมไม่อยู่ในรายชื่อ กรุณาเลือกใหม่</option>}
                  {eligibleStaff.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name} ({staff.catalog_title || (staff.role === 'ADMIN' ? '🛡️ ยศ: แอดมิน' : '👔 ยศ: นายหน้า')}){staff.catalog_public === false ? ' · ไม่แสดงข้อมูลติดต่อสาธารณะ' : ''}
                    </option>
                  ))}
                </select>
                {staffError && <p role="alert" className="mt-2 text-xs text-red-700">{staffError}</p>}
                {selectedCatalogAgent?.catalog_public === false && <p role="status" className="mt-2 text-xs text-amber-800">นายหน้ารายนี้ยังรับผิดชอบประกาศได้ แต่ข้อมูลติดต่อจะไม่แสดงต่อสาธารณะ</p>}
              </div>

              {/* Agent Phone */}
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1.5 flex items-center space-x-1.5">
                  <Phone className="w-3.5 h-3.5 text-gold-600" />
                  <span>เบอร์โทรศัพท์ของนายหน้าผู้ดูแลทรัพย์ *</span>
                </label>
                <input
                  type="tel"
                  value={agentPhone}
                  readOnly={useCloudflarePropertyBackend}
                  onChange={(e) => setAgentPhone(e.target.value)}
                  placeholder="เช่น 081-604-0097 หรือ 082-xxx-xxxx"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-navy-950 focus:bg-white focus:ring-2 focus:ring-gold-500 outline-hidden transition-all"
                />
                <p className="text-[10px] text-gray-500 mt-1">
                  💡 เบอร์โทรนี้จะเชื่อมต่อกับปุ่ม &quot;โทรด่วน&quot; บนหน้ารายละเอียดทรัพย์ให้ลูกค้ากดโทรหาทันที
                </p>
              </div>

              {/* Agent LINE */}
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1.5 flex items-center space-x-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-[#06C755]" />
                  <span>LINE ID หรือ ลิงก์ LINE ของนายหน้าคนนี้ *</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={agentLine}
                    readOnly={useCloudflarePropertyBackend}
                    onChange={(e) => setAgentLine(e.target.value)}
                    placeholder="เช่น @930xzcyi หรือ benz_agent หรือ https://line.me/ti/p/~..."
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 pr-20 text-xs text-navy-950 focus:bg-white focus:ring-2 focus:ring-[#06C755] outline-hidden transition-all"
                  />
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
                    <span className="text-[10px] font-bold bg-[#06C755]/10 text-[#06C755] px-2 py-0.5 rounded-md border border-[#06C755]/30">
                      LINE
                    </span>
                  </div>
                </div>
                <p className="text-[10px] text-gray-500 mt-1">
                  💬 ลูกค้ากดปุ่ม &quot;LINE&quot; ระบบจะเปิดห้องแชทหา LINE ของนายหน้าคนนี้โดยตรง
                </p>
              </div>

              {/* Agent Facebook */}
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1.5 flex items-center space-x-1.5">
                  <Facebook className="w-3.5 h-3.5 text-[#1877F2]" />
                  <span>ลิงก์ Facebook หรือเพจเฟสบุ๊คของนายหน้าคนนี้ *</span>
                </label>
                <div className="relative">
                  <input
                    type="url"
                    value={agentFacebook}
                    readOnly={useCloudflarePropertyBackend}
                    onChange={(e) => setAgentFacebook(e.target.value)}
                    placeholder="เช่น https://www.facebook.com/yourname หรือ ลิงก์เพจเฟสบุ๊ค"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 pr-20 text-xs text-navy-950 focus:bg-white focus:ring-2 focus:ring-[#1877F2] outline-hidden transition-all"
                  />
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
                    <span className="text-[10px] font-bold bg-[#1877F2]/10 text-[#1877F2] px-2 py-0.5 rounded-md border border-[#1877F2]/30">
                      Facebook
                    </span>
                  </div>
                </div>
                <p className="text-[10px] text-gray-500 mt-1">
                  {useCloudflarePropertyBackend ? 'แสดงช่องทางติดต่อจากข้อมูลนายหน้าที่เลือก' : '🌐 เวลานายหน้าคนไหนลงข้อมูล ให้ใส่ Facebook ของตนเอง หรือปล่อยว่างเพื่อใช้ Facebook เพจหลัก'}
                </p>
              </div>

              {/* Publishing & Featured Toggles */}
              <div className="pt-3 border-t border-gray-100 space-y-2.5">
                <label className="flex items-center space-x-2 text-xs font-bold text-navy-950 cursor-pointer">
                  <input 
                    type="checkbox" 
                    checked={published} 
                    onChange={e => setPublished(e.target.checked)} 
                    className="w-4 h-4 rounded-sm text-gold-600 focus:ring-gold-500"
                  />
                  <span>เผยแพร่ประกาศบนเว็บไซต์ทันที (เปิดให้บุคคลทั่วไปเข้าดู)</span>
                </label>

                <label className="flex items-center space-x-2 text-xs font-bold text-navy-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={featured}
                    onChange={(e) => setFeatured(e.target.checked)}
                    className="w-4 h-4 rounded-sm text-gold-600 focus:ring-gold-500"
                  />
                  <span>ตั้งเป็นทรัพย์เด่นประจำหน้าแรก (Featured Property)</span>
                </label>
              </div>
            </div>

            {/* Right 5 cols: Live Preview Card of Agent Contacts as seen on the detail page */}
            <details className="group lg:col-span-5 bg-navy-950 text-white rounded-2xl p-5 border border-navy-800">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-gold-400 [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2"><Eye className="h-4 w-4" />ดูตัวอย่างข้อมูลติดต่อ</span>
                <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              {selectedCatalogAgent?.catalog_public === false && <p className="mt-4 text-xs text-slate-300">ข้อมูลติดต่อนายหน้ารายนี้ไม่แสดงต่อสาธารณะ</p>}
              <div className="mt-4 space-y-4" hidden={selectedCatalogAgent?.catalog_public === false}>
              {/* Agent Profile Header */}
              <div className="flex items-center space-x-3.5">
                <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-navy-800 shrink-0 border-2 border-gold-400 shadow-md">
                  {currentAssignedStaff?.avatar_url || agentPhoto ? (
                    <Image
                      src={currentAssignedStaff?.avatar_url || agentPhoto}
                      alt={currentAssignedStaff?.full_name || 'นายหน้าผู้ดูแล'}
                      fill
                      unoptimized
                      className="object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white font-bold text-2xl">
                      {currentAssignedStaff?.full_name?.charAt(0) || 'A'}
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <h4 className="text-sm font-black text-white">
                    {currentAssignedStaff?.full_name || 'คุณฉันทากร นวลจันทร์ (เบนซ์)'}
                  </h4>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    currentAssignedStaff?.role === 'ADMIN'
                      ? 'bg-gold-500/20 text-gold-300 border border-gold-500/40'
                      : 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                  }`}>
                    {currentAssignedStaff?.catalog_title || (currentAssignedStaff?.role === 'ADMIN' ? '🛡️ ยศ: แอดมิน (Admin)' : '👔 ยศ: นายหน้า (Agent)')}
                  </span>
                  <p className="text-[11px] text-gray-400">
                    {currentAssignedStaff?.role === 'ADMIN' ? 'ผู้ดูแลระบบและที่ปรึกษา' : 'ตัวแทนนายหน้าผู้รับผิดชอบทรัพย์นี้'}
                  </p>
                </div>
              </div>

              {/* Contact Buttons as seen by customers */}
              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <div className="p-2 rounded-xl bg-navy-800/90 border border-navy-700 text-center">
                  <Phone className="w-3.5 h-3.5 text-gold-400 mx-auto mb-1" />
                  <span className="block text-[10px] font-bold text-white">โทร</span>
                  <span className="block text-[9px] text-gray-400 truncate" title={agentPhone}>
                    {agentPhone || '081-604-0097'}
                  </span>
                </div>

                <div className="p-2 rounded-xl bg-[#06C755]/15 border border-[#06C755]/30 text-center">
                  <MessageCircle className="w-3.5 h-3.5 text-[#06C755] mx-auto mb-1" />
                  <span className="block text-[10px] font-bold text-[#06C755]">LINE</span>
                  <span className="block text-[9px] text-gray-300 truncate" title={agentLine}>
                    {agentLine || '@930xzcyi'}
                  </span>
                </div>

                <div className="p-2 rounded-xl bg-[#1877F2]/15 border border-[#1877F2]/30 text-center">
                  <Facebook className="w-3.5 h-3.5 text-[#1877F2] mx-auto mb-1" />
                  <span className="block text-[10px] font-bold text-[#1877F2]">Facebook</span>
                  <span className="block text-[9px] text-gray-300 truncate" title={agentFacebook || 'เพจหลัก'}>
                    {agentFacebook ? 'เฟสนายหน้า' : 'เพจหลัก'}
                  </span>
                </div>
              </div>

              {/* Contact Detail Card */}
              <div className="bg-navy-900/90 rounded-xl p-3 border border-navy-800 text-[11px] space-y-1.5 text-gray-300">
                <div className="flex justify-between items-center text-[10px] text-gold-400 font-bold uppercase tracking-wider pb-1 border-b border-navy-800">
                  <span>ข้อมูลติดต่อที่จะแสดงบนประกาศ</span>
                  <ShieldCheck className="w-3 h-3 text-gold-400" />
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">📞 เบอร์โทร:</span>
                  <span className="font-bold text-white">{agentPhone || '081-604-0097'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">💬 LINE:</span>
                  <span className="font-semibold text-emerald-400 max-w-[140px] truncate">{agentLine || '@930xzcyi'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">🌐 Facebook:</span>
                  <span className="font-semibold text-blue-400 max-w-[140px] truncate">
                    {agentFacebook ? 'ลิงก์เฟสบุ๊คนายหน้า' : 'Chantakorn Property'}
                  </span>
                </div>
              </div>
              </div>
            </details>
          </div>
        </div>

        {/* Section 7: Agent Internal Notes (บันทึกภายในเฉพาะนายหน้า & แอดมิน - ไม่แสดงต่อสาธารณะ) */}
        <details id="section-7-internal-notes" open={Boolean(internalNotes.trim())} className="group bg-amber-50/70 rounded-2xl p-5 sm:p-6 border border-amber-300/80 shadow-xs scroll-mt-28">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
            <h3 className="font-extrabold text-navy-950 text-base flex items-center space-x-2">
              <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0" />
              <span>7. บันทึกภายในทีม</span>
              <span className="px-2.5 py-0.5 bg-amber-200/80 text-amber-950 border border-amber-300 rounded-full text-[11px] font-bold">
                เฉพาะทีมงาน
              </span>
            </h3>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
              <span>{internalNotes.trim() ? 'มีบันทึกแล้ว' : 'เพิ่มบันทึกส่วนตัว (ไม่แสดงบนเว็บ)'}</span>
              <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
            </span>
          </summary>

          <div className="mt-4 pt-4 border-t border-amber-200/80 space-y-3">
            <p className="text-xs text-amber-900 leading-relaxed">
              เก็บข้อมูลเฉพาะทีมงาน เช่น เบอร์เจ้าของจริง ราคาต่ำสุดที่เจ้าของรับได้ หรือเงื่อนไขพิเศษ (ไม่แสดงต่อลูกค้า)
            </p>
            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1.5 flex items-center space-x-1.5">
                <FileText className="w-4 h-4 text-amber-700" />
                <span>บันทึกภายใน</span>
              </label>
              <textarea
                rows={4}
                value={internalNotes}
                onChange={(e) => setInternalNotes(e.target.value)}
                placeholder="เช่น เจ้าของยอมลดราคาได้สุด 3.5 ล้านบาท, สัญญาแต่งตั้งถึง ธ.ค. 2569, กุญแจอยู่ที่นายหน้า..."
                className="w-full bg-white border border-amber-300 rounded-xl p-3.5 text-xs text-navy-950 font-medium focus:ring-2 focus:ring-amber-500 focus:border-transparent outline-hidden transition-all inset-shadow-sm leading-relaxed"
              />
            </div>
          </div>
        </details>

        {/* Sticky Bottom Actions Bar */}
        <div className="sticky bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-40 bg-navy-950/95 backdrop-blur-md rounded-2xl p-3.5 sm:p-4 border border-navy-800 shadow-2xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/properties"
              className="px-4 py-2 rounded-xl border border-navy-700 text-gray-300 hover:text-white text-xs font-bold hover:bg-navy-900 transition-colors"
            >
              ยกเลิก
            </Link>
            <button
              type="button"
              role="switch"
              aria-checked={published}
              onClick={() => setPublished(value => !value)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition-colors ${
                published
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-navy-900 text-slate-300 border-navy-700 hover:border-slate-500'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${published ? 'bg-emerald-400' : 'bg-slate-500'}`} />
              <span>{published ? 'เผยแพร่ขึ้นเว็บ' : 'ฉบับร่าง'}</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={featured}
              onClick={() => setFeatured(value => !value)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition-colors ${
                featured
                  ? 'bg-gold-500/20 text-gold-300 border-gold-500/40'
                  : 'bg-navy-900 text-slate-300 border-navy-700 hover:border-slate-500'
              }`}
            >
              <Sparkles className={`h-3.5 w-3.5 ${featured ? 'text-gold-400' : 'text-slate-500'}`} />
              <span>ทรัพย์เด่น</span>
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 ml-auto">
            {(() => {
              const firstMissing = requiredItems.find(item => !item.isValid);
              return firstMissing ? (
                <button
                  type="button"
                  onClick={() => handleScrollToSection(firstMissing.targetElementId)}
                  className="hidden sm:inline-flex items-center gap-1 rounded-xl bg-amber-500/20 border border-amber-400/30 px-3 py-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
                >
                  <span>ขาด: {firstMissing.label}</span>
                </button>
              ) : null;
            })()}
            <button
              type="submit"
              disabled={submitting}
              className="px-4 sm:px-7 py-2.5 sm:py-3 bg-linear-to-r/srgb from-gold-500 to-gold-400 hover:from-gold-400 hover:to-gold-300 text-navy-950 rounded-xl text-xs font-extrabold shadow-lg transition-all active:scale-95 flex items-center space-x-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังบันทึกข้อมูลทรัพย์...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 fill-navy-950" />
                  <span>{editId ? 'บันทึกการแก้ไข' : published ? 'บันทึกและเผยแพร่' : 'บันทึกฉบับร่าง'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* AI Smart Description Generator Modal */}
        {showAiDescModal && (
          <SmartDescriptionGeneratorModal
            isOpen={showAiDescModal}
            onClose={() => setShowAiDescModal(false)}
            specs={getPropertySpecsForAI()}
            currentDescription={description}
            onApplyDescription={(text, mode) => {
              if (mode === 'append') {
                setDescription(prev => prev ? `${prev}\n\n${text}` : text);
              } else {
                setDescription(text);
              }
              setAiGenSuccessToast('✨ ติดตั้งคำบรรยายจาก AI เรียบร้อยแล้ว!');
              setTimeout(() => setAiGenSuccessToast(null), 5000);
            }}
            onApplyTitle={(newTitle) => {
              setTitle(newTitle);
              handleTitleChange(newTitle);
            }}
          />
        )}
        {/* Property persistence and LINE delivery are separate outcomes. */}
        {createdSuccessData && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4">
            <div ref={savedDialogRef} role="dialog" aria-modal="true" aria-labelledby="property-created-title" className="max-h-[90dvh] w-full max-w-md space-y-5 overflow-y-auto rounded-3xl bg-white p-6 text-center shadow-xl">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
              <div><h2 id="property-created-title" className="text-xl font-bold text-navy-950">{createdSuccessData.published ? 'บันทึกและเผยแพร่ทรัพย์แล้ว' : 'บันทึกฉบับร่างแล้ว'}</h2><p className="mt-2 text-sm text-slate-500">{createdSuccessData.published ? 'ส่งประกาศให้ลูกค้าได้จากหน้าจัดการทรัพย์' : 'ทรัพย์นี้ยังไม่แสดงบนเว็บลูกค้า สามารถกลับมาแก้ไขและเผยแพร่ภายหลัง'}</p></div>
              <div className="rounded-2xl bg-slate-50 p-4 text-left"><p className="text-sm font-medium text-navy-950">{createdSuccessData.title}</p><p className="mt-2 text-sm text-slate-500">{formatPrice(createdSuccessData.price)}</p></div>
              <Link href="/admin/properties" className="admin-primary w-full">{createdSuccessData.published ? 'ไปจัดการทรัพย์และส่ง LINE' : 'ไปหน้ารายการทรัพย์'}</Link>
              {createdSuccessData.published && <Link href={propertyHref(createdSuccessData)} target="_blank" rel="noopener noreferrer" className="admin-secondary w-full"><Eye className="h-4 w-4" />ดูประกาศบนเว็บไซต์</Link>}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}

function EditorRoute() {
  const params = useSearchParams();
  return <PropertyEditor key={JSON.stringify([params?.get('id'), params?.get('inquiryId'), params?.get('photos')])} />;
}

export default function AddPropertyPage() {
  return (
    <Suspense fallback={
      <div className="p-12 text-center space-y-2">
        <Loader2 className="w-8 h-8 text-gold-500 animate-spin mx-auto" />
        <p className="text-xs text-gray-500">กำลังเปิดระบบจัดการทรัพย์...</p>
      </div>
    }>
      <EditorRoute />
    </Suspense>
  );
}
