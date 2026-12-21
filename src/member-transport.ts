import { attemptTimeoutMs } from "./attempt-timeout.js";
import { managementRequest, type Download } from "./management-request.js";
import { identifier } from "./member-projections.js";
import { check, origin, visible } from "./validation.js";
import type { MemberClientOptions } from "./member-types.js";
import type { RequestOptions } from "./types.js";

export type MemberMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

// MemberTransport carries the member-session credential and the workspace the session is
// scoped to. Every member family routes through it, so the credential, the framing bounds and
// the caller-owned idempotency rule are stated once instead of per family.
export class MemberTransport {
  readonly workspace: string;
  #base: string;
  #token: string;
  #fetch: typeof globalThis.fetch;
  #timeoutMs: number;
  constructor(options: MemberClientOptions) {
    check(options && typeof options === "object");
    this.#base = origin(options.memberBaseURL);
    check(visible(options.sessionToken, 4096));
    this.#token = options.sessionToken;
    check(identifier(options.workspaceID));
    this.workspace = options.workspaceID;
    this.#fetch = options.fetch ?? globalThis.fetch;
    check(typeof this.#fetch === "function");
    this.#timeoutMs = attemptTimeoutMs(options.timeoutMs);
  }
  // v1 is the workspace-scoped member surface; api is the /api/v1 console surface; account is
  // the account-scoped surface that carries no workspace segment.
  v1(suffix: string): string {
    return "/v1/workspaces/" + this.workspace + suffix;
  }
  api(suffix: string): string {
    return "/api/v1/workspaces/" + this.workspace + suffix;
  }
  account(suffix: string): string {
    return "/v1/account" + suffix;
  }
  // The OAuth consent surface is served at the origin root: it carries neither the /v1
  // workspace prefix nor the /api/v1 console prefix.
  oauth(suffix: string): string {
    return "/oauth" + suffix;
  }
  async request(
    path: string,
    method: MemberMethod,
    // A route that answers one status on first acceptance and another on an exact replay
    // declares both; the caller states them rather than the client guessing one.
    expected: number | readonly number[],
    options: RequestOptions,
    body?: string,
    idempotencyKey?: string,
    maximumBodyBytes?: number,
    // A route whose contract publishes an answer larger than the envelope default states its
    // own ceiling here, so a bounded content page or an inlined recipient file is read whole
    // instead of being refused as over-long.
    maximumResponseBytes?: number,
    download?: Download,
  ): Promise<unknown> {
    // The idempotency key is always the caller's: this client never mints one. Whether a route
    // requires the header is the route's own contract, so the family module asserts presence;
    // here a supplied key is only bounded, and an absent key is never substituted.
    if (idempotencyKey !== undefined) check(visible(idempotencyKey, 128));
    const { signal } = options ?? {};
    return managementRequest(
      this.#fetch,
      this.#base,
      this.#token,
      path,
      method,
      expected,
      signal === undefined ? {} : { signal },
      body,
      idempotencyKey,
      "member",
      maximumBodyBytes,
      maximumResponseBytes,
      this.#timeoutMs,
      download,
    );
  }
}
