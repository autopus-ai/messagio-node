import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact } from "./member-projections.js";
import { check, visible } from "./validation.js";
import type { RequestOptions } from "./types.js";

// The declared bounds of the OAuth consent routes (OCS01, OCS02). They are the server's,
// restated so an obviously invalid request is refused before it is sent.
const requestBytes = 32768;
const uriLength = 2048;
const scopeLength = 512;
const envelopeLength = 16384;
const clientTypes = ["PUBLIC", "CONFIDENTIAL"] as const;

// The authorization parameters the member is being asked to consent to. response_type and
// code_challenge_method each admit exactly one value in the contract, so the caller states
// them rather than this client substituting a protocol constant on its behalf.
export interface OAuthConsentPreviewInput {
  client_id: string;
  redirect_uri: string;
  response_type: "code";
  scope: string;
  resource: string;
  state: string;
  code_challenge: string;
  code_challenge_method: "S256";
}
// The consent receipt and its envelope are opaque credentials the decision route requires
// back verbatim. They are never parsed, cached or re-derived here.
export interface OAuthConsentPreview {
  receipt: string;
  envelope: string;
  expires_at: string;
  client_id: string;
  client_type: (typeof clientTypes)[number];
  workspace_id: string;
  scope: string;
  resource: string;
  redirect_uri: string;
}
export interface OAuthConsentDecisionInput {
  receipt: string;
  envelope: string;
  // The member's own answer. There is no default: a decision is never assumed.
  allow: boolean;
}
export interface OAuthConsentGrant {
  redirect_uri: string;
  state: string;
  code: string;
}
export interface OAuthConsentDenial {
  redirect_uri: string;
  state: string;
  error: "access_denied";
}
export type OAuthConsentDecision = OAuthConsentGrant | OAuthConsentDenial;

const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const token = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
const uri = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= uriLength &&
  value.isWellFormed();
const scope = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= scopeLength &&
  value.isWellFormed();

function preview(value: unknown): OAuthConsentPreview {
  const row = exact(value, [
    "receipt",
    "envelope",
    "expires_at",
    "client_id",
    "client_type",
    "workspace_id",
    "scope",
    "resource",
    "redirect_uri",
  ]);
  if (
    !token(row.receipt) ||
    typeof row.envelope !== "string" ||
    !/^[A-Za-z0-9_-]{1,16384}$/.test(row.envelope) ||
    row.envelope.length > envelopeLength ||
    typeof row.expires_at !== "string" ||
    !/Z$/.test(row.expires_at) ||
    !Number.isFinite(Date.parse(row.expires_at)) ||
    !visible(row.client_id, 128) ||
    !(clientTypes as readonly string[]).includes(row.client_type as string) ||
    !visible(row.workspace_id, 128) ||
    !scope(row.scope) ||
    !uri(row.resource) ||
    !uri(row.redirect_uri)
  )
    return fail();
  return {
    receipt: row.receipt,
    envelope: row.envelope,
    expires_at: row.expires_at,
    client_id: row.client_id,
    client_type: row.client_type as OAuthConsentPreview["client_type"],
    workspace_id: row.workspace_id,
    scope: row.scope,
    resource: row.resource,
    redirect_uri: row.redirect_uri,
  };
}
// The decision answer is one of two closed arms. A body carrying both an authorization code
// and a denial, or neither, is refused rather than resolved in the caller's favour.
function decision(value: unknown): OAuthConsentDecision {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return fail();
  const granted = Object.hasOwn(value, "code");
  const denied = Object.hasOwn(value, "error");
  if (granted === denied) return fail();
  const row = exact(value, [
    "redirect_uri",
    "state",
    granted ? "code" : "error",
  ]);
  if (
    !uri(row.redirect_uri) ||
    typeof row.state !== "string" ||
    !/^[!-~]{1,256}$/.test(row.state)
  )
    return fail();
  if (granted) {
    if (!token(row.code)) return fail();
    return {
      redirect_uri: row.redirect_uri,
      state: row.state,
      code: row.code,
    };
  }
  if (row.error !== "access_denied") return fail();
  return {
    redirect_uri: row.redirect_uri,
    state: row.state,
    error: "access_denied",
  };
}

// MemberOAuthConsent speaks the two member-session consent routes. Neither declares
// Idempotency-Key: the receipt the preview issues is the single-use token that makes the
// decision exactly-once, so no key is sent and none is minted.
export class MemberOAuthConsent {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async preview(
    input: OAuthConsentPreviewInput,
    options: RequestOptions = {},
  ): Promise<OAuthConsentPreview> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      Object.keys(input).length === 8 &&
        visible(input.client_id, 128) &&
        uri(input.redirect_uri) &&
        input.response_type === "code" &&
        scope(input.scope) &&
        uri(input.resource) &&
        typeof input.state === "string" &&
        /^[!-~]{1,256}$/.test(input.state) &&
        token(input.code_challenge) &&
        input.code_challenge_method === "S256",
    );
    return preview(
      await this.#transport.request(
        this.#transport.oauth("/consents/preview"),
        "POST",
        200,
        options,
        JSON.stringify({
          client_id: input.client_id,
          redirect_uri: input.redirect_uri,
          response_type: "code",
          scope: input.scope,
          resource: input.resource,
          state: input.state,
          code_challenge: input.code_challenge,
          code_challenge_method: "S256",
        }),
        undefined,
        requestBytes,
      ),
    );
  }
  async decide(
    input: OAuthConsentDecisionInput,
    options: RequestOptions = {},
  ): Promise<OAuthConsentDecision> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      Object.keys(input).length === 3 &&
        token(input.receipt) &&
        typeof input.envelope === "string" &&
        /^[A-Za-z0-9_-]{1,16384}$/.test(input.envelope) &&
        typeof input.allow === "boolean",
    );
    return decision(
      await this.#transport.request(
        this.#transport.oauth("/consents/decision"),
        "POST",
        200,
        options,
        JSON.stringify({
          receipt: input.receipt,
          envelope: input.envelope,
          allow: input.allow,
        }),
        undefined,
        requestBytes,
      ),
    );
  }
}
