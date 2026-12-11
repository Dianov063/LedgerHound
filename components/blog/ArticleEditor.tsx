"use client";
import { useState } from "react";
import type { BlogArticle } from "@/lib/blog-render/schema";
import { assertArticle } from "@/lib/blog/article-validation";

function Fields({
  value,
  path,
  onChange,
}: {
  value: unknown;
  path: string;
  onChange: (value: unknown) => void;
}) {
  if (typeof value === "string") {
    if (/\.(type|color)$/.test(path))
      return (
        <p className="text-xs text-slate-500">
          {path}: {value}
        </p>
      );
    return (
      <label className="block text-sm">
        <span className="mb-1 block font-medium">{path}</span>
        <textarea
          aria-label={path}
          className="w-full rounded-lg border bg-white p-2 text-slate-900"
          rows={value.length > 180 ? 4 : 2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    );
  }
  if (typeof value === "number")
    return (
      <label className="block text-sm">
        {path}
        <input
          aria-label={path}
          type="number"
          className="ms-2 w-24 rounded border p-2"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </label>
    );
  if (typeof value === "boolean")
    return (
      <label className="block text-sm">
        <input
          type="checkbox"
          checked={value}
          onChange={(e) => onChange(e.target.checked)}
        />
        {path}
      </label>
    );
  if (Array.isArray(value))
    return (
      <div className="space-y-3 border-s ps-3">
        {value.map((v, i) => (
          <Fields
            key={i}
            value={v}
            path={`${path}[${i}]`}
            onChange={(changed) =>
              onChange(value.map((old, j) => (j === i ? changed : old)))
            }
          />
        ))}
      </div>
    );
  if (value && typeof value === "object")
    return (
      <div className="space-y-3">
        {Object.entries(value).map(([k, v]) => (
          <Fields
            key={k}
            value={v}
            path={path ? path + "." + k : k}
            onChange={(changed) => onChange({ ...value, [k]: changed })}
          />
        ))}
      </div>
    );
  return null;
}
export default function ArticleEditor({
  article,
  onChange,
}: {
  article: BlogArticle;
  onChange: (a: BlogArticle) => void;
}) {
  const [json, setJson] = useState(""),
    [error, setError] = useState("");
  return (
    <div className="space-y-4">
      <Fields
        value={article}
        path=""
        onChange={(v) => onChange(v as BlogArticle)}
      />
      <details
        onToggle={(e) => {
          if (e.currentTarget.open) setJson(JSON.stringify(article, null, 2));
        }}
      >
        <summary>Структура JSON — добавить или удалить блоки</summary>
        <p className="my-2 text-sm">
          Изменения применяются после проверки. Не вставляйте код или секреты.
        </p>
        <textarea
          aria-label="Article JSON"
          className="h-80 w-full rounded border p-3 font-mono text-xs"
          value={json}
          onChange={(e) => setJson(e.target.value)}
        />
        <button
          type="button"
          className="rounded border px-3 py-2"
          onClick={() => {
            try {
              const next = JSON.parse(json);
              assertArticle(next);
              onChange(next);
              setError("");
            } catch (e) {
              setError(e instanceof Error ? e.message : "Неверный JSON");
            }
          }}
        >
          Проверить и применить JSON
        </button>
        {error && <p role="alert">{error}</p>}
      </details>
    </div>
  );
}
