'use client';

import { useState } from 'react';
import Image from 'next/image';
import { ImageOff } from 'lucide-react';
import type { Property } from '@/lib/types';

export default function ListingThumbnail({ property, sizes }: { property: Property; sizes: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const photo = [property.cover_image, ...(property.images || [])]
    .find(url => typeof url === 'string' && url.trim() && !failed.includes(url));
  if (!photo) {
    return (
      <span role="img" aria-label="ไม่มีรูปทรัพย์ที่แสดงได้" className="absolute inset-0 grid place-items-center bg-slate-100 text-slate-500">
        <ImageOff className="size-5" aria-hidden="true" />
      </span>
    );
  }
  return (
    <Image key={photo} src={photo} alt={property.title} fill sizes={sizes}
      referrerPolicy="no-referrer" className="object-cover"
      onError={() => setFailed(previous => previous.includes(photo) ? previous : [...previous, photo])} />
  );
}
