import type {EmailMessage} from './email-message';
import logger from './logger';
export type SendResult='sent'|'already-sent'|'suppressed'|'logged';
export interface MailHubSendOptions {requiredLink?:string;}
export interface MailHubConfig {origin:string;apiKey:string;timeoutMs:number;}
export class EmailNotSentError extends Error {
 constructor(readonly code:string,message:string){super(`Email not sent (${code}): ${message}`);this.name='EmailNotSentError';}
}
const MAILHUB_ATTACHMENT_LIMIT=10*1024*1024,MAILHUB_ATTACHMENT_COUNT_LIMIT=10;
function beforeDeadline<T>(work:Promise<T>,signal:AbortSignal):Promise<T>{
 return new Promise((resolve,reject)=>{const stop=()=>reject(new EmailNotSentError('mailhub_timeout','MailHub request timed out'));if(signal.aborted){stop();return;}signal.addEventListener('abort',stop,{once:true});work.then(value=>{signal.removeEventListener('abort',stop);resolve(value);},error=>{signal.removeEventListener('abort',stop);reject(error);});});
}
async function boundedReply(response:Response,signal:AbortSignal){
 const reader=response.body?.getReader();if(!reader)throw Error('no body');
 const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 let size=0;const parts:Uint8Array[]=[];
 try{while(true){if(signal.aborted)throw Error('timeout');const r=await beforeDeadline(reader.read(),signal);if(signal.aborted)throw Error('timeout');if(r.done)break;size+=r.value.byteLength;if(size>16384)throw Error('oversized');parts.push(r.value);}const body=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!body||typeof body!=='object'||Array.isArray(body))throw Error('shape');return body;}
 finally{signal.removeEventListener('abort',cancel);void reader.cancel().catch(()=>{});try{reader.releaseLock();}catch{}}
}
function asArray(value?: string | string[]): string[] | undefined {
  if (!value) return undefined;
  return Array.isArray(value) ? value : [value];
}

function mailboxAddress(value: string): string {
  const match = value.trim().match(/<([^<>]+)>\s*$/);
  return (match?.[1] || value).trim();
}

function attachmentType(filename: string, declared?: string): string {
  if (declared) return declared;
  const extension = filename.split('.').pop()?.toLowerCase();
  const known: Record<string, string> = {
    pdf: 'application/pdf',
    md: 'text/markdown',
    txt: 'text/plain',
    csv: 'text/csv',
    json: 'application/json',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    zip: 'application/zip',
  };
  return (extension && known[extension]) || 'application/octet-stream';
}

type MailHubAttachment = { filename: string; content: string; contentType: string };

function mailHubAttachments(payload: EmailMessage, requiredLink?: string): MailHubAttachment[] | undefined {
  const attachments = payload.attachments || [];
  if (!attachments.length) return undefined;
  if (attachments.length > MAILHUB_ATTACHMENT_COUNT_LIMIT) {
    throw new EmailNotSentError('too_many_attachments', `MailHub accepts at most ${MAILHUB_ATTACHMENT_COUNT_LIMIT} attachments`);
  }

  const encoded = attachments.map((attachment) => {
    if (!attachment.filename || 'path' in attachment || 'contentId' in attachment || attachment.content === undefined) {
      throw new EmailNotSentError('unsupported_attachment', 'MailHub attachments require filename and inline content');
    }
    const bytes = Buffer.isBuffer(attachment.content)
      ? attachment.content
      : typeof attachment.content==='string'?Buffer.from(attachment.content, 'utf8'):Buffer.from(attachment.content);
    return {
      filename: attachment.filename,
      content: bytes.toString('base64'),
      contentType: attachmentType(attachment.filename, attachment.contentType),
      size: bytes.length,
    };
  });

  const totalBytes = encoded.reduce((sum, attachment) => sum + attachment.size, 0);
  if (totalBytes > MAILHUB_ATTACHMENT_LIMIT) {
    const content = `${'html' in payload ? payload.html || '' : ''}\n${'text' in payload ? payload.text || '' : ''}`;
    if (!requiredLink || !content.includes(requiredLink)) {
      throw new EmailNotSentError('attachment_too_large_no_download_link', 'Attachments exceed 10 MB and the required download link is missing');
    }
    logger.warn(
      { attachmentCount: encoded.length, attachmentBytes: totalBytes },
      '[email] Attachments exceed MailHub limit; sending the link-only message',
    );
    return undefined;
  }

  return encoded.map(({ size: _size, ...attachment }) => attachment);
}

