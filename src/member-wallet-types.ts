// Wire models for the member wallet surface: alert settings (WAS01/WAS02), funding order
// reads (FND01/FND03) and refund reads (RFD01/RFD04/RFD05). Money fields keep the exact
// representation the contract declares: KRW amounts are whole integers, while the alert
// threshold is a decimal string and is never parsed into a JavaScript number.
export interface WalletAlertSettings {
  enabled: boolean;
  threshold_krw: string;
  version: number;
}
export interface WalletAlertSettingsInput {
  enabled: boolean;
  threshold_krw: string;
  expected_version: number;
}

// EXPIRED and FAILED are head 147's terminal states: a reconciliation window closed with no
// approval found, and a charge the provider refused.
export type FundingOrderState = "PENDING" | "UNKNOWN" | "SUCCEEDED" | "EXPIRED" | "FAILED";
export interface FundingOrder {
  id: string;
  workspace_id: string;
  amount_krw: number;
  state: FundingOrderState;
  created_at: string;
  expires_at: string;
}
export interface FundingOrderList {
  orders: FundingOrder[];
  client_key: string;
}

// FND07: the provider's card slip of one credited order, an https link.
export type FundingReceipt = { receipt_url: string };
export type RefundKind = "BANK" | "CARD" | "CANCEL";
export type RefundState = "RESERVED" | "UNKNOWN" | "SUCCEEDED" | "RELEASED" | "RETURNED" | "MANUAL";
export type RefundPolicyID = "balance-refund-v1" | "unused-cancel-v1";
export interface RefundAllocation {
  id: string;
  order_id: string;
  ordinal: number;
  amount_krw: number;
  state: RefundState;
}
export interface RefundRequest {
  policy_id: RefundPolicyID;
  policy_version: 1;
  gross_krw: number;
  fee_krw: number;
  net_krw: number;
  id: string;
  workspace_id: string;
  kind: RefundKind;
  state: RefundState;
  version: number;
  bank_mask?: string;
  created_at: string;
  updated_at: string;
  allocations: RefundAllocation[];
}
export interface RefundPage {
  requests: RefundRequest[];
  next_cursor?: string;
}
export interface RefundListQuery {
  limit?: number;
  cursor?: string;
}
