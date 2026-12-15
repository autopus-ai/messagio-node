import { MsgmcpError } from "../errors.js";
import { canonicalJSON } from "./json.js";
import { encodeBinary, encodeMultipart } from "./multipart.js";
import type { ShapeTable } from "./decode.js";
import type { RetrySettings } from "./retry.js";
import type { CallArguments, CallOptions, Operation, Origin } from "./operation.js";

// Builds the one request an operation call sends, or refuses the call before anything is sent.
// Every refusal here is a caller error (kind "validation"): nothing reached the network.

export interface HostConfig {
  readonly origins: Partial<Record<Origin, string>>;
  readonly apiKey?: string;
  readonly ingestKey?: string;
  readonly publishableKey?: string;
  readonly workspaceId?: string;
  readonly fetch: typeof globalThis.fetch;
  readonly userAgent: string;
  // The generated strict-decode table; answers are checked against op.decode when present.
  readonly shapes?: ShapeTable;
  readonly retry?: RetrySettings;
}

export interface BuiltRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body?: string | Uint8Array<ArrayBuffer>;
  // The secret that must never come back in an answer.
  readonly secret?: string;
  // The Idempotency-Key the request carries (supplied or generated), reported on its errors.
  readonly idempotencyKey?: string;
}

const refuse = (): never => {
  throw new MsgmcpError("validation");
};
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const visible = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && /^[!-~]+$/.test(value);

// escapeSegment percent-encodes every byte outside RFC 3986 unreserved (A-Z a-z 0-9 - . _ ~).
// "." and ".." are refused: a URL parser would resolve them as a path step.
export function escapeSegment(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024 || !value.isWellFormed()) refuse();
  if (value === "." || value === "..") refuse();
  return encodeURIComponent(value as string).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function callOptions(options: unknown): CallOptions {
  if (options === undefined) return {};
  if (!record(options) || !Object.keys(options).every((k) => k === "signal" || k === "idempotencyKey" || k === "maxRetries")) refuse();
  const o = options as CallOptions;
  if (o.signal !== undefined && !(o.signal instanceof AbortSignal)) refuse();
  if (o.idempotencyKey !== undefined && !visible(o.idempotencyKey, 256)) refuse();
  if (o.maxRetries !== undefined && typeof o.maxRetries !== "number") refuse();
  return o;
}

function path(config: HostConfig, op: Operation, values: readonly unknown[]): string {
  const names = op.pathParams ?? [];
  if (values.length !== names.length) refuse();
  let out = op.path;
  if (out.includes("{workspace_id}")) {
    const workspace = escapeSegment(config.workspaceId);
    out = out.replace("{workspace_id}", () => workspace);
  }
  names.forEach((name, i) => {
    const segment = escapeSegment(values[i]);
    out = out.replace(`{${name}}`, () => segment);
  });
  return out;
}

function query(op: Operation, input: unknown, credential: [string, string] | undefined): string {
  if (input !== undefined && !record(input)) refuse();
  const given = (input ?? {}) as Record<string, unknown>;
  const declared = op.query ?? [];
  if (!Object.keys(given).every((k) => declared.some((p) => p.name === k))) refuse();
  const params = new URLSearchParams();
  for (const p of declared) {
    const value = given[p.name];
    if (value === undefined) {
      if (p.required) refuse();
      continue;
    }
    if (typeof value === "number" ? !Number.isFinite(value) : typeof value !== "string" && typeof value !== "boolean")
      refuse();
    if (typeof value === "string" && !value.isWellFormed()) refuse();
    params.append(p.name, String(value));
  }
  if (credential) params.append(...credential);
  const text = params.toString();
  return text ? `?${text}` : "";
}

function extraHeaders(op: Operation, input: unknown, headers: Headers): void {
  if (input !== undefined && !record(input)) refuse();
  const given = (input ?? {}) as Record<string, unknown>;
  const declared = op.headers ?? [];
  if (!Object.keys(given).every((k) => declared.some((p) => p.name === k))) refuse();
  for (const p of declared) {
    const value = given[p.name];
    if (value === undefined) {
      if (p.required) refuse();
    } else if (typeof value === "string" && /^[ -~]{1,1024}$/.test(value)) headers.set(p.name, value);
    else refuse();
  }
}

export function buildRequest(config: HostConfig, op: Operation, args: CallArguments, options: CallOptions): BuiltRequest {
  const base = config.origins[op.origin] ?? refuse();
  const headers = new Headers({ Accept: "application/json", "User-Agent": config.userAgent });
  let secret: string | undefined;
  let credentialQuery: [string, string] | undefined;
  if (op.credential === "crm_publishable_key") {
    credentialQuery = [op.credentialQuery ?? refuse(), config.publishableKey ?? refuse()];
  } else {
    secret = (op.credential === "api_key" ? config.apiKey : config.ingestKey) ?? refuse();
    headers.set("Authorization", `Bearer ${secret}`);
  }
  const idempotencyKey = idempotencyKeyFor(op, options.idempotencyKey);
  if (idempotencyKey !== undefined) headers.set("Idempotency-Key", idempotencyKey);
  extraHeaders(op, args.headers, headers);
  const url = base + path(config, op, args.path ?? []) + query(op, args.query, credentialQuery);
  let body: string | Uint8Array<ArrayBuffer> | undefined;
  if (op.body === "json") {
    if (args.body === undefined) refuse();
    body = canonicalJSON(args.body);
    headers.set("Content-Type", "application/json");
  } else if (op.body === "multipart" || op.body === "binary") {
    const encoded = op.body === "binary" ? encodeBinary(args.body) : encodeMultipart(args.body);
    body = encoded.bytes;
    headers.set("Content-Type", encoded.contentType);
  } else if (args.body !== undefined) refuse();
  const size = typeof body === "string" ? new TextEncoder().encode(body).length : (body?.length ?? 0);
  if (op.bounds?.maxBodyBytes !== undefined && size > op.bounds.maxBodyBytes) refuse();
  return { url, method: op.method, headers, body, secret, idempotencyKey };
}

// idempotencyKeyFor is the key a call sends: a required key is the caller's (1-128); an optional
// key (1-256) is the caller's when supplied, else a fresh lowercase UUID v4 for this one call. A
// key passed to an operation that declares none is the caller's and is sent as given (1-128).
function idempotencyKeyFor(op: Operation, supplied: string | undefined): string | undefined {
  if (op.idempotency === "optional") return supplied ?? globalThis.crypto.randomUUID();
  if (supplied !== undefined && supplied.length > 128) refuse();
  if (op.idempotency && supplied === undefined) refuse();
  return supplied;
}
