import { setRequestLocale, getTranslations } from 'next-intl/server';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AssistantPanel from '@/components/assistant/AssistantPanel';
import { makeMetadata } from '@/lib/metadata';
export async function generateMetadata({params}: {params: Promise<{locale:string}>}) {
  const {locale} = await params, t = await getTranslations({locale, namespace:'assistant'});
  return makeMetadata({locale, path:'/assistant', title:`${t('title')} | LedgerHound`, description:t('intro')});
}
export default async function AssistantPage({params}: {params:Promise<{locale:string}>}) {
  const {locale} = await params; setRequestLocale(locale);
  return <><Navbar /><main className="mx-auto min-h-screen max-w-2xl px-4 pb-16 pt-28"><div className="overflow-hidden rounded-2xl border border-slate-200 shadow-sm"><AssistantPanel /></div></main><Footer /></>;
}
