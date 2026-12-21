import { Buffer } from "node:buffer";
import { attemptTimer } from "./attempt-timeout.js";
import { MsgmcpError, httpError, memberHttpError } from "./errors.js";
import { financeJSON } from "./finance-json.js";
import { runtimeDefaults } from "./generated/defaults.js";
import { check, visible } from "./validation.js";
import type { RequestOptions } from "./types.js";
import { userAgent } from "./user-agent.js";

const defaultResponseBytes = 65536;
export type Download = { contentType: string; disposition: string; size: number };
const maximumRequestBytes = 16384;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export function managementOptions(value: unknown): asserts value is RequestOptions {
  check(
    record(value) && Object.keys(value).every((key) => key === "signal"),
  );
  check(value.signal === undefined || value.signal instanceof AbortSignal);
}

export async function managementRequest(
  fetcher: typeof fetch,
  base: string,
  credential: string,
  path: string,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  expected: number | readonly number[],
  options: RequestOptions,
  body?: string,
  idempotencyKey?: string,
  profile: "public" | "member" = "public",
  // The route's own declared request bound. A route that declares a larger body (a bulk
  // reservation, for example) is not squeezed through the default envelope bound.
  maximumBodyBytes = maximumRequestBytes,
  // The route's own declared response bound, for the routes whose contract publishes an
  // answer larger than the envelope default: a bounded page of auto-reply or news content, or
  // a recipient file returned inline. It is a ceiling, never a promise: a longer answer is
  // still refused rather than truncated.
  maximumResponseBytes = defaultResponseBytes,
  // How long the whole request may take, answer included. The caller's signal still ends it
  // sooner; without this bound a server that never answers would hold the call forever.
  timeoutMs: number = runtimeDefaults.timeoutMs,
  download?: Download,
): Promise<unknown> {
  managementOptions(options);
  check(
    body === undefined ||
      new TextEncoder().encode(body).length <= maximumBodyBytes,
  );
  const signal = options.signal;
  if (signal?.aborted) throw new MsgmcpError("aborted");
  // The timer's signal fires on the timeout or on the caller's abort, whichever comes first.
  // The caller's abort is "aborted"; the timeout is "network", as in the generated operations.
  const timer = attemptTimer(timeoutMs, signal);
  let rejectAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    rejectAbort = () => reject(new MsgmcpError(signal?.aborted ? "aborted" : "network"));
  });
  // The race below is not always pending when the signal fires; the rejection is then unused.
  aborted.catch(() => {});
  timer.signal.addEventListener("abort", rejectAbort, { once: true });
  let response: Response | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const headers = new Headers({
      Authorization: "Bearer " + credential,
      Accept: download?.contentType ?? "application/json",
      "User-Agent": userAgent,
    });
    if (body !== undefined) headers.set("Content-Type", "application/json");
    // The idempotency key is always the caller's: this client never mints one and never
    // reuses one across two different requests.
    if (idempotencyKey !== undefined) {
      check(visible(idempotencyKey, 128));
      headers.set("Idempotency-Key", idempotencyKey);
    }
    try {
      response = await Promise.race([
        fetcher(base + path, {
          method,
          headers,
          body,
          signal: timer.signal,
          redirect: "error",
          credentials: "omit",
          cache: "no-store",
        }).then((value) => {
          if (timer.signal.aborted) void value.body?.cancel().catch(() => {});
          return value;
        }),
        aborted,
      ]);
    } catch {
      throw new MsgmcpError(signal?.aborted ? "aborted" : "network");
    }
    if (signal?.aborted) throw new MsgmcpError("aborted");
    const length = response.headers.get("content-length");
    const transfer = response.headers.get("transfer-encoding");
    // 204 carries no JSON document. It is accepted only where the route declares it, and a
    // body on it is a protocol failure rather than an invented empty result.
    if (response.status === 204) {
      const declared =
        typeof expected === "number" ? expected === 204 : expected.includes(204);
      if (
        !declared ||
        (length !== null && length !== "0") ||
        response.headers.get("content-type") !== null ||
        transfer !== null
      )
        throw new MsgmcpError("protocol");
      await response.body?.cancel();
      return undefined;
    }
    // Only successful member downloads carry bytes. Errors still use the JSON envelope.
    const file = response.status === 200 ? download : undefined;
    const type = response.headers.get("content-type") ?? "";
    if (
      (response.status >= 300 && response.status < 400) ||
      (file ? type !== file.contentType || length !== String(file.size) ||
        response.headers.get("content-disposition") !== file.disposition ||
        response.headers.get("cache-control") !== "no-store" ||
        response.headers.get("x-content-type-options") !== "nosniff"
        : !/^application\/json(?:\s*;|$)/i.test(type)) ||
      !response.body ||
      response.headers.has("content-encoding") ||
      (length !== null &&
        (!/^(?:0|[1-9][0-9]*)$/.test(length) ||
          Number(length) > maximumResponseBytes)) ||
      (transfer !== null &&
        (transfer.toLowerCase() !== "chunked" || length !== null))
    )
      throw new MsgmcpError("protocol");
    reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const chunk = await Promise.race([reader.read(), aborted]);
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > maximumResponseBytes) throw new MsgmcpError("protocol");
      chunks.push(chunk.value);
    }
    if (signal?.aborted) throw new MsgmcpError("aborted");
    if (length !== null && Number(length) !== size)
      throw new MsgmcpError("protocol");
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (file) {
      if (Buffer.from(bytes).includes(credential)) throw new MsgmcpError("protocol");
      return bytes;
    }
    const raw = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    const value = financeJSON(raw, profile === "member");
    const accepted =
      typeof expected === "number"
        ? response.status === expected
        : expected.includes(response.status);
    if (!accepted)
      throw profile === "member"
        ? memberHttpError(response.status, value)
        : httpError(response.status, value, "public");
    const encodedCredential = JSON.stringify(credential).slice(1, -1);
    if (
      raw.includes(credential) ||
      raw.includes(encodedCredential) ||
      JSON.stringify(value).includes(encodedCredential)
    )
      throw new MsgmcpError("protocol");
    return value;
  } catch (error) {
    if (signal?.aborted) throw new MsgmcpError("aborted");
    if (timer.expired()) throw new MsgmcpError("network");
    if (error instanceof MsgmcpError) throw error;
    throw new MsgmcpError("protocol");
  } finally {
    timer.clear();
    timer.signal.removeEventListener("abort", rejectAbort);
    if (reader) {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    } else if (response?.body) void response.body.cancel().catch(() => {});
  }
}