function oneReplyTo(value?: string | string[]): string | undefined {
  if (!value) return undefined;
  if (Array.isArray(value)) {
    if (value.length > 1) throw new EmailNotSentError('unsupported_reply_to', 'MailHub accepts one reply-to address');
    return value[0];
  }
  return value;
}

function assertMailHubCompatible(payload: EmailMessage): void {
  if ('react' in payload && payload.react) throw new EmailNotSentError('unsupported_react_email', 'MailHub requires html or text content');
  if ('template' in payload && payload.template) throw new EmailNotSentError('unsupported_email_template', 'LedgerHound renders its own MailHub message');
  if ('headers' in payload || 'tags' in payload || 'scheduledAt' in payload || 'topicId' in payload) {
    throw new EmailNotSentError('unsupported_email_option', 'Unsupported message fields');
  }
}

export async function sendMailHubMessage(payload: EmailMessage, idempotencyKey: string|undefined, options: MailHubSendOptions, config: MailHubConfig, request: typeof fetch=fetch): Promise<SendResult> {
  const apiKey = config.apiKey;
  if (!apiKey) throw new EmailNotSentError('mailhub_not_configured', 'MAILHUB_API_KEY is not configured');
  assertMailHubCompatible(payload);

  // Validate and encode locally before the network error boundary, so a bad
  // payload is never mislabeled as a retryable MailHub connection failure.
  const requestBody = JSON.stringify({
    from: mailboxAddress(payload.from),
    to: asArray(payload.to),
    cc: asArray(payload.cc),
    bcc: asArray(payload.bcc),
    replyTo: oneReplyTo(payload.replyTo),
    subject: payload.subject,
    html: 'html' in payload ? payload.html : undefined,
    text: 'text' in payload ? payload.text : undefined,
    attachments: mailHubAttachments(payload, options.requiredLink),
    messageCategory: 'transactional',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  let response: Response;
  try {
    response = await beforeDeadline(request(`${config.origin}/api/v1/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: requestBody,
      signal: controller.signal,
      redirect: 'error',
    }),controller.signal);
  } catch (error) {
    clearTimeout(timer);
    const aborted = controller.signal.aborted || error instanceof Error && error.name === 'AbortError';
    throw new EmailNotSentError(aborted ? 'mailhub_timeout' : 'mailhub_network_error', aborted ? 'MailHub request timed out' : 'MailHub request failed');
  }

  let body: { id?: string; status?: string; error?: string; code?: string; message?: string } = {};
  try {
    body = await boundedReply(response, controller.signal) as typeof body;
  } catch {
    throw new EmailNotSentError(controller.signal.aborted?'mailhub_timeout':'mailhub_response_error', 'MailHub response was not confirmed');
  } finally { clearTimeout(timer); }

  if (response.status === 202) {
    if (typeof body.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(body.id) ||
        body.status !== undefined && (typeof body.status !== 'string' || !/^[a-z_]{1,32}$/i.test(body.status))) {
      throw new EmailNotSentError('mailhub_response_error', 'MailHub acceptance was not confirmed');
    }
    logger.info({ transport: 'mailhub', emailId: body.id, status: body.status }, '[email] MailHub accepted email');
    return 'sent';
  }
  const rawCode=body.code || body.error;
  const code=typeof rawCode==='string'&&/^[a-z0-9_]{1,80}$/.test(rawCode)?rawCode:`mailhub_http_${response.status}`;
  if (response.status === 422 && code === 'suppressed_recipient') {
    logger.warn({ transport: 'mailhub', code }, '[email] Recipient is suppressed; no retry');
    return 'suppressed';
  }
  // An identical replay returns the stored response with HTTP202 and the same id.
  // HTTP409 explicitly rejects a DIFFERENT payload under an existing key.
  throw new EmailNotSentError(code, `MailHub returned HTTP ${response.status}`);
}
