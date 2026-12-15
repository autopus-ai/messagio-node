import { MemberTransport } from "./member-transport.js";
import { exact } from "./member-projections.js";
import { MsgmcpError } from "./errors.js";
import type { RequestOptions } from "./types.js";

// The head-76 member disclosure of the report restriction ladder (OPM12). It is workspace
// scoped like every other member row: no member principal here carries a workspace, so the
// path states which one is being asked about and the guard proves membership of it. There is
// still nothing to narrow beyond that - a member may only ask about its own workspace.
//
// Every field is always emitted, including on an unrestricted read, so none is optional here.
// An unrestricted member reads restricted=false with empty scope and code; counted_type and
// release_operators come from the configured ladder rather than from the member's state, so
// they are populated either way. What is deliberately absent is the complainant's side of the
// report - the delivering source, the document reference, the reported numbers and times - and
// the operator deliberation behind a release. A client must not reconstruct any of it.

/** What a restriction stops. The empty string is the unrestricted read. */
export type SendRestrictionScope = "" | "ADVERTISING" | "ALL";
/** The refusal code a stopped send carries. The empty string is the unrestricted read. */
export type SendRestrictionCode =
  | ""
  | "report_restricted_advertising"
  | "report_restricted_all_sends";
/** The report type the ladder counts. */
export type SendRestrictionCountedType =
  | "ILLEGAL_SPAM"
  | "NUMBER_FORGERY"
  | "OTHER";

export interface SendRestriction {
  readonly restricted: boolean;
  readonly scope: SendRestrictionScope;
  readonly code: SendRestrictionCode;
  readonly counted_type: SendRestrictionCountedType;
  /** The member's own accumulated count since the last release. */
  readonly report_count: number;
  /** The rung that count crossed; zero while nothing is restricted. */
  readonly threshold_at: number;
  /** How many distinct operators a release takes. Never fewer than two. */
  readonly release_operators: number;
  readonly release_pending: boolean;
}

const scopes: Record<string, true> = { "": true, ADVERTISING: true, ALL: true };
const codes: Record<string, true> = {
  "": true,
  report_restricted_advertising: true,
  report_restricted_all_sends: true,
};
const countedTypes: Record<string, true> = {
  ILLEGAL_SPAM: true,
  NUMBER_FORGERY: true,
  OTHER: true,
};
const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const bounded = (value: unknown, minimum: number): number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= minimum
    ? value
    : fail();

export function sendRestriction(value: unknown): SendRestriction {
  const row = exact(value, [
    "restricted",
    "scope",
    "code",
    "counted_type",
    "report_count",
    "threshold_at",
    "release_operators",
    "release_pending",
  ]);
  if (
    typeof row.restricted !== "boolean" ||
    typeof row.release_pending !== "boolean" ||
    typeof row.scope !== "string" ||
    !scopes[row.scope] ||
    typeof row.code !== "string" ||
    !codes[row.code] ||
    typeof row.counted_type !== "string" ||
    !countedTypes[row.counted_type]
  )
    return fail();
  // Restricted is the scope and the code spelled out; three answers that disagreed would
  // leave the caller choosing which one describes the send it is about to make.
  const stopped = row.scope !== "";
  if (row.restricted !== stopped || row.code === "" !== !stopped) return fail();
  if (
    (row.scope === "ADVERTISING") !==
    (row.code === "report_restricted_advertising")
  )
    return fail();
  const count = bounded(row.report_count, 0);
  const threshold = bounded(row.threshold_at, 0);
  // A restriction is a crossed rung: it names the rung, and the count reached it.
  if (stopped ? threshold < 1 || count < threshold : threshold !== 0)
    return fail();
  return {
    restricted: row.restricted,
    scope: row.scope as SendRestrictionScope,
    code: row.code as SendRestrictionCode,
    counted_type: row.counted_type as SendRestrictionCountedType,
    report_count: count,
    threshold_at: threshold,
    // A release always takes at least two distinct operators; one would not be a second pair
    // of eyes at all.
    release_operators: bounded(row.release_operators, 2),
    release_pending: row.release_pending,
  };
}

/**
 * MemberSendRestriction reads the caller's own send restriction. It is a bodyless GET with no
 * parameters: there is nothing to narrow, because a member may only ask about itself.
 */
export class MemberSendRestriction {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async get(options: RequestOptions = {}): Promise<SendRestriction> {
    return sendRestriction(
      await this.#transport.request(
        this.#transport.v1("/send-restriction"),
        "GET",
        200,
        options,
      ),
    );
  }
}
