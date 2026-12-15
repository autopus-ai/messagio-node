import { MsgmcpError, gateError } from "../errors.js";
import { parseStrict } from "./json.js";

// Reading and classifying answers. Bodies are read under a byte cap; error answers of every
// declared shape become one typed MsgmcpError carrying only the status, a code-shaped code,
// the envelope shape, the request id and Retry-After. Server messages are never kept.

export type Envelope = "p1" | "p2" | "error_string";

export class TooLarge extends Error {}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const codePattern = /^[a-z][a-z0-9_.]{0,127}$/;
const idPattern = /^[!-~]{1,128}$/;

// readBounded reads the whole body or throws TooLarge once it exceeds `limit` bytes.
export async function readBounded(response: Response, limit: number): Promise<Uint8Array> {
  const length = response.headers.get("Content-Length");
  if (length !== null && /^[0-9]+$/.test(length) && Number(length) > limit) throw new TooLarge();
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > limit) throw new TooLarge();
      chunks.push(chunk.value);
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export function decodeText(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

export function isJSON(response: Response): boolean {
  return /^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get("Content-Type") ?? "");
}

// classify reads the envelope of an error answer: P2 {error:{code,...}}, the gate's
// {error:"code",...} string form, or P1 {code,message}.
function classify(value: unknown): { envelope?: Envelope; code?: unknown; requestId?: unknown } {
  if (!record(value)) return {};
  if (record(value.error)) return { envelope: "p2", code: value.error.code, requestId: value.error.request_id };
  if (typeof value.error === "string") return { envelope: "error_string", code: value.error, requestId: value.request_id };
  if (flatP1(value)) return { envelope: "p1", code: value.code, requestId: value.request_id };
  return {};
}

// The errors whose P1 guidance said retryable false. The SDK obeys that and keeps nothing else of
// the guidance, so it stays out of the error's public members.
const notRetryable = new WeakSet<MsgmcpError>();
export const guidanceRefusesRetry = (error: MsgmcpError): boolean => notRetryable.has(error);

// P1 is exactly {code, message} plus the optional field, reason, index and request_id members
// and the email guidance members impact, next_action, actor, retryable and retry_after_seconds.
// Any other member or a mistyped one is not P1: the answer keeps its status and
// request id but has no code and no envelope. The guidance values themselves are not kept.
const isText = (v: unknown): boolean => typeof v === "string";
const isCount = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0;
const p1Optional: Record<string, (v: unknown) => boolean> = {
  field: isText,
  reason: isText,
  index: isCount,
  request_id: isText,
  impact: isText,
  next_action: isText,
  actor: isText,
  retryable: (v) => typeof v === "boolean",
  retry_after_seconds: isCount,
};
function flatP1(value: Record<string, unknown>): boolean {
  if (typeof value.code !== "string" || typeof value.message !== "string" || value.message === "") return false;
  return Object.entries(value).every(([key, member]) => key === "code" || key === "message" || p1Optional[key]?.(member) === true);
}

export function apiError(status: number, headers: Headers, bytes: Uint8Array | undefined): MsgmcpError {
  let value: unknown;
  const text = bytes ? decodeText(bytes) : undefined;
  if (text !== undefined) {
    try {
      value = parseStrict(text, { depth: 32, tokens: 4096 });
    } catch {
      value = undefined;
    }
  }
  const found = classify(value);
  const code = typeof found.code === "string" && codePattern.test(found.code) ? found.code : "http_error";
  const error = gateError(status, value) ?? new MsgmcpError("http", status, code);
  const header = headers.get("X-Request-Id");
  const requestId = header !== null && idPattern.test(header) ? header : found.requestId;
  const retry = headers.get("Retry-After");
  if (found.envelope) define(error, "envelope", found.envelope);
  if (found.envelope === "p1" && (value as Record<string, unknown>).retryable === false) notRetryable.add(error);
  if (typeof requestId === "string" && idPattern.test(requestId)) define(error, "requestId", requestId);
  if (retry !== null && /^[0-9]{1,6}$/.test(retry)) define(error, "retryAfter", Number(retry));
  return error;
}

export function protocolError(code: string, status?: number): MsgmcpError {
  return new MsgmcpError("protocol", status, code);
}

function define(error: MsgmcpError, key: string, value: unknown): void {
  Object.defineProperty(error, key, { value, enumerable: true });
}
