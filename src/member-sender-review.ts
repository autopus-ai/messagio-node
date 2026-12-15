import { exact, version } from "./member-projections.js";
import { senderEvidenceID, senderProtocolCheck } from "./member-sender-evidence.js";
import {
  boundedText,
  companyRejection,
  documentList,
  senderOneOf,
  optionally,
  senderRejection,
  senderReviewTables as table,
} from "./member-sender-review-types.js";
import { check, segment, visible } from "./validation.js";
import type { MemberTransport } from "./member-transport.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  CompanyBusinessStatusInput,
  CompanyBusinessStatusObservation,
  CompanyRegistrationAppealInput,
  CompanyRegistrationCreateInput,
  CompanyRegistrationDetail,
  CompanyRegistrationSnapshot,
  SenderRegistrationAppealInput,
  SenderRegistrationDetail,
  SenderRegistrationSnapshot,
} from "./member-sender-review-types.js";

export * from "./member-sender-review-types.js";

const senderOptional = [
  "contractor_type",
  "delegation_role",
  "company_registration_id",
  "company_authority_fence",
];
// Ten digits with no separators: the declared business registration number shape.
const registrationNumber = /^[0-9]{10}$/;
const opaqueEvidence = (value: unknown): boolean => visible(value, 4096);

function senderProjection(value: unknown, detail: boolean): unknown {
  const raw = exact(
    value,
    [
      "workspace_id",
      "sender_id",
      "branch",
      "number_type",
      "duplicate",
      "canonical_sender_mask",
      "registration_status",
      "registration_version",
      "review_state",
      "policy_version",
      "notice_version",
      "retention_version",
    ],
    detail ? [...senderOptional, "rejection"] : senderOptional,
  );
  senderProtocolCheck(
    senderEvidenceID(raw.workspace_id) &&
      senderEvidenceID(raw.sender_id) &&
      senderOneOf(raw.branch, table.branches) &&
      senderOneOf(raw.number_type, table.numberTypes) &&
      typeof raw.duplicate === "boolean" &&
      typeof raw.canonical_sender_mask === "string" &&
      /^\*{8}[0-9]{4}$/.test(raw.canonical_sender_mask) &&
      senderOneOf(raw.registration_status, table.registrationStates) &&
      version(raw.registration_version) &&
      senderOneOf(raw.review_state, table.reviewStates) &&
      version(raw.policy_version) &&
      version(raw.notice_version) &&
      version(raw.retention_version) &&
      optionally(raw.contractor_type, (v) => senderOneOf(v, table.contractorTypes)) &&
      optionally(raw.delegation_role, (v) => senderOneOf(v, table.delegationRoles)) &&
      optionally(raw.company_registration_id, senderEvidenceID) &&
      optionally(raw.company_authority_fence, version),
  );
  if (raw.rejection !== undefined) raw.rejection = senderRejection(raw.rejection);
  return raw;
}
function companyProjection(value: unknown, detail: boolean): unknown {
  const raw = exact(
    value,
    [
      "workspace_id",
      "company_registration_id",
      "applicant_role",
      "status",
      "version",
      "authority_fence",
      "registration_number_mask",
      "notice_version",
      "retention_version",
    ],
    detail ? ["rejection"] : [],
  );
  senderProtocolCheck(
    senderEvidenceID(raw.workspace_id) &&
      senderEvidenceID(raw.company_registration_id) &&
      senderOneOf(raw.applicant_role, table.applicantRoles) &&
      senderOneOf(raw.status, table.companyStates) &&
      version(raw.version) &&
      version(raw.authority_fence) &&
      typeof raw.registration_number_mask === "string" &&
      /^\*{6}[0-9]{4}$/.test(raw.registration_number_mask) &&
      version(raw.notice_version) &&
      version(raw.retention_version),
  );
  if (raw.rejection !== undefined) raw.rejection = companyRejection(raw.rejection);
  return raw;
}

