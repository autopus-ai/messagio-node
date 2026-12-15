import { MsgmcpError } from "../errors.js";
import { financeJSON } from "../finance-json.js";
import { object, requestOptions } from "./validation.js";
import type { ClientConfiguration, OAuthOptions } from "./types.js";
const safeCodes = new Set([
  "invalid_request",
  "invalid_grant",
  "invalid_client",
  "invalid_scope",
  "temporarily_unavailable",
]);
export async function oauthRequest(
  c: ClientConfiguration,
  path: string,
  method: "GET" | "POST",
  options: OAuthOptions,
  body?: unknown,
  bearer?: string,
  expected: 200 | 204 = 200,
): Promise<unknown> {
  requestOptions(options);
  const signal = options.signal;
  if (signal?.aborted) throw new MsgmcpError("aborted");
  const raw =
    body === undefined
      ? undefined
      : new TextEncoder().encode(JSON.stringify(body));
  if (raw && raw.length > 16384) throw new MsgmcpError("validation");
  const headers = new Headers({ accept: "application/json" });
  if (raw) {
    headers.set("content-type", "application/json");
    headers.set("content-length", String(raw.length));
  }
  if (bearer) headers.set("authorization", `Bearer ${bearer}`);
  const controller = new AbortController();
  let response: Response | undefined,
    reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let abort: () => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    abort = () => {
      controller.abort();
      reject(new MsgmcpError(signal?.aborted ? "aborted" : "network"));
    };
  });
  const timer = setTimeout(abort, 10000);
  signal?.addEventListener("abort", abort, { once: true });
  try {
    try {
      response = await Promise.race([
        c
          .fetcher(c.base + path, {
            method,
            headers,
            ...(raw ? { body: Uint8Array.from(raw).buffer } : {}),
            signal: controller.signal,
            redirect: "error",
            credentials: "omit",
            cache: "no-store",
          })
          .then((r) => {
            if (controller.signal.aborted)
              void r.body?.cancel().catch(() => {});
            return r;
          }),
        stopped,
      ]);
    } catch {
      throw new MsgmcpError(signal?.aborted ? "aborted" : "network");
    }
    const length = response.headers.get("content-length"),
      transfer = response.headers.get("transfer-encoding"),
      maximum = response.status === 204 ? 1 : 16384;
    if (
      (response.status >= 300 && response.status < 400) ||
      response.headers.has("content-encoding") ||
      (length !== null &&
        (!/^(0|[1-9][0-9]*)$/.test(length) || Number(length) > maximum)) ||
      (transfer !== null &&
        (transfer.toLowerCase() !== "chunked" || length !== null))
    )
      throw new MsgmcpError("protocol");
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (response.body) {
      reader = response.body.getReader();
      for (;;) {
        const next = await Promise.race([reader.read(), stopped]);
        if (next.done) break;
        size += next.value.length;
        if (size > maximum) throw new MsgmcpError("protocol");
        chunks.push(next.value);
      }
    }
    if (signal?.aborted) throw new MsgmcpError("aborted");
    if (length !== null && Number(length) !== size)
      throw new MsgmcpError("protocol");
    if (response.status === 204) {
      if (
        expected !== 204 ||
        size !== 0 ||
        response.headers.has("content-type") ||
        transfer !== null
      )
        throw new MsgmcpError("protocol");
      return undefined;
    }
    if (
      response.headers.get("content-type") !== "application/json" ||
      size === 0
    )
      throw new MsgmcpError("protocol");
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    let value: unknown;
    try {
      value = financeJSON(
        new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
          bytes,
        ),
      );
    } finally {
      bytes.fill(0);
    }
    if (response.status !== expected) {
      const code =
        object(value) &&
        typeof value.error === "string" &&
        safeCodes.has(value.error)
          ? value.error
          : "oauth_http_error";
      throw new MsgmcpError("http", response.status, code);
    }
    return value;
  } catch (error) {
    if (error instanceof MsgmcpError) throw error;
    throw new MsgmcpError(signal?.aborted ? "aborted" : "protocol");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    controller.abort();
    raw?.fill(0);
    if (reader) {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    } else if (response?.body) void response.body.cancel().catch(() => {});
  }
}
