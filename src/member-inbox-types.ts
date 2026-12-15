import { MsgmcpError } from "./errors.js";

// The declared bounds of the account inbox routes (INB01-INB06). They are the server's,
// restated so an obviously invalid request is refused before it is sent; nothing is defaulted.
export const inboxPageLimit = 100;
const titleBytes = 140;
const bodyBytes = 2000;
const cutoffLength = 1024;
export const inboxCategories = [
  "GENERAL",
  "NOTICE",
  "REPORT",
  "AUTHENTICATION",
  "CONTACTS",
  "POINT",
] as const;

export type InboxCategory = (typeof inboxCategories)[number];

// A notice is one of three closed shapes discriminated by kind. The recipient and support
// shapes carry no workspace and no category; the operator shape carries both. They are never
// collapsed, so a caller cannot read a workspace off a notice that has none.
export interface RecipientNotice {
  notification_id: string;
  kind: "recipient_registered";
  template_version: 1;
  title: string;
  body: string;
  created_at: string;
  read_at?: string;
}
export interface OperatorNotice {
  notification_id: string;
  kind: "operator_notice";
  template_version: 1;
  category: InboxCategory;
  workspace_id: string;
  title: string;
  body: string;
  created_at: string;
  read_at?: string;
}
// Raised once when an operator answers one of the account's support inquiries. A replayed
// reply raises none. This kind has no archive relation: archiving one is refused as
// unavailable by design, so a caller must not offer archiving for it.
export interface SupportReplyNotice {
  notification_id: string;
  kind: "support_reply_notice";
  template_version: 1;
  title: string;
  body: string;
  created_at: string;
  read_at?: string;
}
export type InboxNotice =
  | RecipientNotice
  | OperatorNotice
  | SupportReplyNotice;

export interface InboxQuery {
  limit?: number;
  cursor?: string;
}
export interface InboxPage {
  notifications: InboxNotice[];
  next_cursor?: string;
  // Unread notices on this page only. It is not an account-wide unread total.
  page_unread_count: number;
}
// The bulk read is anchored on a cutoff the caller read from the cutoff route, and walks
// backwards through the pages the server hands back. No anchor is invented here.
export interface InboxReadAllInput {
  cutoff_notification_id: string;
  before_notification_id?: string;
}
export interface InboxReadAllResult {
  marked_count: number;
  // Null when the walk is finished; it is never substituted with an absent field.
  next_before_notification_id: string | null;
}
export interface InboxCutoff {
  cutoff_notification_id: string | null;
}

const utf8 = new TextEncoder();
export const inboxFail = (): never => {
  throw new MsgmcpError("protocol");
};
export const noticeID = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);
export const cutoffToken = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= cutoffLength &&
  /^(?:[A-Za-z0-9][A-Za-z0-9_-]{0,127}|inb49_[A-Za-z0-9_-]{1,1018})$/.test(
    value,
  );
// The inbox declares microsecond precision exactly, not any RFC3339 instant.
export const noticeStamp = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) &&
  Number.isFinite(Date.parse(value));
export const noticeCount = (value: unknown, maximum: number): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= maximum;

// The rendered title and body are read as declared text rather than pinned to the server's
// exact copy: template_version is the field that guards a template change, so pinning the
// wording here would refuse a copy edit the contract permits under the same version.
export function noticeShared(row: Record<string, unknown>): void {
  const text = (value: unknown, maximum: number): boolean =>
    typeof value === "string" &&
    value.length > 0 &&
    value.isWellFormed() &&
    utf8.encode(value).length <= maximum;
  if (
    row.template_version !== 1 ||
    !text(row.title, titleBytes) ||
    !text(row.body, bodyBytes) ||
    !noticeStamp(row.created_at) ||
    (Object.hasOwn(row, "read_at") && !noticeStamp(row.read_at))
  )
    inboxFail();
}
