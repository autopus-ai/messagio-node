// Closed types for head 73: brand-scoped RCS chatbot administration, the per-brand template
// fallback, the brand layouts and the four daily statistics aggregates.
//
// Four facts are encoded here rather than left to a caller to infer.
//
// Our chatbot state vocabulary has eleven values and the provider's has seven. The four
// update-phase values and UNKNOWN are states we persist and the provider never reports, so our
// set is a superset. A status outside the eleven is a protocol failure, never coerced to
// UNKNOWN: coercing would record a chatbot as having no state when the provider stated one
// nobody understood.
//
// The id-availability check answers three ways, not two. An id registered to another
// corporation is refused for a different reason than one already registered to us.
//
// Layout validation is inert until the provider's rules are fetched, and that state is read
// from the answer's `rules_fetched` field rather than inferred from a layout that saved.
//
// The fallback's advertising decision is fail-closed: an absent flag means the send is
// advertising. `advertising` below is that decision, derived from the sender's flag alone.
// Whether that advertising send is *labelled* correctly is not derived here at all: the
// server states it in `advertising_compliance`, element by element.

import type { AdvertisingCompliance } from "./member-types.js";

/** The eleven chatbot states: the provider's seven plus the four we persist ourselves. */
export type RcsChatbotState =
  | "UNKNOWN"
  | "저장"
  | "승인대기"
  | "검수시작"
  | "승인"
  | "반려"
  | "검수완료"
  | "승인대기(수정)"
  | "검수시작(수정)"
  | "반려(수정)"
  | "검수완료(수정)";

/** The seven states the provider itself reports. Our vocabulary is a superset of these. */
export type RcsProviderChatbotState =
  | "저장"
  | "승인대기"
  | "검수시작"
  | "승인"
  | "반려"
  | "검수완료"
  | "검수완료(수정)";

/** The chatbot service kind. */
export type RcsChatbotService = "a2p" | "chat";

/** How a chatbot answers an inbound message. */
export type RcsChatbotReplyMode = "NONE" | "AUTO" | "AGENT";

/** A menu node is a branch or a leaf. */
export type RcsChatbotMenuType = "MENU" | "ITEM";

/** What tapping a menu node does. */
export type RcsChatbotActionType =
  | "NONE"
  | "URL"
  | "DIAL"
  | "MAP"
  | "CALENDAR"
  | "COMPOSE"
  | "CLIPBOARD"
  | "POSTBACK";

/** The three-way answer of the id-availability check. It is deliberately not a boolean. */
export type RcsChatbotAvailability =
  | "NOT_REGISTERED"
  | "REGISTERED_TO_US"
  | "REGISTERED_ELSEWHERE";

/** One row of the persistent menu tree. An absent parent is a root. */
export interface RcsChatbotMenuNode {
  readonly postback_id: string;
  readonly parent_id?: string;
  readonly type: RcsChatbotMenuType;
  readonly title: string;
  readonly order: number;
  readonly action_type: RcsChatbotActionType;
  readonly action_value?: string;
}

/**
 * One chatbot as an administrator states it. Approval is not a member of this form: it belongs
 * to the provider, and the state the provider reports arrives back on the chatbot row.
 */
export interface RcsChatbotForm {
  readonly service: RcsChatbotService;
  readonly name: string;
  readonly reply_mode: RcsChatbotReplyMode;
  readonly description?: string;
  readonly display_enabled?: boolean;
  readonly input_enabled?: boolean;
  readonly safety_checked?: boolean;
  readonly agency_id?: string;
  readonly webhook_url?: string;
  readonly profile_media_url?: string;
  readonly background_media_url?: string;
  readonly menu?: readonly RcsChatbotMenuNode[];
}

/** One stored chatbot, carrying the state the provider reported. */
export interface RcsChatbot {
  readonly id: string;
  readonly brand_id: string;
  readonly state: RcsChatbotState;
  readonly service: RcsChatbotService;
  readonly name?: string;
  readonly description?: string;
  readonly approval_reason?: string;
  readonly register_date?: string;
  readonly update_date?: string;
  readonly approval_date?: string;
}

/** One page of chatbots. */
export interface RcsChatbotPage {
  readonly chatbots: readonly RcsChatbot[];
  readonly offset: number;
  readonly limit: number;
  readonly total: number;
}

/** The paging window. The floor and the ceiling are the operator's, so neither is restated. */
export interface RcsAdminPageQuery {
  readonly offset?: number;
  readonly limit: number;
}

/** The unsubscribe pair. Both halves are required by the provider's payload. */
export interface RcsBlockCall {
  readonly number_of_080: string;
  readonly pin_number: string;
}

