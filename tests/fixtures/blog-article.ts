import type {
  BlogArticle,
  BlogArticleTranslations,
} from "@/lib/blog-render/schema";
export function blogArticle(overrides: Partial<BlogArticle> = {}): BlogArticle {
  return {
    slug: "recipient-check-guide",
    category: "Guide",
    date: "2026-12-10",
    readMinutes: 5,
    title: "Check a recipient before paying",
    excerpt: "A source-based recipient check guide.",
    metaTitle: "Recipient checks",
    metaDescription: "How to check a recipient and report fraud.",
    keywords: ["recipient", "fraud"],
    intro: [
      "Check public warnings before paying. [Check recipient](/payment-safety).",
    ],
    sections: [
      {
        id: "steps",
        heading: "Practical steps",
        blocks: [
          {
            type: "paragraph",
            text: "The complete article body is visible here. [Source](https://example.org/source)",
          },
          { type: "h3", text: "Keep evidence" },
          {
            type: "list",
            ordered: true,
            items: ["Save payment details", "Report fraud"],
          },
          {
            type: "pullQuote",
            stat: "No guarantee",
            text: "No warning does not mean safe.",
            color: "amber",
          },
          {
            type: "warningBox",
            title: "Warning",
            subsections: [
              { title: "Privacy", items: ["Do not share passwords"] },
            ],
          },
          {
            type: "actionSteps",
            title: "Next steps",
            steps: [
              {
                title: "Check",
                text: "[Open tool](/payment-safety)",
                note: { title: "Limit", text: "Some data can be unavailable." },
              },
            ],
          },
          {
            type: "comparison",
            leftTitle: "Do",
            leftItems: ["Verify sources"],
            rightTitle: "Avoid",
            rightItems: ["Recovery promises"],
          },
          {
            type: "midCta",
            title: "Report fraud",
            desc: "Submit a complaint for review.",
            cta: "Open form",
            href: "/payment-safety",
          },
        ],
      },
    ],
    sources: "[Primary source](https://example.org/source)",
    relatedSlugs: [],
    ...overrides,
  };
}
export function blogTranslations(): BlogArticleTranslations {
  return Object.fromEntries(
    ["en", "ru", "es", "zh", "fr", "ar"].map((l) => [l, blogArticle()]),
  ) as BlogArticleTranslations;
}
