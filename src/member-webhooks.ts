import { MemberTransport } from "./member-transport.js";
import { version } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check } from "./validation.js";
import type { RequestOptions } from "./types.js";
import {
  deliveryPage,
  description,
  endpoint,
  endpointID,
  endpointList,
  endpointSecret,
  eventSet,
  httpsURL,
  pageCursor,
  testResult,
} from "./member-webhooks-projections.js";
import type {
  WebhookDeliveryPage,
  WebhookDeliveryQuery,
  WebhookEndpoint,
  WebhookEndpointCreateInput,
  WebhookEndpointList,
  WebhookEndpointPatchInput,
  WebhookEndpointSecret,
  WebhookTestResult,
  WebhookVersionInput,
} from "./member-webhooks-types.js";
export type * from "./member-webhooks-types.js";

// The declared request ceilings: create and patch carry at most 8 KiB, the rotation 1 KiB.
const endpointBodyBytes = 8192;
const versionBodyBytes = 1024;
// A full delivery page is a hundred rows of bounded fields, which can exceed the transport's
// default answer ceiling, so the read states its own; the endpoint list is at most ten rows.
const deliveryAnswerBytes = 262144;
const listAnswerBytes = 131072;

// fields copies the declared optional fields a caller stated, refusing any other key, so the
// body is exactly what the caller wrote and never a field this client invented.
function fields(
  input: object,
  required: readonly string[],
  optional: readonly string[],
): Record<string, unknown> {
  check(input && typeof input === "object");
  const keys = Object.keys(input);
  check(required.every((key) => keys.includes(key)));
  check(keys.every((key) => required.includes(key) || optional.includes(key)));
  const row = input as Record<string, unknown>;
  if (keys.includes("url")) check(httpsURL(row.url));
  if (keys.includes("description")) check(description(row.description));
  if (keys.includes("event_types")) check(eventSet(row.event_types));
  if (keys.includes("state")) check(row.state === "ACTIVE" || row.state === "DISABLED");
  if (keys.includes("expected_version")) check(version(row.expected_version));
  const body: Record<string, unknown> = {};
  for (const key of [...required, ...optional]) if (keys.includes(key)) body[key] = row[key];
  return body;
}

// MemberWebhookEndpoints owns head 106's endpoint registrations (WH01..WH07). No route declares
// an Idempotency-Key, so none is accepted or sent: a write is guarded by the endpoint version,
// and the create is the one write whose replay the server answers as a duplicate instead.
export class MemberWebhookEndpoints {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // WH01 GET /v1/workspaces/{workspace_id}/webhook-endpoints
  async list(options: RequestOptions = {}): Promise<WebhookEndpointList> {
    return endpointList(
      await this.#transport.request(
        this.#path(),
        "GET",
        200,
        options,
        undefined,
        undefined,
        undefined,
        listAnswerBytes,
      ),
    );
  }
  // WH02. The answer is the only place besides WH05 the signing secret ever appears.
  async create(
    input: WebhookEndpointCreateInput,
    options: RequestOptions = {},
  ): Promise<WebhookEndpointSecret> {
    const body = fields(input, ["url", "event_types"], ["description"]);
    return endpointSecret(
      await this.#write(this.#path(), 201, options, body, endpointBodyBytes),
    );
  }
  // WH03. The caller states the version it read and at least one change; the client never
  // reads the current version to fill one in.
  async update(
    endpointId: string,
    input: WebhookEndpointPatchInput,
    options: RequestOptions = {},
  ): Promise<WebhookEndpoint> {
    const path = this.#item(endpointId);
    const body = fields(
      input,
      ["expected_version"],
      ["url", "description", "event_types", "state"],
    );
    check(Object.keys(body).length >= 2);
    return endpoint(await this.#write(path, 200, options, body, endpointBodyBytes, "PATCH"));
  }
  // WH04 is bodyless: the deletion carries no version and answers 204.
  async remove(endpointId: string, options: RequestOptions = {}): Promise<void> {
    await this.#transport.request(this.#item(endpointId), "DELETE", 204, options);
  }
  // WH05. The previous secret stops verifying as soon as this answers.
  async rotateSecret(
    endpointId: string,
    input: WebhookVersionInput,
    options: RequestOptions = {},
  ): Promise<WebhookEndpointSecret> {
    const path = this.#item(endpointId) + "/rotate-secret";
    const body = fields(input, ["expected_version"], []);
    return endpointSecret(await this.#write(path, 200, options, body, versionBodyBytes));
  }
  // WH06 sends one signed webhook.test event synchronously and reports what the receiver did.
  async test(endpointId: string, options: RequestOptions = {}): Promise<WebhookTestResult> {
    const path = this.#item(endpointId) + "/test";
    return testResult(await this.#transport.request(path, "POST", 200, options));
  }
  // WH07. An omitted limit is left to the server's declared default rather than restated.
  async listDeliveries(
    endpointId: string,
    query: WebhookDeliveryQuery = {},
    options: RequestOptions = {},
  ): Promise<WebhookDeliveryPage> {
    const path = this.#item(endpointId) + "/deliveries";
    check(query && typeof query === "object");
    check(Object.keys(query).every((key) => key === "limit" || key === "cursor"));
    if (query.cursor !== undefined)
      check(typeof query.cursor === "string" && pageCursor.test(query.cursor));
    const search = queryString({ limit: limitOf(query.limit, 100), cursor: query.cursor });
    return deliveryPage(
      await this.#transport.request(
        path + search,
        "GET",
        200,
        options,
        undefined,
        undefined,
        undefined,
        deliveryAnswerBytes,
      ),
    );
  }
  #write(
    path: string,
    expected: number,
    options: RequestOptions,
    body: Record<string, unknown>,
    maximum: number,
    method: "POST" | "PATCH" = "POST",
  ): Promise<unknown> {
    const text = JSON.stringify(body);
    return this.#transport.request(path, method, expected, options, text, undefined, maximum);
  }
  #path(): string {
    return this.#transport.v1("/webhook-endpoints");
  }
  // An item path is built only from a well-formed endpoint id, so a missing or traversing id
  // can never address the collection or a sibling route instead.
  #item(endpointId: string): string {
    check(typeof endpointId === "string" && endpointID.test(endpointId));
    return this.#path() + "/" + endpointId;
  }
}
