import { MemberTransport } from "./member-transport.js";
import { MsgmcpError } from "./errors.js";
import { exact, identifier, instant, version } from "./member-projections.js";
import { queryString, limitOf } from "./member-query.js";
import { check, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  FundingReceipt,
  FundingOrder,
  FundingOrderList,
  FundingOrderState,
  RefundAllocation,
  RefundKind,
  RefundListQuery,
  RefundPage,
  RefundPolicyID,
  RefundRequest,
  RefundState,
  WalletAlertSettings,
  WalletAlertSettingsInput,
} from "./member-wallet-types.js";
export type * from "./member-wallet-types.js";

const fundingStates: readonly FundingOrderState[] = ["PENDING", "UNKNOWN", "SUCCEEDED", "EXPIRED", "FAILED"];
const refundStates: readonly RefundState[] = ["RESERVED", "UNKNOWN", "SUCCEEDED", "RELEASED", "RETURNED", "MANUAL"];
const refundKinds: readonly RefundKind[] = ["BANK", "CARD", "CANCEL"];
const refundPolicies: readonly RefundPolicyID[] = ["balance-refund-v1", "unused-cancel-v1"];
// A response this client cannot fully describe is a protocol failure, exactly as the shared
// projections treat an unknown or missing field.
function refuse(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}
// whole accepts only the integer minor-unit representation the contract declares. A money
// value that arrives as a string, a float or an out-of-range integer is refused, never
// converted, rounded or re-scaled.
const whole = (value: unknown, minimum: number, maximum: number): number => {
  refuse(
    typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= minimum &&
      value <= maximum,
  );
  return value as number;
};
// threshold_krw is declared as an exact decimal string. It stays a string end to end so a
// value beyond the float-safe range cannot silently lose precision.
const thresholdKRW = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{4,15}$/.test(value);
// projected returns a declared prefixed id from a response document.
const projected = (value: unknown, prefix: string): string => {
  refuse(identifier(value) && (value as string).startsWith(prefix));
  return value as string;
};
// pathID validates a caller-supplied id before any request leaves the client.
const pathID = (value: unknown, prefix: string): string => {
  check(identifier(value) && (value as string).startsWith(prefix));
  return value as string;
};
const pageCursor = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,512}$/.test(value);

function alertSettings(value: unknown): WalletAlertSettings {
  const row = exact(value, ["enabled", "threshold_krw", "version"]);
  refuse(typeof row.enabled === "boolean");
  refuse(thresholdKRW(row.threshold_krw));
  refuse(Number.isSafeInteger(row.version) && Number(row.version) >= 0);
  return {
    enabled: row.enabled,
    threshold_krw: row.threshold_krw as string,
    version: row.version as number,
  };
}

function fundingOrder(value: unknown): FundingOrder {
  const row = exact(value, ["id", "workspace_id", "amount_krw", "state", "created_at", "expires_at"]);
  refuse(visible(row.workspace_id, 128));
  refuse(fundingStates.includes(row.state as FundingOrderState));
  refuse(instant(row.created_at) && instant(row.expires_at));
  return {
    id: projected(row.id, "fund_"),
    workspace_id: row.workspace_id as string,
    amount_krw: whole(row.amount_krw, 1, 9999999999),
    state: row.state as FundingOrderState,
    created_at: row.created_at as string,
    expires_at: row.expires_at as string,
  };
}

function refundAllocation(value: unknown): RefundAllocation {
  const row = exact(value, ["id", "order_id", "ordinal", "amount_krw", "state"]);
  const ordinal = row.ordinal;
  refuse(Number.isInteger(ordinal) && Number(ordinal) >= 0 && Number(ordinal) <= 63);
  refuse(refundStates.includes(row.state as RefundState));
  return {
    id: projected(row.id, "ral_"),
    order_id: projected(row.order_id, "fund_"),
    ordinal: row.ordinal as number,
    amount_krw: whole(row.amount_krw, 1, 9999999999),
    state: row.state as RefundState,
  };
}

function refundRequest(value: unknown): RefundRequest {
  const row = exact(
    value,
    ["policy_id", "policy_version", "gross_krw", "fee_krw", "net_krw", "id",
      "workspace_id", "kind", "state", "version", "created_at", "updated_at", "allocations"],
    ["bank_mask"],
  );
  refuse(refundPolicies.includes(row.policy_id as RefundPolicyID));
  refuse(row.policy_version === 1);
  refuse(visible(row.workspace_id, 128));
  refuse(refundKinds.includes(row.kind as RefundKind));
  refuse(refundStates.includes(row.state as RefundState));
  refuse(version(row.version));
  refuse(instant(row.created_at) && instant(row.updated_at));
  refuse(Array.isArray(row.allocations) && row.allocations.length <= 64);
  const mask = row.bank_mask;
  if (mask !== undefined)
    refuse(typeof mask === "string" && mask.length >= 1 && mask.length <= 128);
  const request: RefundRequest = {
    policy_id: row.policy_id as RefundPolicyID,
    policy_version: 1,
    gross_krw: whole(row.gross_krw, 1, 9007199254740991),
    fee_krw: whole(row.fee_krw, 0, 9007199254740991),
    net_krw: whole(row.net_krw, 1, 9007199254740991),
    id: projected(row.id, "ref_"),
    workspace_id: row.workspace_id as string,
    kind: row.kind as RefundKind,
    state: row.state as RefundState,
    version: row.version as number,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    allocations: (row.allocations as unknown[]).map(refundAllocation),
  };
  if (row.bank_mask !== undefined) request.bank_mask = row.bank_mask as string;
  return request;
}

