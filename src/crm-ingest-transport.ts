import { attemptTimer } from "./attempt-timeout.js";
import { MsgmcpError } from "./errors.js";
import { runtimeDefaults } from "./generated/defaults.js";
import type { CrmIngestResult, CrmRejectionCode } from "./crm-ingest-types.js";
import { userAgent } from "./user-agent.js";

// The ingest listener answers in its own vocabulary: a 200 ingest_result, or the nested
// {"error":{"code","message"}} envelope with a code from the contract's errors table. Only a
// code from that table is surfaced; anything else becomes http_error, and the server's message
// is never kept because it may echo request content.

// Exported for test/crm-ingest-contract.test.mjs, which holds both sets to the contract.
export const errorCodes: ReadonlySet<string> = new Set(
  "validation_failed invalid_json invalid_event_name invalid_event_id invalid_anonymous_id invalid_user_id invalid_timestamp identity_missing properties_invalid properties_too_large traits_invalid trait_reserved consent_invalid context_invalid context_too_large item_invalid too_old attribute_unregistered attribute_limit_reached event_name_blocked event_name_limit_reached event_name_unregistered unauthorized identity_token_invalid forbidden origin_not_allowed app_id_not_allowed identity_token_required consent_not_allowed consent_wording_required not_found method_not_allowed event_id_conflict crm_identity_conflict profile_erasing phone_unlink_denied_consent payload_too_large batch_too_large unsupported_media_type rate_limited crm_quota_exceeded profile_cap_reached internal_error crm_unavailable".split(" "),
);
export const rejectionCodes: ReadonlySet<string> = new Set<string>(
  "item_invalid invalid_event_id invalid_timestamp invalid_anonymous_id invalid_user_id identity_missing invalid_event_name properties_invalid properties_too_large traits_invalid trait_reserved consent_invalid context_invalid context_too_large identity_token_required consent_not_allowed consent_wording_required too_old event_id_conflict dropped_consent attribute_unregistered attribute_limit_reached event_name_blocked event_name_limit_reached event_name_unregistered crm_identity_conflict profile_erasing profile_cap_reached phone_unlink_denied_consent".split(" "),
);
const maximumResponseBytes = 65_536;
const maximumDelay = 60_000;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
// exactKeys: the object carries every named member; members it does not name are tolerated.
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  keys.every((key) => Object.hasOwn(value, key));
const count = (value: unknown, max: number) => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;

export function ingestError(status: number, value: unknown): MsgmcpError {
  const inner = isObject(value) && exactKeys(value, ["error"]) && isObject(value.error) ? value.error : undefined;
  const exact = inner !== undefined && exactKeys(inner, ["code", "message"]) && typeof inner.message === "string";
  const code = exact && typeof inner.code === "string" && errorCodes.has(inner.code) ? inner.code : "http_error";
  return new MsgmcpError("http", status, code);
}

// ingestResult accepts only the declared projection, with every rejection index inside the
// request it answers, so a confused or hostile answer cannot point at an item never sent.
export function ingestResult(value: unknown, items: number): CrmIngestResult {
  if (!isObject(value) || !exactKeys(value, ["accepted", "duplicate", "rejected"])) throw new MsgmcpError("protocol");
  const { accepted, duplicate, rejected } = value;
  if (!count(accepted, items) || !count(duplicate, items) || !Array.isArray(rejected) || rejected.length > items)
    throw new MsgmcpError("protocol");
  const rows = rejected.map((row: unknown) => {
    if (!isObject(row) || !exactKeys(row, ["index", "code"]) || !count(row.index, items - 1)) throw new MsgmcpError("protocol");
    if (typeof row.code !== "string" || !rejectionCodes.has(row.code)) throw new MsgmcpError("protocol");
    return { index: row.index as number, code: row.code as CrmRejectionCode };
  });
  if ((accepted as number) + (duplicate as number) + rows.length > items) throw new MsgmcpError("protocol");
  return { accepted: accepted as number, duplicate: duplicate as number, rejected: rows };
}

export interface IngestTransport {
  readonly fetch: typeof globalThis.fetch;
  readonly base: string;
  readonly key: string;
  readonly maxRetries: number;
  // One attempt's timeout in ms; the shared default when a transport states none.
  readonly timeoutMs?: number;
  readonly sleep: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
  readonly random: () => number;
}

