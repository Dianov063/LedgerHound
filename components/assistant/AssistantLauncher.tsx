'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
const Panel = dynamic(() => import('./AssistantPanel'), { ssr: false });
export function assistantExcluded(path: string): boolean { return /^(?:\/(?:en|ru|es|fr|ar|zh))?\/(?:admin(?:\/|$)|assistant\/?$)/.test(path); }
export default function AssistantLauncher() {
  const path = usePathname(), t = useTranslations('assistant');
  const [open, setOpen] = useState(false), [loaded, setLoaded] = useState(false);
  const button = useRef<HTMLButtonElement>(null), dialog = useRef<HTMLDivElement>(null);
  const excluded = assistantExcluded(path);
  useEffect(() => { if (excluded) setOpen(false); }, [excluded]);
  useEffect(() => {
    if (!open || excluded) return;
    const prior = document.body.style.overflow; document.body.style.overflow = 'hidden';
    dialog.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => { document.body.style.overflow = prior; button.current?.focus(); };
  }, [open, excluded]);
  if (excluded) return null;
  return <>
    <button ref={button} type="button" aria-expanded={open} aria-controls="ledgerhound-assistant" className="fixed bottom-5 end-4 z-40 flex max-w-[calc(100%-2rem)] items-center gap-2 rounded-full bg-teal-800 px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-teal-900 focus:outline-none focus:ring-4 focus:ring-teal-300" onClick={() => { setLoaded(true); setOpen(true); }}><MessageCircle size={20} aria-hidden="true" />{t('launcher')}</button>
    {loaded ? <div hidden={!open} className={open ? 'fixed inset-0 z-[70] flex items-end justify-end bg-black/40 sm:p-5' : 'hidden'} onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div ref={dialog} id="ledgerhound-assistant" role="dialog" aria-modal="true" aria-labelledby="assistant-dialog-title" className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-w-md sm:rounded-2xl" onKeyDown={e => {
        if (e.key === 'Escape') { setOpen(false); return; }
        if (e.key !== 'Tab') return;
        const nodes = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]') || []).filter(el => el.getClientRects().length > 0);
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 text-slate-900"><h2 id="assistant-dialog-title" className="font-semibold">{t('title')}</h2><button className="rounded-lg p-2 hover:bg-slate-100" aria-label={t('close')} onClick={() => setOpen(false)}><X size={20} /></button></div>
        <div className="overflow-y-auto overscroll-contain"><Panel /></div>
      </div>
    </div> : null}
  </>;
}
