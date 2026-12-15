// Member-facing models and closed field checks for the company and sender registration review
// family (contracts/v1/sender-review.schema.json, member routes SR54-M01..M06). Only what the
// member projections declare appears here: the operator review details carry the applicant's
// plain registration number, the assigned reviewer and telecom provider fields, and none of
// those may enter a member type.
import { exact } from "./member-projections.js";
import { senderEvidenceID, senderProtocolCheck } from "./member-sender-evidence.js";
import type { SenderEvidenceDocumentKind } from "./member-sender-evidence.js";

export type SenderRegistrationApplicantRole = "EMPLOYER" | "EMPLOYEE";
export type SenderRegistrationBranch = "PERSONAL" | "BUSINESS" | "ELECTION";
export type SenderRegistrationNumberType = "MOBILE" | "LANDLINE";
export type SenderRegistrationContractorType =
  | "COMPANY"
  | "COMPANY_CEO"
  | "COMPANY_EMPLOYEE"
  | "OTHER_COMPANY"
  | "OTHER_COMPANY_CEO";
export type SenderRegistrationDelegationRole =
  | "AGENT_CEO_CLIENT_CEO"
  | "AGENT_CEO_CLIENT_EMPLOYEE"
  | "AGENT_EMPLOYEE_CLIENT_CEO"
  | "AGENT_EMPLOYEE_CLIENT_EMPLOYEE";
export type SenderRegistrationStatus = "pending" | "approved" | "rejected";
export type SenderRegistrationReviewState =
  | "pending"
  | "in_review"
  | "approved"
  | "rejected";
export type SenderRegistrationDisposition = "REUPLOAD" | "RESTART";
export type SenderRegistrationReasonCode =
  | "identity_unverified"
  | "ars_unverified"
  | "document_missing"
  | "document_stale"
  | "document_unreadable"
  | "information_mismatch"
  | "privacy_redaction_required"
  | "ownership_unverified"
  | "duplicate_risk"
  | "policy_risk";
// A required correction is either a document kind to replace or the duplicate-number reason.
export type SenderRegistrationCorrection =
  | SenderEvidenceDocumentKind
  | "DUPLICATED_NUMBER_REASON";
export type CompanyRegistrationStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "IN_REVIEW"
  | "APPROVED"
  | "REJECTED";

export interface SenderRegistrationDocument {
  kind: SenderEvidenceDocumentKind;
  evidence_id: string;
}
export interface SenderRegistrationRejection {
  rejection_id: string;
  disposition: SenderRegistrationDisposition;
  reason_code: SenderRegistrationReasonCode;
  message: string;
  required_corrections: SenderRegistrationCorrection[];
}
export interface SenderRegistrationSnapshot {
  workspace_id: string;
  sender_id: string;
  branch: SenderRegistrationBranch;
  number_type: SenderRegistrationNumberType;
  contractor_type?: SenderRegistrationContractorType;
  delegation_role?: SenderRegistrationDelegationRole;
  company_registration_id?: string;
  company_authority_fence?: number;
  duplicate: boolean;
  canonical_sender_mask: string;
  registration_status: SenderRegistrationStatus;
  registration_version: number;
  review_state: SenderRegistrationReviewState;
  policy_version: number;
  notice_version: number;
  retention_version: number;
}
export interface SenderRegistrationDetail extends SenderRegistrationSnapshot {
  rejection?: SenderRegistrationRejection;
}
export interface SenderRegistrationAppealInput {
  expected_registration_version: number;
  expected_policy_version: number;
  rejection_id: string;
  notice_version: number;
  retention_version: number;
  replacements: SenderRegistrationDocument[];
  duplicated_number_reason?: string;
}
export interface CompanyRegistrationRejection {
  rejection_id: string;
  disposition: SenderRegistrationDisposition;
  reason_code: SenderRegistrationReasonCode;
  message: string;
  required_kinds: SenderEvidenceDocumentKind[];
}
export interface CompanyRegistrationSnapshot {
  workspace_id: string;
  company_registration_id: string;
  applicant_role: SenderRegistrationApplicantRole;
  status: CompanyRegistrationStatus;
  version: number;
  authority_fence: number;
  registration_number_mask: string;
  notice_version: number;
  retention_version: number;
}
export interface CompanyRegistrationDetail extends CompanyRegistrationSnapshot {
  rejection?: CompanyRegistrationRejection;
}
export interface CompanyRegistrationCreateInput {
  applicant_role: SenderRegistrationApplicantRole;
  registration_number: string;
  invoice_email: string;
  identity_evidence: string;
  business_status_evidence: string;
  documents: SenderRegistrationDocument[];
  notice_version: number;
  retention_version: number;
}
export interface CompanyRegistrationAppealInput {
  expected_version: number;
  rejection_id: string;
  notice_version: number;
  retention_version: number;
  replacements: SenderRegistrationDocument[];
}
export interface CompanyBusinessStatusInput {
  registration_number: string;
}
export interface CompanyBusinessStatusObservation {
  status: "VERIFIED";
  evidence: string;
}

