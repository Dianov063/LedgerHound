import { CATEGORY_OPTIONS, ISO_COUNTRY_CODES, PAYMENT_RAIL_OPTIONS, REPORT_LIMITS, SALE_CHANNEL_OPTIONS } from '@/lib/payment-report-fields';
import { paymentSearchNeedsCountry } from '@/lib/payment-recipient-search';

export type Mode = 'recipient' | 'crypto' | 'report';
export type Fields = Record<string, string>;
export type Phase = 'menu' | 'answer' | 'review' | 'checking' | 'preparing' | 'submitting' | 'result' | 'unknown';
export interface Receipt { reportId: string; verificationEmailSent: boolean }
export interface SearchMatch { identityHash: string; identityMask: string; country: string; rail: string; reportCount: number }
export type Result = { kind: 'recipient'; matches: SearchMatch[] } | { kind: 'crypto'; flagged: boolean; incomplete: boolean; sources: string[]; unavailable: string[] } | { kind: 'receipt'; receipt: Receipt };
export interface AssistantState {
  mode?: Mode; fields: Fields; step: number; phase: Phase; revision: number;
  editing: boolean; effectId?: number; result?: Result; error?: string;
}
export const initialState = (): AssistantState => ({ fields: {}, step: 0, phase: 'menu', revision: 0, editing: false });
export const REPORT_QUESTIONS = ['country', 'rail', 'paymentMethodDetails', 'paymentIdentifier', 'category', 'categoryDetails', 'saleChannel', 'saleChannelDetails', 'itemOrService', 'amount', 'currency', 'incidentDate', 'description', 'reporterEmail'] as const;
export function questions(state: Pick<AssistantState, 'mode' | 'fields'>): string[] {
  if (state.mode === 'crypto') return ['address'];
  if (state.mode === 'recipient') return ['searchRail', 'searchCountry', 'paymentIdentifier'];
  return REPORT_QUESTIONS.filter(key => !['paymentMethodDetails', 'categoryDetails', 'saleChannelDetails'].includes(key)
    || state.fields[key === 'paymentMethodDetails' ? 'rail' : key === 'categoryDetails' ? 'category' : 'saleChannel'] === 'other');
}
export function validAnswer(key: string, value: string, state: AssistantState): boolean {
  const v = value.trim();
  if (key === 'country' || key === 'searchCountry') return (key === 'searchCountry' && v === 'all') || v === 'OTHER' || (ISO_COUNTRY_CODES as readonly string[]).includes(v);
  if (key === 'rail' || key === 'searchRail') return (key === 'searchRail' && v === 'all') || PAYMENT_RAIL_OPTIONS.some(o => o.value === v);
  if (key === 'category') return CATEGORY_OPTIONS.some(o => o.value === v);
  if (key === 'saleChannel') return SALE_CHANNEL_OPTIONS.some(o => o.value === v);
  if (key === 'paymentIdentifier') return v.length >= REPORT_LIMITS.identifierMin && v.length <= REPORT_LIMITS.identifierMax && (state.mode !== 'recipient' || !paymentSearchNeedsCountry(state.fields.searchCountry, state.fields.searchRail === 'all' ? undefined : state.fields.searchRail, v));
  if (key === 'reporterEmail') return v.length <= 320 && /^\S+@\S+\.\S+$/.test(v);
  if (key === 'description') return v.length >= REPORT_LIMITS.descriptionMin && v.length <= REPORT_LIMITS.descriptionMax;
  if (key === 'amount') return !v || (/^\d+(\.\d{1,2})?$/.test(v) && Number.isFinite(Number(v)) && Number(v) >= 0);
  if (key === 'currency') return /^[A-Z]{3}$/.test(v);
  if (key === 'incidentDate') return !v || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v);
  if (key === 'address') return /^0x[a-fA-F0-9]{40}$|^T[a-zA-Z0-9]{33}$|^(1|3)[a-zA-Z0-9]{24,33}$|^bc1[a-zA-Z0-9]{25,62}$|^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
  return v.length >= REPORT_LIMITS.detailsMin && v.length <= 120;
}
export type Action =
  | { type: 'start'; mode: Mode } | { type: 'answer'; value: string }
  | { type: 'back' } | { type: 'edit'; key: string } | { type: 'reset' }
  | { type: 'begin'; phase: 'checking' | 'preparing' } | { type: 'posting'; id: number }
  | { type: 'success'; id: number; result: Result } | { type: 'failure'; id: number; error: string; unknown?: boolean };
export function busy(state: AssistantState): boolean { return ['preparing', 'submitting'].includes(state.phase); }
export function reduce(state: AssistantState, action: Action): AssistantState {
  if (busy(state) && !['posting', 'success', 'failure'].includes(action.type)) return state;
  if (action.type === 'reset') return { ...initialState(), revision: state.revision + 1 };
  if (action.type === 'start') return { ...initialState(), mode: action.mode, phase: 'answer', revision: state.revision + 1 };
  if (action.type === 'answer') {
    const key = questions(state)[state.step];
    if (state.phase !== 'answer' || !key) return state;
    if (!validAnswer(key, action.value, state)) return { ...state, error: key === 'paymentIdentifier' && state.mode === 'recipient' && paymentSearchNeedsCountry(state.fields.searchCountry, state.fields.searchRail, action.value) ? 'countryNeeded' : 'invalid' };
    const next = { ...state, fields: { ...state.fields, [key]: action.value.trim() }, revision: state.revision + 1, error: undefined, result: undefined };
    // Editing an "Other" selector may introduce another required question.
    const missing = questions(next).findIndex(q => !(q in next.fields) || !validAnswer(q, next.fields[q], next));
    if (state.editing) return missing >= 0 ? { ...next, step: missing, phase: 'answer' } : { ...next, phase: 'review', editing: false };
    return state.step + 1 < questions(next).length ? { ...next, step: state.step + 1 } : { ...next, phase: 'review' };
  }
  if (action.type === 'back') return { ...state, step: Math.max(0, state.phase === 'answer' ? state.step - 1 : questions(state).length - 1), phase: 'answer', revision: state.revision + 1, error: undefined, result: undefined, effectId: undefined };
  if (action.type === 'edit') { const step = questions(state).indexOf(action.key); return step < 0 ? state : { ...state, step, phase: 'answer', editing: true, revision: state.revision + 1, error: undefined, result: undefined, effectId: undefined }; }
  if (action.type === 'begin') {
    if (state.phase !== 'review' || questions(state).some(q => !validAnswer(q, state.fields[q] ?? '', state))) return state;
    return { ...state, phase: action.phase, effectId: state.revision + 1, revision: state.revision + 1, error: undefined };
  }
  if (action.id !== state.effectId) return state;
  if (action.type === 'posting') return state.phase === 'preparing' ? { ...state, phase: 'submitting' } : state;
  if (action.type === 'success') return { ...state, phase: 'result', result: action.result, effectId: undefined, error: undefined };
  return { ...state, phase: action.unknown ? 'unknown' : 'review', effectId: undefined, error: action.error };
}
