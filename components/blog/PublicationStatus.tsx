"use client";

import { useEffect, useRef } from "react";

type Props = {
  status: string;
  checking: boolean;
  checkedAt: Date | null;
  error: string;
  articleHref: string;
};

/** Keep the result at the control, including unchanged queued responses. */
export default function PublicationStatus({
  status,
  checking,
  checkedAt,
  error,
  articleHref,
}: Props) {
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!checking && !checkedAt) return;
    const reducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    result.current?.scrollIntoView?.({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
    if (!checking) result.current?.focus({ preventScroll: true });
  }, [checking, checkedAt]);

  const published = status === "live" && !error;
  const unknown = status === "unknown" || !!error;
  const colors = checking
    ? "border-blue-400 bg-blue-50 text-blue-950"
    : published
      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
      : "border-amber-400 bg-amber-50 text-amber-950";
  const heading = checking
    ? "Проверяю публикацию…"
    : published
      ? "Статья опубликована"
      : unknown
        ? "Не удалось проверить публикацию"
        : status === "not-confirmed"
          ? "Страницы статьи ещё не подтверждены"
          : "Статья сохранена. Ожидает публикации";
  const message = published
    ? "Публикация подтверждена на VPS во всех 6 языках."
    : unknown
      ? "Сейчас не удалось получить подтверждение. Повторите проверку чуть позже."
      : status === "not-confirmed"
        ? "Версия сайта обновилась, но не все страницы статьи доступны. Проверьте ещё раз чуть позже."
        : "Ожидает сборки и проверки на VPS. Сборка обычно занимает несколько минут. Повторно сохранять статью не нужно.";

  return (
    <div
      ref={result}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-busy={checking}
      tabIndex={-1}
      data-testid="blog-publication-result"
      className={`mt-4 scroll-mt-24 rounded-xl border-2 p-5 shadow-sm focus:outline focus:outline-2 focus:outline-offset-2 ${colors}`}
    >
      <p className="text-lg font-bold">{heading}</p>
      <p className="mt-2">
        {checking
          ? "Проверяем сайт и все шесть языковых версий статьи…"
          : message}
      </p>
      {!checking && error && <p className="mt-2 text-sm">{error}</p>}
      {!checking && checkedAt && (
        <p className="mt-2 text-sm">
          Последняя проверка: {checkedAt.toLocaleTimeString("ru-RU")}
        </p>
      )}
      {!checking && published && (
        <a
          className="mt-4 inline-block rounded-lg bg-emerald-800 px-4 py-3 font-semibold text-white underline"
          href={articleHref}
        >
          Открыть опубликованную статью
        </a>
      )}
    </div>
  );
}
