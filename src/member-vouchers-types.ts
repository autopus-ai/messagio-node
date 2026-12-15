// Closed types for the member half of the voucher surface (VPR01, VPR02): redeeming a coupon
// code the member already holds, and reading the workspace's granted-credit bucket. No member
// type here mints a voucher, grants an entry or reads a promotion: those are operator routes
// and none of them is reachable from this client.
//
// Amounts. The contract states every amount as an integer number of won. KRW has no subunit,
// so that integer is already the minor unit: it is carried verbatim and is never divided,
// multiplied, rounded or reformatted anywhere in this client.

// Redemption is two phase. REGISTER claims the code for the workspace; USE spends the claim and
// is the phase that moves money. They are separate calls with separate answers so the money
// phase can never be performed by accident while merely registering.
export type VoucherRedemptionPhase = "REGISTER" | "USE";

// The stored coupon state. AVAILABLE is an unclaimed code, REGISTERED is claimed and not yet
// spent, USED is spent, INACTIVE is an operator withdrawal.
export type VoucherCouponState =
  | "AVAILABLE"
  | "REGISTERED"
  | "USED"
  | "INACTIVE";

// Why a granted lot exists. Both reasons produce the same non-refundable credit.
export type GrantedCreditReason = "VOUCHER_CREDIT" | "PROMOTION_REWARD";

// The answer of the REGISTER phase: the claimed coupon. `used_at` is the empty string until the
// USE phase spends it, so a caller never distinguishes an absent key from an empty value.
export interface VoucherCoupon {
  code: string;
  voucher_id: string;
  state: VoucherCouponState;
  used_at: string;
}

// One granted-credit lot. `remaining_krw` is what is left of `amount_krw`, as an integer number
// of won, and `expires_at` is this lot's own expiry: granted credit runs on its own clock, so
// two lots in the same bucket routinely expire on different days.
export interface GrantedCreditLot {
  id: string;
  reason: GrantedCreditReason;
  amount_krw: number;
  remaining_krw: number;
  expires_at: string;
  expired: boolean;
}

// The granted-credit bucket, and the answer of the USE phase.
//
// This is deliberately not the purchased wallet balance and must not be treated as one. The two
// rules that make it different are carried as literal-typed fields rather than prose, so code
// that assumes otherwise does not compile:
//
//   refundable: false   granted credit is never paid back out. A refund, a withdrawal and any
//                       other non-usage debit are refused against it by the server.
//   spends_first: true  granted credit is consumed before purchased balance, so it cannot
//                       outlive its own expiry at the customer's expense.
//
// `next_expiry_at` is the earliest expiry among the lots that have not expired yet, or the
// empty string when there is none.
export interface GrantedCredit {
  workspace_id: string;
  balance_krw: number;
  readonly refundable: false;
  readonly spends_first: true;
  lots: GrantedCreditLot[];
  next_expiry_at: string;
}

// The declared code shape: twelve uppercase alphanumerics.
export const VOUCHER_CODE_LENGTH = 12;
export const VOUCHER_CODE_PATTERN = /^[A-Z0-9]{12}$/;

// The distinct client-side refusals of a code, each carried as its own error code so a caller
// can tell a typo apart from a code that was never a code at all.
export type VoucherCodeRefusal =
  | "voucher_code_required"
  | "voucher_code_length"
  | "voucher_code_charset";
