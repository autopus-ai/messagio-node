import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact, identifier, instant, version } from "./member-projections.js";
import { queryString } from "./member-query.js";
import { check } from "./validation.js";
import type { RequestOptions } from "./types.js";

// The two member rows of the cash-instrument surface (CIN20, CIN21). Both are reads. Neither
// answer is logged, cached or persisted here: the deposit destination and the refund
// certificate are handed straight to the caller and nothing is retained.

// The refund name the certificate is issued to. The route bounds it at sixty bytes of
// printable, trimmed text, restated here so an impossible name is refused before it is sent.
const nameBytes = 60;
const drift = (): never => {
  throw new MsgmcpError("protocol");
};
const won = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
const date = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
// text proves a declared string field against the pattern the contract states for it and
// answers the proved value, so nothing is carried as an unchecked field.
const text = (value: unknown, pattern: RegExp): string => {
  if (typeof value !== "string" || !pattern.test(value)) drift();
  return value as string;
};

// MemberVirtualAccount is deliberately narrower than the pool row an operator reads. A member
// is entitled to the destination it must deposit into - the bank, the number and the holder it
// will see on its own statement - and to the row's identity and version. The pool state and
// the release instant belong to the operator's pool view and are proved rather than carried.
// CIN23: the workspace's CMS withdrawal consent, masked. auto-recharge may debit it when usable.
export type MemberCMSConsentStatus =
  | "PENDING"
  | "IN_PROGRESS"
  | "APPROVED"
  | "REJECTED"
  | "TERMINATED"
  | "TERMINATED_BY_BANK";
export interface MemberCMSConsent {
  status: MemberCMSConsentStatus;
  bank_code: string;
  account_mask: string;
  holder_name?: string;
  withdrawal_restricted: boolean;
  usable: boolean;
  requested_at: string;
  approved_at?: string;
}
const consentStatuses: readonly string[] = [
  "PENDING",
  "IN_PROGRESS",
  "APPROVED",
  "REJECTED",
  "TERMINATED",
  "TERMINATED_BY_BANK",
];
function cmsConsent(value: unknown): MemberCMSConsent {
  const row = exact(
    value,
    ["status", "bank_code", "account_mask", "withdrawal_restricted", "usable", "requested_at"],
    ["holder_name", "approved_at"],
  );
  if (!consentStatuses.includes(row.status as string)) drift();
  const bank = text(row.bank_code, /^[0-9]{3}$/);
  const mask = text(row.account_mask, /^\*{4}[0-9]{4}$/);
  if (typeof row.withdrawal_restricted !== "boolean" || typeof row.usable !== "boolean") drift();
  if (!instant(row.requested_at)) drift();
  if (Object.hasOwn(row, "approved_at") && !instant(row.approved_at)) drift();
  return {
    status: row.status as MemberCMSConsentStatus,
    bank_code: bank,
    account_mask: mask,
    ...(Object.hasOwn(row, "holder_name")
      ? { holder_name: text(row.holder_name, /^.{1,80}$/su) }
      : {}),
    withdrawal_restricted: row.withdrawal_restricted as boolean,
    usable: row.usable as boolean,
    requested_at: row.requested_at as string,
    ...(Object.hasOwn(row, "approved_at") ? { approved_at: row.approved_at as string } : {}),
  };
}
export interface MemberVirtualAccount {
  id: string;
  bank_code: string;
  account_number: string;
  holder_name: string;
  assigned_at: string;
  version: number;
}

// The window is the caller's own: from is inclusive, to is exclusive, and neither bound is
// defaulted, rounded or widened here. The name is the one the certificate is issued to.
export interface RefundConfirmationQuery {
  refund_name: string;
  from: string;
  to: string;
}

// One refunded line. Every amount is a whole number of won; KRW has no subunit, so each
// integer crosses this boundary verbatim and nothing is rescaled.
export interface RefundConfirmationLine {
  refund_id: string;
  supply_krw: number;
  tax_krw: number;
  fee_krw: number;
  total_krw: number;
}

// The certificate. issued_at is the Korean calendar date the server rendered it on, not an
// instant. The fee is stated beside the total, never inside it.
export interface RefundConfirmation {
  refund_name: string;
  issued_at: string;
  lines: RefundConfirmationLine[];
  supply_krw: number;
  tax_krw: number;
  fee_krw: number;
  total_krw: number;
}

// The split is the server's: supply is the VAT-exclusive amount and tax is its remainder, so
// supply plus tax is exactly the total. This client verifies that identity and derives
// neither side: recomputing supply from the total would be a second, disagreeing formula.
function money(value: Record<string, unknown>): void {
  if (
    !won(value.supply_krw) ||
    !won(value.tax_krw) ||
    !won(value.fee_krw) ||
    !won(value.total_krw)
  )
    drift();
  if (Number(value.supply_krw) + Number(value.tax_krw) !== Number(value.total_krw))
    drift();
}

