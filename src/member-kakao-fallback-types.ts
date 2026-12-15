// Closed types for the local half of head 72: the Kakao-to-SMS fallback configuration of a
// brand-message template (KBF09-KBF11) and the batch sender-number update (KBF12).
//
// The fallback body is untemplated: it is sent exactly as configured, and no variable in it is
// rendered anywhere. Images belong to the MMS fallback alone. The advertising flag defaults to
// true when the request omits it, and that default is the server's: this client never
// substitutes one, so an omitted flag travels omitted.
//
// The advertising trio - unsubscribe number, unsubscribe code and company name - is stored and
// surfaced and never required at write time. What a read adds is the server's own judgement of
// it: `advertising_compliance` names which of the three elements are still missing, and whether
// the current stage warns or refuses. No local enforcement is added here, and no state is
// derived here either.
//
// The sender-number pattern, the batch scan cap and every price code are server-side
// configuration carrying the reference's values, so none of them is restated here.

import type { AdvertisingCompliance } from "./member-types.js";

/** The SMS family a fallback may use. Images are MMS-only. */
export type KakaoFallbackChannel = "SMS" | "LMS" | "MMS";

/** Whether the stored row configures one template or a whole template group. */
export type KakaoFallbackScope = "TEMPLATE" | "TEMPLATE_GROUP";

/**
 * The fallback to configure. An omitted `advertising` means true on the server; it is not
 * defaulted here, because doing so would hide which value the caller actually chose.
 */
export interface KakaoFallbackInput {
  readonly channel: KakaoFallbackChannel;
  readonly sender_number: string;
  readonly body: string;
  readonly title?: string;
  readonly advertising?: boolean;
  readonly images?: readonly string[];
  readonly unsubscribe_number?: string;
  readonly unsubscribe_code?: string;
  readonly company_name?: string;
}

/** The stored fallback row. `advertising` is always present in an answer. */
export interface KakaoFallback {
  readonly id: string;
  readonly workspace_id: string;
  readonly scope: KakaoFallbackScope;
  readonly template_id?: string;
  readonly template_group_key?: string;
  readonly channel: KakaoFallbackChannel;
  readonly sender_number: string;
  readonly body: string;
  readonly title?: string;
  readonly advertising: boolean;
  readonly images?: readonly string[];
  readonly unsubscribe_number?: string;
  readonly unsubscribe_code?: string;
  readonly company_name?: string;
  /**
   * The server's computed advertising-label state, present on every read and on the answer
   * that accepts a configuration. While `enforced` is false an incomplete state is a warning
   * and the fallback still sends; `missing` names exactly which elements to add.
   */
  readonly advertising_compliance: AdvertisingCompliance;
}

/** The answer of the fallback delete: whether a row was actually removed. */
export interface KakaoFallbackDeletion {
  readonly deleted: boolean;
}

/** The batch sender-number update. Only templates that already carry a fallback are touched. */
export interface KakaoFallbackSenderUpdate {
  readonly template_ids: readonly string[];
  readonly sender_number: string;
}

/** How many stored fallbacks the batch update actually touched. */
export interface KakaoFallbackSenderUpdateResult {
  readonly updated: number;
}