/**
 * The SMS-family fallback of one brand and message base. `is_ad` is the sender's own flag and
 * may be absent; `advertising` is the fail-closed decision taken from it, and
 * `advertising_compliance` is the server's own judgement of the three required elements —
 * the same judgement, on the same elements, that a Kakao fallback carries.
 */
export interface RcsTemplateFallback {
  readonly brand_id: string;
  readonly messagebase_id: string;
  readonly message_type: "SMS" | "LMS" | "MMS";
  readonly from: string;
  readonly title?: string;
  readonly message: string;
  readonly images?: readonly string[];
  readonly advertiser_name: string;
  readonly block_call: RcsBlockCall;
  readonly is_ad?: boolean;
  readonly advertising: boolean;
  readonly advertising_compliance: AdvertisingCompliance;
}

/** The fallback to store. An omitted `is_ad` travels omitted and therefore means advertising. */
export interface RcsTemplateFallbackInput {
  readonly message_type: "SMS" | "LMS" | "MMS";
  readonly from: string;
  readonly message: string;
  readonly advertiser_name: string;
  readonly block_call: RcsBlockCall;
  readonly title?: string;
  readonly images?: readonly string[];
  readonly is_ad?: boolean;
}

/** One page of a brand's fallbacks. */
export interface RcsTemplateFallbackPage {
  readonly fallbacks: readonly RcsTemplateFallback[];
  readonly offset: number;
  readonly limit: number;
  readonly total: number;
}

/** Where a component sits in a layout. */
export type RcsLayoutSlot = "HEADER" | "BODY" | "FOOTER";

/** One arranged component. `button` is the provider's classification, carried not inferred. */
export interface RcsLayoutComponent {
  readonly component_id: string;
  readonly group_component_id?: string;
  readonly slot: RcsLayoutSlot;
  readonly button: boolean;
}

/** One brand layout with its usage toggle. */
export interface RcsLayout {
  readonly layout_id?: string;
  readonly product_code: string;
  readonly name: string;
  readonly components: readonly RcsLayoutComponent[];
  readonly in_use: boolean;
}

/** The layout to save. The layout id is the path's, never the body's. */
export interface RcsLayoutInput {
  readonly product_code: string;
  readonly name: string;
  readonly components: readonly RcsLayoutComponent[];
  readonly in_use: boolean;
}

/**
 * The layout surface. `rules_fetched` is the inert-validation state: while it is false no
 * provider rule has been fetched and every arrangement is admitted, which is a different fact
 * from an arrangement that was checked and found valid.
 */
export interface RcsLayoutSurface {
  readonly layouts: readonly RcsLayout[];
  readonly rules_fetched: boolean;
}

/** The four daily brand-scoped aggregates. */
export type RcsStatisticKind =
  | "DELIVERY"
  | "BUTTON_CLICK"
  | "MENU_CLICK"
  | "PROFILE_EXPOSURE";

/** The reaction of a button-click row, the provider's sentinel included. */
export type RcsStatisticReaction = "button" | "chipList" | "image" | "NA";

/** One daily statistics row. Both sentinels below are projected unchanged. */
export interface RcsStatisticRow {
  readonly stat_date: string;
  readonly brand_id: string;
  readonly chatbot_id?: string;
  readonly group_id?: string;
  readonly messagebase_id: string;
  readonly reaction_type?: RcsStatisticReaction;
  readonly card_number: number;
  readonly delivered_count?: number;
  readonly displayed_count?: number;
  readonly click_count?: number;
}

/** One aggregate read, with the rows the provider attributed. */
export interface RcsStatisticPage {
  readonly kind: RcsStatisticKind;
  readonly rows: readonly RcsStatisticRow[];
}

/** One aggregate query. The dates are the provider's yyyymmdd form. */
export interface RcsStatisticQuery {
  readonly start_date: string;
  readonly end_date: string;
  readonly group_id: string;
  readonly chatbot_id?: string;
}

/** What a chatbot or layout deletion reports: the id that was removed. */
export interface RcsAdminDeletion {
  readonly deleted: string;
}

/** The provider's sentinel for a template it could not identify. It is never rewritten. */
export const RCS_STATISTIC_UNIDENTIFIED_TEMPLATE = "NA";

/** The provider's sentinel for a card it could not identify. It is never rewritten. */
export const RCS_STATISTIC_UNIDENTIFIED_CARD = 0;

/** The declared date form of a statistics query and of every row it answers. */
export const RCS_STATISTIC_DATE = /^[0-9]{8}$/;
