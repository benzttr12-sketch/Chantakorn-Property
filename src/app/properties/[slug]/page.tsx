import PropertyDetailRouteClient from '@/components/properties/PropertyDetailRouteClient';
import { getServerPublicProperty } from '@/lib/server-property-catalog';

export default async function PropertyDetailPage({
  params,
}: {
  params?: Promise<{ slug: string }>;
}) {
  const isStaticExport = process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true';
  const rawSlug = (await params)?.slug || '';
  let decodedSlug = rawSlug;
  try {
    decodedSlug = decodeURIComponent(rawSlug);
  } catch {
    decodedSlug = rawSlug;
  }
  const initialProperty = !isStaticExport && decodedSlug
    ? await getServerPublicProperty(decodedSlug)
    : null;

  return <PropertyDetailRouteClient initialSlug={decodedSlug} initialProperty={initialProperty} />;
}
