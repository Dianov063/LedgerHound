/** LedgerHound owns its rendered email contract; no external provider SDK types. */
export interface EmailAttachment {
  filename:string;
  content:string|Buffer|Uint8Array;
  contentType?:string;
}
export interface EmailMessage {
  from:string;
  to:string|string[];
  subject:string;
  html?:string;
  text?:string;
  cc?:string|string[];
  bcc?:string|string[];
  replyTo?:string|string[];
  attachments?:EmailAttachment[];
}
