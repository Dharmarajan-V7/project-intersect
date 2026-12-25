import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Field Visit App — Tamil Nadu iPhone Distribution',
  description: 'Mobile-first BDM field visit app and manager console.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0f172a',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f6f7f9] text-slate-900">{children}</body>
    </html>
  );
}
