import type { BlogArticleTranslations } from "./schema";
import {
  BLOG_LOCALES,
  assertTranslations,
} from "@/lib/blog/article-validation";
import { sourceJson } from "./renderer";

export function renderPageFile(
  translations: BlogArticleTranslations,
  componentName: string,
  publicationId = "",
): string {
  assertTranslations(translations);
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(componentName))
    throw new Error("Invalid component name");
  const metadata = Object.fromEntries(
    BLOG_LOCALES.map((loc) => [
      loc,
      {
        title: translations[loc].title,
        date: translations[loc].date,
        readMinutes: translations[loc].readMinutes,
        category: translations[loc].category,
        sections: translations[loc].sections.map((s) => ({
          id: s.id,
          heading: s.heading,
        })),
      },
    ]),
  );
  return `import Link from 'next/link';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import BlogShare from '@/components/blog/BlogShare';
import { blogUI, type BlogLocale } from '@/lib/blog-translations';
import { formatBlogDate, categoryKey } from '@/lib/blog/format-blog-meta';
import { getRelatedPosts } from '@/lib/blog/get-related-posts';
${BLOG_LOCALES.map((l) => `import Content${l} from './content/${l}';`).join("\n")}
const content = {${BLOG_LOCALES.map((l) => `${l}: Content${l}`).join(",")}};
const metadata = ${sourceJson(metadata)} as const;
export default async function ${componentName}({ params }: { params: Promise<{locale:string}> }) {
  const {locale:raw}=await params;
  const locale=(raw in metadata ? raw : 'en') as BlogLocale;
  setRequestLocale(locale);
  const t=await getTranslations({locale,namespace:'blog'});
  const base=locale==='en'?'':'/'+locale;
  const info=metadata[locale]; const Content=content[locale]; const ui=blogUI[locale];
  return <><Navbar/><main className="mx-auto max-w-4xl px-4 pb-16 pt-32" data-blog-publication={${sourceJson(publicationId)}}>
    <nav><Link href={base+'/blog'}>{ui.blog}</Link></nav>
    <h1 className="my-5 font-display text-4xl font-bold">{info.title}</h1>
    <p className="mb-5 text-sm text-slate-500">{ui.author} · {formatBlogDate(info.date,locale)} · {t('category_'+categoryKey(info.category))} · {t('min_read',{count:info.readMinutes})}</p>
    <BlogShare title={info.title}/>
    <nav aria-label="Article sections" className="my-8 rounded-xl border p-5"><ul>{info.sections.map(s=><li key={s.id}><a href={'#'+s.id}>{s.heading}</a></li>)}</ul></nav>
    <Content base={base}/><p className="mt-6 text-sm text-slate-500">{ui.legalNote}</p>
    <aside className="mt-10 border-t pt-6"><h2 className="text-xl font-bold">{ui.relatedArticles}</h2><ul>{getRelatedPosts(${sourceJson(translations.en.slug)},locale).map(post=><li key={post.slug}><Link href={base+'/blog/'+post.slug}>{post.title}</Link></li>)}</ul></aside>
  </main><Footer/></>;
}
`;
}
export function renderLayoutFile(
  translations: BlogArticleTranslations,
): string {
  assertTranslations(translations);
  const metadata = Object.fromEntries(
    BLOG_LOCALES.map((loc) => [
      loc,
      {
        title: translations[loc].metaTitle,
        description: translations[loc].metaDescription,
        keywords: translations[loc].keywords,
      },
    ]),
  );
  return `import { makeMetadata } from '@/lib/metadata';
const metadata=${sourceJson(metadata)};
export async function generateMetadata({params}:{params:Promise<{locale:string}>}) {
  const {locale}=await params;
  const data=metadata[locale as keyof typeof metadata] || metadata.en;
  return makeMetadata({locale,path:${sourceJson("/blog/" + translations.en.slug)},...data});
}
export default function Layout({children}:{children:React.ReactNode}) {return children;}
`;
}
