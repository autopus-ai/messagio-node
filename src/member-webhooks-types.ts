// Head 106's delivery-result webhook endpoints, as contracts/v1/webhook-endpoints.schema.json
// declares them. Every route is OWNER or ADMIN and none declares an Idempotency-Key: the writes
// are guarded by the endpoint's version instead, so a stale or repeated write is refused.

export type WebhookEventType =
  | "message.accepted"
  | "message.provider_accepted"
  | "message.delivered"
  | "message.failed"
  | "message.fallback";
export type WebhookEndpointState = "ACTIVE" | "DISABLED";
// "gone" is the server's own decision after the receiver answered 410, "failing" its circuit
// breaker after a long run of failed attempts; "manual" is a member's.
export type WebhookDisabledReason = "manual" | "gone" | "failing";
export type WebhookTestErrorCode =
  | "http_status"
  | "timeout"
  | "connection_failed"
  | "destination_refused"
  | "tls_failed";
export type WebhookDeliveryErrorCode =
  | WebhookTestErrorCode
  | "endpoint_disabled"
  | "endpoint_gone"
  | "attempts_exhausted";
export type WebhookDeliveryState = "PENDING" | "SUCCEEDED" | "FAILED";

export interface WebhookEndpoint {
  id: string;
  url: string;
  description: string;
  event_types: WebhookEventType[];
  state: WebhookEndpointState;
  disabled_reason: WebhookDisabledReason | null;
  version: number;
  created_at: string;
  updated_at: string;
}
export interface WebhookEndpointList {
  endpoints: WebhookEndpoint[];
}
// The secret exists only on the create and rotate answers. No read returns it, so a caller that
// loses it rotates rather than reads.
export interface WebhookEndpointSecret {
  endpoint: WebhookEndpoint;
  secret: string;
}
export interface WebhookEndpointCreateInput {
  url: string;
  description?: string;
  event_types: WebhookEventType[];
}
export interface WebhookEndpointPatchInput {
  expected_version: number;
  url?: string;
  description?: string;
  event_types?: WebhookEventType[];
  state?: WebhookEndpointState;
}
export interface WebhookVersionInput {
  expected_version: number;
}
export interface WebhookTestResult {
  delivered: boolean;
  status_code: number | null;
  error_code: WebhookTestErrorCode | null;
  duration_ms: number;
}
export interface WebhookDeliveryQuery {
  limit?: number;
  cursor?: string;
}
export interface WebhookDelivery {
  event_id: string;
  event_type: WebhookEventType;
  message_id: string;
  state: WebhookDeliveryState;
  attempts: number;
  last_status_code: number | null;
  last_error_code: WebhookDeliveryErrorCode | null;
  next_attempt_at: string | null;
  created_at: string;
  completed_at: string | null;
}
export interface WebhookDeliveryPage {
  deliveries: WebhookDelivery[];
  next_cursor: string | null;
}
