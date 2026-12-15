// The advertising warnings a preview or send answer may carry, in the order the server returns
// them. The list is the contract's own (contracts/v1 message-composition
// $defs.compliance_warning), and a test reads it back off the schema so the two cannot drift.
export const complianceWarningCodes = [
  "ad_prefix_missing",
  "ad_optout_missing",
  "ad_sender_missing",
  "ad_night_window",
  "ad_label_changed_type",
  "ad_night_deferred",
  "looks_like_advertisement",
] as const;
export type ComplianceWarningCode = (typeof complianceWarningCodes)[number];

// ADVISORY never stops the send. ENFORCED names a finding acceptance itself already refuses.
export type ComplianceWarningSeverity = "ADVISORY" | "ENFORCED";

export interface ComplianceWarning {
  code: ComplianceWarningCode;
  severity: ComplianceWarningSeverity;
}

// auto (the server default) inserts the (광고) label, the sender name and the 무료거부 080
// footer; manual inserts nothing and refuses a body lacking them with ad_label_missing.
export type AdCompose = "auto" | "manual";
// What an immediate ADVERTISEMENT inside 20:50-08:01 KST does; defer is the server default.
export type NightPolicy = "defer" | "refuse" | "allow";
export interface AdvertisingRequest {
  ad_compose?: AdCompose;
  // 1-20 characters, at most 60 UTF-8 bytes; overrides the workspace display name.
  ad_sender_name?: string;
  night_policy?: NightPolicy;
}

type SendType = "SMS" | "LMS" | "MMS";
type LabelFix = "exact" | "leading_space_removed" | "lookalike_replaced" | "inserted";
// What the server did to an ADVERTISEMENT message. rendered_prefix and rendered_suffix are the
// exact text put before and after the member's body; added_bytes may be negative.
export interface AdvertisingComposition {
  applied: boolean;
  compose?: AdCompose;
  sender_name?: string;
  opt_out_number?: string;
  title_label_fix: LabelFix | "";
  label_fix?: LabelFix;
  sender_inserted: boolean;
  footer_appended: boolean;
  rendered_prefix: string;
  rendered_suffix: string;
  added_bytes: number;
  type_before?: SendType;
  type_after?: SendType;
}
// KRW minor units (scale 2). unit_minor and cost_minor are absent while the product has no
// published rate; before is present only when the advertising text changed the type.
export interface MessagePrice {
  resolved_type: SendType;
  unit_minor?: number;
  cost_minor?: number;
  before?: { resolved_type: SendType; unit_minor?: number };
}
// An ADVERTISEMENT asked inside the night window under night_policy=defer: reserved for
// scheduled_at (the next 08:01 KST), asked at deferred_from.
export interface Deferral {
  status: "SCHEDULED";
  scheduled_at: string;
  deferred_from: string;
}

export interface Preview {
  resolved_type: SendType;
  title: string;
  body: string;
  title_bytes: number;
  body_bytes: number;
  media_count: number;
  composition_digest: string;
  // Present only when the composed body has at least one finding; advisory, so a preview that
  // carries them can still be sent.
  compliance_warnings?: ComplianceWarning[];
  // Present only with looks_like_advertisement: the advertising words the body matched.
  ad_keywords?: string[];
  advertising?: AdvertisingComposition;
  price?: MessagePrice;
}
