/** Same full-form draft as before; hand-off stays on the origin, never in a URL. */
export const REPORT_DRAFT_STORAGE_KEY = 'ledgerhound:payment-report-draft:v2';
export const REPORT_STEP_COUNT = 6;
export interface PaymentReportDraft {
  fields: Record<string, string | boolean>;
  step: number;
  updatedAt: string;
}
export function buildPaymentReportDraft(fields: Record<string, string>, now: string): PaymentReportDraft {
  const names = ['country','rail','paymentMethodDetails','paymentIdentifier','category','categoryDetails','saleChannel','saleChannelDetails','itemOrService','amount','currency','incidentDate','description','reporterEmail'];
  const draft: Record<string, string | boolean> = {};
  for (const name of names) if (typeof fields[name] === 'string') draft[name] = fields[name];
  draft.refundRequested = false;
  return { fields: draft, step: REPORT_STEP_COUNT - 1, updatedAt: now };
}
