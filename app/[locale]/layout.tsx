import type { Metadata } from 'next';
import { Inter, Manrope, Lora } from 'next/font/google';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { GoogleAnalytics } from '@next/third-parties/google';
import { analyticsId } from '@/lib/analytics';
import AssistantLauncher from '@/components/assistant/AssistantLauncher';
import { locales, rtlLocales, type Locale } from '@/i18n';
import '../globals.css';

const inter = Inter({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-inter',
  display: 'swap',
});

const manrope = Manrope({
  // Manrope ships Cyrillic, unlike Syne — so RU headings get real glyphs now too.
  subsets: ['latin', 'cyrillic'],
  variable: '--font-manrope',
  display: 'swap',
});

/* Headline serif for the payment product. Lora has Cyrillic, so RU gets
 * the same editorial voice as EN instead of falling back to a system serif. */
const lora = Lora({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-lora',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
});

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata(
  props: {
    params: Promise<{ locale: string }>;
  }
): Promise<Metadata> {
  const params = await props.params;

  const {
    locale
  } = params;

  const titles: Record<string, string> = {
    en: 'LedgerHound | Crypto Asset Tracing & Blockchain Forensics',
    ru: 'LedgerHound | Трассировка криптоактивов и блокчейн-форензика',
    es: 'LedgerHound | Rastreo de Activos Cripto y Forensia Blockchain',
    zh: 'LedgerHound | 加密资产追踪与区块链取证',
    fr: 'LedgerHound | Traçage d\'Actifs Crypto et Forensique Blockchain',
    ar: 'LedgerHound | تتبع الأصول المشفرة والطب الشرعي للبلوكشين',
  };

  const descriptions: Record<string, string> = {
    en: 'Certified blockchain investigators tracing stolen cryptocurrency for fraud victims, attorneys, and businesses. Court-ready reports. Free case evaluation.',
    ru: 'Сертифицированные блокчейн-следователи для трассировки украденной криптовалюты. Работаем на русском языке. Бесплатная оценка кейса.',
    es: 'Investigadores blockchain certificados que rastrean criptomonedas robadas. Evaluación gratuita del caso.',
    zh: '认证区块链调查员追踪被盗加密货币。法庭就绪报告。免费案例评估。',
    fr: 'Enquêteurs blockchain certifiés traçant les cryptomonnaies volées. Évaluation gratuite du cas.',
    ar: 'محققون معتمدون في البلوكشين لتتبع العملات المشفرة المسروقة. تقييم مجاني للقضية.',
  };

  return {
    title: titles[locale] || titles.en,
    description: descriptions[locale] || descriptions.en,
    metadataBase: new URL('https://www.ledgerhound.vip'),
    verification: {
      other: { 'yandex-verification': ['8f4e048179bfde8c'] },
    },
    // NOTE: Do NOT set alternates.canonical here — it would incorrectly
    // canonicalize ALL child pages to the root URL. Each page must set
    // its own canonical via generateMetadata() or layout.tsx.
  };
}

export default async function LocaleLayout(
  props: {
    children: React.ReactNode;
    params: Promise<{ locale: string }>;
  }
) {
  const params = await props.params;

  const {
    locale
  } = params;

  const {
    children
  } = props;

  if (!locales.includes(locale as Locale)) notFound();

  setRequestLocale(locale);
  // Never on a Vercel Preview; see lib/analytics.ts.
  const gaId = analyticsId(process.env.NEXT_PUBLIC_GA_ID, process.env.VERCEL_ENV);

  const messages = await getMessages();
  const isRtl = rtlLocales.includes(locale as Locale);

  return (
    <html
      lang={locale}
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`${inter.variable} ${manrope.variable} ${lora.variable}`}
    >
      <body className="font-sans antialiased bg-paper text-ink">
        <NextIntlClientProvider messages={messages}>
          {children}
          <AssistantLauncher />
        </NextIntlClientProvider>
        {gaId && <GoogleAnalytics gaId={gaId} />}
      </body>
    </html>
  );
}
