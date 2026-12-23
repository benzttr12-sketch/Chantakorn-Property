import type { Metadata } from 'next';
import { Prompt } from 'next/font/google';
import './globals.css';
import SiteChrome from '@/components/layout/SiteChrome';

const promptFont = Prompt({
  weight: ['300', '400', '500', '600', '700', '800'],
  subsets: ['thai', 'latin'],
  display: 'swap',
  variable: '--font-prompt',
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://chantakornproperty.com';
const rawIconBasePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').trim();
const iconBasePath = !rawIconBasePath || rawIconBasePath === '51895189zaza' || rawIconBasePath.includes('YOUR_') || rawIconBasePath.includes('your-')
  ? ''
  : (rawIconBasePath.startsWith('/') ? rawIconBasePath : `/${rawIconBasePath}`).replace(/\/+$/, '');
const brandIconUrl = (filename: string) => `${iconBasePath}/${filename}`;

export const metadata: Metadata = {
  title: {
    template: '%s | CHANTAKORN PROPERTY หาดใหญ่ สงขลา',
    default: 'CHANTAKORN PROPERTY | ซื้อ ขาย เช่า ฝากขาย บ้าน ที่ดิน คอนโด หาดใหญ่–สงขลา',
  },
  description: 'ฉันทากร พร็อพเพอร์ตี้ นายหน้าอสังหาริมทรัพย์มืออาชีพในหาดใหญ่-สงขลา บริการรับฝากขาย ฝากเช่า บ้านเดี่ยว ที่ดิน คอนโดมิเนียม อาคารพาณิชย์ และบริการขายฝากจำนอง ดูแลทุกขั้นตอนอย่างจริงใจและโปร่งใส',
  keywords: [
    'บ้านเดี่ยวหาดใหญ่',
    'ที่ดินหาดใหญ่',
    'คอนโดหาดใหญ่',
    'อสังหาริมทรัพย์สงขลา',
    'ฝากขายบ้านหาดใหญ่',
    'เช่าบ้านหาดใหญ่',
    'นายหน้าหาดใหญ่',
    'Chantakorn Property',
    'ฉันทากร พร็อพเพอร์ตี้'
  ],
  authors: [{ name: 'CHANTAKORN PROPERTY' }],
  icons: {
    icon: [
      { url: brandIconUrl('favicon.ico'), type: 'image/x-icon', sizes: '16x16 32x32 48x48' },
      { url: brandIconUrl('favicon-16x16.png'), type: 'image/png', sizes: '16x16' },
      { url: brandIconUrl('favicon-32x32.png'), type: 'image/png', sizes: '32x32' },
      { url: brandIconUrl('favicon.svg'), type: 'image/svg+xml', sizes: 'any' },
    ],
    shortcut: brandIconUrl('favicon.ico'),
    apple: { url: brandIconUrl('apple-touch-icon.png'), type: 'image/png', sizes: '180x180' },
  },
  metadataBase: new URL(siteUrl),
  openGraph: {
    title: 'CHANTAKORN PROPERTY | นายหน้าอสังหาริมทรัพย์ หาดใหญ่–สงขลา',
    description: 'บ้าน • ที่ดิน • คอนโด • อสังหาริมทรัพย์ ครบวงจร ใส่ใจทุกบริการ เราดูแลคุณเหมือนบ้านของเราเอง',
    url: siteUrl,
    siteName: 'CHANTAKORN PROPERTY',
    locale: 'th_TH',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CHANTAKORN PROPERTY | หาดใหญ่–สงขลา',
    description: 'บริการซื้อ ขาย เช่า ฝากขาย อสังหาริมทรัพย์ในหาดใหญ่-สงขลา',
  },
};

const cloudflareApiOrigin = (() => {
  try {
    const raw = (process.env.NEXT_PUBLIC_CLOUDFLARE_API_ORIGIN || '').trim();
    if (!raw) return '';
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.origin : '';
  } catch {
    return '';
  }
})();

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th" data-scroll-behavior="smooth" className={promptFont.variable}>
      <head>
        {cloudflareApiOrigin && (
          <link rel="preconnect" href={cloudflareApiOrigin} crossOrigin="anonymous" />
        )}
      </head>
      <body className={`${promptFont.className} bg-surface-bg text-brand-text flex flex-col min-h-screen antialiased`}>
        <SiteChrome>{children}</SiteChrome>
      </body>
    </html>
  );
}
