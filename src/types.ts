import type { RetryClock } from "./core/retry.js";
import type { MessageChannel } from "./message-channels.js";
export type { MessageChannel };
export type {
  AcceptedMessageState, Composition, CompositionBase, GroupComposition, Message, MessageFields, MessageGroup,
  MessageGroupStatus, MessageState, RecipientVariables, SingleComposition,
} from "./message-types.js";
export type {
  AdCompose, AdvertisingComposition, AdvertisingRequest, ComplianceWarning, ComplianceWarningCode,
  ComplianceWarningSeverity, Deferral, MessagePrice, NightPolicy, Preview,
} from "./preview.js";
import type { MessageFields, MessageState } from "./message-types.js";
export interface Sender {
  sender_id: string;
  sender_mask: string;
  registration_status: "pending" | "approved" | "rejected";
  registration_version: number;
  review_state: "pending" | "in_review" | "approved" | "rejected";
  policy_version: number;
  effective_state:
    "pending" | "in_review" | "approved" | "rejected" | "blocked";
}
export interface SenderPage {
  senders: Sender[];
  next_cursor?: string;
}
export interface SenderCreateInput {
  canonical_sender: string;
}
export type SenderHistoryOperation =
  | "created"
  | "assigned"
  | "approved"
  | "rejected"
  | "blocked"
  | "unblocked";
export type SenderHistoryReason =
  | "identity_unverified"
  | "ownership_unverified"
  | "policy_risk"
  | "risk_hold"
  | "security_hold"
  | "operator_hold"
  | "issue_resolved"
  | "false_positive";
