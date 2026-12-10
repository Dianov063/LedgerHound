import { ApiFailure, decodeCrypto, decodeReceipt, decodeSearch, jsonResponse } from './decode';
import { busy, initialState, questions, reduce, validAnswer, type Action, type AssistantState } from './script';
import { REPORT_LIMITS } from '@/lib/payment-report-fields';
import { buildPaymentReportDraft, REPORT_DRAFT_STORAGE_KEY } from '@/lib/payment-report-draft';

export const SESSION_KEY = 'ledgerhound:assistant:v1';
export const SESSION_TTL = 24 * 60 * 60 * 1000;
export interface UploadedFile { key: string; name: string; fingerprint: string }
export interface View { state: AssistantState; files: File[]; uploaded: UploadedFile[]; storageWarning: boolean; fileError?: string; resend: 'idle' | 'sending' | 'sent' | 'failed'; hydrated: boolean }
interface Dependencies { fetch: typeof fetch; now: () => number; session?: Storage; drafts?: Storage }
const prefix = '/api/non-crypto-scam-database/';
const evidenceKey = /^non-crypto-scam-database\/evidence\/[a-f0-9]{64}\.(pdf|png|jpg|webp)$/;
function cleanSession(raw: string, now: number): { state: AssistantState; uploaded: UploadedFile[] } | null {
  let v;
  try { v = JSON.parse(raw); } catch { return null; }
  if (v?.v !== 1 || !Number.isFinite(v.savedAt) || now - v.savedAt > SESSION_TTL || now < v.savedAt || !v.state || !['recipient', 'crypto', 'report'].includes(v.state.mode)) return null;
  const s = v.state;
  if (!s.fields || typeof s.fields !== 'object' || Array.isArray(s.fields) || Object.values(s.fields).some(x => typeof x !== 'string' || x.length > 5000) || !['answer','review','preparing','submitting','checking','result','unknown'].includes(s.phase)) return null;
  const state: AssistantState = { ...initialState(), mode: s.mode, fields: {}, phase: s.phase, step: 0 };
  for (const key of [...questions({mode:'report',fields:{rail:'other',category:'other',saleChannel:'other'}}), 'searchCountry','searchRail','address']) if (typeof s.fields[key] === 'string') state.fields[key] = s.fields[key];
  state.step = Number.isInteger(s.step) ? Math.min(Math.max(0, s.step), questions(state).length - 1) : 0;
  if (state.phase === 'submitting' || state.phase === 'unknown') { state.phase = 'unknown'; state.error = s.error === 'notSavedBlocked' ? 'notSavedBlocked' : 'unknown'; }
  else if (state.phase === 'preparing' || state.phase === 'checking') { state.phase = 'review'; state.error = 'interrupted'; }
  if (state.phase === 'result') {
    if (s.result?.kind === 'receipt') state.result = { kind: 'receipt', receipt: decodeReceipt({ ...s.result.receipt, verificationRequired: true }) };
    else state.phase = 'review'; // Recheck search data instead of displaying an old result.
  }
  if (state.phase === 'review' && questions(state).some(q => !validAnswer(q, state.fields[q] ?? '', state))) {
    state.phase = 'answer'; state.step = questions(state).findIndex(q => !validAnswer(q, state.fields[q] ?? '', state));
  }
  const uploaded = Array.isArray(v.uploaded) ? v.uploaded.filter((x: UploadedFile) => x && evidenceKey.test(x.key) && typeof x.name === 'string' && x.name.length <= 255 && /^[a-f0-9]{64}$/.test(x.fingerprint)).slice(0, REPORT_LIMITS.files) : [];
  return { state, uploaded };
}
export class AssistantController {
  private view: View = { state: initialState(), files: [], uploaded: [], storageWarning: false, resend: 'idle', hydrated: false };
  private listeners = new Set<() => void>();
  constructor(private deps: Dependencies) {}
  getSnapshot = () => this.view;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private update(changes: Partial<View>) { this.view = { ...this.view, ...changes }; this.listeners.forEach(fn => fn()); }
  hydrate() {
    if (this.view.hydrated) return;
    if (!this.deps.session) this.update({storageWarning:true});
    try { const raw = this.deps.session?.getItem(SESSION_KEY); if (raw) { const saved = cleanSession(raw, this.deps.now()); if (saved) this.update(saved); else this.deps.session?.removeItem(SESSION_KEY); } }
    catch { this.update({ storageWarning: true }); }
    this.update({ hydrated: true });
  }
  private persist() {
    try {
      if (!this.deps.session) throw new Error('storage');
      if (this.view.state.phase === 'menu') this.deps.session.removeItem(SESSION_KEY);
      else this.deps.session.setItem(SESSION_KEY, JSON.stringify({ v: 1, savedAt: this.deps.now(), state: this.view.state, uploaded: this.view.uploaded }));
    } catch { this.update({ storageWarning: true }); }
  }
  dispatch(action: Action) {
    const before = this.view.state, state = reduce(before, action);
    if (state === before) return;
    const clear = action.type === 'reset' || action.type === 'start';
    this.update({ state, ...(clear ? { files: [], uploaded: [], fileError: undefined, resend: 'idle' as const } : {}) });
    this.persist();
  }
  setFiles(files: File[]) {
    if (busy(this.view.state)) return;
    if (files.length + this.view.uploaded.length > REPORT_LIMITS.files || files.some(f => !['application/pdf','image/png','image/jpeg','image/webp'].includes(f.type) || f.size > REPORT_LIMITS.fileBytes)) { this.update({ fileError: 'filesInvalid' }); return; }
    this.update({ files, fileError: undefined });
  }
  removeUploaded(key: string) { if (!busy(this.view.state)) { this.update({ uploaded: this.view.uploaded.filter(f => f.key !== key) }); this.persist(); } }
  private async request(url: string, init?: RequestInit): Promise<unknown> {
    return jsonResponse(await this.deps.fetch(url, { ...init, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(45000) }));
  }
  async check() {
    if (this.view.state.phase !== 'review' || !['recipient','crypto'].includes(this.view.state.mode ?? '')) return;
    this.dispatch({ type: 'begin', phase: 'checking' });
    const { state } = this.view, id = state.effectId;
    if (id === undefined || state.phase !== 'checking') return;
    try {
      const f = state.fields;
      const result = state.mode === 'recipient'
        ? decodeSearch(await this.request(prefix + 'search?' + new URLSearchParams({ rail: f.searchRail, country: f.searchCountry, paymentIdentifier: f.paymentIdentifier })))
        : decodeCrypto(await this.request('/api/scam-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: f.address }) }));
      this.dispatch({ type: 'success', id, result });
    } catch (e) { this.dispatch({ type: 'failure', id, error: e instanceof ApiFailure && e.status === 429 ? 'limited' : 'checkFailed' }); }
  }
  async send(token: string, locale: string) {
    if (!token || this.view.state.mode !== 'report' || this.view.state.phase !== 'review') return;
    this.dispatch({ type: 'begin', phase: 'preparing' });
    const { state } = this.view, id = state.effectId;
    if (id === undefined || state.phase !== 'preparing') return;
    let posting = false;
    try {
      const started = this.deps.now();
      const session = await this.request(prefix + 'challenge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }) as { submissionToken: string; expiresIn: number };
      if (!session || typeof session.submissionToken !== 'string' || !session.submissionToken || session.expiresIn !== 600) throw new Error('session');
      const headers = { 'x-submission-token': session.submissionToken };
      // Retain each confirmed upload immediately; a partial failure never creates a complaint.
      for (const file of [...this.view.files]) {
        const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), x => x.toString(16).padStart(2,'0')).join('');
        if (!this.view.uploaded.some(x => x.fingerprint === fingerprint)) {
          if (this.deps.now() - started >= 590000) throw new Error('session');
          const body = new FormData(); body.set('file', file);
          const result = await this.request(prefix + 'upload', { method: 'POST', headers, body }) as { key: string; fileHash: string };
          if (!result || !evidenceKey.test(result.key) || result.fileHash !== fingerprint || !result.key.includes('/' + fingerprint + '.')) throw new Error('upload');
          this.update({ uploaded: [...this.view.uploaded, { key: result.key, name: file.name, fingerprint }] }); this.persist();
        }
        this.update({ files: this.view.files.filter(f => f !== file) });
      }
      if (this.deps.now() - started >= 590000) throw new Error('session');
      const f = state.fields;
      const body = { ...f, amount: f.amount === '' ? undefined : Number(f.amount), locale, refundRequested: false, evidenceFiles: this.view.uploaded.map(x => x.key), evidenceTypes: this.view.uploaded.length ? ['other'] : [] };
      this.dispatch({ type: 'posting', id }); posting = true;
      const receipt = decodeReceipt(await this.request(prefix + 'report', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
      // Keep only the receipt and address needed for a verification-email retry.
      this.update({ state: { ...this.view.state, fields: { reporterEmail: f.reporterEmail, rail: f.rail } }, files: [], uploaded: [] });
      this.dispatch({ type: 'success', id, result: { kind: 'receipt', receipt } });
    } catch (e) {
      let error = posting ? 'unknown' : 'prepareFailed';
      let unknown = posting;
      if (e instanceof ApiFailure) {
        if (e.code === 'report_not_saved') { error = e.canRetry ? 'notSavedRetry' : 'notSavedBlocked'; unknown = !e.canRetry; }
        else if (e.code === 'report_save_unknown') error = 'unknown';
        else if (['duplicate_report','duplicate_guard_unavailable'].includes(e.code)) { error = e.code === 'duplicate_report' ? 'duplicate' : 'guardUnavailable'; unknown = false; }
        else if ([400,403,413,429].includes(e.status)) {
          const namedLimits = ['network_hour_limit','network_day_limit','email_day_limit','identity_day_limit'];
          error = e.status === 429 ? namedLimits.includes(e.code) ? e.code : 'limited' : e.status === 400 && posting ? 'invalid' : 'session'; unknown = false;
        }
      }
      this.dispatch({ type: 'failure', id, error, unknown });
    }
  }
  async resend(locale: string) {
    const { state, resend } = this.view;
    if (state.result?.kind !== 'receipt' || resend === 'sending' || resend === 'sent') return;
    this.update({ resend: 'sending' });
    const stillSameReceipt = () => this.view.state.revision === state.revision && this.view.state.result?.kind === 'receipt' && state.result?.kind === 'receipt' && this.view.state.result.receipt.reportId === state.result.receipt.reportId;
    try {
      const result = await this.request(prefix + 'verify-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reportId: state.result.receipt.reportId, email: state.fields.reporterEmail, locale }) }) as { sent: boolean };
      if (result?.sent !== true) throw new Error('resend');
      if (!stillSameReceipt()) return;
      this.update({ resend: 'sent', state: {...this.view.state, result:{kind:'receipt',receipt:{...state.result.receipt,verificationEmailSent:true}}} });
      this.persist();
    } catch { if (stillSameReceipt()) this.update({ resend: 'failed' }); }
  }
  handoff(replace: boolean): 'ok' | 'exists' | 'failed' {
    if (busy(this.view.state) || this.view.state.mode !== 'report' || this.view.state.result?.kind === 'receipt' || this.view.state.phase === 'unknown') return 'failed';
    try {
      const storage = this.deps.drafts;
      if (!storage) throw new Error('storage');
      if (storage.getItem(REPORT_DRAFT_STORAGE_KEY) !== null && !replace) return 'exists';
      const raw = JSON.stringify(buildPaymentReportDraft(this.view.state.fields, new Date(this.deps.now()).toISOString()));
      storage.setItem(REPORT_DRAFT_STORAGE_KEY, raw);
      if (storage.getItem(REPORT_DRAFT_STORAGE_KEY) !== raw) throw new Error('storage');
      return 'ok';
    } catch { this.update({ storageWarning: true }); return 'failed'; }
  }
}

let browserController: AssistantController | undefined;
export function getAssistantController(): AssistantController {
  // Called only by a browser effect; server rendering never shares user state.
  if (typeof window === 'undefined') throw new Error('Browser only');
  if (!browserController) {
    let session: Storage | undefined, drafts: Storage | undefined;
    try { session = window.sessionStorage; drafts = window.localStorage; } catch { /* controller reports storage unavailable */ }
    browserController = new AssistantController({ fetch: window.fetch.bind(window), now: Date.now, session, drafts });
  }
  return browserController;
}
