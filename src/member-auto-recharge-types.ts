// Closed types for the member auto-recharge setting and its attempt history (ARC01, ARC02,
// ARC03). This surface debits a stored instrument, so nothing is minted, defaulted or
// rescaled, and the adopted rules carry no quiet window and no daily or monthly cap, so no
// such field exists here.
export type AutoRechargeStatus = "ON" | "OFF" | "SUSPENDED";
// A member turns the surface ON or OFF; only the runtime suspends, so SUSPENDED is not offered
// as a requested status.
export type AutoRechargeRequestedStatus = "ON" | "OFF";
export type AutoRechargeSuspendReason =
  | ""
  | "RETRY_EXHAUSTED"
  | "DOCUMENT_EXPIRED"
  | "MEMBER_INACTIVE";

export interface AutoRechargeSetting {
  status: AutoRechargeStatus;
  suspend_reason: AutoRechargeSuspendReason;
  minimum_balance_krw: number;
  charge_amount_krw: number;
  charging: boolean;
  version: number;
}
export interface AutoRechargeInput {
  status: AutoRechargeRequestedStatus;
  minimum_balance_krw: number;
  charge_amount_krw: number;
  expected_version: number;
}

export interface AutoRechargeAttemptFields {
  id: string;
  retry_group: string;
  attempt_count: number;
  order_id: string;
  payment_method_id: string;
  charge_amount_krw: number;
  provider_result_code: string;
  provider_result_message: string;
  provider_trade_id: string;
  created_at: string;
}
// The attempt states are separate types rather than one row with a state field, so a caller
// cannot read a retry time off an attempt that has none, and cannot handle the terminal
// credit failure with the branch it wrote for a retryable one.
export interface AutoRechargeAttemptOpen extends AutoRechargeAttemptFields {
  state: "PENDING";
  next_attempt_at: null;
}
export interface AutoRechargeAttemptRetrying extends AutoRechargeAttemptFields {
  state: "FAILED";
  next_attempt_at: string;
}
export interface AutoRechargeAttemptExhausted
  extends AutoRechargeAttemptFields {
  state: "FAILED";
  next_attempt_at: null;
}
export interface AutoRechargeAttemptSucceeded
  extends AutoRechargeAttemptFields {
  state: "SUCCEEDED";
  next_attempt_at: null;
}
// The debit was accepted and the credit was not. This is terminal for retry and awaits manual
// reconciliation: it is never a state a caller may charge against again.
export interface AutoRechargeAttemptCreditFailed
  extends AutoRechargeAttemptFields {
  state: "CREDIT_FAILED";
  next_attempt_at: null;
}
export type AutoRechargeAttempt =
  | AutoRechargeAttemptOpen
  | AutoRechargeAttemptRetrying
  | AutoRechargeAttemptExhausted
  | AutoRechargeAttemptSucceeded
  | AutoRechargeAttemptCreditFailed;
export interface AutoRechargeAttemptList {
  attempts: AutoRechargeAttempt[];
}

export const isAutoRechargeRetryScheduled = (
  attempt: AutoRechargeAttempt,
): attempt is AutoRechargeAttemptRetrying =>
  attempt.state === "FAILED" && attempt.next_attempt_at !== null;
// A debit that succeeded against a credit that did not: reconciled by hand, never re-debited.
export const isAutoRechargeManualReconciliation = (
  attempt: AutoRechargeAttempt,
): attempt is AutoRechargeAttemptCreditFailed =>
  attempt.state === "CREDIT_FAILED";

// The adopted bounds. There is deliberately no quiet window and no daily or monthly cap, so
// this client offers neither.
export const AUTO_RECHARGE_MINIMUM_BALANCE_FLOOR = 1000;
export const AUTO_RECHARGE_MINIMUM_BALANCE_CEILING = 5000000;
export const AUTO_RECHARGE_CHARGE_AMOUNT_FLOOR = 100000;
export const AUTO_RECHARGE_CHARGE_AMOUNT_CEILING = 5000000;
