import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact, identifier, instant, version } from "./member-projections.js";
import { queryString } from "./member-query.js";
import { check, segment } from "./validation.js";
import type { RequestOptions } from "./types.js";
import type {
  KakaoAdChannelApplication,
  KakaoAdChannelAudience,
  KakaoAdChannelDocument,
  KakaoAdChannelEligibility,
  KakaoAdChannelIneligibility,
  KakaoAdChannelPolicyGap,
  KakaoAdChannelSubmitInput,
} from "./member-kakao-ad-channel-types.js";
export type * from "./member-kakao-ad-channel-types.js";

const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const states: Record<string, true> = {
  UNAVAILABLE: true,
  NOT_REQUESTED: true,
  PENDING: true,
  APPROVED: true,
  REJECTED: true,
};
const gaps: Record<string, true> = {
  friend_count_floor: true,
  recency_days: true,
  required_documents: true,
  document_retention_days: true,
  approval_intake: true,
};
const audiences: Record<string, true> = {
  FRIEND: true,
  NON_FRIEND: true,
  FRIEND_THEN_NON_FRIEND: true,
  FRIEND_GROUP_BROADCAST: true,
};
const reasons: Record<string, true> = {
  application_not_approved: true,
  unsubscribe_number_unresolved: true,
  audience_not_governed_here: true,
};
// The evidence identifier alphabet is the sender-evidence family's own: the documents are
// produced by that route, so this family reuses its shape rather than declaring a second one.
const evidenceID = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const counted = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

function document(value: unknown): KakaoAdChannelDocument {
  const fields = exact(value, ["attached_at", "evidence_id", "kind"]);
  if (
    !evidenceID(fields.evidence_id) ||
    fields.kind !== "KAKAO_AD_CHANNEL_APPLICATION_DOC" ||
    !instant(fields.attached_at)
  )
    fail();
  return fields as unknown as KakaoAdChannelDocument;
}

const applicationRequired: readonly string[] = [
  "advertising_enabled",
  "documents",
  "policy_gaps",
  "profile_id",
  "state",
  "version",
  "workspace_id",
];

// The flag is derived from approval on the server and is checked against the state here. An
// answer that claims APPROVED with the flag off - or the flag on in any other state - is a
// protocol failure, not a view this client narrows to one of the two fields.
export function kakaoAdChannelApplication(
  value: unknown,
): KakaoAdChannelApplication {
  const fields = exact(value, applicationRequired, [
    "declared_friend_count",
    "declared_last_send_at",
    "submitted_at",
    "decided_at",
    "decided_by",
    "decision_reason",
  ]);
  const ok =
    identifier(fields.workspace_id) &&
    identifier(fields.profile_id) &&
    states[fields.state as string] === true &&
    typeof fields.advertising_enabled === "boolean" &&
    fields.advertising_enabled === (fields.state === "APPROVED") &&
    version(fields.version) &&
    Array.isArray(fields.documents) &&
    Array.isArray(fields.policy_gaps) &&
    (fields.policy_gaps as unknown[]).every(
      (gap) => gaps[gap as string] === true,
    ) &&
    (fields.declared_friend_count === undefined ||
      counted(fields.declared_friend_count)) &&
    (fields.declared_last_send_at === undefined ||
      instant(fields.declared_last_send_at)) &&
    (fields.submitted_at === undefined || instant(fields.submitted_at)) &&
    (fields.decided_at === undefined || instant(fields.decided_at)) &&
    (fields.decided_by === undefined || identifier(fields.decided_by)) &&
    (fields.decision_reason === undefined ||
      (typeof fields.decision_reason === "string" &&
        fields.decision_reason.length <= 200));
  if (!ok) fail();
  return {
    ...(fields as unknown as KakaoAdChannelApplication),
    documents: (fields.documents as unknown[]).map(document),
    policy_gaps: fields.policy_gaps as readonly KakaoAdChannelPolicyGap[],
  } as KakaoAdChannelApplication;
}

// An eligible answer must carry the number that justified it; an ineligible one must name its
// reason and must not carry a number. Neither half is filled in from the other.
export function kakaoAdChannelEligibility(
  value: unknown,
): KakaoAdChannelEligibility {
  const fields = exact(value, ["eligible", "reason"], ["unsubscribe_number"]);
  if (fields.eligible === true) {
    if (
      fields.reason !== "" ||
      typeof fields.unsubscribe_number !== "string" ||
      fields.unsubscribe_number.length === 0
    )
      fail();
    return {
      eligible: true,
      reason: "",
      unsubscribe_number: fields.unsubscribe_number as string,
    };
  }
  if (
    fields.eligible !== false ||
    reasons[fields.reason as string] !== true ||
    fields.unsubscribe_number !== undefined
  )
    fail();
  return {
    eligible: false,
    reason: fields.reason as KakaoAdChannelIneligibility,
  };
}

function submitBody(input: KakaoAdChannelSubmitInput): string {
  check(!!input && typeof input === "object");
  check(counted(input.declared_friend_count));
  check(instant(input.declared_last_send_at));
  check(
    Array.isArray(input.evidence_ids) &&
      input.evidence_ids.length >= 1 &&
      input.evidence_ids.length <= 16 &&
      input.evidence_ids.every(evidenceID),
  );
  return JSON.stringify({
    declared_friend_count: input.declared_friend_count,
    declared_last_send_at: input.declared_last_send_at,
    evidence_ids: input.evidence_ids,
  });
}

/**
 * MemberKakaoAdChannel is the member side of the non-friend advertising channel: reading the
 * application, submitting one, and asking whether an audience may be addressed.
 *
 * There is no upload here. The submission names evidence identifiers the private
 * sender-evidence route already produced, which is where scanning, sanitising and encryption
 * live; a second byte path for the same documents would be a second place to get that wrong.
 *
 * Nothing here sends, and nothing here decides a send. The eligibility read answers one
 * question, and this product authors no Kakao send group at all.
 */
export class MemberKakaoAdChannel {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // KAC01: the state, the derived flag and the policy values the deployment has not stated.
  // The gaps are surfaced as named, never resolved into a default here.
  async application(
    profileID: string,
    options: RequestOptions = {},
  ): Promise<KakaoAdChannelApplication> {
    return kakaoAdChannelApplication(
      await this.#transport.request(this.#base(profileID), "GET", 200, options),
    );
  }
  // KAC02: recorded PENDING and committed before the vendor edge is touched. A vendor refusal
  // rolls it back to NOT_REQUESTED, and the route declares no idempotency key, so none is
  // sent. An undecided deployment policy refuses here with kakao_ad_channel_policy_unset.
  async submit(
    profileID: string,
    input: KakaoAdChannelSubmitInput,
    options: RequestOptions = {},
  ): Promise<KakaoAdChannelApplication> {
    return kakaoAdChannelApplication(
      await this.#transport.request(
        this.#base(profileID) + "/applications",
        "POST",
        201,
        options,
        submitBody(input),
        undefined,
        2048,
      ),
    );
  }
  // KAC05: the audience is stated by the caller; this client defaults none.
  async eligibility(
    profileID: string,
    audience: KakaoAdChannelAudience,
    options: RequestOptions = {},
  ): Promise<KakaoAdChannelEligibility> {
    check(audiences[audience] === true);
    return kakaoAdChannelEligibility(
      await this.#transport.request(
        this.#base(profileID) + "/eligibility" + queryString({ audience }),
        "GET",
        200,
        options,
      ),
    );
  }
  #base(profileID: string): string {
    return this.#transport.v1(
      "/kakao-profiles/" + segment(profileID) + "/ad-channel",
    );
  }
}
