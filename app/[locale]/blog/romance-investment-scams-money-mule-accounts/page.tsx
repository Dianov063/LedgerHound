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
const metadata = {"en":{"title":"Romance and Investment Scams: How Money Moves Through Other People's Accounts","date":"2026-12-11","readMinutes":3,"category":"Education","sections":[{"id":"how-the-flow-works","heading":"Ask who receives the money"},{"id":"oregon-case","heading":"Oregon: extradition news in 2026, transfers alleged in 2020"},{"id":"massachusetts-case","heading":"Massachusetts: a conviction, and a separate scam"},{"id":"what-to-do","heading":"What to do before you send, and after"},{"id":"collection-invitation","heading":"Help build the complaint database"}]},"ru":{"title":"Романтические и инвестиционные мошенничества: как деньги проходят через чужие счета","date":"2026-12-11","readMinutes":3,"category":"Education","sections":[{"id":"how-the-flow-works","heading":"Спросите, кто получает деньги"},{"id":"oregon-case","heading":"Орегон: новость об экстрадиции в 2026 году, предполагаемые переводы в 2020 году"},{"id":"massachusetts-case","heading":"Массачусетс: обвинительный приговор и отдельное мошенничество"},{"id":"what-to-do","heading":"Что делать перед отправкой и после неё"},{"id":"collection-invitation","heading":"Помогите создать базу жалоб"}]},"es":{"title":"Estafas románticas y de inversión: cómo el dinero circula por cuentas de otras personas","date":"2026-12-11","readMinutes":3,"category":"Education","sections":[{"id":"how-the-flow-works","heading":"Pregunte quién recibe el dinero"},{"id":"oregon-case","heading":"Oregón: noticia de extradición en 2026, transferencias presuntamente realizadas en 2020"},{"id":"massachusetts-case","heading":"Massachusetts: una condena y una estafa distinta"},{"id":"what-to-do","heading":"Qué hacer antes de enviar y después"},{"id":"collection-invitation","heading":"Ayude a construir la base de datos de denuncias"}]},"zh":{"title":"恋爱与投资诈骗：资金如何通过他人账户流转","date":"2026-12-11","readMinutes":3,"category":"Education","sections":[{"id":"how-the-flow-works","heading":"问清楚是谁在收款"},{"id":"oregon-case","heading":"俄勒冈州：2026年的引渡消息，2020年涉嫌的转账"},{"id":"massachusetts-case","heading":"马萨诸塞州：一项定罪，以及另一起诈骗"},{"id":"what-to-do","heading":"付款前该做什么，付款后该做什么"},{"id":"collection-invitation","heading":"帮助建立投诉数据库"}]},"fr":{"title":"Arnaques sentimentales et à l'investissement : comment l'argent circule via les comptes d'autres personnes","date":"2026-12-11","readMinutes":3,"category":"Education","sections":[{"id":"how-the-flow-works","heading":"Demandez qui reçoit l'argent"},{"id":"oregon-case","heading":"Oregon : actualité d'extradition en 2026, transferts allégués en 2020"},{"id":"massachusetts-case","heading":"Massachusetts : une condamnation, et une arnaque distincte"},{"id":"what-to-do","heading":"Que faire avant d'envoyer, et après"},{"id":"collection-invitation","heading":"Aidez à construire la base de signalements"}]},"ar":{"title":"عمليات الاحتيال الرومانسية والاستثمارية: كيف تنتقل الأموال عبر حسابات أشخاص آخرين","date":"2026-12-11","readMinutes":3,"category":"Education","sections":[{"id":"how-the-flow-works","heading":"اسأل من يستلم المال"},{"id":"oregon-case","heading":"أوريغون: أخبار تسليم في 2026، وتحويلات مزعومة في 2020"},{"id":"massachusetts-case","heading":"ماساتشوستس: إدانة، وعملية احتيال منفصلة"},{"id":"what-to-do","heading":"ما يجب فعله قبل الإرسال وبعده"},{"id":"collection-invitation","heading":"ساعد في بناء قاعدة بيانات الشكاوى"}]}} as const;
export default async function BlogArticlePage({ params }: { params: Promise<{locale:string}> }) {
  const {locale:raw}=await params;
  const locale=(raw in metadata ? raw : 'en') as BlogLocale;
  setRequestLocale(locale);
  const t=await getTranslations({locale,namespace:'blog'});
  const base=locale==='en'?'':'/'+locale;
  const info=metadata[locale]; const Content=content[locale]; const ui=blogUI[locale];
  return <><Navbar/><main className="mx-auto max-w-4xl px-4 pb-16 pt-32" data-blog-publication={"745f0d6c-9ce1-4a77-b706-f78ccce394e7"}>
    <nav><Link href={base+'/blog'}>{ui.blog}</Link></nav>
    <h1 className="my-5 font-display text-4xl font-bold">{info.title}</h1>
    <p className="mb-5 text-sm text-slate-500">{ui.author} · {formatBlogDate(info.date,locale)} · {t('category_'+categoryKey(info.category))} · {t('min_read',{count:info.readMinutes})}</p>
    <BlogShare title={info.title}/>
    <nav aria-label="Article sections" className="my-8 rounded-xl border p-5"><ul>{info.sections.map(s=><li key={s.id}><a href={'#'+s.id}>{s.heading}</a></li>)}</ul></nav>
    <Content base={base}/><p className="mt-6 text-sm text-slate-500">{ui.legalNote}</p>
    <aside className="mt-10 border-t pt-6"><h2 className="text-xl font-bold">{ui.relatedArticles}</h2><ul>{getRelatedPosts("romance-investment-scams-money-mule-accounts",locale).map(post=><li key={post.slug}><Link href={base+'/blog/'+post.slug}>{post.title}</Link></li>)}</ul></aside>
  </main><Footer/></>;
}
