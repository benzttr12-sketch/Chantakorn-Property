'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { propertyHref } from '@/components/properties/property-link';
import { Heart, Star, MapPin, Bed, Bath, Maximize, Images, ImageOff, ArrowRight, ChevronLeft, ChevronRight, Video, Scale } from 'lucide-react';
import { PropertyCardProps } from '@/lib/types';
import { landLabel } from '@/lib/consignment-input';
import { formatPrice, getPropertyTypeName, getPropertyStatusBadge, formatThaiNumber, formatPropertyCode } from '@/lib/utils';
import { getFavoriteIds, toggleFavoriteId } from '@/lib/store/properties-store';
import { getCompareIds, toggleCompareId } from '@/lib/store/compare-store';
import { toPropertyThumbUrl } from '@/lib/cloudflare-media-url';
import SendToLineButton from '@/components/properties/SendToLineButton';

export default function PropertyCard({
  id,
  title,
  type,
  status,
  price,
  location,
  district,
  province,
  coverImage,
  images = [],
  bedrooms,
  bathrooms,
  landSize,
  usableArea,
  featured = false,
  imagePriority = false,
  video_url,
  slug,
  facingDirection,
  homePreview = false,
}: PropertyCardProps & { homePreview?: boolean }) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const [isFavorite, setIsFavorite] = useState(false);
  const [isComparing, setIsComparing] = useState(false);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const [favoriteFeedback, setFavoriteFeedback] = useState(false);

  useEffect(() => {
    const favs = getFavoriteIds();
    setIsFavorite(favs.includes(id));
    setIsComparing(getCompareIds().includes(id));
    setFavoriteFeedback(false);
    setFailedImages([]);
    setPhotoIndex(0);

    const handleFavUpdate = () => {
      setIsFavorite(getFavoriteIds().includes(id));
    };
    const handleCompareUpdate = () => {
      setIsComparing(getCompareIds().includes(id));
    };

    window.addEventListener('favorites-updated', handleFavUpdate);
    window.addEventListener('compare-updated', handleCompareUpdate);
    return () => {
      window.removeEventListener('favorites-updated', handleFavUpdate);
      window.removeEventListener('compare-updated', handleCompareUpdate);
    };
  }, [id]);

  const handleToggleFav = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const newState = toggleFavoriteId(id);
    setIsFavorite(newState);
    setFavoriteFeedback(newState);
  };

  const handleToggleCompare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const result = toggleCompareId(id);
    setIsComparing(result.added);
    if (result.message) {
      alert(result.message);
    }
  };

  const statusBadge = getPropertyStatusBadge(status);
  const photos = Array.from(new Set([coverImage, ...images])).filter(image => image && !failedImages.includes(image));
  const imageCount = homePreview ? photos.length : images.length || (coverImage ? 1 : 0);
  const current = Math.min(photoIndex, Math.max(0, photos.length - 1));
  const displayImage = photos[current];
  const sizeLabel = homePreview && landSize > 0 && landSize <= 1e9
    ? landLabel(landSize)
    : `${formatThaiNumber(landSize)} ตร.ว.`;
  const displayPrice = homePreview && !price ? 'สอบถามราคา' : formatPrice(price, status);
  const displayLocation = location || `${district}, ${province}`;

  function changePhoto(direction: number) {
    setPhotoIndex(previous => (Math.min(previous, photos.length - 1) + direction + photos.length) % photos.length);
  }

  return (
    <div className="property-card group flex h-full flex-col overflow-hidden rounded-2xl border border-[#e8e3da] bg-white shadow-[0_4px_24px_-14px_rgba(11,31,58,0.2)]">
      {/* Property photos */}
      <div className={`relative w-full overflow-hidden bg-slate-100 image-loading-shimmer ${homePreview ? 'aspect-[3/2] min-h-48' : 'aspect-[4/3]'}`}>
        <Link href={propertyHref({ id, slug })} className="property-card-image-link relative block w-full h-full">
          {displayImage ? (
            <Image
              key={displayImage}
              src={toPropertyThumbUrl(displayImage)}
              alt={homePreview ? `${title} รูปที่ ${current + 1}` : title}
              fill
              unoptimized={displayImage.startsWith('data:')}
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
              className="property-card-image object-cover"
              onError={() => setFailedImages(previous => previous.includes(displayImage) ? previous : [...previous, displayImage])}
              priority={imagePriority && current === 0}
            />
          ) : (
            <span className="flex h-full flex-col items-center justify-center gap-3 bg-slate-100 px-4 text-sm text-slate-500">
              <ImageOff className="h-9 w-9" aria-hidden="true" />
              <span>{imageCount || failedImages.length ? 'ยังแสดงรูปทรัพย์ไม่ได้' : 'ยังไม่มีรูปทรัพย์'}</span>
            </span>
          )}
        </Link>

        {homePreview && photos.length > 1 && (
          <div className="pointer-events-none absolute inset-x-2 top-1/2 z-10 flex -translate-y-1/2 justify-between">
            {([-1, 1] as const).map(direction => {
              const Icon = direction === -1 ? ChevronLeft : ChevronRight;
              return (
                <button
                  key={direction}
                  type="button"
                  aria-label={`${direction === -1 ? 'รูปก่อนหน้า' : 'รูปถัดไป'}ของ${title}`}
                  onClick={() => changePhoto(direction)}
                  className="pointer-events-auto grid size-11 place-items-center rounded-full border border-white/40 bg-[#061f2b]/55 text-white backdrop-blur-sm transition-opacity hover:bg-[#072837] [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
                >
                  <Icon size={20} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}

        {/* Top-Left: Status Badge */}
        <div className={`absolute left-3 top-3 z-10 inline-flex min-h-8 items-center rounded-lg border border-white/70 bg-[#fffdf8]/95 py-1.5 text-xs font-semibold text-navy-950 shadow-sm backdrop-blur-sm ${homePreview ? 'max-w-[calc(100%-8rem)] gap-1.5 px-2.5' : 'gap-2 px-3'}`}>
          {homePreview && featured && <Star className="size-3.5 shrink-0 fill-[#e6b760] text-[#986821]" aria-label="ทรัพย์เด่น" role="img" />}
          <span className="truncate">{homePreview ? `${statusBadge.text} · ${getPropertyTypeName(type)}` : statusBadge.text}</span>
          {featured && !homePreview && <span className="border-l border-[#d6b77b]/60 pl-2 text-[#755929]">ทรัพย์เด่น</span>}
        </div>

        {/* Top-Right: Compare & Favorite Buttons */}
        <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleCompare}
            aria-label={isComparing ? 'ยกเลิกการเปรียบเทียบ' : 'เลือกเปรียบเทียบ'}
            aria-pressed={isComparing}
            title={isComparing ? 'คลิกเพื่อนำออกจากการเปรียบเทียบ' : 'คลิกเพื่อเลือกเปรียบเทียบ (สูงสุด 4 หลัง)'}
            className={`property-card-control flex size-11 cursor-pointer items-center justify-center rounded-full shadow-sm backdrop-blur-sm ${
              isComparing
                ? 'bg-navy-950 text-[#efe3cb] ring-2 ring-[#d6b77b] font-bold'
                : 'bg-white/95 text-navy-800 hover:bg-[#f5eedf] hover:text-navy-950'
            }`}
          >
            <Scale className={`w-4 h-4 ${isComparing ? 'stroke-[2.5]' : 'stroke-[2]'}`} />
          </button>

          <button
            type="button"
            onClick={handleToggleFav}
            aria-label={isFavorite ? 'ลบออกจากรายการโปรด' : 'บันทึกในรายการโปรด'}
            aria-pressed={isFavorite}
            className="property-card-control flex size-11 cursor-pointer items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-sm backdrop-blur-sm hover:bg-white hover:text-red-500"
          >
            <span className={`inline-flex ${favoriteFeedback ? 'favorite-pop' : ''}`} onAnimationEnd={() => setFavoriteFeedback(false)}>
              <Heart
                aria-hidden="true"
                className={`w-5 h-5 transition-colors ${
                  isFavorite ? 'fill-red-500 text-red-500' : 'text-slate-600 stroke-[2]'
                }`}
              />
            </span>
          </button>
        </div>

        <div className={`pointer-events-none absolute bottom-3 left-3 right-3 z-10 flex justify-between gap-2 text-xs text-white ${homePreview ? 'items-end' : 'items-center'}`}>
          {homePreview && (
            <div className="min-w-0 pl-1">
              <p className="text-[clamp(1.125rem,5.5vw,1.5rem)] font-semibold leading-tight tracking-tight tabular-nums [overflow-wrap:anywhere]">
                {displayPrice}
              </p>
              <p className="mt-1 flex items-center gap-1.5 font-medium sm:text-sm" title={displayLocation}>
                <MapPin className="size-4 shrink-0 text-[#ffda94]" aria-hidden="true" />
                <span className="truncate">{displayLocation}</span>
              </p>
            </div>
          )}
          <div className={homePreview ? 'flex shrink-0 flex-col items-end gap-1' : 'flex items-center space-x-1.5'}>
            <span className="flex items-center gap-1.5 rounded-md bg-navy-950/60 px-2 py-1 font-medium backdrop-blur-sm">
              <Images className="h-3.5 w-3.5 text-[#efe3cb]" aria-hidden="true" />
              {homePreview && imageCount ? (
                <span aria-live="polite" aria-atomic="true" className="tabular-nums">{current + 1} / {imageCount}</span>
              ) : <span>{imageCount} รูป</span>}
            </span>
            {video_url && (
              <span className="flex items-center gap-1 rounded-md bg-navy-950/60 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                <Video className="w-3 h-3 text-white" />
                <span>วิดีโอ</span>
              </span>
            )}
          </div>
          {!homePreview && (
            <span className="shrink-0 rounded-md bg-navy-950/60 px-2 py-1 font-mono text-[10px] tracking-wide text-white/90 backdrop-blur-sm">
              {formatPropertyCode(id)}
            </span>
          )}
        </div>

        {/* Subtle Scrim */}
        <div className={`pointer-events-none absolute inset-0 ${homePreview ? 'bg-[linear-gradient(0deg,rgba(3,20,31,0.96),rgba(3,20,31,0.75)_22%,transparent_52%)]' : 'bg-linear-to-t/srgb from-black/40 via-transparent to-black/10'}`} />
      </div>

      {/* Card Content */}
      <div className={`flex grow flex-col justify-between bg-white ${homePreview ? 'p-4' : 'p-5'}`}>
        <div>
          {/* Location & Facing Direction */}
          <div className="mb-3 flex items-center justify-between text-xs text-slate-600">
            {homePreview ? (
              <span className="font-mono text-[11px] tracking-wide text-[#6f562a]">{formatPropertyCode(id)}</span>
            ) : (
              <div className="mr-2 flex items-center truncate">
                <MapPin className="mr-1.5 h-3.5 w-3.5 shrink-0 text-[#93713b]" aria-hidden="true" />
                <span className="truncate font-medium">{displayLocation}</span>
              </div>
            )}
            {facingDirection && (
              <span className="flex shrink-0 items-center gap-1 rounded-md border border-[#e8dfcf] bg-[#faf7f0] px-2 py-0.5 text-[10px] font-medium text-[#755929]">
                <span>☯</span>
                <span>{facingDirection}</span>
              </span>
            )}
          </div>

          {/* Title */}
          <Link href={propertyHref({ id, slug })} className="block group/link">
            <h3 className="min-h-[50px] text-base font-semibold leading-relaxed text-navy-950 transition-colors line-clamp-2 group-hover/link:text-[#755929]">
              {title}
            </h3>
          </Link>

          {!homePreview && (
            <div className="mb-4 mt-3">
              <span className="text-xl font-semibold tracking-tight text-navy-950 tabular-nums sm:text-2xl">
                {displayPrice}
              </span>
            </div>
          )}
        </div>

        {/* Specs Bar */}
        <div>
          <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-[#eee9e0] pt-3 text-xs font-medium text-slate-600 ${homePreview ? 'mt-4' : ''}`}>
            {bedrooms > 0 ? (
              <div className="flex items-center space-x-1" title={`${bedrooms} ห้องนอน`}>
                <Bed className="w-4 h-4 text-slate-800" />
                <span>{bedrooms} นอน</span>
              </div>
            ) : (
              landSize > 0 && (
                <div className="flex items-center space-x-1" title="ขนาดที่ดิน">
                  <Maximize className="w-4 h-4 text-slate-800" />
                  <span>{sizeLabel}</span>
                </div>
              )
            )}

            {bathrooms > 0 && (
              <div className="flex items-center space-x-1" title={`${bathrooms} ห้องน้ำ`}>
                <Bath className="w-4 h-4 text-slate-800" />
                <span>{bathrooms} น้ำ</span>
              </div>
            )}

            {usableArea > 0 ? (
              <div className="flex items-center space-x-1" title="พื้นที่ใช้สอย">
                <Maximize className="w-4 h-4 text-slate-800" />
                <span>{formatThaiNumber(usableArea)} ตร.ม.</span>
              </div>
            ) : landSize > 0 && bedrooms > 0 ? (
              <div className="flex items-center space-x-1" title="ขนาดที่ดิน">
                <Maximize className="w-4 h-4 text-slate-800" />
                <span>{sizeLabel}</span>
              </div>
            ) : null}
          </div>

          {/* Action CTA */}
          <div className="mt-4 pt-1 grid grid-cols-2 gap-2">
            <Link
              href={propertyHref({ id, slug })}
              className="property-card-cta group/btn flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-navy-950 bg-navy-950 px-3 py-2.5 text-xs font-semibold text-[#efe3cb] transition-colors duration-200 hover:border-navy-800 hover:bg-navy-800"
            >
              <span>ดูรายละเอียด</span>
              <ArrowRight className="property-card-arrow h-3.5 w-3.5 text-[#d6b77b]" aria-hidden="true" />
            </Link>

            <SendToLineButton
              property={{
                id,
                title,
                price,
                status,
                district,
                province,
                slug
              }}
              variant="card"
              className="min-h-11"
              label="ส่งทาง LINE"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
