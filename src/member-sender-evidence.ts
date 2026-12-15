import { MsgmcpError } from "./errors.js";
import { exact, instant, version } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import type { MemberTransport } from "./member-transport.js";
import type { RequestOptions } from "./types.js";

// Member sender evidence family (contracts/v1/sender-evidence.schema.json, SE52-M01..M05).
// SE52-M02 (the upload) is deliberately absent: its request body is the declared image or PDF
// bytes with the evidence framing in X-Evidence-* headers, which no closed JSON type can
// describe, and the shared member transport only frames JSON bodies.
// A response field that drifts from the contract - a value outside the declared enum, a bound
// the server may not exceed - is a protocol failure like an unknown field, not a caller
// mistake, so the projections assert through this instead of through check.
export function senderProtocolCheck(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}
export type SenderEvidencePurpose = "COMPANY_REGISTRATION" | "SENDER_REGISTRATION";
export type SenderEvidenceCompanyDocumentKind =
  | "COMPANY_BUSINESS_LICENSE_DOC"
  | "COMPANY_EMPLOYEE_VERIFICATION_DOC";
export type SenderEvidenceSenderDocumentKind =
  | "SENDER_TELECOM_VERIFICATION_DOC"
  | "SENDER_COMPANY_EMPLOYEE_VERIFICATION_DOC"
  | "SENDER_NUMBER_PREREGISTRATION_DOC"
  | "SENDER_DELEGATEE_PERSON_IDENTITY_DOC"
  | "SENDER_DELEGATEE_EMPLOYEE_VERIFICATION_DOC"
  | "SENDER_DELEGATOR_BUSINESS_LICENSE_DOC"
  | "SENDER_DELEGATOR_PERSON_IDENTITY_DOC"
  | "SENDER_DELEGATOR_EMPLOYEE_VERIFICATION_DOC";
export type SenderEvidenceDocumentKind =
  | SenderEvidenceCompanyDocumentKind
  | SenderEvidenceSenderDocumentKind;
export type SenderEvidenceMime = "image/jpeg" | "image/png" | "application/pdf";

export interface SenderEvidenceDocument {
  evidence_id: string;
  purpose: SenderEvidencePurpose;
  kind: SenderEvidenceDocumentKind;
  status: "READY";
  mime: SenderEvidenceMime;
  byte_count: number;
  version: number;
  notice_version: number;
  retention_version: number;
  unbound_expires_at: string;
}
export interface SenderEvidenceFileRules {
  max_bytes: number;
  allowed_mimes: SenderEvidenceMime[];
  no_filename: true;
}
export interface SenderEvidencePolicy {
  notice_id: string;
  notice_version: number;
  locale: string;
  notice_text: string;
  effective_at: string;
  retention_policy_id: string;
  retention_version: number;
  company_document_kinds: SenderEvidenceCompanyDocumentKind[];
  sender_document_kinds: SenderEvidenceSenderDocumentKind[];
  file_rules: SenderEvidenceFileRules;
}
export interface SenderEvidenceDeleteInput {
  expected_version: number;
}

