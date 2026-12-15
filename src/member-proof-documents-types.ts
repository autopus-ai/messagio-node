// Closed types for the member half of the proof-document surface (PRD01, PRD02, PRD03, PRD04):
// tax invoices and cash receipts. Members never request issuance; the only member write is
// reissuing a failed cash receipt.
//
// Two rules are carried in the types rather than in prose. The amount is three integer parts
// and the client verifies total = supply + tax instead of recomputing either side, so a server
// that drifts is a protocol failure and never a silently corrected number. The view answer is
// credential material: it is handed to the caller and is never stored, cached or logged here.

// One stored state. ISSUED means the tax-authority transmission succeeded; a document merely
// created at the issuer is still PENDING.
export type ProofDocumentState = "PENDING" | "ISSUED" | "FAILED" | "CANCELED";
export type ProofDocumentKind = "TAX_INVOICE" | "CASH_RECEIPT";
export type ProofDocumentType =
  | "CHARGE"
  | "USAGE"
  | "BILLING"
  | "MINUS"
  | "SAVEPLAN"
  | "REFUND_FEE"
  | "INCOME_DEDUCTION"
  | "EXPENSE_PROOF";
// The rendering the caller asks the issuer for. Nothing is stored, so each one is a fresh fetch.
export type ProofDocumentViewKind = "VIEW" | "PRINT" | "PDF";

// Three integer parts whose sum the client checks. There is no single scaled amount and no
// derived field: a caller that wants the split reads it, and a caller that wants the total
// reads that, without either being computed from the other.
export interface ProofDocumentAmount {
  total: number;
  supply: number;
  tax: number;
}

export interface ProofDocument {
  id: string;
  workspace_id: string;
  kind: ProofDocumentKind;
  type: ProofDocumentType;
  method: ProofDocumentKind;
  state: ProofDocumentState;
  title: string;
  amount: ProofDocumentAmount;
  // Masked. The raw cash identity number is never projected, so there is no unmasked variant
  // of this field anywhere in this client. An absent mask is the empty string.
  identity_mask: string;
  usage_month: string;
  usage: string;
  content: string;
  remarks: string;
  authority_number: string;
  charge_history_id: string;
  corrects_document_id: string;
  origin_document_id: string;
  issued_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProofDocumentPage {
  documents: ProofDocument[];
  next_cursor: string;
}

export interface ProofDocumentQuery {
  kind?: ProofDocumentKind;
  type?: ProofDocumentType;
  state?: ProofDocumentState;
  usage_month?: string;
  cursor?: string;
  limit?: number;
}

// ProofDocumentViewCredential is the answer of a view read. It is deliberately not a plain
// string and deliberately not part of any document projection: the nominal brand makes a
// caller that stores or prints one do so knowingly, and `toJSON` keeps the URL out of any
// structured log or cache that serialises the value it was handed.
declare const credential: unique symbol;
export interface ProofDocumentViewCredential {
  readonly [credential]: "proof-document-view";
  readonly kind: ProofDocumentViewKind;
  // url reveals the material. Named so the read site is visible in review.
  readonly url: string;
  toJSON(): { kind: ProofDocumentViewKind; url: "[redacted]" };
  toString(): string;
}

// The declared page bound of PRD01.
export const PROOF_DOCUMENT_LIMIT_MAXIMUM = 100;
// A member may reissue only a failed cash receipt, and only while the workspace preference
// still selects cash receipts.
export const isProofDocumentReissuable = (document: ProofDocument): boolean =>
  document.kind === "CASH_RECEIPT" && document.state === "FAILED";
