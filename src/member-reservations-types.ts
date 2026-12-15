
export type ReservationType = "SMS" | "LMS" | "AUTO";
export type ReservationClassification = "TRANSACTIONAL" | "ADVERTISEMENT";
export type ReservationState =
  | "WAITING"
  | "DISPATCHING"
  | "COMPLETED"
  | "CANCELLED"
  | "FAILED"
  | "PARTIAL";
export type ReservationPiiState = "LIVE" | "ERASED";
export type ReservationItemState =
  | "PENDING"
  | "ACCEPTED"
  | "FAILED"
  | "CANCELLED";
export type ReservationDeliveryState =
  | "accepted"
  | "dispatching"
  | "provider_accepted"
  | "sent"
  | "delivered"
  | "failed"
  | "delivery_unknown";
export type ReservationFailureCode =
  | "schedule_expired"
  | "authority_invalid"
  | "invalid_data"
  | "sender_not_approved"
  | "recipient_suppressed"
  | "policy_denied"
  | "insufficient_funds"
  | "retry_exhausted"
  | "content_blocked"
  | "content_hold_failed";

export interface ReservationRecipient {
  recipient: string;
  variables?: Record<string, string>;
}
// Exactly one target form is legal: an inline recipient list or an audience snapshot.
export interface ReservationCreateInput {
  sender_id: string;
  requested_type: ReservationType;
  classification: ReservationClassification;
  title?: string;
  body: string;
  scheduled_at: string;
  recipients?: ReservationRecipient[];
  audience_snapshot_id?: string;
}
export interface ReservationMutationInput {
  expected_version: number;
}
export interface ReservationRescheduleInput {
  expected_version: number;
  scheduled_at: string;
}
export interface ReservationListQuery {
  limit?: number;
  cursor?: string;
  state?: ReservationState;
}
export interface ReservationDetailQuery {
  item_limit?: number;
  item_cursor?: string;
}
export interface ReservationHeader {
  reservation_id: string;
  state: ReservationState;
  version: number;
  requested_type: ReservationType;
  classification: ReservationClassification;
  scheduled_at: string;
  due_at: string;
  created_at: string;
  terminal_at?: string;
  pii_state: ReservationPiiState;
  total_count: number;
  pending_count: number;
  accepted_count: number;
  failed_count: number;
  cancelled_count: number;
}
// The night window is a Korean wall-clock range the deployment refuses advertising in. It is
// carried verbatim: the client never converts it to an instant or reinterprets its timezone.
export interface ReservationNightWindow {
  timezone: string;
  start: string;
  end: string;
}
// ReservationScheduleBounds is what this deployment enforces, in plain milliseconds and
// counts. Absent bounds are absent: no value here is ever defaulted by the client.
export interface ReservationScheduleBounds {
  minimum_lead_ms: number;
  maximum_horizon_ms: number;
  change_deadline_ms: number;
  expiry_ms: number;
  maximum_split_batches: number;
  split_default_batch_size: number;
  split_default_interval_minutes: number;
  night_window: ReservationNightWindow;
}
export interface ReservationPage {
  reservations: ReservationHeader[];
  next_cursor?: string;
  schedule_bounds: ReservationScheduleBounds;
}
export interface ReservationContent {
  sender_id: string;
  title?: string;
  body: string;
}
export interface ReservationItem {
  ordinal: number;
  state: ReservationItemState;
  recipient_mask?: string;
  message_id?: string;
  delivery_state?: ReservationDeliveryState;
  failure_code?: ReservationFailureCode;
}
export interface ReservationDetail extends ReservationHeader {
  items: ReservationItem[];
  items_next_cursor?: string;
  content?: ReservationContent;
}
