import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import { Geist, Geist_Mono } from 'next/font/google';
import { PinLockGate } from '@/components/PinLockGate';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'Udhaar Book (उधार बुक) — Smart Credit Ledger',
  description:
    'Mobile-first Hinglish smart credit ledger with grace period, late-payment interest, WhatsApp receipts, and UPI pay links.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'UdhaarBook',
  },
  icons: {
    apple: '/logo.jpg',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#0f766e',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-slate-50 text-slate-900`}
      >
        <div className="mx-auto min-h-screen max-w-md bg-white shadow-sm pb-20">
          <Suspense fallback={null}>
            <PinLockGate>{children}</PinLockGate>
          </Suspense>
        </div>
      </body>
    </html>
  );
}
