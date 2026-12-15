import { MemberTransport, type MemberMethod } from "./member-transport.js";
import { MsgmcpError } from "./errors.js";
import { exact, instant, version } from "./member-projections.js";
import { check, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  CommerceConnection,
  CommerceConnectionCreateInput,
  CommerceConnectionList,
  CommerceCredentialsInput,
  CommerceOAuthCallbackInput,
  CommerceOAuthStart,
} from "./member-automation-commerce-types.js";
export type * from "./member-automation-commerce-types.js";

function refuse(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}
const connectionID = /^acc_[0-9a-f]{32}$/;
// IMWEB answers 503 commerce_platform_not_configured where the deployment has not enabled it.
const platforms = ["CAFE24", "NAVER_SMARTSTORE", "IMWEB"];
const states = ["PENDING", "ACTIVE", "REAUTH_REQUIRED", "REVOKED"];
const errors = [
  "reauth_required",
  "buyer_phone_unavailable",
  "buyer_identity_conflict",
  "platform_rate_limited",
  "platform_unavailable",
  "ingest_refused",
  "oauth_exchange_failed",
];
const fields = [
  "id",
  "platform",
  "external_shop_id",
  "state",
  "token_expires_at",
  "last_error_code",
  "version",
  "created_at",
  "updated_at",
];

export function commerceConnection(value: unknown): CommerceConnection {
  const row = exact(value, fields);
  refuse(typeof row.id === "string" && connectionID.test(row.id));
  refuse(platforms.includes(row.platform as string) && states.includes(row.state as string));
  refuse(typeof row.external_shop_id === "string" && /^[!-~]{1,128}$/.test(row.external_shop_id));
  refuse(row.token_expires_at === null || instant(row.token_expires_at));
  refuse(row.last_error_code === null || errors.includes(row.last_error_code as string));
  refuse(version(row.version) && instant(row.created_at) && instant(row.updated_at));
  return { ...row } as CommerceConnection;
}

// MemberAutomationCommerce owns head 109's commerce connections (ACM01-ACM07). OWNER and ADMIN
// write, DEVELOPER reads. Credentials are sealed by the server and never answered; only the
// create declares an Idempotency-Key, and it is always the caller's.
export class MemberAutomationCommerce {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // ACM01
  async listConnections(options: RequestOptions = {}): Promise<CommerceConnectionList> {
    const row = exact(await this.#call("", "GET", options), ["connections"]);
    refuse(Array.isArray(row.connections) && row.connections.length <= 200);
    return { connections: row.connections.map(commerceConnection) };
  }
  // ACM02. A Cafe24 mall id or a Smart Store application id; the shop is connected by ACM04-05
  // (Cafe24) or ACM06 (Smart Store).
  async createConnection(input: CommerceConnectionCreateInput, options: SendOptions): Promise<CommerceConnection> {
    check(visible(options?.idempotencyKey, 128));
    check(input && typeof input === "object" && Object.keys(input).length === 2);
    check(platforms.includes(input.platform));
    check(typeof input.external_shop_id === "string" && /^[A-Za-z0-9_-]{2,64}$/.test(input.external_shop_id));
    const body = { platform: input.platform, external_shop_id: input.external_shop_id };
    return commerceConnection(await this.#call("", "POST", options, body, 201, options.idempotencyKey));
  }
  // ACM03: the state and the last error.
  async getConnection(connectionId: string, options: RequestOptions = {}): Promise<CommerceConnection> {
    return commerceConnection(await this.#call(this.#item(connectionId), "GET", options));
  }
  // ACM04 answers the Cafe24 authorize URL; its state is single-use for ten minutes.
  async startOAuth(connectionId: string, options: RequestOptions = {}): Promise<CommerceOAuthStart> {
    const row = exact(await this.#call(this.#item(connectionId) + "/oauth/start", "POST", options), [
      "authorize_url",
      "expires_at",
    ]);
    refuse(typeof row.authorize_url === "string" && row.authorize_url.startsWith("https://"));
    refuse(instant(row.expires_at));
    return { authorize_url: row.authorize_url, expires_at: row.expires_at };
  }
  // ACM05 relays the redirect's state and code exactly as they arrived.
  async completeOAuth(
    connectionId: string,
    input: CommerceOAuthCallbackInput,
    options: RequestOptions = {},
  ): Promise<CommerceConnection> {
    check(input && typeof input === "object" && Object.keys(input).length === 2);
    check(typeof input.state === "string" && input.state.length === 43);
    check(typeof input.code === "string" && input.code.length >= 1 && input.code.length <= 512);
    const body = { state: input.state, code: input.code };
    return commerceConnection(await this.#call(this.#item(connectionId) + "/oauth/callback", "POST", options, body));
  }
  // ACM06 proves the Smart Store keys by issuing a token before anything is sealed.
  async setCredentials(
    connectionId: string,
    input: CommerceCredentialsInput,
    options: RequestOptions = {},
  ): Promise<CommerceConnection> {
    check(input && typeof input === "object" && Object.keys(input).length === 2);
    check(typeof input.client_id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(input.client_id));
    check(typeof input.client_secret === "string" && /^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{22}$/.test(input.client_secret));
    const body = { client_id: input.client_id, client_secret: input.client_secret };
    return commerceConnection(await this.#call(this.#item(connectionId) + "/credentials", "PUT", options, body));
  }
  // ACM07 is bodyless and final for the connection.
  async disconnect(connectionId: string, options: RequestOptions = {}): Promise<CommerceConnection> {
    return commerceConnection(await this.#call(this.#item(connectionId) + "/disconnect", "POST", options));
  }
  #call(
    suffix: string,
    method: MemberMethod,
    options: RequestOptions,
    body?: Record<string, unknown>,
    expected = 200,
    key?: string,
  ): Promise<unknown> {
    const path = this.#transport.v1("/automation/commerce/connections" + suffix);
    const text = body === undefined ? undefined : JSON.stringify(body);
    return this.#transport.request(path, method, expected, options, text, key, body ? 2048 : undefined, 262144);
  }
  #item(connectionId: string): string {
    check(typeof connectionId === "string" && connectionID.test(connectionId));
    return "/" + connectionId;
  }
}
