import { randomUUID } from "node:crypto";
import { attemptTimeoutMs } from "./attempt-timeout.js";
import { MsgmcpError } from "./errors.js";
import { origin } from "./validation.js";
import { defaultSleep, ingestResult, post } from "./crm-ingest-transport.js";
import type { IngestTransport } from "./crm-ingest-transport.js";
import { adjustCrmClock, jsonBytes, splitCrmBatch, timestampPattern, validateCrmItem } from "./crm-ingest-validation.js";
import type {
  CrmBatchItemInput,
  CrmBatchResult,
  CrmIdentifyInput,
  CrmIngestClientOptions,
  CrmIngestRequestOptions,
  CrmLocalRejectionCode,
  CrmSingleResult,
  CrmTrackInput,
} from "./crm-ingest-types.js";

export * from "./crm-ingest-types.js";
export { adjustCrmClock, crmPiiHint, isValidCrmEventName, splitCrmBatch, validateCrmItem } from "./crm-ingest-validation.js";
export type { CrmClockOutcome, CrmSplit, CrmSplitLimits, CrmValidationMode } from "./crm-ingest-validation.js";

// The route caps of contracts/v1/crm-ingest.schema.json for a secret key.
const singleMaxBytes = 32_768;
const batchMaxItems = 500;
const batchMaxBytes = 524_288;
// One call is cut into at most this many items so a runaway caller array cannot turn into an
// unbounded request loop; twenty full requests is far beyond any single backend flush.
const callMaxItems = 10_000;
const secretKeyPattern = /^msk_ev_[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/;
// The ISO instant is a fixed 24 characters, so the envelope costs the same for every request.
const envelopeBytes = jsonBytes({ batch: [], sent_at: "0000-00-00T00:00:00.000Z" });

type Item = Record<string, unknown> & { event_id: string };

// CrmIngestClient writes track and identify events with a secret ingest key from a customer's
// backend. The ingest routes are write-only: no call here reads a profile back.
export class CrmIngestClient {
  #transport: IngestTransport;
  #now: () => Date;
  constructor(options: CrmIngestClientOptions) {
    if (!options || typeof options !== "object") throw new MsgmcpError("validation");
    const base = origin(options.baseURL);
    if (typeof options.secretKey !== "string" || !secretKeyPattern.test(options.secretKey))
      throw new MsgmcpError("validation");
    const maxRetries = options.maxRetries ?? 0;
    if (!Number.isSafeInteger(maxRetries) || maxRetries < 0 || maxRetries > 10) throw new MsgmcpError("validation");
    const fetcher = options.fetch ?? globalThis.fetch;
    if (typeof fetcher !== "function") throw new MsgmcpError("validation");
    this.#now = options.now ?? (() => new Date());
    this.#transport = {
      fetch: fetcher,
      base,
      key: options.secretKey,
      maxRetries,
      timeoutMs: attemptTimeoutMs(options.timeoutMs),
      sleep: options.sleep ?? defaultSleep,
      random: options.random ?? Math.random,
    };
  }

  track(input: CrmTrackInput, options: CrmIngestRequestOptions = {}): Promise<CrmSingleResult> {
    return this.#single("/v1/track", "track", input, options);
  }

  identify(input: CrmIdentifyInput, options: CrmIngestRequestOptions = {}): Promise<CrmSingleResult> {
    return this.#single("/v1/identify", "identify", input, options);
  }

  // batch validates every item locally, cuts the valid ones into requests within the route's
  // 500-item and 512 KB caps, and sends them in order. A request-level failure stops delivery:
  // the remaining indexes are reported as unsent alongside the error, and nothing already
  // committed is hidden. Resending the same items (with the returned event ids) is safe.
  async batch(items: readonly CrmBatchItemInput[], options: CrmIngestRequestOptions = {}): Promise<CrmBatchResult> {
    if (!Array.isArray(items) || items.length === 0 || items.length > callMaxItems) throw new MsgmcpError("validation");
    const prepared = items.map((input) => this.#prepare((input as { type?: unknown })?.type, input));
    const rejected: { index: number; code: CrmLocalRejectionCode }[] = [];
    const valid: number[] = [];
    prepared.forEach(({ code }, index) => (code ? rejected.push({ index, code }) : valid.push(index)));
    const sizes = valid.map((index) => jsonBytes(prepared[index]!.item));
    const split = splitCrmBatch(sizes, { max_items: batchMaxItems, max_bytes: batchMaxBytes, overhead: envelopeBytes });
    for (const position of split.oversize) rejected.push({ index: valid[position]!, code: "item_too_large" });
    const chunks = split.chunks.map((chunk) => chunk.map((position) => valid[position]!));
    let accepted = 0;
    let duplicate = 0;
    const unsent: number[] = [];
    let error: MsgmcpError | undefined;
    for (const chunk of chunks) {
      if (error) {
        unsent.push(...chunk);
        continue;
      }
      try {
        const batch = chunk.map((index) => prepared[index]!.item);
        const answer = ingestResult(
          await post(this.#transport, "/v1/batch", () => JSON.stringify({ batch, sent_at: this.#instant() }), options.signal),
          chunk.length,
        );
        accepted += answer.accepted;
        duplicate += answer.duplicate;
        for (const row of answer.rejected) rejected.push({ index: chunk[row.index]!, code: row.code });
      } catch (failure) {
        error = failure instanceof MsgmcpError ? failure : new MsgmcpError("protocol");
        unsent.push(...chunk);
      }
    }
    rejected.sort((left, right) => left.index - right.index);
    const result = { accepted, duplicate, rejected, event_ids: prepared.map(({ item }) => String(item.event_id)), unsent };
    return error ? { ...result, error } : result;
  }

  async #single(path: string, type: "track" | "identify", input: unknown, options: CrmIngestRequestOptions): Promise<CrmSingleResult> {
    const { item, code } = this.#prepare(type, input);
    if (code) throw new MsgmcpError("validation", undefined, code);
    // The single routes also accept an optional sent_at beside the item's own members.
    const body = () => JSON.stringify({ ...item, sent_at: this.#instant() });
    if (new TextEncoder().encode(body()).length > singleMaxBytes)
      throw new MsgmcpError("validation", undefined, "item_too_large");
    const answer = ingestResult(await post(this.#transport, path, body, options.signal), 1);
    return { ...answer, event_id: item.event_id };
  }

  // prepare copies the caller's members, fills event_id and timestamp when they are absent and
  // drops members explicitly set to undefined, then applies the contract's checks. A timestamp
  // that the server could only refuse as too_old is refused here with the same code.
  #prepare(type: unknown, input: unknown): { item: Item; code: CrmLocalRejectionCode | null } {
    const source = input !== null && typeof input === "object" && !Array.isArray(input) ? input : {};
    const members = Object.entries(source).filter(([key, value]) => key !== "type" && value !== undefined);
    const item: Item = { type, ...Object.fromEntries(members), event_id: "" };
    // A caller-supplied id is kept as given, even malformed, so validation refuses it rather
    // than this client silently replacing the caller's dedup identity with a fresh one.
    const given = (source as { event_id?: unknown }).event_id;
    item.event_id = given === undefined ? randomUUID() : (given as string);
    const stamp = (source as { timestamp?: unknown }).timestamp;
    item.timestamp = stamp instanceof Date ? (Number.isNaN(stamp.getTime()) ? "" : stamp.toISOString()) : (stamp ?? this.#instant());
    if (source !== input || (type !== "track" && type !== "identify")) return { item, code: "item_invalid" };
    const code = validateCrmItem(item, { mode: "secret" });
    if (code) return { item, code };
    const now = this.#instant();
    const window = adjustCrmClock({ received_at: now, sent_at: now, timestamp: item.timestamp as string });
    return { item, code: window.outcome === "too_old" ? "too_old" : null };
  }

  #instant(): string {
    const instant = this.#now().toISOString();
    if (!timestampPattern.test(instant)) throw new MsgmcpError("validation");
    return instant;
  }
}