interface Attempt {
  readonly status?: number;
  readonly value?: unknown;
  readonly retryAfter?: number;
}

async function readJSON(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") ?? "") || !response.body)
    throw new MsgmcpError("protocol");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  // A body that stops arriving must not outlive the attempt: the read loses to the signal.
  let stop: () => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    stop = () => reject(new MsgmcpError("network"));
  });
  stopped.catch(() => {});
  if (signal.aborted) stop();
  else signal.addEventListener("abort", stop, { once: true });
  try {
    for (;;) {
      const chunk = await Promise.race([reader.read(), stopped]);
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > maximumResponseBytes) throw new MsgmcpError("protocol");
      chunks.push(chunk.value);
    }
  } finally {
    signal.removeEventListener("abort", stop);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

async function attempt(transport: IngestTransport, path: string, body: string, signal?: AbortSignal): Promise<Attempt> {
  // The attempt ends on its own timeout or on the caller's signal. The timeout reads as a
  // network failure (no status), which is retryable; only the caller's abort is "aborted".
  const timer = attemptTimer(transport.timeoutMs ?? runtimeDefaults.timeoutMs, signal);
  try {
    let response: Response;
    try {
      response = await transport.fetch(transport.base + path, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + transport.key,
          Accept: "application/json",
          "Content-Type": "application/json",
          "User-Agent": userAgent,
        },
        body,
        signal: timer.signal,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
      });
    } catch {
      if (signal?.aborted) throw new MsgmcpError("aborted");
      return {};
    }
    const header = response.headers.get("Retry-After") ?? "";
    const retryAfter = /^[0-9]{1,6}$/.test(header) ? Number(header) * 1000 : undefined;
    try {
      return { status: response.status, value: await readJSON(response, timer.signal), retryAfter };
    } catch {
      if (signal?.aborted) throw new MsgmcpError("aborted");
      if (timer.expired()) return {};
      // A 5xx or 429 from an intermediary often carries an HTML page; it is still retryable.
      if (response.status === 429 || response.status >= 500) return { status: response.status, retryAfter };
      throw new MsgmcpError("protocol");
    }
  } finally {
    timer.clear();
  }
}

// backoff is the contract's x-sdk-guidance schedule: min(60 s, 1 s * 2^attempt) with equal
// jitter, raised to at least a stated Retry-After and still capped at 60 s.
export function backoff(attemptIndex: number, random: () => number, retryAfter?: number): number {
  const delay = Math.min(maximumDelay, 1000 * 2 ** attemptIndex);
  const jittered = delay / 2 + random() * (delay / 2);
  return Math.min(maximumDelay, Math.max(jittered, retryAfter ?? 0));
}

// A single call's 429 profile_cap_reached is that item's rejection, not back-pressure: the
// workspace holds its maximum number of profiles, and only an operator raising the cap changes
// that, so a retry could only be refused again.
const capReached = (value: unknown) =>
  isObject(value) && isObject(value.error) && value.error.code === "profile_cap_reached";
const retryable = (answer: Attempt) =>
  answer.status === undefined || (answer.status === 429 && !capReached(answer.value)) || answer.status >= 500;

// post sends one body and retries only what the contract calls retryable. The body builder is
// called per attempt so sent_at always states the moment of that attempt.
export async function post(
  transport: IngestTransport,
  path: string,
  body: () => string,
  signal?: AbortSignal,
): Promise<unknown> {
  for (let index = 0; ; index++) {
    if (signal?.aborted) throw new MsgmcpError("aborted");
    const answer = await attempt(transport, path, body(), signal);
    if (answer.status === 200 && answer.value !== undefined) return answer.value;
    if (!retryable(answer) || index >= transport.maxRetries) {
      if (answer.status === undefined) throw new MsgmcpError("network");
      throw ingestError(answer.status, answer.value);
    }
    await transport.sleep(backoff(index, transport.random, answer.retryAfter), signal);
  }
}

export function defaultSleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, milliseconds);
    const stop = () => {
      clearTimeout(timer);
      reject(new MsgmcpError("aborted"));
    };
    signal?.addEventListener("abort", stop, { once: true });
  });
}
