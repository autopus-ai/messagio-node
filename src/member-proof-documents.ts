import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact, identifier, instant } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check } from "./validation.js";
import { PROOF_DOCUMENT_LIMIT_MAXIMUM } from "./member-proof-documents-types.js";
import type {
  ProofDocument,
  ProofDocumentAmount,
  ProofDocumentKind,
  ProofDocumentPage,
  ProofDocumentQuery,
  ProofDocumentState,
  ProofDocumentType,
  ProofDocumentViewCredential,
  ProofDocumentViewKind,
} from "./member-proof-documents-types.js";
import type { RequestOptions } from "./types.js";

// Projections and the member client for the proof-document surface. Every enum is closed and
// every optional field collapses to the empty string, so a caller never distinguishes an
// absent key from an empty value and an unknown key is a protocol failure.
const kinds: Record<string, true> = { TAX_INVOICE: true, CASH_RECEIPT: true };
const states: Record<string, true> = {
  PENDING: true,
  ISSUED: true,
  FAILED: true,
  CANCELED: true,
};
const types: Record<string, true> = {
  CHARGE: true,
  USAGE: true,
  BILLING: true,
  MINUS: true,
  SAVEPLAN: true,
  REFUND_FEE: true,
  INCOME_DEDUCTION: true,
  EXPENSE_PROOF: true,
};
const views: Record<string, true> = { VIEW: true, PRINT: true, PDF: true };
const drift = (): never => {
  throw new MsgmcpError("protocol");
};
// The stored amount ceiling, matching the declared bigint bound on each part.
const ceiling = 999999999999;
const documentID = (value: unknown): value is string =>
  typeof value === "string" && /^pdc_[A-Za-z0-9_-]{43}$/.test(value);
const usageMonth = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const part = (value: unknown): value is number =>
  Number.isSafeInteger(value) &&
  Number(value) >= -ceiling &&
  Number(value) <= ceiling;
const text = (value: unknown, max: number): value is string =>
  value === undefined || (typeof value === "string" && value.length <= max);
const optional = (value: unknown): string =>
  value === undefined ? "" : (value as string);

// amount checks the sum the server states rather than deriving either side of it. A triple
// that does not add up is drift: it is never repaired here, because the supply/tax split is
// the issuer's and a client that recomputed it would invent a tax figure.
function amount(value: unknown): ProofDocumentAmount {
  const row = exact(value, ["total", "supply", "tax"]);
  if (!part(row.total) || !part(row.supply) || !part(row.tax)) return drift();
  if (row.supply + row.tax !== row.total) return drift();
  return { total: row.total, supply: row.supply, tax: row.tax };
}

const required = [
  "id",
  "workspace_id",
  "kind",
  "type",
  "method",
  "state",
  "title",
  "amount",
  "usage_month",
  "created_at",
  "updated_at",
] as const;
const optionalFields = [
  "identity_mask",
  "usage",
  "content",
  "remarks",
  "authority_number",
  "charge_history_id",
  "corrects_document_id",
  "origin_document_id",
  "issued_at",
] as const;