export class MemberSenderReview {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // SR54-M01
  async getRegistration(
    senderID: string,
    options: RequestOptions = {},
  ): Promise<SenderRegistrationDetail> {
    check(visible(senderID, 128));
    const answer = await this.#transport.request(
      this.#transport.v1("/senders/" + segment(senderID) + "/registration"),
      "GET",
      200,
      options,
    );
    return senderProjection(answer, true) as SenderRegistrationDetail;
  }
  // SR54-M02: the appeal pins both the registration and the policy version the caller read.
  async appeal(
    senderID: string,
    input: SenderRegistrationAppealInput,
    options: SendOptions,
  ): Promise<SenderRegistrationSnapshot> {
    check(visible(senderID, 128));
    check(visible(options?.idempotencyKey, 128));
    check(!!input && typeof input === "object");
    check(
      version(input.expected_registration_version) &&
        version(input.expected_policy_version) &&
        senderEvidenceID(input.rejection_id) &&
        version(input.notice_version) &&
        version(input.retention_version) &&
        documentList(input.replacements) &&
        optionally(input.duplicated_number_reason, (value) =>
          boundedText(value, 200),
        ),
    );
    const body: Record<string, unknown> = {
      expected_registration_version: input.expected_registration_version,
      expected_policy_version: input.expected_policy_version,
      rejection_id: input.rejection_id,
      notice_version: input.notice_version,
      retention_version: input.retention_version,
      replacements: input.replacements.map((document) => ({
        kind: document.kind,
        evidence_id: document.evidence_id,
      })),
    };
    if (input.duplicated_number_reason !== undefined)
      body.duplicated_number_reason = input.duplicated_number_reason;
    const answer = await this.#transport.request(
      this.#transport.v1("/senders/" + segment(senderID) + "/appeal"),
      "POST",
      200,
      options,
      JSON.stringify(body),
      options.idempotencyKey,
    );
    return senderProjection(answer, false) as SenderRegistrationSnapshot;
  }
  // SR54-M03
  async createCompanyRegistration(
    input: CompanyRegistrationCreateInput,
    options: SendOptions,
  ): Promise<CompanyRegistrationSnapshot> {
    check(visible(options?.idempotencyKey, 128));
    check(!!input && typeof input === "object");
    check(
      senderOneOf(input.applicant_role, table.applicantRoles) &&
        registrationNumber.test(String(input.registration_number)) &&
        visible(input.invoice_email, 254) &&
        input.invoice_email.includes("@") &&
        opaqueEvidence(input.identity_evidence) &&
        opaqueEvidence(input.business_status_evidence) &&
        documentList(input.documents) &&
        version(input.notice_version) &&
        version(input.retention_version),
    );
    const answer = await this.#transport.request(
      this.#transport.v1("/company-registrations"),
      "POST",
      201,
      options,
      JSON.stringify({
        applicant_role: input.applicant_role,
        registration_number: input.registration_number,
        invoice_email: input.invoice_email,
        identity_evidence: input.identity_evidence,
        business_status_evidence: input.business_status_evidence,
        documents: input.documents.map((document) => ({
          kind: document.kind,
          evidence_id: document.evidence_id,
        })),
        notice_version: input.notice_version,
        retention_version: input.retention_version,
      }),
      options.idempotencyKey,
    );
    return companyProjection(answer, false) as CompanyRegistrationSnapshot;
  }
  // SR54-M04
  async getCompanyRegistration(
    companyID: string,
    options: RequestOptions = {},
  ): Promise<CompanyRegistrationDetail> {
    check(visible(companyID, 128));
    const answer = await this.#transport.request(
      this.#transport.v1("/company-registrations/" + segment(companyID)),
      "GET",
      200,
      options,
    );
    return companyProjection(answer, true) as CompanyRegistrationDetail;
  }
  // SR54-M05
  async appealCompanyRegistration(
    companyID: string,
    input: CompanyRegistrationAppealInput,
    options: SendOptions,
  ): Promise<CompanyRegistrationSnapshot> {
    check(visible(companyID, 128));
    check(visible(options?.idempotencyKey, 128));
    check(!!input && typeof input === "object");
    check(
      version(input.expected_version) &&
        senderEvidenceID(input.rejection_id) &&
        version(input.notice_version) &&
        version(input.retention_version) &&
        documentList(input.replacements),
    );
    const answer = await this.#transport.request(
      this.#transport.v1(
        "/company-registrations/" + segment(companyID) + "/appeal",
      ),
      "POST",
      200,
      options,
      JSON.stringify({
        expected_version: input.expected_version,
        rejection_id: input.rejection_id,
        notice_version: input.notice_version,
        retention_version: input.retention_version,
        replacements: input.replacements.map((document) => ({
          kind: document.kind,
          evidence_id: document.evidence_id,
        })),
      }),
      options.idempotencyKey,
    );
    return companyProjection(answer, false) as CompanyRegistrationSnapshot;
  }
  // SR54-M06: declares no idempotency key, so none is accepted or sent.
  async observeCompanyBusinessStatus(
    input: CompanyBusinessStatusInput,
    options: RequestOptions = {},
  ): Promise<CompanyBusinessStatusObservation> {
    check(!!input && typeof input === "object");
    check(registrationNumber.test(String(input.registration_number)));
    const raw = exact(
      await this.#transport.request(
        this.#transport.v1("/company-business-status-observations"),
        "POST",
        201,
        options,
        JSON.stringify({ registration_number: input.registration_number }),
      ),
      ["status", "evidence"],
    );
    senderProtocolCheck(raw.status === "VERIFIED" && opaqueEvidence(raw.evidence));
    return raw as unknown as CompanyBusinessStatusObservation;
  }
}
