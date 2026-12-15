// Closed models for the head-105 Kakao brand message send (KKO-013). Every field is declared by
// contracts/v1/kakao-brand-send.schema.json; a read never names a recipient in clear, only the
// server's mask. The brand template authoring models live in member-kakao-brand.ts, so these
// carry a BrandMessage prefix rather than the KakaoBrand one.

// I reaches channel friends only; M and N reach marketing-consented users (N excludes channel
// friends) and need a consent reference.
export type BrandMessageTargeting = "I" | "M" | "N";
export type BrandMessageStatus =
  | "accepted"
  | "dispatching"
  | "provider_accepted"
  | "delivered"
  | "failed"
  // Unconfirmed a day after acceptance: held for an operator to reconcile, never auto-released.
  | "delivery_unknown";
export type BrandMessageChargeState = "held" | "captured" | "released" | "expired";
export type BrandMessageFallbackState =
  | "none"
  | "requested"
  | "not_needed"
  | "due"
  | "submitted"
  | "skipped";
export type BrandMessageFallbackType = "SMS" | "LMS";

interface BrandMessageCommonInput {
  template_id: string;
  expected_template_version: number;
  sender_id: string;
  targeting: BrandMessageTargeting;
  // Required for M and N; optional for I.
  consent_reference?: string;
  // Send the template's configured SMS/LMS fallback if the brand message is confirmed failed.
  fallback?: boolean;
}
export interface BrandMessageSendInput extends BrandMessageCommonInput {
  recipient: string;
  variables?: Record<string, string>;
}
export interface BrandMessageGroupRecipientInput {
  recipient: string;
  variables?: Record<string, string>;
}
// Exactly one of recipients and audience_snapshot_id names who the group is sent to.
export type BrandMessageGroupInput = BrandMessageCommonInput &
  (
    | { recipients: BrandMessageGroupRecipientInput[]; audience_snapshot_id?: never }
    | { audience_snapshot_id: string; recipients?: never }
  );
export interface BrandMessageListQuery {
  limit?: number;
  cursor?: string;
}

// The hold is captured only on a confirmed DELIVERED and released on a confirmed FAILED;
// expired means it lapsed before a result and nothing was charged.
export interface BrandMessageCharge {
  state: BrandMessageChargeState;
  amount_minor: number;
  currency: "KRW";
}
export interface BrandMessageFallback {
  state: BrandMessageFallbackState;
  type: BrandMessageFallbackType | null;
  reason: string | null;
  reservation_id: string | null;
}
export interface BrandMessage {
  message_id: string;
  group_id: string | null;
  status: BrandMessageStatus;
  recipient_mask: string;
  profile_id: string;
  template_id: string;
  template_version: number;
  targeting: BrandMessageTargeting;
  // The workspace's 080 unsubscribe number for M and N, null for I.
  unsubscribe_number: string | null;
  charge: BrandMessageCharge;
  fallback: BrandMessageFallback;
  accepted_at: string;
  updated_at: string;
}
export interface BrandMessageGroupCounts {
  accepted: number;
  dispatching: number;
  provider_accepted: number;
  delivered: number;
  failed: number;
}
export interface BrandMessageGroup {
  group_id: string;
  template_id: string;
  template_version: number;
  targeting: BrandMessageTargeting;
  audience_snapshot_id: string | null;
  fallback_type: BrandMessageFallbackType | null;
  total_count: number;
  created_at: string;
  counts: BrandMessageGroupCounts;
}
export interface BrandMessageGroupDetail extends BrandMessageGroup {
  messages: BrandMessage[];
}
export interface BrandMessagePage {
  items: BrandMessage[];
  next_cursor: string | null;
}
export interface BrandMessageGroupPage {
  items: BrandMessageGroup[];
  next_cursor: string | null;
}
export interface BrandMessageSendResult {
  message: BrandMessage;
  replayed: boolean;
}
export interface BrandMessageGroupResult {
  group: BrandMessageGroup;
  replayed: boolean;
}
