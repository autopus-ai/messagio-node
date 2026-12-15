import { MsgmcpError, pendingApproval } from "../errors.js";
import { runtimeDefaults } from "../generated/defaults.js";
import { conforms } from "./decode.js";
import type { ShapeTable } from "./decode.js";
import { JsonError, parseStrict } from "./json.js";
import { buildRequest, callOptions } from "./request.js";
import type { BuiltRequest, HostConfig } from "./request.js";
import { TooLarge, apiError, decodeText, isJSON, protocolError, readBounded } from "./response.js";
import { RetryRun } from "./retry.js";
import type { CallArguments, CallOptions, Operation, OperationHost, ResultKind } from "./operation.js";

// The runtime every generated operation calls. The request is built once per call; a call the
// contract marks safe may repeat it (see retry.ts), and every attempt sends the same key and the
// same bytes. Redirects are refused rather than followed, and every answer is read under the
// operation's byte cap.
//
// Error kinds: "validation" (refused before sending), "network" (the request may or may not have
// reached the server), "aborted", "http" (an error answer: status, code, envelope, requestId,
// retryAfter), "protocol" (code redirect, response_too_large, content_type, invalid_json,
// duplicate_key, depth_exceeded, token_limit, type_mismatch, unexpected_status,
// unexpected_body, credential_echo). A held send's 202 is the typed post_approval_pending error with `approval`.
// Every error after the request is built carries the Idempotency-Key it sent as `idempotencyKey`
// and the number of attempts the call started as `attempts`.

// The answer cap and the nesting depth come from the generated defaults every SDK shares.
export const defaultBounds = {
  maxResponseBytes: runtimeDefaults.maxResponseBytes,
  maxErrorBodyBytes: 65_536,
  maxResponseJsonDepth: runtimeDefaults.maxResponseJsonDepth,
  maxResponseJsonTokens: 1_000_000,
} as const;

export class ApiHost implements OperationHost {
  readonly #config: HostConfig;
  constructor(config: HostConfig) {
    this.#config = config;
  }
  async call<R>(op: Operation, args: CallArguments, options?: CallOptions): Promise<R> {
    const checked = callOptions(options);
    const run = new RetryRun(op, this.#config.retry ?? {}, checked.maxRetries);
    const request = buildRequest(this.#config, op, args, checked);
    for (;;) {
      const timer = run.clock.timeout(run.begin());
      let failure: unknown;
      try {
        return (await execute(this.#config.fetch, op, request, checked.signal, this.#config.shapes, timer.signal)) as R;
      } catch (error) {
        failure = error;
      } finally {
        timer.clear();
      }
      report(failure, request, run.attempts);
      const wait = run.waitAfter(failure);
      if (wait === undefined) throw failure;
      await run.clock.sleep(wait, checked.signal).catch((error: unknown) => {
        report(error, request, run.attempts);
        throw error;
      });
      if (run.expired()) throw failure;
    }
  }
}

// report adds what the caller needs to reconcile: the key the request carried, usable by calling
// again with it, and the number of attempts this call started.
function report(error: unknown, request: BuiltRequest, attempts: number): void {
  if (!(error instanceof MsgmcpError)) return;
  if (request.idempotencyKey !== undefined && error.idempotencyKey === undefined)
    Object.defineProperty(error, "idempotencyKey", { value: request.idempotencyKey, enumerable: true });
  if (error.attempts === undefined) Object.defineProperty(error, "attempts", { value: attempts, enumerable: true });
}

function resultKind(op: Operation, status: number): ResultKind | undefined {
  const exact = op.results[String(status)];
  if (exact) return exact;
  return status >= 200 && status < 300 ? op.results["2XX"] : undefined;
}

export async function execute(
  fetcher: typeof globalThis.fetch,
  op: Operation,
  request: BuiltRequest,
  signal: AbortSignal | undefined,
  shapes: ShapeTable = {},
  attemptSignal?: AbortSignal,
): Promise<unknown> {
  if (signal?.aborted) throw new MsgmcpError("aborted");
  // The attempt's own timeout reads as a network failure below; only the caller's signal is "aborted".
  const combined = signal && attemptSignal ? AbortSignal.any([signal, attemptSignal]) : (attemptSignal ?? signal);
  let response: Response;
  try {
    response = await fetcher(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: combined,
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
    });
  } catch {
    throw new MsgmcpError(signal?.aborted ? "aborted" : "network");
  }
  try {
    return await answer(op, request, response, shapes);
  } catch (error) {
    if (signal?.aborted) throw new MsgmcpError("aborted");
    if (error instanceof MsgmcpError) throw error;
    if (error instanceof TooLarge) throw protocolError("response_too_large", response.status);
    throw new MsgmcpError("network", response.status);
  } finally {
    void response.body?.cancel().catch(() => {});
  }
}

async function answer(op: Operation, request: BuiltRequest, response: Response, shapes: ShapeTable): Promise<unknown> {
  const status = response.status;
  if (response.type === "opaqueredirect" || (status >= 300 && status < 400)) throw protocolError("redirect", status);
  const kind = resultKind(op, status);
  const bounds = op.bounds ?? {};
  if (kind === undefined) {
    if (status >= 200 && status < 300) throw protocolError("unexpected_status", status);
    let bytes: Uint8Array | undefined;
    try {
      bytes = await readBounded(response, bounds.maxErrorBodyBytes ?? defaultBounds.maxErrorBodyBytes);
    } catch (error) {
      if (!(error instanceof TooLarge)) throw error;
    }
    throw apiError(status, response.headers, bytes);
  }
  const bytes = await readBounded(response, bounds.maxResponseBytes ?? defaultBounds.maxResponseBytes);
  if (kind === "bytes") return bytes;
  if (kind === "empty") {
    if (bytes.length > 0) throw protocolError("unexpected_body", status);
    return null;
  }
  if (!isJSON(response)) throw protocolError("content_type", status);
  const text = decodeText(bytes) ?? "";
  let value: unknown;
  try {
    value = parseStrict(text, {
      depth: bounds.maxResponseJsonDepth ?? defaultBounds.maxResponseJsonDepth,
      tokens: bounds.maxResponseJsonTokens ?? defaultBounds.maxResponseJsonTokens,
    });
  } catch (error) {
    throw protocolError((error as JsonError).reason, status);
  }
  if (request.secret !== undefined && text.includes(request.secret)) throw protocolError("credential_echo", status);
  if (op.pending) {
    const held = pendingApproval(status, value);
    if (held) throw held;
  }
  const shape = op.decode?.[String(status)] ?? op.decode?.["2XX"];
  if (shape !== undefined && !conforms(value, shape, shapes)) throw protocolError("type_mismatch", status);
  return value;
}