const companyKinds: readonly string[] = [
  "COMPANY_BUSINESS_LICENSE_DOC",
  "COMPANY_EMPLOYEE_VERIFICATION_DOC",
];
const senderKinds: readonly string[] = [
  "SENDER_TELECOM_VERIFICATION_DOC",
  "SENDER_COMPANY_EMPLOYEE_VERIFICATION_DOC",
  "SENDER_NUMBER_PREREGISTRATION_DOC",
  "SENDER_DELEGATEE_PERSON_IDENTITY_DOC",
  "SENDER_DELEGATEE_EMPLOYEE_VERIFICATION_DOC",
  "SENDER_DELEGATOR_BUSINESS_LICENSE_DOC",
  "SENDER_DELEGATOR_PERSON_IDENTITY_DOC",
  "SENDER_DELEGATOR_EMPLOYEE_VERIFICATION_DOC",
];
const mimes: readonly string[] = ["image/jpeg", "image/png", "application/pdf"];
const maximumEvidenceBytes = 10485760;
// The API accepts these identifier shapes, which allow "." and ":" beyond the shared
// identifier alphabet, so the family states its own bound instead of widening the shared one.
export const senderEvidenceID = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const member = <T extends readonly string[]>(
  value: unknown,
  allowed: T,
): value is T[number] => typeof value === "string" && allowed.includes(value);
export function senderEvidenceDocument(value: unknown): SenderEvidenceDocument {
  const raw = exact(value, [
    "evidence_id",
    "purpose",
    "kind",
    "status",
    "mime",
    "byte_count",
    "version",
    "notice_version",
    "retention_version",
    "unbound_expires_at",
  ]);
  const kinds = [...companyKinds, ...senderKinds];
  senderProtocolCheck(
    senderEvidenceID(raw.evidence_id) &&
      member(raw.purpose, ["COMPANY_REGISTRATION", "SENDER_REGISTRATION"]) &&
      member(raw.kind, kinds) &&
      raw.status === "READY" &&
      member(raw.mime, mimes) &&
      version(raw.byte_count) &&
      Number(raw.byte_count) <= maximumEvidenceBytes &&
      version(raw.version) &&
      version(raw.notice_version) &&
      version(raw.retention_version) &&
      instant(raw.unbound_expires_at),
  );
  return raw as unknown as SenderEvidenceDocument;
}

export interface SenderEvidenceListItem {
  evidence_id: string;
  purpose: SenderEvidencePurpose | "KAKAO_AD_CHANNEL";
  kind: SenderEvidenceDocumentKind | "KAKAO_AD_CHANNEL_APPLICATION_DOC";
  status: "STAGED" | "PUBLISHING" | "READY";
  mime: SenderEvidenceMime;
  byte_count: number;
  version: number;
  notice_version: number;
  retention_version: number;
  unbound_expires_at: string;
  created_at: string;
  bound: boolean;
}
export interface SenderEvidenceList {
  documents: SenderEvidenceListItem[];
  next_after?: string;
}
export interface SenderEvidenceListQuery {
  purpose?: SenderEvidencePurpose | "KAKAO_AD_CHANNEL";
  kind?: SenderEvidenceDocumentKind | "KAKAO_AD_CHANNEL_APPLICATION_DOC";
  after?: string;
  limit?: number;
}
// The list route's page bound (senderevidence.MaxListLimit).
const maximumListLimit = 50;
const listPurposes = ["COMPANY_REGISTRATION", "SENDER_REGISTRATION", "KAKAO_AD_CHANNEL"];
const listKinds = [...companyKinds, ...senderKinds, "KAKAO_AD_CHANNEL_APPLICATION_DOC"];

function senderEvidenceListItem(value: unknown): SenderEvidenceListItem {
  const raw = exact(value, [
    "evidence_id",
    "purpose",
    "kind",
    "status",
    "mime",
    "byte_count",
    "version",
    "notice_version",
    "retention_version",
    "unbound_expires_at",
    "created_at",
    "bound",
  ]);
  senderProtocolCheck(
    senderEvidenceID(raw.evidence_id) &&
      member(raw.purpose, listPurposes) &&
      member(raw.kind, listKinds) &&
      member(raw.status, ["STAGED", "PUBLISHING", "READY"]) &&
      member(raw.mime, mimes) &&
      version(raw.byte_count) &&
      Number(raw.byte_count) <= maximumEvidenceBytes &&
      version(raw.version) &&
      version(raw.notice_version) &&
      version(raw.retention_version) &&
      instant(raw.unbound_expires_at) &&
      instant(raw.created_at) &&
      typeof raw.bound === "boolean",
  );
  return raw as unknown as SenderEvidenceListItem;
}

function senderEvidenceList(value: unknown): SenderEvidenceList {
  const raw = exact(value, ["documents"], ["next_after"]);
  senderProtocolCheck(
    Array.isArray(raw.documents) &&
      raw.documents.length <= maximumListLimit &&
      (raw.next_after === undefined || typeof raw.next_after === "string"),
  );
  raw.documents = (raw.documents as unknown[]).map(senderEvidenceListItem);
  return raw as unknown as SenderEvidenceList;
}