function line(value: unknown): RefundConfirmationLine {
  const row = exact(value, [
    "refund_id",
    "supply_krw",
    "tax_krw",
    "fee_krw",
    "total_krw",
  ]);
  if (!identifier(row.refund_id)) drift();
  money(row);
  return {
    refund_id: row.refund_id as string,
    supply_krw: row.supply_krw as number,
    tax_krw: row.tax_krw as number,
    fee_krw: row.fee_krw as number,
    total_krw: row.total_krw as number,
  };
}

function confirmation(value: unknown, name: string): RefundConfirmation {
  const root = exact(value, [
    "refund_name",
    "issued_at",
    "lines",
    "supply_krw",
    "tax_krw",
    "fee_krw",
    "total_krw",
  ]);
  // A certificate issued to a different name is not this caller's certificate.
  if (root.refund_name !== name || !date(root.issued_at)) drift();
  if (!Array.isArray(root.lines)) drift();
  money(root);
  return {
    refund_name: name,
    issued_at: root.issued_at as string,
    lines: (root.lines as unknown[]).map(line),
    supply_krw: root.supply_krw as number,
    tax_krw: root.tax_krw as number,
    fee_krw: root.fee_krw as number,
    total_krw: root.total_krw as number,
  };
}

function virtualAccount(value: unknown, workspace: string): MemberVirtualAccount {
  const row = exact(
    value,
    ["id", "bank_code", "account_number", "holder_name", "state", "version"],
    ["workspace_id", "assigned_at", "released_at"],
  );
  // This route answers the row assigned to the reading workspace. An available or released
  // row, a row assigned elsewhere, or a release instant on an assigned row all describe
  // something this read cannot be answering.
  if (row.state !== "ASSIGNED" || row.workspace_id !== workspace) drift();
  if (Object.hasOwn(row, "released_at")) drift();
  if (!identifier(row.id) || !version(row.version)) drift();
  const bank = text(row.bank_code, /^[0-9]{3}$/);
  const number = text(row.account_number, /^[0-9]{10,20}$/);
  const holder = text(row.holder_name, /^.{1,80}$/su);
  if (!instant(row.assigned_at)) drift();
  return {
    id: row.id as string,
    bank_code: bank,
    account_number: number,
    holder_name: holder,
    assigned_at: row.assigned_at as string,
    version: row.version as number,
  };
}

// MemberCashInstruments owns the member half of the cash-instrument surface: the virtual
// account this workspace was assigned, and the confirmation certificate of its own completed
// refunds. It provisions nothing, matches no deposit, registers no withdrawal consent and
// cancels no charge; every one of those is an operator route and none is expressed here.
export class MemberCashInstruments {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // CIN20. The route refuses any query string at all, so none is sent. The answer is the
  // deposit destination; it is returned and never written anywhere.
  async virtualAccount(
    options: RequestOptions = {},
  ): Promise<MemberVirtualAccount> {
    return virtualAccount(
      await this.#transport.request(
        this.#transport.v1("/virtual-account"),
        "GET",
        200,
        options,
      ),
      this.#transport.workspace,
    );
  }
  // CIN22. Draws the workspace's one virtual account from the operator pool, or answers the one
  // it already holds: the route is idempotent, so a retry never assigns a second account. It
  // takes no body and no query, and needs an OWNER or ADMIN session.
  async issueVirtualAccount(
    options: RequestOptions = {},
  ): Promise<MemberVirtualAccount> {
    return virtualAccount(
      await this.#transport.request(
        this.#transport.v1("/virtual-account"),
        "POST",
        200,
        options,
      ),
      this.#transport.workspace,
    );
  }
  // CIN23. The workspace's withdrawal consent (session only on the server), masked to its last
  // four digits; no review material is ever part of it.
  async cmsConsent(options: RequestOptions = {}): Promise<MemberCMSConsent> {
    return cmsConsent(
      await this.#transport.request(
        this.#transport.v1("/cms-consent"),
        "GET",
        200,
        options,
      ),
    );
  }
  // CIN21. All three parameters are required by the route: a certificate is always issued to
  // a stated name over a stated window, so no bound and no name is invented here.
  async refundConfirmations(
    query: RefundConfirmationQuery,
    options: RequestOptions = {},
  ): Promise<RefundConfirmation> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(
      Object.keys(query).every((key) =>
        ["refund_name", "from", "to"].includes(key),
      ),
    );
    const name = query.refund_name;
    check(
      typeof name === "string" &&
        name.isWellFormed() &&
        name.trim() === name &&
        new TextEncoder().encode(name).length >= 1 &&
        new TextEncoder().encode(name).length <= nameBytes &&
        !/[\u0000-\u001f\u007f]/.test(name),
    );
    check(instant(query.from) && instant(query.to));
    check(Date.parse(query.to) > Date.parse(query.from));
    const suffix = queryString({
      refund_name: name,
      from: query.from,
      to: query.to,
    });
    return confirmation(
      await this.#transport.request(
        this.#transport.v1("/refund-confirmations") + suffix,
        "GET",
        200,
        options,
      ),
      name,
    );
  }
}
