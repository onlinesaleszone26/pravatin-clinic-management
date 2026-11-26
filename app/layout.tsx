import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, Public_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const publicSans = Public_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Pravaclin — Multi-Tenant Clinic Management SaaS',
  description:
    'Complete multi-tenant clinic management platform for patient records, doctor schedules, appointments, digital prescriptions, diagnostic labs, pharmacy, and billing.',
  icons: {
    icon: '/assets/pravaclin-logo.jpg',
    apple: '/assets/pravaclin-logo.jpg',
  },
  openGraph: {
    title: 'Pravaclin — Multi-Tenant Clinic Management SaaS',
    description:
      'Complete multi-tenant clinic management platform for patient records, doctor schedules, appointments, digital prescriptions, diagnostic labs, pharmacy, and billing.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Pravaclin — Multi-Tenant Clinic Management SaaS',
    description:
      'Multi-tenant healthcare operations platform for clinics, diagnostic centers, and medical chambers.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${publicSans.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body
        className="font-sans antialiased bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 selection:bg-emerald-600/20 selection:text-emerald-900 dark:selection:text-emerald-100"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
