/**
 * Single source of truth for blog post metadata.
 * Used by:
 *   - app/[locale]/blog/page.tsx (blog index listing)
 *   - lib/blog/get-related-posts.ts (related articles on individual posts)
 *   - app/sitemap.ts (sitemap entries for blog posts)
 *
 * When adding a new post:
 *   1. Create app/[locale]/blog/<slug>/page.tsx + content/{en,ru,...}.tsx
 *   2. Add an entry here at the TOP of the array (newest first)
 *   3. Sitemap and related-posts pick it up automatically
 *
 * FIELD CONVENTIONS:
 *   - date:         ISO date string (YYYY-MM-DD). Localized at render time
 *                   via Intl.DateTimeFormat. Never store human-formatted dates.
 *   - readMinutes:  integer minutes. Localized at render time as
 *                   t('blog.min_read', {count: readMinutes}).
 *   - category:     One of 4 fixed values. Localized via t('blog.category_*').
 */

export interface BlogPostMeta {
  locales?: Partial<Record<string, { title: string; excerpt: string }>>;
  publicationId?: string;
  contentHash?: string;
  slug: string;
  category: 'Guide' | 'Case Study' | 'Legal' | 'Education';
  title: string;
  excerpt: string;
  date: string;          // ISO YYYY-MM-DD, e.g. "2026-05-05"
  readMinutes: number;   // integer minutes, e.g. 9
  featured?: boolean;
}