export const senderReviewTables = {
  branches: ["PERSONAL", "BUSINESS", "ELECTION"],
  numberTypes: ["MOBILE", "LANDLINE"],
  contractorTypes: [
    "COMPANY",
    "COMPANY_CEO",
    "COMPANY_EMPLOYEE",
    "OTHER_COMPANY",
    "OTHER_COMPANY_CEO",
  ],
  delegationRoles: [
    "AGENT_CEO_CLIENT_CEO",
    "AGENT_CEO_CLIENT_EMPLOYEE",
    "AGENT_EMPLOYEE_CLIENT_CEO",
    "AGENT_EMPLOYEE_CLIENT_EMPLOYEE",
  ],
  registrationStates: ["pending", "approved", "rejected"],
  reviewStates: ["pending", "in_review", "approved", "rejected"],
  companyStates: ["DRAFT", "SUBMITTED", "IN_REVIEW", "APPROVED", "REJECTED"],
  applicantRoles: ["EMPLOYER", "EMPLOYEE"],
  dispositions: ["REUPLOAD", "RESTART"],
  reasonCodes: [
    "identity_unverified",
    "ars_unverified",
    "document_missing",
    "document_stale",
    "document_unreadable",
    "information_mismatch",
    "privacy_redaction_required",
    "ownership_unverified",
    "duplicate_risk",
    "policy_risk",
  ],
  documentKinds: [
    "COMPANY_BUSINESS_LICENSE_DOC",
    "COMPANY_EMPLOYEE_VERIFICATION_DOC",
    "SENDER_TELECOM_VERIFICATION_DOC",
    "SENDER_COMPANY_EMPLOYEE_VERIFICATION_DOC",
    "SENDER_NUMBER_PREREGISTRATION_DOC",
    "SENDER_DELEGATEE_PERSON_IDENTITY_DOC",
    "SENDER_DELEGATEE_EMPLOYEE_VERIFICATION_DOC",
    "SENDER_DELEGATOR_BUSINESS_LICENSE_DOC",
    "SENDER_DELEGATOR_PERSON_IDENTITY_DOC",
    "SENDER_DELEGATOR_EMPLOYEE_VERIFICATION_DOC",
  ],
} as const satisfies Record<string, readonly string[]>;

export const senderOneOf = (value: unknown, allowed: readonly string[]): boolean =>
  typeof value === "string" && allowed.includes(value);
export const boundedText = (value: unknown, max: number): boolean =>
  typeof value === "string" && value.length > 0 && value.length <= max;
export const optionally = (
  value: unknown,
  ok: (candidate: unknown) => boolean,
): boolean => value === undefined || ok(value);

// A caller-supplied document reference: an unexpected key here is the caller's mistake, so
// this reports false and the family raises a validation failure rather than a protocol one.
export function documentList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const entry = item as Record<string, unknown>;
      return (
        Object.keys(entry).length === 2 &&
        senderOneOf(entry.kind, senderReviewTables.documentKinds) &&
        senderEvidenceID(entry.evidence_id)
      );
    })
  );
}
// A member rejection states the disposition, the coded reason and what to replace. The
// reviewer identity, internal notes and the operator comparison fields stay out of it: the
// projection returns the declared members only.
export function senderRejection(value: unknown): Record<string, unknown> {
  const raw = exact(value, [
    "rejection_id",
    "disposition",
    "reason_code",
    "message",
    "required_corrections",
  ]);
  senderProtocolCheck(
    senderEvidenceID(raw.rejection_id) &&
      senderOneOf(raw.disposition, senderReviewTables.dispositions) &&
      senderOneOf(raw.reason_code, senderReviewTables.reasonCodes) &&
      boundedText(raw.message, 2048) &&
      Array.isArray(raw.required_corrections) &&
      raw.required_corrections.every(
        (item) =>
          senderOneOf(item, senderReviewTables.documentKinds) ||
          item === "DUPLICATED_NUMBER_REASON",
      ),
  );
  return raw;
}
export function companyRejection(value: unknown): Record<string, unknown> {
  const raw = exact(value, [
    "rejection_id",
    "disposition",
    "reason_code",
    "message",
    "required_kinds",
  ]);
  senderProtocolCheck(
    senderEvidenceID(raw.rejection_id) &&
      senderOneOf(raw.disposition, senderReviewTables.dispositions) &&
      senderOneOf(raw.reason_code, senderReviewTables.reasonCodes) &&
      boundedText(raw.message, 2048) &&
      Array.isArray(raw.required_kinds) &&
      raw.required_kinds.every((kind) =>
        senderOneOf(kind, senderReviewTables.documentKinds),
      ),
  );
  return raw;
}
