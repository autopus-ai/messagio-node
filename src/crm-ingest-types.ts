import type { MsgmcpError } from "./errors.js";

// Shapes of contracts/v1/crm-ingest.schema.json as a server-side caller writes them. Member
// names are the wire names, as everywhere else in this SDK, so a payload logged by the caller
// reads exactly like the request the server received.

export type CrmJsonValue =
  | string
  | number
  | boolean
  | null
  | readonly CrmJsonValue[]
  | { readonly [key: string]: CrmJsonValue };
export type CrmProperties = { readonly [key: string]: CrmJsonValue };
export type CrmTraitValue = string | number | boolean | null;
export type CrmTraits = { readonly [key: string]: CrmTraitValue };
export type CrmConsentValue = "GRANTED" | "DENIED";
export interface CrmConsent {
  readonly analytics?: CrmConsentValue;
  readonly marketing?: CrmConsentValue;
}
export interface CrmContext {
  readonly library?: { readonly name: string; readonly version: string };
  readonly app?: { readonly id?: string; readonly version?: string; readonly build?: string };
  readonly os?: { readonly name?: string; readonly version?: string };
  readonly locale?: string;
  readonly timezone?: string;
}

// Every item names at least one identity. The union states that at compile time so a call
// without either is a type error rather than a local identity_missing refusal.
export type CrmIdentity =
  | { readonly anonymous_id: string; readonly user_id?: string }
  | { readonly anonymous_id?: string; readonly user_id: string };

// event_id and timestamp may be omitted: the client then mints a lowercase UUIDv4 and the
// current instant. The minted id is returned so a caller can resend the same event later and
// have it counted as a replay instead of a second event.
interface CrmItemCommon {
  readonly event_id?: string;
  readonly timestamp?: string | Date;
  readonly context?: CrmContext;
}
export type CrmTrackInput = CrmIdentity &
  CrmItemCommon & {
    readonly event: string;
    readonly properties?: CrmProperties;
  };
export type CrmIdentifyInput = CrmIdentity &
  CrmItemCommon & {
    readonly traits?: CrmTraits;
    readonly consent?: CrmConsent;
  };
export type CrmBatchItemInput =
  | (CrmTrackInput & { readonly type: "track" })
  | (CrmIdentifyInput & { readonly type: "identify" });

// Per-item outcomes. dropped_consent is not an error: the profile denied analytics, the call
// still answers 200 and the item must not be retried. event_name_unregistered only answers
// publishable keys, because a secret key registers a new name on first use.
export type CrmRejectionCode =
  | "item_invalid"
  | "invalid_event_id"
  | "invalid_timestamp"
  | "invalid_anonymous_id"
  | "invalid_user_id"
  | "identity_missing"
  | "invalid_event_name"
  | "properties_invalid"
  | "properties_too_large"
  | "traits_invalid"
  | "trait_reserved"
  | "consent_invalid"
  | "context_invalid"
  | "context_too_large"
  | "identity_token_required"
  | "consent_not_allowed"
  | "consent_wording_required"
  | "too_old"
  | "event_id_conflict"
  | "dropped_consent"
  | "attribute_unregistered"
  | "attribute_limit_reached"
  | "event_name_blocked"
  | "event_name_limit_reached"
  | "event_name_unregistered"
  | "crm_identity_conflict"
  | "profile_erasing"
  // The workspace holds its maximum number of profiles, so the item that would have created
  // one is dropped while the rest of the batch is stored. A retry cannot change it.
  | "profile_cap_reached"
  // A null traits.phone on a profile whose SMS marketing consent is DENIED: the link stays, so
  // the refusal keeps applying to that number.
  | "phone_unlink_denied_consent";

// item_too_large is never a server answer: it marks an item that could not fit in a request
// body on its own and was therefore never sent.
export type CrmLocalRejectionCode = CrmRejectionCode | "item_too_large";

export interface CrmIngestResult {
  readonly accepted: number;
  readonly duplicate: number;
  readonly rejected: readonly { readonly index: number; readonly code: CrmRejectionCode }[];
}
export interface CrmSingleResult extends CrmIngestResult {
  readonly event_id: string;
}
// A batch is cut into several requests, and each request commits or fails on its own. The
// result therefore says which input indexes were never delivered (unsent) and the failure that
// stopped delivery, instead of throwing away the progress already committed. Every index in
// rejected and unsent points into the caller's array, not into a request chunk.
export interface CrmBatchResult {
  readonly accepted: number;
  readonly duplicate: number;
  readonly rejected: readonly { readonly index: number; readonly code: CrmLocalRejectionCode }[];
  readonly event_ids: readonly string[];
  readonly unsent: readonly number[];
  readonly error?: MsgmcpError;
}

export interface CrmIngestClientOptions {
  // The public listener origin that serves /v1/track, /v1/identify and /v1/batch.
  readonly baseURL: string;
  // A secret ingest key, msk_ev_<id>.<secret>. It is never a customer API key.
  readonly secretKey: string;
  readonly fetch?: typeof globalThis.fetch;
  // Automatic retries are off by default, as in the rest of this SDK. Ingest is safe to retry
  // because the server deduplicates on event_id, so a caller may opt in to up to ten retries
  // on 429, 5xx and network failures with the contract's backoff.
  readonly maxRetries?: number;
  // Timeout of one attempt in ms: 1-600000, default 30000. An expired attempt counts as a
  // network failure, so it is retried when maxRetries allows and is a "network" error otherwise.
  readonly timeoutMs?: number;
  // Deterministic seams for the backoff schedule and the clock. Production callers omit them.
  readonly sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
  readonly random?: () => number;
  readonly now?: () => Date;
}
export interface CrmIngestRequestOptions {
  readonly signal?: AbortSignal;
}
