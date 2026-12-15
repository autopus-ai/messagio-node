import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact, identifier, instant } from "./member-projections.js";
import { check, visible } from "./validation.js";
import {
  AUTO_RECHARGE_CHARGE_AMOUNT_CEILING,
  AUTO_RECHARGE_CHARGE_AMOUNT_FLOOR,
  AUTO_RECHARGE_MINIMUM_BALANCE_CEILING,
  AUTO_RECHARGE_MINIMUM_BALANCE_FLOOR,
} from "./member-auto-recharge-types.js";
import type {
  AutoRechargeAttempt,
  AutoRechargeAttemptFields,
  AutoRechargeAttemptList,
  AutoRechargeInput,
  AutoRechargeSetting,
  AutoRechargeStatus,
  AutoRechargeSuspendReason,
} from "./member-auto-recharge-types.js";
import type { RequestOptions, SendOptions } from "./types.js";

// The auto-recharge family client and its closed projections. An uncertain mutation outcome
// is reported to the caller and never repeated from here.
const maxVersion = 9007199254740991;
const statuses: Record<string, true> = { ON: true, OFF: true, SUSPENDED: true };
const reasons: Record<string, true> = {
  "": true,
  RETRY_EXHAUSTED: true,
  DOCUMENT_EXPIRED: true,
  MEMBER_INACTIVE: true,
};
const drift = (): never => {
  throw new MsgmcpError("protocol");
};
const whole = (value: unknown, low: number, high: number): value is number =>
  Number.isSafeInteger(value) && Number(value) >= low && Number(value) <= high;
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length <= max;

function setting(value: unknown): AutoRechargeSetting {
  const row = exact(value, [
    "status",
    "suspend_reason",
    "minimum_balance_krw",
    "charge_amount_krw",
    "charging",
    "version",
  ]);
  if (
    typeof row.status !== "string" ||
    statuses[row.status] !== true ||
    typeof row.suspend_reason !== "string" ||
    reasons[row.suspend_reason] !== true ||
    typeof row.charging !== "boolean" ||
    !whole(
      row.minimum_balance_krw,
      AUTO_RECHARGE_MINIMUM_BALANCE_FLOOR,
      AUTO_RECHARGE_MINIMUM_BALANCE_CEILING,
    ) ||
    !whole(
      row.charge_amount_krw,
      AUTO_RECHARGE_CHARGE_AMOUNT_FLOOR,
      AUTO_RECHARGE_CHARGE_AMOUNT_CEILING,
    ) ||
    !whole(row.version, 0, maxVersion)
  )
    return drift();
  // A suspension states its reason and only a suspension carries one.
  if ((row.status === "SUSPENDED") !== (row.suspend_reason !== "")) return drift();
  return {
    status: row.status as AutoRechargeStatus,
    suspend_reason: row.suspend_reason as AutoRechargeSuspendReason,
    minimum_balance_krw: row.minimum_balance_krw,
    charge_amount_krw: row.charge_amount_krw,
    charging: row.charging,
    version: row.version,
  };
}

