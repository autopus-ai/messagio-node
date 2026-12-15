// Closed request and response models for the member automation routine surface. The feature
// key is the contract's offered catalog, so an arbitrary string is not a member of the type.
export type AutomationFeatureKey =
  | "BLOCKLIST_REGISTERED"
  | "CONSENT_REGISTERED"
  | "CONSENT_REEXPIRE_2Y";

export interface AutomationRoutineSetting {
  enabled: boolean;
  weekdays: number;
  send_hour: number;
  expected_version: number;
  sender_id?: string;
  body?: string;
}
export interface AutomationRoutine {
  feature_key: AutomationFeatureKey;
  enabled: boolean;
  weekdays: number;
  send_hour: number;
  version: number;
  sender_id?: string;
  body?: string;
}
export interface AutomationRoutineList {
  routines: AutomationRoutine[];
}
export interface AutomationExclusionQuery {
  limit?: number;
  cursor?: string;
}
export interface AutomationExclusion {
  exclusion_id: string;
  recipient_mask: string;
  source: "MEMBER" | "PUBLIC_TOKEN";
  state: "ACTIVE";
  version: number;
  created_at: string;
}
export interface AutomationExclusionList {
  exclusions: AutomationExclusion[];
  next_cursor?: string;
}
export interface AutomationExclusionRelease {
  exclusion_id: string;
  version: number;
  state: "RELEASED";
}
export interface AutomationUnsubscribeLink {
  token: string;
  expires_at: string;
}
export interface AutomationPreviewTarget {
  recipient_id: string;
  recipient_mask: string;
  decision: "PENDING" | "DISABLED" | "EXCLUDED" | "RECENTLY_NOTIFIED";
  last_notified_at?: string;
}
export interface AutomationPreview {
  feature_key: AutomationFeatureKey;
  enabled: boolean;
  pending: number;
  targets: AutomationPreviewTarget[];
  next_at?: string;
}

// The inbound unsubscribe event and what one delivery did. The claim is the routine's verdict
// on the event and the settlement is what the accepted claim then did; a refused claim settles
// nothing, so the settlement is absent rather than defaulted.
export type AutomationEventClaim =
  | "ACCEPTED"
  | "ROUTINE_DISABLED"
  | "AUTHORITY_LAPSED"
  | "SENDER_UNUSABLE"
  | "RECIPIENT_FOREIGN"
  | "RECIPIENT_EXCLUDED"
  | "RECIPIENT_OFF"
  | "RECENTLY_NOTIFIED";
export type AutomationEventSettlement =
  | "NOTIFIED"
  | "SEND_REFUSED"
  | "OUTCOME_UNKNOWN";
export interface AutomationUnsubscribeEvent {
  event_id: string;
  recipient: string;
  occurred_at: string;
}
interface AutomationEventOutcome {
  event_id: string;
  claim: AutomationEventClaim;
  settled?: AutomationEventSettlement;
  notice_id?: string;
}
// A replay is a distinct member of the result type, not a flag a caller may forget to read:
// narrowing on `replay` is what tells a caller whether this delivery did the work or whether
// it is reading back the rows an earlier delivery of the same event identity wrote.
export interface AutomationEventDelivered extends AutomationEventOutcome {
  replay: false;
}
export interface AutomationEventReplayed extends AutomationEventOutcome {
  replay: true;
}
export type AutomationEventResult =
  | AutomationEventDelivered
  | AutomationEventReplayed;
