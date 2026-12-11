import type { BlogArticle } from "./schema";
import { assertArticle } from "@/lib/blog/article-validation";
/** Data is serialized as JSON, never inserted into a template literal or JSX source. */
export function sourceJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
export function renderContentFile(
  article: BlogArticle,
  componentName: string,
): string {
  assertArticle(article);
  if (!/^Content(?:En|Ru|Es|Zh|Fr|Ar)$/.test(componentName))
    throw new Error("Invalid component name");
  return `import ArticleContent from '@/components/blog/ArticleContent';
import type { BlogArticle } from '@/lib/blog-render/schema';
const article: BlogArticle = ${sourceJson(article)};
export default function ${componentName}({ base }: { base: string }) {
  return <ArticleContent article={article} base={base} />;
}
`;
}
export function contentComponentName(locale: string): string {
  return (
    "Content" + locale.charAt(0).toUpperCase() + locale.slice(1).toLowerCase()
  );
}
