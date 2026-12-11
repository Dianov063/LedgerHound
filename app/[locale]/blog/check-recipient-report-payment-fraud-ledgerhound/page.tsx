import Link from 'next/link';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import BlogShare from '@/components/blog/BlogShare';
import { blogUI, type BlogLocale } from '@/lib/blog-translations';
import { formatBlogDate, categoryKey } from '@/lib/blog/format-blog-meta';
import { getRelatedPosts } from '@/lib/blog/get-related-posts';
import Contenten from './content/en';
import Contentru from './content/ru';
import Contentes from './content/es';
import Contentzh from './content/zh';
import Contentfr from './content/fr';
import Contentar from './content/ar';
const content = {en: Contenten,ru: Contentru,es: Contentes,zh: Contentzh,fr: Contentfr,ar: Contentar};
const metadata = {"en":{"title":"Before You Pay: Check a Recipient and Report Fraud with LedgerHound","date":"2026-12-11","readMinutes":4,"category":"Guide","sections":[{"id":"before-paying","heading":"Start with the recipient details"},{"id":"search-options","heading":"Choose how broadly to search"},{"id":"results","heading":"Read warnings and missing results carefully"},{"id":"reporting","heading":"Submit an accurate complaint"},{"id":"privacy","heading":"Keep sensitive credentials out"},{"id":"next-steps","heading":"Know what this report does"}]},"ru":{"title":"Прежде чем платить: проверьте получателя и сообщите о мошенничестве с помощью LedgerHound","date":"2026-12-11","readMinutes":4,"category":"Guide","sections":[{"id":"before-paying","heading":"Начните с данных получателя"},{"id":"search-options","heading":"Выберите, насколько широко искать"},{"id":"results","heading":"Внимательно читайте предупреждения и учитывайте отсутствие результатов"},{"id":"reporting","heading":"Подайте точную жалобу"},{"id":"privacy","heading":"Не указывайте конфиденциальные учётные данные"},{"id":"next-steps","heading":"Понимайте, что даёт эта жалоба"}]},"es":{"title":"Antes de pagar: verifica a un destinatario y reporta fraude con LedgerHound","date":"2026-12-11","readMinutes":4,"category":"Guide","sections":[{"id":"before-paying","heading":"Empieza por los datos del destinatario"},{"id":"search-options","heading":"Elige con qué amplitud buscar"},{"id":"results","heading":"Lee con atención las advertencias y los resultados ausentes"},{"id":"reporting","heading":"Presenta una denuncia precisa"},{"id":"privacy","heading":"Mantén fuera las credenciales sensibles"},{"id":"next-steps","heading":"Conoce qué hace esta denuncia"}]},"zh":{"title":"付款前须知：使用 LedgerHound 核查收款方并举报欺诈","date":"2026-12-11","readMinutes":4,"category":"Guide","sections":[{"id":"before-paying","heading":"从收款方信息入手"},{"id":"search-options","heading":"选择搜索范围"},{"id":"results","heading":"仔细阅读警告和无结果的情况"},{"id":"reporting","heading":"提交准确的投诉"},{"id":"privacy","heading":"不要包含敏感凭证"},{"id":"next-steps","heading":"了解这份举报的作用"}]},"fr":{"title":"Avant de payer : vérifier un destinataire et signaler une fraude avec LedgerHound","date":"2026-12-11","readMinutes":4,"category":"Guide","sections":[{"id":"before-paying","heading":"Commencez par les coordonnées du destinataire"},{"id":"search-options","heading":"Choisissez l'étendue de la recherche"},{"id":"results","heading":"Lisez attentivement les avertissements et l'absence de résultat"},{"id":"reporting","heading":"Soumettez une plainte précise"},{"id":"privacy","heading":"Ne communiquez pas d'identifiants sensibles"},{"id":"next-steps","heading":"Sachez ce que fait ce signalement"}]},"ar":{"title":"قبل أن تدفع: تحقق من المستلم وأبلغ عن الاحتيال مع LedgerHound","date":"2026-12-11","readMinutes":4,"category":"Guide","sections":[{"id":"before-paying","heading":"ابدأ ببيانات المستلم"},{"id":"search-options","heading":"اختر نطاق البحث"},{"id":"results","heading":"اقرأ التحذيرات والنتائج الغائبة بعناية"},{"id":"reporting","heading":"قدّم شكوى دقيقة"},{"id":"privacy","heading":"أبعد بيانات الاعتماد الحساسة"},{"id":"next-steps","heading":"اعرف ما تفعله هذه الشكوى"}]}} as const;
export default async function BlogArticlePage({ params }: { params: Promise<{locale:string}> }) {
  const {locale:raw}=await params;
  const locale=(raw in metadata ? raw : 'en') as BlogLocale;
  setRequestLocale(locale);
  const t=await getTranslations({locale,namespace:'blog'});
  const base=locale==='en'?'':'/'+locale;
  const info=metadata[locale]; const Content=content[locale]; const ui=blogUI[locale];
  return <><Navbar/><main className="mx-auto max-w-4xl px-4 pb-16 pt-32" data-blog-publication={"c0bb81db-5e13-47ea-8611-8840e33b9714"}>
    <nav><Link href={base+'/blog'}>{ui.blog}</Link></nav>
    <h1 className="my-5 font-display text-4xl font-bold">{info.title}</h1>
    <p className="mb-5 text-sm text-slate-500">{ui.author} · {formatBlogDate(info.date,locale)} · {t('category_'+categoryKey(info.category))} · {t('min_read',{count:info.readMinutes})}</p>
    <BlogShare title={info.title}/>
    <nav aria-label="Article sections" className="my-8 rounded-xl border p-5"><ul>{info.sections.map(s=><li key={s.id}><a href={'#'+s.id}>{s.heading}</a></li>)}</ul></nav>
    <Content base={base}/><p className="mt-6 text-sm text-slate-500">{ui.legalNote}</p>
    <aside className="mt-10 border-t pt-6"><h2 className="text-xl font-bold">{ui.relatedArticles}</h2><ul>{getRelatedPosts("check-recipient-report-payment-fraud-ledgerhound",locale).map(post=><li key={post.slug}><Link href={base+'/blog/'+post.slug}>{post.title}</Link></li>)}</ul></aside>
  </main><Footer/></>;
}
