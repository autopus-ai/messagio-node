import { MemberTransport } from "./member-transport.js";
import {
  purchasedExpirySchedule,
  settlementPeriods,
} from "./member-settlement-types.js";
import type {
  PurchasedExpirySchedule,
  SettlementPeriod,
} from "./member-settlement-types.js";
import type { RequestOptions } from "./types.js";

/**
 * MemberSettlement reads the caller's own workspace statements and its purchased-balance
 * expiry schedule. Both are bodyless GETs with nothing to narrow: a member may only ask about
 * the workspace its session is scoped to, and the path states which one that is.
 *
 * Neither read moves money, and neither retires an expired lot: the sweep does that. The
 * per-period reopening records, the close and the reopen are operator routes and are absent
 * from this client; a member sees an unlock as the REOPENED state and the reopen count on its
 * own statement.
 */
export class MemberSettlement {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // Newest statement first is the server's order; it is neither re-sorted nor paginated here,
  // because the route answers the whole bounded history in one body.
  async periods(options: RequestOptions = {}): Promise<SettlementPeriod[]> {
    return settlementPeriods(
      await this.#transport.request(
        this.#transport.v1("/settlement-periods"),
        "GET",
        200,
        options,
      ),
    );
  }
  async purchasedBalanceExpiry(
    options: RequestOptions = {},
  ): Promise<PurchasedExpirySchedule> {
    return purchasedExpirySchedule(
      await this.#transport.request(
        this.#transport.v1("/purchased-balance-expiry"),
        "GET",
        200,
        options,
      ),
    );
  }
}
