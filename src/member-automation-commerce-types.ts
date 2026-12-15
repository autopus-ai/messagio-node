// Head 109's commerce connections (contracts/v1/automation-commerce.schema.json). Order changes
// on a connected shop become CRM track events (order.paid, order.shipped, order.delivered,
// order.cancelled); workflows they trigger publish only informational sends.

// IMWEB is offered only where the deployment enabled it; elsewhere a create or install answers
// 503 commerce_platform_not_configured.
export type CommercePlatform = "CAFE24" | "NAVER_SMARTSTORE" | "IMWEB";
// REAUTH_REQUIRED: the platform refused the stored credentials and nothing is read until a
// member reinstalls (Cafe24, Imweb) or sets new keys (Smart Store).
export type CommerceConnectionState = "PENDING" | "ACTIVE" | "REAUTH_REQUIRED" | "REVOKED";
// buyer_phone_unavailable: an order's buyer number was masked, missing or a 050 virtual number,
// so its event was not tracked.
export type CommerceErrorCode =
  | "reauth_required"
  | "buyer_phone_unavailable"
  | "buyer_identity_conflict"
  | "platform_rate_limited"
  | "platform_unavailable"
  | "ingest_refused"
  | "oauth_exchange_failed";

export type CommerceConnection = {
  id: string;
  platform: CommercePlatform;
  external_shop_id: string;
  state: CommerceConnectionState;
  token_expires_at: string | null;
  last_error_code: CommerceErrorCode | null;
  version: number;
  created_at: string;
  updated_at: string;
};
export type CommerceConnectionList = { connections: CommerceConnection[] };
// CAFE24: the mall id. NAVER_SMARTSTORE: the Commerce API application id (client_id). IMWEB:
// the site code.
export type CommerceConnectionCreateInput = {
  platform: CommercePlatform;
  external_shop_id: string;
};
export type CommerceOAuthStart = { authorize_url: string; expires_at: string };
// The state and code the Cafe24 or Imweb redirect carried, relayed as they arrived.
export type CommerceOAuthCallbackInput = { state: string; code: string };
// The secret is write-only: no answer ever carries it back.
export type CommerceCredentialsInput = { client_id: string; client_secret: string };
