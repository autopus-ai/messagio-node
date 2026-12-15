import { ApiHost } from "./core/transport.js";
import type { HostConfig } from "./core/request.js";
import type { RetryClock } from "./core/retry.js";
import type { Operation } from "./core/operation.js";
import { operationModules, shapes } from "./generated/index.js";
import type { ApiOperations } from "./generated/index.js";
import { check, origin } from "./validation.js";
import { userAgent } from "./user-agent.js";

export { userAgent };

export type {
  CallOptions, IdempotentCallOptions, JsonValue, MultipartBody, MultipartPart, Operation,
} from "./core/operation.js";
export type { RetryClock } from "./core/retry.js";
export type * as Api from "./generated/types.js";

// MsgmcpApiClient is the generated API-key surface: one method group per contract family
// (client.webhooks.createEndpoint, client.messages.send, ...), every method generated from
// contracts/openapi/msgmcp.v1.openapi.json and executed by the runtime core in src/core.
// Method names equal the contract's x-msgmcp-sdk-name, so the customer methods keep the names
// MsgmcpClient has always used (send, listMessages, createSuppression, ...).

export interface MsgmcpApiClientOptions {
  // Caller-supplied origins; an operation whose origin is not configured is refused.
  readonly publicBaseURL?: string;
  readonly p5BaseURL?: string;
  readonly crmIngestBaseURL?: string;
  // Workspace API key <key_id>.<secret>, sent as Authorization: Bearer.
  readonly apiKey?: string;
  // REST OAuth access token (mgo_at_..., from RESTOAuthClient) of a platform app, sent as
  // Authorization: Bearer in place of apiKey. It reaches only the operations whose contract carries
  // the restOAuth requirement; give it with the workspaceId the token response named.
  readonly accessToken?: string;
  // Secret CRM ingest key (msk_ev_...), for the crmIngest family.
  readonly ingestKey?: string;
  // Publishable CRM key (pk_...), sent as a query parameter by crmIngest.createClientBatch.
  readonly publishableKey?: string;
  // Bound once; workspace-scoped paths take it from here, never from a method argument.
  readonly workspaceId?: string;
  readonly fetch?: typeof globalThis.fetch;
  // Retries of a call the contract marks safe: an integer 0-5, default 2; 0 is one attempt.
  readonly maxRetries?: number;
  // Timeout of one attempt in ms, default 30000. An expired attempt is a network failure.
  readonly timeoutMs?: number;
  // Deadline of a retried call from its first attempt in ms: 1-90000, default 60000. It does not
  // apply when maxRetries is 0, so a single attempt longer than 90 seconds needs maxRetries 0.
  readonly totalTimeoutMs?: number;
  // The time source of the retry rule, for tests.
  readonly retryClock?: RetryClock;
}


const dottedKey = (value: unknown) =>
  typeof value === "string" && value.length <= 249 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);

const restAccess = (value: unknown) => typeof value === "string" && /^mgo_at_[A-Za-z0-9_-]{43}$/.test(value);

// bearer is the one workspace credential: an API key or a REST OAuth access token, never both.
function bearer(options: MsgmcpApiClientOptions): string | undefined {
  check(options.apiKey === undefined || options.accessToken === undefined);
  if (options.accessToken !== undefined) {
    check(restAccess(options.accessToken));
    return options.accessToken;
  }
  check(options.apiKey === undefined || dottedKey(options.apiKey));
  return options.apiKey;
}

const base = (value: string | undefined) => (value === undefined ? undefined : origin(value));

export function hostConfig(options: MsgmcpApiClientOptions): HostConfig {
  check(options && typeof options === "object" && !Array.isArray(options));
  const optional = <T>(value: T | undefined, valid: (v: T) => boolean) => {
    check(value === undefined || valid(value));
    return value;
  };
  const fetcher = options.fetch ?? globalThis.fetch;
  check(typeof fetcher === "function");
  const config: HostConfig = {
    origins: {
      public: base(options.publicBaseURL),
      p5: base(options.p5BaseURL),
      crm_ingest: base(options.crmIngestBaseURL),
    },
    apiKey: bearer(options),
    ingestKey: optional(options.ingestKey, dottedKey),
    publishableKey: optional(options.publishableKey, (v) => typeof v === "string" && /^pk_[A-Za-z0-9_-]{1,128}$/.test(v)),
    workspaceId: optional(
      options.workspaceId,
      (v) => typeof v === "string" && v.length > 0 && v.length <= 256 && v.isWellFormed(),
    ),
    fetch: fetcher,
    userAgent,
    shapes,
    retry: {
      maxRetries: options.maxRetries,
      timeoutMs: options.timeoutMs,
      totalTimeoutMs: options.totalTimeoutMs,
      clock: options.retryClock,
    },
  };
  check(config.apiKey !== undefined || config.ingestKey !== undefined || config.publishableKey !== undefined);
  return config;
}

export interface MsgmcpApiClient extends ApiOperations {}

export class MsgmcpApiClient {
  constructor(options: MsgmcpApiClientOptions) {
    const host = new ApiHost(hostConfig(options));
    for (const [family, modules] of Object.entries(operationModules)) {
      const group: Record<string, unknown> = {};
      for (const module of modules)
        for (const [name, value] of Object.entries(module))
          if (typeof value === "function") group[name] = value.bind(host);
      Object.defineProperty(this, family, { value: Object.freeze(group), enumerable: true });
    }
  }
}

// apiOperations lists every generated operation descriptor, in contract order per family.
export const apiOperations: readonly Operation[] = Object.values(operationModules).flatMap((modules) =>
  modules.flatMap((module) => module.operations),
);
