import { exact } from "./member-projections.js";
import { bounded, instant, instantOrNull, oneOf, refuse } from "./member-crm-shape.js";

// CRM32: one contact's send history, newest first, 50 per page. History is per contact and is
// never merged by phone number. status is the message status; ACCEPTED means the platform
// accepted the message for sending (접수), never that it was delivered. A reservation ordinal
// that never became a message reports its item state (pending, failed, cancelled).
export type CrmSendSourceKind = "RESERVATION" | "BRAND_GROUP" | "ALIMTALK_GROUP" | "RCS_GROUP";
export type CrmSendChannel = "sms" | "lms" | "mms" | "alimtalk" | "brand" | "rcs";
export interface CrmContactSend {
  source_kind: CrmSendSourceKind;
  source_id: string;
  ordinal: number;
  channel: CrmSendChannel | null;
  status: string;
  accepted_at: string | null;
  created_at: string;
}
export interface CrmContactSendPage {
  sends: CrmContactSend[];
  next_cursor: string | null;
}
export interface CrmContactSendQuery {
  // The opaque next_cursor of the previous page.
  cursor?: string;
}

export const sendCursor = /^[A-Za-z0-9_-]{1,700}$/;
const sourceKind = oneOf(["RESERVATION", "BRAND_GROUP", "ALIMTALK_GROUP", "RCS_GROUP"] as const);
const channel = oneOf(["sms", "lms", "mms", "alimtalk", "brand", "rcs"] as const);

export function contactSend(value: unknown): CrmContactSend {
  const row = exact(value, ["source_kind", "source_id", "ordinal", "channel", "status", "accepted_at", "created_at"]);
  refuse(sourceKind(row.source_kind) && typeof row.source_id === "string" && row.source_id.length > 0);
  refuse(bounded(row.ordinal, 1, Number.MAX_SAFE_INTEGER) && (row.channel === null || channel(row.channel)));
  refuse(typeof row.status === "string" && row.status.length > 0);
  refuse(instantOrNull(row.accepted_at) && instant(row.created_at));
  return row as unknown as CrmContactSend;
}

export function contactSendPage(value: unknown): CrmContactSendPage {
  const row = exact(value, ["sends", "next_cursor"]);
  refuse(Array.isArray(row.sends) && row.sends.length <= 50);
  refuse(row.next_cursor === null || (typeof row.next_cursor === "string" && sendCursor.test(row.next_cursor)));
  return { sends: (row.sends as unknown[]).map(contactSend), next_cursor: row.next_cursor as string | null };
}
