// Head 84's Kakao non-friend advertising channel, member half (KAC01, KAC02, KAC05 of
// contracts/v1/kakao-ad-channel.schema.json).
//
// THE APPLICATION IS A FIVE-STATE MACHINE AND THE FLAG IS DERIVED. `advertising_enabled` is
// computed from state=APPROVED and from nothing else - no column stores it - so the
// application type is a union over the state rather than a record with two independent fields.
// An "approved" view with the flag off, or an unapproved view with the flag on, is not a value
// a caller can construct or a server answer this client will accept.
//
// EVIDENCE RIDES THE EXISTING SENDER-EVIDENCE PATH. The submission names evidence identifiers
// that route already produced under the KAKAO_AD_CHANNEL purpose; there is no upload method
// here, no presigned-URL method and no byte-carrying input, because the family that scans,
// sanitises and encrypts documents already owns that route.

/** The five states. UNAVAILABLE is a deployment that did not select the head. */
export type KakaoAdChannelState =
  | "UNAVAILABLE"
  | "NOT_REQUESTED"
  | "PENDING"
  | "APPROVED"
  | "REJECTED";

/** The one document kind this application accepts. */
export type KakaoAdChannelDocumentKind = "KAKAO_AD_CHANNEL_APPLICATION_DOC";

/**
 * The user decisions a deployment has not stated. A non-empty list means the submission route
 * refuses with kakao_ad_channel_policy_unset rather than defaulting a value, so a client shows
 * these names instead of inventing a floor, a window, a document set or a retention period.
 */
export type KakaoAdChannelPolicyGap =
  | "friend_count_floor"
  | "recency_days"
  | "required_documents"
  | "document_retention_days"
  | "approval_intake";

export interface KakaoAdChannelDocument {
  readonly evidence_id: string;
  readonly kind: KakaoAdChannelDocumentKind;
  readonly attached_at: string;
}

/** Everything an application carries apart from its state and the flag derived from it. */
export interface KakaoAdChannelApplicationFacts {
  readonly workspace_id: string;
  readonly profile_id: string;
  readonly version: number;
  readonly documents: readonly KakaoAdChannelDocument[];
  readonly policy_gaps: readonly KakaoAdChannelPolicyGap[];
  /** The member's own declaration. This product measures no friend count. */
  readonly declared_friend_count?: number;
  readonly declared_last_send_at?: string;
  readonly submitted_at?: string;
  readonly decided_at?: string;
  readonly decided_by?: string;
  readonly decision_reason?: string;
}

/**
 * The application. The flag is not an independent field: APPROVED carries true and every other
 * state carries false, which is exactly what the server derives, so no inconsistent view is
 * representable in this type.
 */
export type KakaoAdChannelApplication =
  | (KakaoAdChannelApplicationFacts & {
      readonly state: "APPROVED";
      readonly advertising_enabled: true;
    })
  | (KakaoAdChannelApplicationFacts & {
      readonly state: Exclude<KakaoAdChannelState, "APPROVED">;
      readonly advertising_enabled: false;
    });

/** The submission. No bytes here: the identifiers name documents already uploaded. */
export interface KakaoAdChannelSubmitInput {
  readonly declared_friend_count: number;
  readonly declared_last_send_at: string;
  readonly evidence_ids: readonly string[];
}

/** The audience an eligibility question is asked about. */
export type KakaoAdChannelAudience =
  | "FRIEND"
  | "NON_FRIEND"
  | "FRIEND_THEN_NON_FRIEND"
  | "FRIEND_GROUP_BROADCAST";

/** Why a caller may not address the audience it asked about. */
export type KakaoAdChannelIneligibility =
  | "application_not_approved"
  | "unsubscribe_number_unresolved"
  | "audience_not_governed_here";

/**
 * The eligibility answer. An eligible answer always carries the unsubscribe number that
 * justified it - a non-friend send is required to carry one - and an ineligible answer always
 * names its reason and never carries a number, so a caller cannot hold the permission without
 * the number or read a bare "not eligible" with no reason.
 */
export type KakaoAdChannelEligibility =
  | {
      readonly eligible: true;
      readonly reason: "";
      readonly unsubscribe_number: string;
    }
  | {
      readonly eligible: false;
      readonly reason: KakaoAdChannelIneligibility;
    };
