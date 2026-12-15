import { MsgmcpError } from "./errors.js";
import { exact, instant, version } from "./member-projections.js";
import type {
  WebhookDelivery,
  WebhookDeliveryErrorCode,
  WebhookDeliveryPage,
  WebhookEndpoint,
  WebhookEndpointList,
  WebhookEndpointSecret,
  WebhookEventType,
  WebhookTestErrorCode,
  WebhookTestResult,
} from "./member-webhooks-types.js";

// A response this client cannot fully describe is a protocol failure, never a repaired value.
function refuse(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}

export const eventTypes: readonly WebhookEventType[] = [
  "message.accepted",
  "message.provider_accepted",
  "message.delivered",
  "message.failed",
  "message.fallback",
];
const testErrors: readonly WebhookTestErrorCode[] = [
  "http_status",
  "timeout",
  "connection_failed",
  "destination_refused",
  "tls_failed",
];
const deliveryErrors: readonly WebhookDeliveryErrorCode[] = [
  ...testErrors,
  "endpoint_disabled",
  "endpoint_gone",
  "attempts_exhausted",
];
export const endpointID = /^whe_[0-9a-f]{32}$/;
export const pageCursor = /^[A-Za-z0-9_-]{1,256}$/;
const eventID = /^evt_[0-9a-f]{32}$/;
const secretPattern = /^whsec_[A-Za-z0-9_-]{43}$/;

// The URL is checked only for what the client can know: an https scheme within the declared
// length. Whether its host is public is the server's decision, made again at every connection.
export const httpsURL = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length >= 9 &&
  value.length <= 2048 &&
  value.startsWith("https://");
export const description = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 200;
// One to five unique declared event types; webhook.test is a payload type, never a subscription.
export const eventSet = (value: unknown): value is WebhookEventType[] =>
  Array.isArray(value) &&
  value.length >= 1 &&
  value.length <= 5 &&
  value.every((item) => eventTypes.includes(item as WebhookEventType)) &&
  new Set(value).size === value.length;
const statusCode = (value: unknown): value is number | null =>
  value === null ||
  (Number.isSafeInteger(value) && Number(value) >= 100 && Number(value) <= 599);
const bounded = (value: unknown, maximum: number): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= maximum;
const instantOrNull = (value: unknown): value is string | null =>
  value === null || instant(value);

const endpointFields = [
  "id",
  "url",
  "description",
  "event_types",
  "state",
  "disabled_reason",
  "version",
  "created_at",
  "updated_at",
] as const;

export function endpoint(value: unknown): WebhookEndpoint {
  const row = exact(value, endpointFields);
  refuse(typeof row.id === "string" && endpointID.test(row.id));
  refuse(httpsURL(row.url) && description(row.description));
  refuse(eventSet(row.event_types));
  refuse(row.state === "ACTIVE" || row.state === "DISABLED");
  refuse([null, "manual", "gone", "failing"].includes(row.disabled_reason as string | null));
  refuse(version(row.version) && instant(row.created_at) && instant(row.updated_at));
  return {
    id: row.id,
    url: row.url,
    description: row.description,
    event_types: [...row.event_types],
    state: row.state,
    disabled_reason: row.disabled_reason as WebhookEndpoint["disabled_reason"],
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function endpointList(value: unknown): WebhookEndpointList {
  const rows = exact(value, ["endpoints"]).endpoints;
  refuse(Array.isArray(rows) && rows.length <= 10);
  const endpoints = rows.map(endpoint);
  refuse(new Set(endpoints.map((row) => row.id)).size === endpoints.length);
  return { endpoints };
}

export function endpointSecret(value: unknown): WebhookEndpointSecret {
  const row = exact(value, ["endpoint", "secret"]);
  refuse(typeof row.secret === "string" && secretPattern.test(row.secret));
  return { endpoint: endpoint(row.endpoint), secret: row.secret };
}

export function testResult(value: unknown): WebhookTestResult {
  const row = exact(value, ["delivered", "status_code", "error_code", "duration_ms"]);
  refuse(typeof row.delivered === "boolean" && statusCode(row.status_code));
  refuse(row.error_code === null || testErrors.includes(row.error_code as WebhookTestErrorCode));
  refuse(bounded(row.duration_ms, 60000));
  return {
    delivered: row.delivered,
    status_code: row.status_code,
    error_code: row.error_code as WebhookTestResult["error_code"],
    duration_ms: row.duration_ms,
  };
}

function delivery(value: unknown): WebhookDelivery {
  const row = exact(value, [
    "event_id",
    "event_type",
    "message_id",
    "state",
    "attempts",
    "last_status_code",
    "last_error_code",
    "next_attempt_at",
    "created_at",
    "completed_at",
  ]);
  refuse(typeof row.event_id === "string" && eventID.test(row.event_id));
  refuse(eventTypes.includes(row.event_type as WebhookEventType));
  refuse(
    typeof row.message_id === "string" &&
      row.message_id.length >= 1 &&
      row.message_id.length <= 128,
  );
  refuse(["PENDING", "SUCCEEDED", "FAILED"].includes(row.state as string));
  refuse(bounded(row.attempts, 12) && statusCode(row.last_status_code));
  refuse(
    row.last_error_code === null ||
      deliveryErrors.includes(row.last_error_code as WebhookDeliveryErrorCode),
  );
  refuse(instantOrNull(row.next_attempt_at) && instant(row.created_at));
  refuse(instantOrNull(row.completed_at));
  return {
    event_id: row.event_id,
    event_type: row.event_type as WebhookEventType,
    message_id: row.message_id,
    state: row.state as WebhookDelivery["state"],
    attempts: row.attempts,
    last_status_code: row.last_status_code,
    last_error_code: row.last_error_code as WebhookDelivery["last_error_code"],
    next_attempt_at: row.next_attempt_at,
    created_at: row.created_at,
    completed_at: row.completed_at,
  };
}

export function deliveryPage(value: unknown): WebhookDeliveryPage {
  const row = exact(value, ["deliveries", "next_cursor"]);
  refuse(Array.isArray(row.deliveries) && row.deliveries.length <= 100);
  refuse(
    row.next_cursor === null ||
      (typeof row.next_cursor === "string" && pageCursor.test(row.next_cursor)),
  );
  return {
    deliveries: row.deliveries.map(delivery),
    next_cursor: row.next_cursor,
  };
}
