// The contract between generated operations (src/generated) and the hand-written runtime core.
// A generated function only describes its route and hands its arguments to an OperationHost;
// everything that touches the network, credentials or bytes lives in the core.

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type Origin = "public" | "p5" | "crm_ingest";
export type Credential = "api_key" | "crm_ingest_key" | "crm_publishable_key";
export type ResultKind = "json" | "bytes" | "empty";

// Shape is the generated strict-decode description of a JSON value (see core/decode.ts).
export type Shape =
  | "s" | "n" | "i" | "b" | "*" | "z"
  | { readonly r: string }
  | { readonly a: Shape }
  | { readonly m: Shape }
  | { readonly e: readonly (string | number)[] }
  | { readonly c: unknown }
  | { readonly u: readonly Shape[] }
  | { readonly n: Shape }
  | { readonly o: Readonly<Record<string, readonly [Shape, 0 | 1]>> };

export interface OperationBounds {
  readonly maxBodyBytes?: number;
  readonly maxResponseBytes?: number;
  readonly maxResponseJsonTokens?: number;
  readonly maxResponseJsonDepth?: number;
  readonly maxErrorBodyBytes?: number;
}

export interface OperationParameter {
  readonly name: string;
  readonly required: boolean;
}

// Operation is the generated, immutable description of one OpenAPI operation.
export interface Operation {
  readonly id: string;
  readonly family: string;
  readonly name: string;
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly path: string;
  readonly origin: Origin;
  readonly credential: Credential;
  // The query parameter that carries a publishable key, for crm_publishable_key operations.
  readonly credentialQuery?: string;
  readonly scope?: string;
  // Path parameters in template order, excluding the client-bound workspace_id.
  readonly pathParams?: readonly string[];
  readonly query?: readonly OperationParameter[];
  readonly headers?: readonly OperationParameter[];
  // "binary" sends one part's bytes as the body, with the part's content type.
  readonly body?: "json" | "multipart" | "binary";
  // true: the caller must supply Idempotency-Key (1-128). "optional": the caller may supply one
  // (1-256); a call without one sends a fresh UUID v4 the core generates for that call.
  readonly idempotency?: true | "optional";
  readonly pending?: true;
  // The contract's x-msgmcp-retry. Absent means never; the core decides nothing else itself.
  readonly retry?: "safe" | "keyed";
  // Declared success statuses ("200", "204", "2XX") and how each body is decoded.
  readonly results: Readonly<Record<string, ResultKind>>;
  // The shape each JSON success body must have, by status.
  readonly decode?: Readonly<Record<string, Shape>>;
  readonly bounds?: OperationBounds;
}

export interface CallOptions {
  readonly signal?: AbortSignal;
  // Caller-chosen and caller-persisted. Only an operation whose key is optional gets a generated
  // one when this is omitted (one UUID v4 per call, the same on every attempt); the SDK never
  // rotates or reuses one across calls.
  readonly idempotencyKey?: string;
  // Overrides the client's maxRetries for this call: an integer 0-5, and 0 is one attempt. It cannot
  // make a call retry that the contract marks never.
  readonly maxRetries?: number;
}

export interface IdempotentCallOptions extends CallOptions {
  readonly idempotencyKey: string;
}

export interface MultipartPart {
  readonly name: string;
  readonly contentType: string;
  readonly data: Uint8Array;
  readonly filename?: string;
}

export interface MultipartBody {
  readonly parts: readonly MultipartPart[];
}

export type QueryValue = string | number | boolean | undefined;

export interface CallArguments {
  readonly path?: readonly unknown[];
  readonly body?: unknown;
  readonly query?: unknown;
  readonly headers?: unknown;
}

export interface OperationHost {
  call<R>(operation: Operation, args: CallArguments, options?: CallOptions): Promise<R>;
}

// Bound turns a generated operation module into the method group the client exposes: every
// exported function with its `this: OperationHost` parameter removed.
export type Bound<M> = {
  readonly [K in keyof M as M[K] extends (this: OperationHost, ...args: never[]) => unknown ? K : never]:
    OmitThisParameter<M[K]>;
};
