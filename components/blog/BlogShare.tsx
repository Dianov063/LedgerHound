"use client";
import { useState } from "react";
export default function BlogShare({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap gap-3 text-sm">
      <button
        type="button"
        onClick={() =>
          window.open(
            "https://twitter.com/intent/tweet?text=" +
              encodeURIComponent(title) +
              "&url=" +
              encodeURIComponent(location.href),
            "_blank",
            "noopener,noreferrer",
          )
        }
      >
        𝕏
      </button>
      <button
        type="button"
        onClick={() =>
          window.open(
            "https://www.linkedin.com/sharing/share-offsite/?url=" +
              encodeURIComponent(location.href),
            "_blank",
            "noopener,noreferrer",
          )
        }
      >
        LinkedIn
      </button>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard
            .writeText(location.href)
            .then(() => setCopied(true))
            .catch(() => setCopied(false));
        }}
      >
        {copied ? "✓ URL" : "Copy URL"}
      </button>
    </div>
  );
}
