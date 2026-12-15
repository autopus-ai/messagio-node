import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact, identifier, instant } from "./member-projections.js";
import {
  VOUCHER_CODE_LENGTH,
  VOUCHER_CODE_PATTERN,
} from "./member-vouchers-types.js";
import type {
  GrantedCredit,
  GrantedCreditLot,
  GrantedCreditReason,
  VoucherCoupon,
  VoucherCouponState,
} from "./member-vouchers-types.js";
import type { RequestOptions } from "./types.js";

// The member voucher client and its closed projections. No amount is rescaled: the contract
// states whole won and KRW has no subunit, so every integer crosses this boundary verbatim.
const states: Record<string, true> = {
  AVAILABLE: true,
  REGISTERED: true,
  USED: true,
  INACTIVE: true,
};
const reasons: Record<string, true> = {
  VOUCHER_CREDIT: true,
  PROMOTION_REWARD: true,
};
// The declared per-lot ceiling. A bucket holds many lots, so the balance is only required to
// be a non-negative safe integer; it is read, never summed from the lots.
const lotCeiling = 10000000;
const drift = (): never => {
  throw new MsgmcpError("protocol");
};
const won = (value: unknown, high: number): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= high;
const optionalInstant = (value: unknown): string => {
  if (value === undefined) return "";
  return instant(value) ? (value as string) : drift();
};

// normaliseCode accepts the shapes a human actually types - lower case, and the spaces or
// hyphens people insert while reading a printed code - and refuses everything else under its
// own error code. Nothing is guessed: no character is substituted and no length is padded.
export function normaliseVoucherCode(code: unknown): string {
  if (typeof code !== "string")
    throw new MsgmcpError("validation", undefined, "voucher_code_required");
  const compact = code.replace(/[\s-]+/g, "").toUpperCase();
  if (compact.length === 0)
    throw new MsgmcpError("validation", undefined, "voucher_code_required");
  if (compact.length !== VOUCHER_CODE_LENGTH)
    throw new MsgmcpError("validation", undefined, "voucher_code_length");
  if (!VOUCHER_CODE_PATTERN.test(compact))
    throw new MsgmcpError("validation", undefined, "voucher_code_charset");
  return compact;
}

function coupon(value: unknown): VoucherCoupon {
  const row = exact(value, ["code", "voucher_id", "state"], ["used_at"]);
  if (
    typeof row.code !== "string" ||
    !VOUCHER_CODE_PATTERN.test(row.code) ||
    !identifier(row.voucher_id) ||
    typeof row.state !== "string" ||
    states[row.state] !== true
  )
    drift();
  return {
    code: row.code as string,
    voucher_id: row.voucher_id as string,
    state: row.state as VoucherCouponState,
    used_at: optionalInstant(row.used_at),
  };
}

function lot(value: unknown): GrantedCreditLot {
  const row = exact(value, [
    "id",
    "reason",
    "amount_krw",
    "remaining_krw",
    "expires_at",
    "expired",
  ]);
  if (
    !identifier(row.id) ||
    typeof row.reason !== "string" ||
    reasons[row.reason] !== true ||
    !won(row.amount_krw, lotCeiling) ||
    !won(row.remaining_krw, lotCeiling) ||
    Number(row.remaining_krw) > Number(row.amount_krw) ||
    !instant(row.expires_at) ||
    typeof row.expired !== "boolean"
  )
    drift();
  return {
    id: row.id as string,
    reason: row.reason as GrantedCreditReason,
    amount_krw: row.amount_krw as number,
    remaining_krw: row.remaining_krw as number,
    expires_at: row.expires_at as string,
    expired: row.expired as boolean,
  };
}

// grantedCredit refuses a bucket that claims to be refundable or to spend after purchased
// balance. Those two flags are the whole reason this bucket is separate from the wallet, so a
// server that reports either differently is describing something this client cannot model.
function grantedCredit(value: unknown): GrantedCredit {
  const row = exact(
    value,
    ["workspace_id", "balance_krw", "refundable", "spends_first", "lots"],
    ["next_expiry_at"],
  );
  if (
    !identifier(row.workspace_id) ||
    !won(row.balance_krw, Number.MAX_SAFE_INTEGER) ||
    row.refundable !== false ||
    row.spends_first !== true ||
    (row.lots !== null && !Array.isArray(row.lots))
  )
    drift();
  return {
    workspace_id: row.workspace_id as string,
    balance_krw: row.balance_krw as number,
    refundable: false,
    spends_first: true,
    // An empty bucket is serialised as a null array; it is the same absence as [].
    lots: (row.lots === null ? [] : (row.lots as unknown[])).map(lot),
    next_expiry_at: optionalInstant(row.next_expiry_at),
  };
}

// MemberVouchers owns the member half of the voucher surface: the two redemption phases on a
// code the member already holds, and the granted-credit read. It cannot mint a voucher,
// deactivate one, or touch any promotion; every one of those is an operator route.
export class MemberVouchers {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // VPR01, phase REGISTER: claim the code for this workspace. No credit moves yet, so a
  // repeated registration of a code this workspace already holds is refused by the server
  // rather than silently accepted.
  async register(
    code: string,
    options: RequestOptions = {},
  ): Promise<VoucherCoupon> {
    return coupon(await this.#redeem(code, "REGISTER", options));
  }
  // VPR01, phase USE: spend the registered claim. This is the phase that grants credit. The
  // route declares no idempotency key, so none is sent and none is minted here, and an
  // uncertain outcome is raised to the caller, who reads the bucket back with
  // grantedCredit(). It is never sent again from this client.
  async use(code: string, options: RequestOptions = {}): Promise<GrantedCredit> {
    return grantedCredit(await this.#redeem(code, "USE", options));
  }
  // VPR02. The route declares no query and no body, so neither is sent.
  async grantedCredit(options: RequestOptions = {}): Promise<GrantedCredit> {
    return grantedCredit(
      await this.#transport.request(
        this.#transport.v1("/granted-credit"),
        "GET",
        200,
        options,
      ),
    );
  }
  #redeem(
    code: string,
    phase: "REGISTER" | "USE",
    options: RequestOptions,
  ): Promise<unknown> {
    const body = JSON.stringify({
      code: normaliseVoucherCode(code),
      phase,
    });
    return this.#transport.request(
      this.#transport.v1("/voucher-redemptions"),
      "POST",
      200,
      options,
      body,
      undefined,
      4096,
    );
  }
}
