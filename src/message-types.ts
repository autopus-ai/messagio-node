import type { AdvertisingComposition, AdvertisingRequest, ComplianceWarning, Deferral, MessagePrice } from "./preview.js";

// The advertising request fields are valid only with classification ADVERTISEMENT; with
// TRANSACTIONAL the server refuses them as validation_failed.
export interface CompositionBase extends AdvertisingRequest {
  sender_id: string;
  classification: "TRANSACTIONAL" | "ADVERTISEMENT";
  mode: "NORMAL" | "TEST";
  requested_type: "SMS" | "LMS" | "MMS" | "AUTO";
  media?: [{ asset_id: string }];
  title?: string;
  body: string;
}
// The two addressing forms are exclusive in the type system: neither can borrow the other's.
export interface SingleComposition extends CompositionBase {
  recipient: string;
  variables?: Record<string, string>;
  recipients?: never;
}
export interface RecipientVariables {
  recipient: string;
  variables?: Record<string, string>;
}
export interface GroupComposition extends CompositionBase {
  recipients: RecipientVariables[];
  recipient?: never;
  variables?: never;
}
export type Composition = SingleComposition | GroupComposition;
export type MessageState =
  | "accepted"
  | "dispatching"
  | "provider_accepted"
  | "sent"
  | "delivered"
  | "failed"
  | "delivery_unknown";
// A send answer may also be scheduled: an ADVERTISEMENT asked inside the night window under
// night_policy=defer is reserved for the next 08:01 KST.
export type AcceptedMessageState = MessageState | "scheduled";
// The masked metadata every message row carries; reads add their own members.
export interface MessageFields {
  message_id: string;
  state: MessageState;
  resolved_type: "SMS" | "LMS" | "MMS";
  mode: "NORMAL" | "TEST";
  title_bytes: number;
  body_bytes: number;
  media_count: number;
  recipient_mask: string;
}
// The single-recipient send answer.
export interface Message extends Omit<MessageFields, "state">, Partial<Deferral> {
  state: AcceptedMessageState;
  replayed: boolean;
  compliance_warnings?: ComplianceWarning[];
  advertising?: AdvertisingComposition;
  price?: MessagePrice;
}
// One recipient of a group send: an ADVERTISEMENT recipient the consent rules skip answers
// state excluded with only its mask (no message, no charge).
export type MessageGroupStatus =
  | (Omit<MessageFields, "state"> & { state: AcceptedMessageState })
  | { state: "excluded"; recipient_mask: string };
// A group send produced several messages, so it has no message identifier of its own.
export interface MessageGroup extends Partial<Deferral> {
  replayed: boolean;
  statuses: MessageGroupStatus[];
  compliance_warnings?: ComplianceWarning[];
}