// MemberWallet covers the wallet reads a member session may perform: the alert settings pair
// and the funding/refund history. The money-moving mutations (funding create/confirm/
// reconcile, refund create/preview/dispatch/withdraw/reconcile) are deliberately absent from
// this pass.
export class MemberWallet {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // WAS01 GET /v1/workspaces/{workspace_id}/wallet-alert-settings
  async getAlertSettings(options: RequestOptions): Promise<WalletAlertSettings> {
    return alertSettings(
      await this.#transport.request(
        this.#transport.v1("/wallet-alert-settings"),
        "GET",
        200,
        options,
      ),
    );
  }
  // WAS02 PUT /v1/workspaces/{workspace_id}/wallet-alert-settings. The body carries the
  // caller's expected version verbatim: no read-modify-write, no invented threshold and no
  // channel default.
  async replaceAlertSettings(
    input: WalletAlertSettingsInput,
    options: SendOptions,
  ): Promise<WalletAlertSettings> {
    check(input && typeof input === "object" && Object.keys(input).length === 3);
    check(typeof input.enabled === "boolean");
    check(thresholdKRW(input.threshold_krw));
    check(
      Number.isSafeInteger(input.expected_version) && input.expected_version >= 0,
    );
    check(visible(options?.idempotencyKey, 128));
    return alertSettings(
      await this.#transport.request(
        this.#transport.v1("/wallet-alert-settings"),
        "PUT",
        200,
        options,
        JSON.stringify({
          enabled: input.enabled,
          threshold_krw: input.threshold_krw,
          expected_version: input.expected_version,
        }),
        options.idempotencyKey,
      ),
    );
  }
  // FND01 GET /api/v1/workspaces/{workspace_id}/funding/orders
  async listFundingOrders(options: RequestOptions): Promise<FundingOrderList> {
    const row = exact(
      await this.#transport.request(
        this.#transport.api("/funding/orders"),
        "GET",
        200,
        options,
      ),
      ["orders", "client_key"],
    );
    refuse(Array.isArray(row.orders) && row.orders.length <= 100);
    refuse(visible(row.client_key, 128));
    return {
      orders: (row.orders as unknown[]).map(fundingOrder),
      client_key: row.client_key as string,
    };
  }
  // FND03 GET /api/v1/workspaces/{workspace_id}/funding/orders/{order_id}
  async getFundingOrder(
    orderID: string,
    options: RequestOptions,
  ): Promise<FundingOrder> {
    const id = pathID(orderID, "fund_");
    return fundingOrder(
      await this.#transport.request(
        this.#transport.api("/funding/orders/" + id),
        "GET",
        200,
        options,
      ),
    );
  }
  // FND07 GET /v1/workspaces/{workspace_id}/funding/orders/{order_id}/receipt (head 183). The
  // link is the provider's card slip; only an https URL of the shape the server stores (a bare host,
  // no port, user or fragment, at most 2048 characters) is accepted, and nothing is fetched from it.
  async getFundingReceipt(
    orderID: string,
    options: RequestOptions,
  ): Promise<FundingReceipt> {
    const id = pathID(orderID, "fund_");
    const row = exact(
      await this.#transport.request(
        this.#transport.v1("/funding/orders/" + id + "/receipt"),
        "GET",
        200,
        options,
      ),
      ["receipt_url"],
    );
    refuse(
      typeof row.receipt_url === "string" &&
        row.receipt_url.length <= 2048 &&
        /^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(?:[/?][!"$-~]*)?$/.test(row.receipt_url),
    );
    return { receipt_url: row.receipt_url as string };
  }
  // RFD01 GET /api/v1/workspaces/{workspace_id}/refunds
  async listRefunds(
    query: RefundListQuery,
    options: RequestOptions,
  ): Promise<RefundPage> {
    check(
      query &&
        typeof query === "object" &&
        Object.keys(query).every((key) => key === "limit" || key === "cursor"),
    );
    if (query.cursor !== undefined) check(pageCursor(query.cursor));
    const search = queryString({
      limit: limitOf(query.limit, 25),
      cursor: query.cursor,
    });
    const row = exact(
      await this.#transport.request(
        this.#transport.api("/refunds" + search),
        "GET",
        200,
        options,
      ),
      ["requests"],
      ["next_cursor"],
    );
    refuse(Array.isArray(row.requests) && row.requests.length <= 25);
    if (row.next_cursor !== undefined) refuse(pageCursor(row.next_cursor));
    const page: RefundPage = {
      requests: (row.requests as unknown[]).map(refundRequest),
    };
    if (row.next_cursor !== undefined)
      page.next_cursor = row.next_cursor as string;
    return page;
  }
  // RFD04 GET /api/v1/workspaces/{workspace_id}/refunds/{refund_id}
  async getRefund(
    refundID: string,
    options: RequestOptions,
  ): Promise<RefundRequest> {
    const id = pathID(refundID, "ref_");
    return refundRequest(
      await this.#transport.request(
        this.#transport.api("/refunds/" + id),
        "GET",
        200,
        options,
      ),
    );
  }
  // RFD05 GET .../refunds/by-idempotency/{idempotency_key}/request
  async getRefundRequestByIdempotencyKey(
    idempotencyKey: string,
    options: RequestOptions,
  ): Promise<RefundRequest> {
    check(
      typeof idempotencyKey === "string" &&
        /^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey),
    );
    return refundRequest(
      await this.#transport.request(
        this.#transport.api(
          "/refunds/by-idempotency/" + idempotencyKey + "/request",
        ),
        "GET",
        200,
        options,
      ),
    );
  }
}