export function proofDocument(value: unknown): ProofDocument {
  const row = exact(value, required, optionalFields);
  if (
    !documentID(row.id) ||
    !identifier(row.workspace_id) ||
    kinds[row.kind as string] !== true ||
    types[row.type as string] !== true ||
    kinds[row.method as string] !== true ||
    states[row.state as string] !== true ||
    typeof row.title !== "string" ||
    row.title.length < 1 ||
    row.title.length > 256 ||
    !usageMonth(row.usage_month) ||
    !instant(row.created_at) ||
    !instant(row.updated_at) ||
    !text(row.identity_mask, 64) ||
    !text(row.usage, 128) ||
    !text(row.content, 256) ||
    !text(row.remarks, 512) ||
    !text(row.authority_number, 64) ||
    !text(row.charge_history_id, 128)
  )
    return drift();
  if (
    (row.corrects_document_id !== undefined &&
      !documentID(row.corrects_document_id)) ||
    (row.origin_document_id !== undefined &&
      !documentID(row.origin_document_id)) ||
    (row.issued_at !== undefined && !instant(row.issued_at))
  )
    return drift();
  // An issue instant exists exactly for the states that reached the issuer, and a PENDING or
  // CANCELED row that carries one is drift rather than a value a caller has to second-guess.
  const issued = row.issued_at === undefined ? null : (row.issued_at as string);
  if ((issued !== null) !== (row.state === "ISSUED" || row.state === "FAILED"))
    return drift();
  return {
    id: row.id,
    workspace_id: row.workspace_id,
    kind: row.kind as ProofDocumentKind,
    type: row.type as ProofDocumentType,
    method: row.method as ProofDocumentKind,
    state: row.state as ProofDocumentState,
    title: row.title,
    amount: amount(row.amount),
    identity_mask: optional(row.identity_mask),
    usage_month: row.usage_month,
    usage: optional(row.usage),
    content: optional(row.content),
    remarks: optional(row.remarks),
    authority_number: optional(row.authority_number),
    charge_history_id: optional(row.charge_history_id),
    corrects_document_id: optional(row.corrects_document_id),
    origin_document_id: optional(row.origin_document_id),
    issued_at: issued,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function page(value: unknown): ProofDocumentPage {
  const row = exact(value, ["documents"], ["next_cursor"]);
  if (!Array.isArray(row.documents) || row.documents.length > 100)
    return drift();
  if (row.next_cursor !== undefined && !documentID(row.next_cursor))
    return drift();
  const documents = row.documents.map(proofDocument);
  if (new Set(documents.map((entry) => entry.id)).size !== documents.length)
    return drift();
  return { documents, next_cursor: optional(row.next_cursor) };
}

// credentialOf wraps the minted URL. The object never keeps it anywhere else, and both the
// JSON and the string projection redact it, so a caller has to reach for `.url` to use it and
// a logger or cache that serialises the value gets nothing.
function credentialOf(
  value: unknown,
  kind: ProofDocumentViewKind,
): ProofDocumentViewCredential {
  const row = exact(value, ["url"]);
  if (
    typeof row.url !== "string" ||
    row.url.length < 1 ||
    row.url.length > 2048 ||
    !row.url.startsWith("https://")
  )
    return drift();
  const url = row.url;
  return Object.freeze({
    kind,
    url,
    toJSON: () => ({ kind, url: "[redacted]" as const }),
    toString: () => "[proof document view credential]",
  }) as ProofDocumentViewCredential;
}

// MemberProofDocuments owns the member half of the proof-document surface. It can read and it
// can reissue a failed cash receipt; it cannot issue, cancel, correct or transmit anything,
// because those are operator routes and none is reachable from here.
export class MemberProofDocuments {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // PRD01. Every declared filter is optional and no default is restated here.
  async list(
    query: ProofDocumentQuery = {},
    options: RequestOptions = {},
  ): Promise<ProofDocumentPage> {
    check(query && typeof query === "object" && !Array.isArray(query));
    check(
      Object.keys(query).every((key) =>
        ["kind", "type", "state", "usage_month", "cursor", "limit"].includes(
          key,
        ),
      ),
    );
    if (query.kind !== undefined) check(kinds[query.kind] === true);
    if (query.type !== undefined) check(types[query.type] === true);
    if (query.state !== undefined) check(states[query.state] === true);
    if (query.usage_month !== undefined) check(usageMonth(query.usage_month));
    if (query.cursor !== undefined) check(documentID(query.cursor));
    return page(
      await this.#transport.request(
        this.#documents() +
          queryString({
            kind: query.kind,
            type: query.type,
            state: query.state,
            usage_month: query.usage_month,
            cursor: query.cursor,
            limit: limitOf(query.limit, PROOF_DOCUMENT_LIMIT_MAXIMUM),
          }),
        "GET",
        200,
        options,
      ),
    );
  }
  // PRD02.
  async get(
    documentId: string,
    options: RequestOptions = {},
  ): Promise<ProofDocument> {
    return proofDocument(
      await this.#transport.request(this.#item(documentId), "GET", 200, options),
    );
  }
  // PRD03. Nothing is stored server-side, so this mints a fresh issuer URL on every call. The
  // answer is credential material and is returned to the caller without being kept here.
  async view(
    documentId: string,
    kind: ProofDocumentViewKind = "VIEW",
    options: RequestOptions = {},
  ): Promise<ProofDocumentViewCredential> {
    check(views[kind] === true);
    return credentialOf(
      await this.#transport.request(
        this.#item(documentId) + "/view" + queryString({ type: kind }),
        "GET",
        200,
        options,
      ),
      kind,
    );
  }
  // PRD04: reissue a failed cash receipt. The route declares no request body and no
  // Idempotency-Key header, so none is sent and none is minted; the document key itself is the
  // subject, and the server refuses anything but a FAILED cash receipt.
  //
  // The server re-reads the workspace's current proof preference and refuses when it no longer
  // selects cash receipts. The caller states the preference it is acting on, so that refusal is
  // raised here under its own code instead of arriving as an undifferentiated conflict. The
  // outcome is never repeated from this client: an uncertain answer is raised and the caller
  // reads the document back.
  async reissue(
    documentId: string,
    currentMethod: "NONE" | "TAX_INVOICE" | "CASH_RECEIPT",
    options: RequestOptions = {},
  ): Promise<ProofDocument> {
    const path = this.#item(documentId) + "/reissue";
    if (currentMethod !== "CASH_RECEIPT")
      throw new MsgmcpError(
        "validation",
        undefined,
        "proof_preference_not_cash_receipt",
      );
    return proofDocument(
      await this.#transport.request(path, "POST", 200, options),
    );
  }
  #item(documentId: string): string {
    check(documentID(documentId));
    return this.#documents() + "/" + documentId;
  }
  #documents(): string {
    return this.#transport.v1("/proof-documents");
  }
}