export const BLOG_POSTS: BlogPostMeta[] = [
  {"slug":"romance-investment-scams-money-mule-accounts","category":"Education","title":"Romance and Investment Scams: How Money Moves Through Other People's Accounts","excerpt":"Two November 2026 case updates show why the identity of a recipient and the origin of funds deserve attention. Learn what happened and how to contribute an accurate complaint.","date":"2026-12-11","readMinutes":3,"featured":true,"publicationId":"745f0d6c-9ce1-4a77-b706-f78ccce394e7","contentHash":"23468c28797a7d8482e52f8be3b16efffb9b93e0b24083fefd8993f796dde0de","locales":{"en":{"title":"Romance and Investment Scams: How Money Moves Through Other People's Accounts","excerpt":"Two November 2026 case updates show why the identity of a recipient and the origin of funds deserve attention. Learn what happened and how to contribute an accurate complaint."},"ru":{"title":"Романтические и инвестиционные мошенничества: как деньги проходят через чужие счета","excerpt":"Два обновления по делам за ноябрь 2026 года показывают, почему личность получателя и происхождение средств заслуживают внимания. Узнайте, что произошло, и как подать точную жалобу."},"es":{"title":"Estafas románticas y de inversión: cómo el dinero circula por cuentas de otras personas","excerpt":"Dos actualizaciones de casos de noviembre de 2026 muestran por qué la identidad de un destinatario y el origen de los fondos merecen atención. Conozca qué ocurrió y cómo aportar una denuncia precisa."},"zh":{"title":"恋爱与投资诈骗：资金如何通过他人账户流转","excerpt":"2026年11月的两则案件更新说明了为什么收款人身份和资金来源值得关注。了解发生了什么，以及如何提交准确的投诉。"},"fr":{"title":"Arnaques sentimentales et à l'investissement : comment l'argent circule via les comptes d'autres personnes","excerpt":"Deux mises à jour de dossiers de novembre 2026 montrent pourquoi l'identité d'un destinataire et l'origine des fonds méritent attention. Découvrez ce qui s'est passé et comment contribuer avec un signalement exact."},"ar":{"title":"عمليات الاحتيال الرومانسية والاستثمارية: كيف تنتقل الأموال عبر حسابات أشخاص آخرين","excerpt":"تحديثان لقضيتين في نوفمبر 2026 يوضحان لماذا تستحق هوية المستلم ومصدر الأموال الانتباه. تعرّف على ما حدث وكيف تقدّم شكوى دقيقة."}}},
  {"slug":"check-recipient-report-payment-fraud-ledgerhound","category":"Guide","title":"Before You Pay: Check a Recipient and Report Fraud with LedgerHound","excerpt":"A practical guide to checking public warnings, understanding missing results, and submitting an accurate payment-fraud complaint.","date":"2026-12-11","readMinutes":4,"featured":true,"publicationId":"c0bb81db-5e13-47ea-8611-8840e33b9714","contentHash":"e3421149988cf081eb45fb5bcf362fa9745c6234335654f333bb168b256880e0","locales":{"en":{"title":"Before You Pay: Check a Recipient and Report Fraud with LedgerHound","excerpt":"A practical guide to checking public warnings, understanding missing results, and submitting an accurate payment-fraud complaint."},"ru":{"title":"Прежде чем платить: проверьте получателя и сообщите о мошенничестве с помощью LedgerHound","excerpt":"Практическое руководство по проверке публичных предупреждений, пониманию отсутствия результатов и подаче точной жалобы на платёжное мошенничество."},"es":{"title":"Antes de pagar: verifica a un destinatario y reporta fraude con LedgerHound","excerpt":"Una guía práctica para consultar advertencias públicas, entender los resultados ausentes y presentar una denuncia precisa por fraude en pagos."},"zh":{"title":"付款前须知：使用 LedgerHound 核查收款方并举报欺诈","excerpt":"一份实用指南，介绍如何核查公开警告、理解无结果的含义，以及提交准确的支付欺诈投诉。"},"fr":{"title":"Avant de payer : vérifier un destinataire et signaler une fraude avec LedgerHound","excerpt":"Un guide pratique pour consulter les avertissements publics, comprendre l'absence de résultat et soumettre une plainte précise pour fraude au paiement."},"ar":{"title":"قبل أن تدفع: تحقق من المستلم وأبلغ عن الاحتيال مع LedgerHound","excerpt":"دليل عملي للتحقق من التحذيرات العامة، وفهم النتائج الغائبة، وتقديم شكوى دقيقة عن احتيال في الدفع."}}},
  {
    slug: 'new-york-ag-uphold-settlement-crypto-platform-liability-2026',
    category: 'Legal',
    title: 'How New York AG\'s $5M Uphold Settlement Exposes Crypto Platform Liability',
    excerpt: 'The New York Attorney General\'s $5 million settlement with Uphold over a Cred-linked fraud scheme sets a precedent for platform liability. Learn how exchanges must vet investments or face consequences.',
    date: '2026-05-19',
    readMinutes: 10,
    featured: true,
  },
  {
    slug: 'northeast-cartel-casinos-crypto-forensics-2026',
    category: 'Education',
    title: 'Why the Northeast Cartel Uses Casinos: A Crypto-Forensics Perspective',
    excerpt: 'The U.S. Treasury sanctioned two Mexican casinos for laundering cash for the Northeast Cartel (CDN). We analyze how casinos serve as crypto-to-fiat gateways, the role of OFAC sanctions, and what this means for blockchain tracing.',
    date: '2026-05-05',
    readMinutes: 9,
    featured: true,
  },
  {
    slug: 'ai-fueling-crypto-fraud-irs-investigators-2026',
    category: 'Education',
    title: 'How AI Is Fueling a Surge in Crypto Fraud: What IRS Investigators Reveal',
    excerpt: 'AI-powered scams are driving a record $7.2 billion in crypto investment losses. IRS investigators share how deepfakes and automation are changing fraud—and what you can do to protect your assets.',
    date: '2026-04-30',
    readMinutes: 10,
    featured: true,
  },
  {
    slug: 'usdt-trc20-scam-recovery-guide-2026',
    category: 'Guide',
    title: 'USDT TRC20 Scam Recovery Guide 2026: A Forensic Roadmap',
    excerpt: '34% increase in TRC20 fraud cases in 2025. A step-by-step forensic guide for victims — from the critical first 72 hours to legal recovery pathways and exchange freezes.',
    date: '2026-04-05',
    readMinutes: 12,
    featured: true,
  },
  {
    slug: 'how-to-identify-fake-crypto-trading-platform',
    category: 'Guide',
    title: 'How to Identify a Fake Crypto Trading Platform in 2026',
    excerpt: 'Fake exchanges have become the most effective tool for organized fraud networks. $17 billion lost in 2025. Learn the 10 warning signs and what to do if you\'ve already sent money.',
    date: '2026-04-05',
    readMinutes: 8,
    featured: true,
  },
  {
    slug: 'how-to-trace-stolen-bitcoin',
    category: 'Guide',
    title: 'How to Trace Stolen Bitcoin and Cryptocurrency: A Step-by-Step Guide',
    excerpt: 'Despite the common perception that crypto is untraceable, the opposite is true. Learn exactly how investigators trace stolen funds step by step — from transaction mapping to exchange subpoenas.',
    date: '2026-03-28',
    readMinutes: 10,
    featured: true,
  },
  {
    slug: 'pig-butchering-scam-recovery',
    category: 'Guide',
    title: 'Pig Butchering Scams in 2026: What They Are, How They Work, and What To Do',
    excerpt: 'The most financially devastating form of crypto fraud. $9.3 billion in reported losses in 2024 alone. Learn the full playbook, warning signs, and what to do if you\'re a victim.',
    date: '2026-03-15',
    readMinutes: 9,
    featured: true,
  },
];

/**
 * Returns all blog posts, optionally filtered by locale.
 * Currently we don't have per-locale post lists (all posts exist in all locales),
 * so the locale param is for future use.
 */
export function getAllBlogPosts(locale = 'en'): BlogPostMeta[] {
  return BLOG_POSTS.map(post => ({...post,...post.locales?.[locale]}));
}

/**
 * Get a specific post by slug.
 */
export function getPostBySlug(slug: string): BlogPostMeta | undefined {
  return BLOG_POSTS.find((p) => p.slug === slug);
}