export interface SenderHistoryEntry {
  policy_version: number;
  operation: SenderHistoryOperation;
  reason?: SenderHistoryReason;
  registration_status: Sender["registration_status"];
  review_state: Sender["review_state"];
  effective_state: Sender["effective_state"];
}
export interface SenderHistoryPage {
  events: SenderHistoryEntry[];
  next_cursor?: string;
}
export interface RequestOptions {
  signal?: AbortSignal;
  // Overrides the client's maxRetries for this call; 0 is one attempt.
  maxRetries?: number;
}
export interface Money {
  currency: "KRW";
  scale: 2;
  amount_minor: number;
}
export interface WalletBalance {
  posted: Money;
  held: Money;
  available: Money;
}
export interface PricingRate {
  rate_id: string;
  version_id: string;
  product_code: "message.sms" | "message.lms" | "message.mms";
  scope: "GLOBAL" | "WORKSPACE";
  unit: Money;
  effective_from: string;
  effective_until: string | null;
}
export interface CurrentPricing {
  as_of: string;
  rates: PricingRate[];
}
export interface QuoteInput {
  product_code: "message.sms" | "message.lms";
  quantity: number;
}
export interface Quote {
  quote_id: string;
  product_code: QuoteInput["product_code"];
  quantity: number;
  unit: Money;
  total: Money;
  expires_at: string;
  replayed: boolean;
}
export interface WalletEntry {
  entry_id: string;
  delta: Money;
  created_at: string;
}
export interface WalletEntriesQuery {
  /** The signed next_cursor of the previous page; it only continues the sort and order it was made for. */
  cursor?: string;
  limit?: number;
  /** The time key the page is ordered by; created_at (the default). */
  sort?: "created_at";
  /** desc (newest first, the default) or asc. */
  order?: "asc" | "desc";
}
export interface WalletEntriesPage {
  entries: WalletEntry[];
  next_cursor?: string;
}
export interface MediaAsset {
  asset_id: string;
  mime_type: "image/jpeg";
  byte_count: number;
}
export interface MessageListQuery {
  limit?: number;
  after_id?: string;
}
// The declared safe filter axes. sender_id, recipient and group_id narrow the same rows the
// window selects; group coverage begins at message store migration head 65, so a group read is
// not complete history and an unknown or foreign group is refused rather than answered empty.
export interface MessageFilter {
  from: string;
  to: string;
  status?: MessageState;
  type?: MessageChannel;
  sender_id?: string;
  recipient?: string;
  group_id?: string;
  // template_kind narrows to one template family and template_id (which needs the kind) to one
  // template across its versions. Lineage begins at message store migration head 105 with no
  // backfill; a foreign or deleted template reads as zero rows rather than being refused.
  // NAVERTALK is head 123's 네이버 톡톡 template lineage.
  template_kind?: "ALIMTALK" | "KAKAO_BRAND" | "RCS" | "NAVERTALK";
  template_id?: string;
}
export interface MessageSearchQuery extends MessageFilter, MessageListQuery {
  // sort selects the page order: the default is identifier order, "recent" is newest first.
  sort?: "recent";
  // body_contains is the opt-in content axis, two to a hundred characters, matched
  // case-insensitively against the stored body copy. It exists on the search read alone: the
  // summary, the aggregate and the export refuse it. A workspace that has not opted in is
  // refused with the body_search_not_enabled kind, the copy is not retroactive, it is retained
  // ninety days, and no body is ever projected back - the axis only narrows the page.
  body_contains?: string;
}
// A stored row carries any declared channel, not only the composition's three.
export interface MessageListEntry
  extends Omit<MessageFields, "resolved_type"> {
  resolved_type: MessageChannel;
  created_at: string;
}
export interface MessagePage {
  messages: MessageListEntry[];
  next_after_id: string | null;
}
export interface MessageSearchEntry extends MessageListEntry {
  resolved_type: MessageChannel;
  media_count: 0;
}
export interface MessageSearchPage {
  messages: MessageSearchEntry[];
  next_after_id: string | null;
}
export interface MessageChannelCounts {
  total: number;
  state_counts: Record<MessageState, number>;
}
export interface MessageSummary {
  from: string;
  to: string;
  total: number;
  state_counts: Record<MessageState, number>;
  channels: Record<MessageChannel, MessageChannelCounts>;
}
export interface MetricsWindow {
  until: string;
  months?: number;
  type?: MessageChannel;
}
export interface MessageMonthMetrics {
  month: string;
  total: number;
  state_counts: Record<MessageState, number>;
  channels: Record<MessageChannel, MessageChannelCounts>;
}
export interface MessageMetrics {
  from: string;
  to: string;
  total: number;
  months: MessageMonthMetrics[];
}
// The aggregate shapes, including the template axis, live beside their projection.
export type {
  MessageAggregate,
  MessageAggregateBucket,
  MessageAggregateDimension,
  MessageAggregateQuery,
  MessageTemplateKind,
  MessageTemplateLinkCoverage,
  MessageTemplateLinks,
  MessageTemplateRef,
} from "./message-aggregate-types.js";
export interface SendOptions extends RequestOptions {
  idempotencyKey: string;
}
export interface SenderQuery {
  limit?: number;
  cursor?: string;
}
export interface ClientOptions {
  publicBaseURL: string;
  p5BaseURL: string;
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  // Retries of a call the contract marks safe: an integer 0-5, default 2; 0 is one attempt.
  maxRetries?: number;
  // Timeout of one attempt in ms, default 30000.
  timeoutMs?: number;
  // Deadline of a retried call from its first attempt in ms: 1-90000, default 60000.
  totalTimeoutMs?: number;
  // The time source of the retry rule, for tests.
  retryClock?: RetryClock;
}

export interface SuppressionQuery {
  sender_id?: string;
  limit?: number;
  cursor?: string;
}
export interface Suppression {
  suppression_id: string;
  sender_id: string;
  recipient_mask: string;
  source: "customer" | "provider_opt_out";
  state: "ACTIVE" | "RELEASED";
  version: number;
}
export interface SuppressionPage {
  suppressions: Suppression[];
  next_cursor?: string;
}
export interface SuppressionCreateInput {
  sender_id: string;
  recipient: string;
}
export interface SuppressionReleaseInput {
  expected_version: number;
}
export interface WalletExportWindow {
  from: string;
  until: string;
}
export interface ExportDownload {
  bytes: Uint8Array;
  filename: "message-results.xlsx" | "wallet-ledger.xlsx";
  contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
}