function fileRules(value: unknown): SenderEvidenceFileRules {
  const raw = exact(value, ["max_bytes", "allowed_mimes", "no_filename"]);
  senderProtocolCheck(
    raw.max_bytes === maximumEvidenceBytes &&
      raw.no_filename === true &&
      Array.isArray(raw.allowed_mimes) &&
      raw.allowed_mimes.length > 0 &&
      raw.allowed_mimes.every((mime) => member(mime, mimes)),
  );
  return raw as unknown as SenderEvidenceFileRules;
}

function policyResponse(value: unknown): SenderEvidencePolicy {
  const raw = exact(value, [
    "notice_id",
    "notice_version",
    "locale",
    "notice_text",
    "effective_at",
    "retention_policy_id",
    "retention_version",
    "company_document_kinds",
    "sender_document_kinds",
    "file_rules",
  ]);
  senderProtocolCheck(
    senderEvidenceID(raw.notice_id) &&
      version(raw.notice_version) &&
      typeof raw.locale === "string" &&
      raw.locale.length > 0 &&
      raw.locale.length <= 35 &&
      typeof raw.notice_text === "string" &&
      raw.notice_text.length > 0 &&
      raw.notice_text.length <= 16384 &&
      instant(raw.effective_at) &&
      senderEvidenceID(raw.retention_policy_id) &&
      version(raw.retention_version) &&
      Array.isArray(raw.company_document_kinds) &&
      raw.company_document_kinds.every((kind) => member(kind, companyKinds)) &&
      Array.isArray(raw.sender_document_kinds) &&
      raw.sender_document_kinds.every((kind) => member(kind, senderKinds)),
  );
  raw.file_rules = fileRules(raw.file_rules);
  return raw as unknown as SenderEvidencePolicy;
}

export class MemberSenderEvidence {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // SE52-M01: the notice, retention policy, accepted kinds and file rules an upload must cite.
  async policy(options: RequestOptions = {}): Promise<SenderEvidencePolicy> {
    return policyResponse(
      await this.#transport.request(
        this.#transport.v1("/sender-evidence/policy"),
        "GET",
        200,
        options,
      ),
    );
  }
  // SE52-M05: the caller's own uploads, metadata only, one keyset page at a time.
  async list(
    query: SenderEvidenceListQuery = {},
    options: RequestOptions = {},
  ): Promise<SenderEvidenceList> {
    check(!!query && typeof query === "object");
    check(query.purpose === undefined || member(query.purpose, listPurposes));
    check(query.kind === undefined || member(query.kind, listKinds));
    check(query.after === undefined || visible(query.after, 512));
    return senderEvidenceList(
      await this.#transport.request(
        this.#transport.v1(
          "/sender-evidence" +
            queryString({
              purpose: query.purpose,
              kind: query.kind,
              after: query.after,
              limit: limitOf(query.limit, maximumListLimit),
            }),
        ),
        "GET",
        200,
        options,
      ),
    );
  }
  // SE52-M03
  async get(
    evidenceID: string,
    options: RequestOptions = {},
  ): Promise<SenderEvidenceDocument> {
    check(visible(evidenceID, 128));
    return senderEvidenceDocument(
      await this.#transport.request(
        this.#transport.v1("/sender-evidence/" + segment(evidenceID)),
        "GET",
        200,
        options,
      ),
    );
  }
  // SE52-M04: the delete carries the caller's expected version and declares no idempotency
  // key, so none is accepted or sent.
  async remove(
    evidenceID: string,
    input: SenderEvidenceDeleteInput,
    options: RequestOptions = {},
  ): Promise<SenderEvidenceDocument> {
    check(visible(evidenceID, 128));
    check(!!input && typeof input === "object" && version(input.expected_version));
    return senderEvidenceDocument(
      await this.#transport.request(
        this.#transport.v1("/sender-evidence/" + segment(evidenceID)),
        "DELETE",
        200,
        options,
        JSON.stringify({ expected_version: input.expected_version }),
      ),
    );
  }
}
