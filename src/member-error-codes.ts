// The member envelope is {"error":{code,message,request_id}}. Only codes the member routes
// actually declare are surfaced; anything else collapses to a generic http_error.
export const memberCodes: Record<string, true> = {
  validation_failed: true,
  unauthorized: true,
  forbidden: true,
  not_found: true,
  registration_conflict: true,
  challenge_expired: true,
  kakao_unavailable: true,
  payment_method_not_found: true,
  payment_method_conflict: true,
  payment_method_duplicate: true,
  payment_method_limit: true,
  payment_method_verification_failed: true,
  payment_method_unavailable: true,
  support_conflict: true,
  support_unavailable: true,
  method_not_allowed: true,
  internal_error: true,
  authentication_busy: true,
  insufficient_permission: true,
  policy_unavailable: true,
  rate_limited: true,
  compliance_overloaded: true,
  content_blocked: true,
  content_held: true,
  content_hold_failed: true,
  idempotency_conflict: true,
  schedule_expired: true,
  reservation_state_conflict: true,
  reservation_version_conflict: true,
  reservation_replay_expired: true,
  reservation_limit_reached: true,
  item_limit: true,
  group_conflict: true,
  saved_text_version_conflict: true,
  saved_text_limit: true,
  wallet_alert_unavailable: true,
  settings_conflict: true,
  funding_conflict: true,
  funding_unavailable: true,
  funding_unknown: true,
  refund_unknown: true,
  refund_policy_changed: true,
  refund_ineligible: true,
  refund_limit: true,
  refund_conflict: true,
  refund_unavailable: true,
  policy_ineligible: true,
  recipient_limit_reached: true,
  recipient_duplicate: true,
  recipient_version_conflict: true,
  recipient_version_exhausted: true,
  sender_already_registered: true,
  sender_review_conflict: true,
  sender_restricted: true,
  appeal_forbidden: true,
  company_not_approved: true,
  company_registration_unavailable: true,
  duplicate_reason_required: true,
  interactive_verification_required: true,
  evidence_conflict: true,
  evidence_policy_stale: true,
  evidence_expired: true,
  evidence_rejected: true,
  sender_metadata_version_conflict: true,
  sender_default_version_conflict: true,
  sender_default_ineligible: true,
  sender_preferences_version_exhausted: true,
  template_conflict: true,
  kakao_template_unavailable: true,
  rcs_template_conflict: true,
  rcs_template_unavailable: true,
  rcs_template_request_rejected: true,
  rcs_template_operation_unknown: true,
  rcs_template_authority_changed: true,
  rcs_account_unavailable: true,
  provider_rejected: true,
  auto_recharge_not_found: true,
  auto_recharge_conflict: true,
  auto_recharge_unavailable: true,
  // The proof-document family. A conflict is the one code the member reissue answers when the
  // document is not a failed cash receipt or the workspace preference no longer selects cash
  // receipts; the two issuer codes are terminal and carry no retry.
  document_conflict: true,
  issuer_refused: true,
  issuer_state_unrecognised: true,
  // The voucher family. Every server-side refusal of a redemption that is not a framing,
  // authorisation or lookup failure arrives as this one conflict: the code is already
  // registered elsewhere, already used, withdrawn, or its voucher has expired.
  redemption_conflict: true,
  // The RCS send. provider_rejected above is the refusal that is proven to have made no
  // provider attempt and is final for the key. provider_outcome_unknown is the one a caller
  // must never resubmit under a new key: the attempt may already have gone out, so only the
  // message status read settles it. rcs_schedule_unavailable refuses a scheduled instant the
  // shared reservation bounds admit but no storage can hold yet.
  provider_outcome_unknown: true,
  rcs_schedule_unavailable: true,
  rcs_send_unavailable: true,
  // Head 110's RCS fallback and audience groups. rcs_fallback_unavailable: this deployment keeps
  // no fallbacks; fallback_invalid: the rendered fallback breaks the SMS/LMS or advertising rules.
  // The audience codes refuse a snapshot group whole before anything is accepted.
  rcs_fallback_unavailable: true,
  fallback_invalid: true,
  audience_variables_unsupported: true,
  audience_recipient_unsupported: true,
  audience_too_large: true,
  audience_snapshot_unavailable: true,
  // Head 80's brand authority. authority_conflict is every refusal of a grant, delegation or
  // revocation the domain will not perform: a widened permission, a self or owner grantee, a
  // grant past the delegation depth, an already revoked grant. connection_unusable refuses a
  // connection that is not a usable read binding for this brand at all.
  authority_conflict: true,
  connection_unusable: true,
  // Head 81's auto-reply and news content. content_in_use is the deletion refusal of an
  // auto-reply a live chatbot configuration still names; content_conflict is every other
  // lifecycle refusal, including a write against a retired feed entry.
  content_in_use: true,
  content_conflict: true,
  // Head 82's recipient files. The conflict is the intake's lifecycle refusal; the
  // unavailable is its admission and storage ceiling.
  recipient_file_conflict: true,
  recipient_file_unavailable: true,
  // Head 87's 080 number. block_call_no_assigned_number is the member read's own answer for
  // a workspace that holds no number - distinct from a failed lookup, so a caller never
  // records storage trouble as "this workspace has no number". block_call_policy_undecided is
  // the refusal that names undecided server policy: which provider, who pays, whether a
  // fixture pool may be held. It is never turned into an absent number or a default one.
  block_call_no_assigned_number: true,
  block_call_policy_undecided: true,
  block_call_pin_is_not_readable: true,
  block_call_number_taken: true,
  block_call_no_number_available: true,
  block_call_conflict: true,
  block_call_unavailable: true,
  // Head 84's Kakao advertising channel. kakao_ad_channel_policy_unset refuses the submission
  // while the deployment has stated no friend-count floor, recency window, document set,
  // retention period or approval intake; the application read names exactly those gaps in
  // policy_gaps, so the client surfaces the refusal and the names rather than defaulting one.
  // The unresolved unsubscribe number is its own code because a non-friend send is required to
  // carry one, and the provider code rolled the application back to NOT_REQUESTED.
  kakao_ad_channel_policy_unset: true,
  kakao_ad_channel_unsubscribe_number_unresolved: true,
  kakao_ad_channel_provider_unavailable: true,
  kakao_ad_channel_conflict: true,
  kakao_ad_channel_unavailable: true,
  // Head 88's messaging experiments. The archived refusal is distinct from every other
  // lifecycle conflict, and the aggregate limit is the ledger's own bounded-read ceiling
  // surfacing through the descriptive analysis.
  messaging_experiment_conflict: true,
  messaging_experiment_archived: true,
  messaging_experiment_unavailable: true,
  message_aggregate_limit: true,
  // Head 93's limit matrix. sender_number_limit_policy_unstated is a 422 and deliberately not
  // validation_failed: the raise was well formed and the deployment stated no 소명 policy.
  sender_number_limit_reached: true,
  sender_number_limit_request_conflict: true,
  sender_number_limit_policy_unstated: true,
  sender_number_limit_unavailable: true,
  // Head 106's webhook endpoints. The version conflict is the guard every write carries; the
  // duplicate, the limit and the disabled refusals are the registration's own lifecycle
  // answers, and the test ping is rate limited separately from every other member route.
  webhook_version_conflict: true,
  webhook_endpoint_duplicate: true,
  webhook_endpoint_limit_reached: true,
  webhook_endpoint_disabled: true,
  webhook_test_rate_limited: true,
  webhooks_unavailable: true,
  // Head 109's automation flows. Every transition is a compare-and-swap on the row version, a
  // cancel that lost the race to a send is already_accepted, and the two 422s refuse a draft
  // graph or a send node that could not be proved at publish.
  automation_version_conflict: true,
  automation_state_conflict: true,
  already_accepted: true,
  automation_definition_invalid: true,
  automation_publish_refused: true,
  automation_unavailable: true,
  automation_active_limit: true,
  // Head 108's CRM rows. Every edit is a compare-and-swap on the row version; a duplicate name,
  // the registry caps, an invalid segment tree and a property type change while stored events
  // carry the property are the registry's own refusals.
  crm_version_conflict: true,
  crm_duplicate: true,
  crm_limit_reached: true,
  crm_property_in_use: true,
  crm_segment_invalid: true,
  crm_unavailable: true,
  // Head 119's CRM plus rows (contract.md §6): a stale version, an unknown tag or profile, the
  // goal caps, the dry run's timeout and the activation queue's decided or changed requests.
  // policy_invalid carries issues[] beside the envelope and so collapses to http_error here.
  version_conflict: true,
  tag_not_found: true,
  profile_not_found: true,
  goal_limit: true,
  goal_exists: true,
  preview_unavailable: true,
  draft_changed: true,
  request_not_pending: true,
  // Head 109's commerce connections.
  commerce_state_conflict: true,
  commerce_connection_exists: true,
  commerce_reauth_required: true,
  commerce_oauth_state_invalid: true,
  commerce_credentials_rejected: true,
  commerce_rate_limited: true,
  commerce_unavailable: true,
  commerce_platform_unavailable: true,
  commerce_platform_not_configured: true,
};