function attempt(value: unknown): AutoRechargeAttempt {
  const row = exact(value, [
    "id",
    "retry_group",
    "attempt_count",
    "order_id",
    "payment_method_id",
    "charge_amount_krw",
    "state",
    "provider_result_code",
    "provider_result_message",
    "provider_trade_id",
    "next_attempt_at",
    "created_at",
  ]);
  if (
    !identifier(row.id) ||
    !identifier(row.retry_group) ||
    !identifier(row.order_id) ||
    !identifier(row.payment_method_id) ||
    !whole(row.attempt_count, 1, 9) ||
    !whole(
      row.charge_amount_krw,
      AUTO_RECHARGE_CHARGE_AMOUNT_FLOOR,
      AUTO_RECHARGE_CHARGE_AMOUNT_CEILING,
    ) ||
    !text(row.provider_result_code, 64) ||
    !text(row.provider_result_message, 512) ||
    !text(row.provider_trade_id, 128) ||
    !instant(row.created_at)
  )
    return drift();
  const scheduled =
    row.next_attempt_at === null ? null : instant(row.next_attempt_at)
      ? row.next_attempt_at
      : drift();
  const fields: AutoRechargeAttemptFields = {
    id: row.id,
    retry_group: row.retry_group,
    attempt_count: row.attempt_count,
    order_id: row.order_id,
    payment_method_id: row.payment_method_id,
    charge_amount_krw: row.charge_amount_krw,
    provider_result_code: row.provider_result_code,
    provider_result_message: row.provider_result_message,
    provider_trade_id: row.provider_trade_id,
    created_at: row.created_at,
  };
  // Only a refused debit schedules another one. A pending, succeeded or credit-failed attempt
  // that carried a next attempt would be a state this client refuses to describe.
  if (row.state === "FAILED")
    return scheduled === null
      ? { ...fields, state: "FAILED", next_attempt_at: null }
      : { ...fields, state: "FAILED", next_attempt_at: scheduled };
  if (scheduled !== null) return drift();
  if (row.state === "PENDING") return { ...fields, state: "PENDING", next_attempt_at: null };
  if (row.state === "SUCCEEDED")
    return { ...fields, state: "SUCCEEDED", next_attempt_at: null };
  if (row.state === "CREDIT_FAILED")
    return { ...fields, state: "CREDIT_FAILED", next_attempt_at: null };
  return drift();
}

function attemptList(value: unknown): AutoRechargeAttemptList {
  const row = exact(value, ["attempts"]);
  if (!Array.isArray(row.attempts) || row.attempts.length > 100) return drift();
  return { attempts: row.attempts.map(attempt) };
}

function body(input: AutoRechargeInput): string {
  check(!!input && typeof input === "object");
  check(
    Object.keys(input).length === 4 &&
      Object.hasOwn(input, "status") &&
      Object.hasOwn(input, "minimum_balance_krw") &&
      Object.hasOwn(input, "charge_amount_krw") &&
      Object.hasOwn(input, "expected_version"),
  );
  check(input.status === "ON" || input.status === "OFF");
  check(
    whole(
      input.minimum_balance_krw,
      AUTO_RECHARGE_MINIMUM_BALANCE_FLOOR,
      AUTO_RECHARGE_MINIMUM_BALANCE_CEILING,
    ),
  );
  check(
    whole(
      input.charge_amount_krw,
      AUTO_RECHARGE_CHARGE_AMOUNT_FLOOR,
      AUTO_RECHARGE_CHARGE_AMOUNT_CEILING,
    ),
  );
  check(whole(input.expected_version, 0, maxVersion));
  return JSON.stringify({
    status: input.status,
    minimum_balance_krw: input.minimum_balance_krw,
    charge_amount_krw: input.charge_amount_krw,
    expected_version: input.expected_version,
  });
}

// MemberAutoRecharge owns the member auto-recharge setting and its attempt history. Turning the
// surface ON requires a stored payment method the workspace already holds; this client never
// registers one and never triggers a charge itself.
export class MemberAutoRecharge {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // ARC01.
  async get(options: RequestOptions = {}): Promise<AutoRechargeSetting> {
    return setting(
      await this.#transport.request(this.#settings(), "GET", 200, options),
    );
  }
  // ARC02: a compare-and-set write carrying the caller's own expected version and idempotency
  // key. An uncertain outcome is raised to the caller, who reads the setting back; it is never
  // sent again from here.
  async replace(
    input: AutoRechargeInput,
    options: SendOptions,
  ): Promise<AutoRechargeSetting> {
    check(visible(options?.idempotencyKey, 128));
    return setting(
      await this.#transport.request(
        this.#settings(),
        "PUT",
        200,
        options,
        body(input),
        options.idempotencyKey,
        4096,
      ),
    );
  }
  // ARC03. The route declares no query, so none is sent.
  async listAttempts(
    options: RequestOptions = {},
  ): Promise<AutoRechargeAttemptList> {
    return attemptList(
      await this.#transport.request(
        this.#transport.v1("/auto-recharge-attempts"),
        "GET",
        200,
        options,
      ),
    );
  }
  #settings(): string {
    return this.#transport.v1("/auto-recharge-settings");
  }
}
