'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import TurnstileWidget from '@/components/TurnstileWidget';
import { AssistantController, getAssistantController } from '@/lib/assistant/controller';
import { busy, questions, type Mode } from '@/lib/assistant/script';
import { CATEGORY_OPTIONS, ISO_COUNTRY_CODES, PAYMENT_RAIL_OPTIONS, SALE_CHANNEL_OPTIONS, PROVIDER_RECOVERY, type PaymentRail } from '@/lib/payment-report-fields';
import { translatePaymentSafety } from '@/lib/payment-safety-i18n';

const inputClass = 'w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-700';
const primary = 'rounded-xl bg-teal-800 px-4 py-3 font-semibold text-white hover:bg-teal-900 disabled:opacity-50';
const secondary = 'rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100 disabled:opacity-50';
export default function AssistantPanel() {
  const [controller, setController] = useState<AssistantController>();
  useEffect(() => { const c = getAssistantController(); c.hydrate(); setController(c); }, []);
  return controller ? <Conversation controller={controller} /> : <p role="status" className="p-6">…</p>;
}
export function Conversation({ controller }: { controller: AssistantController }) {
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const { state } = view;
  const locale = useLocale(), t = useTranslations('assistant');
  const base = locale === 'en' ? '' : `/${locale}`;
  const [answer, setAnswer] = useState({ key: '', value: '' }), [token, setToken] = useState(''), [captchaEpoch, setCaptchaEpoch] = useState(0);
  const [confirm, setConfirm] = useState<'draft' | 'reset' | 'files' | null>(null), [handoffError, setHandoffError] = useState(false);
  const input = useRef<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null>(null);
  const key = questions(state)[state.step];
  const answerKey = `${state.revision}:${key}`;
  const defaults: Record<string,string> = { searchCountry: 'all', searchRail: 'all', currency: 'USD' };
  const value = answer.key === answerKey ? answer.value : state.fields[key] ?? defaults[key] ?? '';
  function setValue(value: string) { setAnswer({key:answerKey, value}); }
  useEffect(() => {
    // Reset tokens, never the typed answer in an effect: a fast paste/continue must not be overwritten after paint.
    setToken('');
    if (state.phase === 'answer') input.current?.focus();
  }, [key, state.revision, state.phase]);
  const locked = busy(state);
  const provider = PROVIDER_RECOVERY[state.fields.rail as PaymentRail];
  function reset() {
    if (state.phase === 'unknown' || (state.result?.kind === 'receipt' && !state.result.receipt.verificationEmailSent && view.resend !== 'sent')) { setConfirm('reset'); return; }
    controller.dispatch({ type: 'reset' });
  }
  function handoff(replace: boolean) {
    const result = controller.handoff(replace);
    if (result === 'exists') { setConfirm('draft'); return; }
    if (result === 'failed') { setHandoffError(true); setConfirm(null); return; }
    // No intake data or file names in URL/history/referrers.
    window.location.assign(`${base}/payment-safety?mode=report`);
  }
  function choose(mode: Mode) { controller.dispatch({ type: 'start', mode }); }
  function submitAnswer() { controller.dispatch({type:'answer', value:input.current?.value ?? value}); }
  const phaseTitle = state.phase === 'menu' ? 'welcome' : state.phase === 'review' ? 'review' : state.phase === 'preparing' ? 'preparing' : state.phase === 'submitting' ? 'submitting' : state.phase === 'checking' ? 'checking' : state.phase === 'unknown' ? 'unknownTitle' : state.phase === 'result' ? 'resultTitle' : 'questionTitle';
  function answerLabel(name: string, answer: string) {
    if (name === 'rail' || name === 'searchRail') return answer === 'all' ? t('allMethods') : PAYMENT_RAIL_OPTIONS.find(x => x.value === answer)?.label || answer;
    if (name === 'category' || name === 'saleChannel') return translatePaymentSafety(locale, [...CATEGORY_OPTIONS, ...SALE_CHANNEL_OPTIONS].find(x => x.value === answer)?.label || answer);
    if (name === 'country' || name === 'searchCountry') { if (answer === 'all') return t('allCountries'); if (answer === 'OTHER') return t('otherCountry'); try { return new Intl.DisplayNames([locale], {type:'region'}).of(answer) || answer; } catch { return answer; } }
    return answer || t('notProvided');
  }
  const options = key === 'rail' || key === 'searchRail' ? PAYMENT_RAIL_OPTIONS : key === 'category' ? CATEGORY_OPTIONS : key === 'saleChannel' ? SALE_CHANNEL_OPTIONS : null;
  return <section dir={locale === 'ar' ? 'rtl' : 'ltr'} className="space-y-5 bg-white p-5 text-slate-900 sm:p-6" aria-label={t('title')}>
    <div><p className="text-xs font-bold uppercase tracking-widest text-teal-800">LedgerHound</p><h2 className="mt-1 text-xl font-bold" tabIndex={-1}>{t(phaseTitle)}</h2><p className="mt-2 text-sm text-slate-600">{t('intro')}</p></div>
    {view.storageWarning ? <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{t('storageWarning')}</p> : null}
    {state.error ? <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{t(`errors.${state.error}`)}</p> : null}
    {state.phase === 'menu' ? <div className="grid gap-3">
      <button className={primary} onClick={() => choose('recipient')}>{t('recipient')}</button>
      <button className={secondary} onClick={() => choose('crypto')}>{t('crypto')}</button>
      <button className={secondary} onClick={() => choose('report')}>{t('report')}</button>
      <Link href={`${base}/scam-database/report`} className={secondary}>{t('cryptoReport')}</Link>
    </div> : null}
    {state.phase === 'answer' ? <div role="group" aria-labelledby="assistant-question" className="space-y-3" onKeyDown={e => {
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) { e.preventDefault(); submitAnswer(); }
    }}>
      <p className="text-xs text-slate-600">{state.step + 1} / {questions(state).length}</p>
      <label id="assistant-question" htmlFor="assistant-answer" className="block font-semibold">{t(`questions.${key}`)}</label>
      {key === 'country' || key === 'searchCountry' ? <select key={answerKey} ref={el => { input.current = el; }} id="assistant-answer" name="answer" className={inputClass} value={value} onChange={e => setValue(e.target.value)}>
        {key === 'searchCountry' ? <option value="all">{t('allCountries')}</option> : <option value="">{t('select')}</option>}
        {ISO_COUNTRY_CODES.map(code => <option key={code} value={code}>{answerLabel(key, code)}</option>)}<option value="OTHER">{t('otherCountry')}</option>
      </select> : options ? <select key={answerKey} ref={el => { input.current = el; }} id="assistant-answer" name="answer" className={inputClass} value={value} onChange={e => setValue(e.target.value)}>
        {key === 'searchRail' ? <option value="all">{t('allMethods')}</option> : <option value="">{t('select')}</option>}
        {options.map(o => <option key={o.value} value={o.value}>{translatePaymentSafety(locale, o.label)}</option>)}
      </select> : key === 'description' ? <textarea key={answerKey} ref={el => { input.current = el; }} id="assistant-answer" name="answer" className={`${inputClass} min-h-40`} value={value} maxLength={5000} onChange={e => setValue(e.target.value)} /> : <input key={answerKey} ref={el => { input.current = el; }} id="assistant-answer" name="answer" className={inputClass} type={key === 'reporterEmail' ? 'email' : key === 'incidentDate' ? 'date' : 'text'} inputMode={key === 'amount' ? 'decimal' : undefined} maxLength={key === 'paymentIdentifier' || key === 'reporterEmail' ? 320 : key === 'address' ? 100 : 120} value={value} onChange={e => setValue(key === 'currency' ? e.target.value.toUpperCase() : e.target.value)} autoComplete="off" />}
      {key === 'description' ? <p className="text-sm text-slate-600">{value.trim().length} / 5000 · {t('descriptionHint')}</p> : null}
      <div className="flex flex-wrap gap-2"><button className={primary} type="button" onClick={submitAnswer}>{t('next')}</button>{state.step > 0 ? <button type="button" className={secondary} onClick={() => controller.dispatch({type:'back'})}>{t('back')}</button> : null}</div>
    </div> : null}
    {state.phase === 'review' ? <div className="space-y-4">
      <dl className="space-y-3">{questions(state).map(q => <div key={q} className="rounded-xl bg-slate-50 p-3"><dt className="text-xs font-semibold text-slate-600">{t(`questions.${q}`)}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{answerLabel(q, state.fields[q])}</dd><button className="mt-1 text-sm font-semibold text-teal-800 underline" onClick={() => controller.dispatch({type:'edit',key:q})}>{t('edit')}</button></div>)}</dl>
      {state.mode === 'report' ? <>
        <label htmlFor="assistant-files" className="block text-sm font-semibold">{t('files')}</label><p className="text-sm text-slate-600">{t('filesHint')}</p>
        <input id="assistant-files" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" multiple onChange={e => { controller.setFiles(Array.from(e.target.files || [])); e.target.value = ''; }} className="w-full text-sm" />
        {view.fileError ? <p role="alert" className="text-sm text-red-800">{t('errors.filesInvalid')}</p> : null}
        {view.files.map((f,i) => <div key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 text-sm"><span className="break-all">{f.name}</span><button className={secondary} onClick={() => controller.setFiles(view.files.filter((_,index) => index !== i))}>{t('remove')}</button></div>)}
        {view.uploaded.map(f => <div key={f.key} className="flex items-center justify-between gap-2 text-sm"><span className="break-all">{f.name} · {t('uploaded')}</span><button className={secondary} onClick={() => controller.removeUploaded(f.key)}>{t('remove')}</button></div>)}
        <p className="text-sm text-slate-600">{t('reportConsent')}</p>
        <TurnstileWidget key={captchaEpoch} locale={locale} onToken={setToken} onUnavailable={() => setToken('')} unavailableLabel={t('captchaUnavailable')} />
        <button className={primary} disabled={!token} onClick={async () => { const oneUse = token; setToken(''); await controller.send(oneUse, locale); setCaptchaEpoch(n => n + 1); }}>{t('send')}</button>
      </> : <button className={primary} onClick={() => void controller.check()}>{t('check')}</button>}
    </div> : null}
    {locked || state.phase === 'checking' ? <p role="status" className="rounded-xl bg-teal-50 p-4 text-sm text-teal-950">{t(locked ? 'waitSend' : 'waitCheck')}</p> : null}
    {state.phase === 'result' && state.result?.kind === 'recipient' ? <div role="status" className="space-y-3">
      <p className="font-semibold">{t(state.result.matches.length ? 'matches' : 'noMatch')}</p><p className="text-sm">{t('notGuarantee')}</p>
      {state.result.matches.map((m,i) => <div key={`${m.identityHash}-${i}`} className="rounded-xl border border-amber-300 p-3 text-sm"><p className="break-all font-semibold"><bdi dir="ltr">{m.identityMask}</bdi></p><p>{m.country} · {answerLabel('rail',m.rail)} · {t('reportsCount',{count:m.reportCount})}</p></div>)}
    </div> : null}
    {state.phase === 'result' && state.result?.kind === 'crypto' ? <div role="status" className="space-y-3">
      <p className="font-semibold">{t(state.result.flagged ? 'riskFound' : state.result.incomplete ? 'incomplete' : 'noMatch')}</p>
      {state.result.flagged ? <ul className="list-inside list-disc text-sm">{state.result.sources.map((s,i) => <li key={i}>{s}</li>)}</ul> : null}
      {state.result.incomplete ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{t('incomplete')}: {state.result.unavailable.join(', ')}</p> : null}<p className="text-sm">{t('notGuarantee')}</p>
    </div> : null}
    {state.phase === 'result' && state.result?.kind === 'receipt' ? <div role="status" className="space-y-3">
      <p className="font-semibold">{t('saved')}</p><p className="break-all font-mono text-sm">{state.result.receipt.reportId}</p>
      <p className="break-all text-sm"><bdi dir="ltr">{state.fields.reporterEmail}</bdi></p>
      <p className="text-sm">{t(state.result.receipt.verificationEmailSent || view.resend === 'sent' ? 'verifyEmail' : 'emailFailed')}</p><p className="text-sm">{t('moderation')}</p>
      {!state.result.receipt.verificationEmailSent && view.resend !== 'sent' ? <button className={secondary} disabled={view.resend === 'sending'} onClick={() => void controller.resend(locale)}>{t('resend')}</button> : null}
      {view.resend === 'failed' ? <p role="alert" className="text-sm text-red-800">{t('errors.resendFailed')}</p> : null}
      <p className="text-sm">{t('recovery')}</p>{provider ? <a href={provider.href} target="_blank" rel="noopener noreferrer" className="text-sm text-teal-800 underline">{translatePaymentSafety(locale, provider.linkLabel)}</a> : null}
    </div> : null}
    {state.phase === 'unknown' ? <p className="text-sm">{t('unknownAdvice')}</p> : null}
    {handoffError ? <p role="alert" className="text-sm text-red-800">{t('errors.handoffFailed')}</p> : null}
    {state.mode === 'report' && !locked && !['unknown','result'].includes(state.phase) ? <button className={secondary} onClick={() => setConfirm('files')}>{t('fullForm')}</button> : null}
    {confirm ? <div className="space-y-3 rounded-xl border border-amber-400 bg-amber-50 p-4" role="alert">
      <p className="text-sm">{t(confirm === 'draft' ? 'replaceDraft' : confirm === 'reset' ? 'resetWarning' : 'handoffWarning')}</p>
      <button className={primary} onClick={() => { if (confirm === 'reset') { controller.dispatch({type:'reset'}); setConfirm(null); } else handoff(confirm === 'draft'); }}>{t('continue')}</button>{' '}<button className={secondary} onClick={() => setConfirm(null)}>{t('cancel')}</button>
    </div> : null}
    <div className="flex flex-wrap gap-3 border-t border-slate-200 pt-4 text-sm">
      {state.phase !== 'menu' ? <button className="font-semibold text-teal-800 underline disabled:opacity-50" disabled={locked} onClick={reset}>{t('startOver')}</button> : null}
      <Link className="text-teal-800 underline" href={`${base}/emergency`}>{t('emergency')}</Link>
      <Link className="text-teal-800 underline" href={`${base}/privacy`}>{t('privacy')}</Link>
      {state.phase === 'unknown' ? <Link className="text-teal-800 underline" href={`${base}/contact`}>{translatePaymentSafety(locale, 'Contact us')}</Link> : null}
    </div>
  </section>;
}
