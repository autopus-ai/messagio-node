import { pricingResult } from "./finance.js";
import { MemberTransport } from "./member-transport.js";
import { arrayOf, fail, num, project, str } from "./member-message-groups-types.js";
import type { Field } from "./member-message-groups-types.js";
import type { CurrentPricing, RequestOptions } from "./types.js";
import { segment } from "./validation.js";

// Closed models of the two outcome reads of the immediate message-group family (MGR08, MGR09).
export interface MessageGroupFailureReason {
  failure_code: string;
  count: number;
}
export interface MessageGroupFailureSummary {
  reservation_id: string;
  failed_count: number;
  suppressed_count: number;
  reasons: MessageGroupFailureReason[];
}

const count = num(0, 1000);
const reason: Field = (value) =>
  project(value, { failure_code: str(64), count: num(1, 1000) });

// MemberMessageGroupOutcomes reads what a member needs around an immediate group: the current
// rates an estimate is confirmed from before acceptance, and the failure summary afterwards,
// which counts the recipients the suppression policy excluded. Neither read spends anything.
export class MemberMessageGroupOutcomes {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // rates answers the workspace's current SMS/LMS(/MMS) unit rates in the same closed shape the
  // customer rates read uses, so one projection refuses the same malformed catalogue.
  async rates(options: RequestOptions = {}): Promise<CurrentPricing> {
    return pricingResult(
      await this.#transport.request(this.#base() + "/rates", "GET", 200, options),
    );
  }
  // failureSummary refuses an answer whose reasons are unordered or do not add up to the
  // failed count, so a summary never disagrees with the group it describes.
  async failureSummary(
    reservationID: string,
    options: RequestOptions = {},
  ): Promise<MessageGroupFailureSummary> {
    const id = segment(reservationID);
    const value = project<MessageGroupFailureSummary>(
      await this.#transport.request(
        this.#base() + "/" + id + "/failure-summary",
        "GET",
        200,
        options,
      ),
      {
        reservation_id: str(128),
        failed_count: count,
        suppressed_count: count,
        reasons: arrayOf(64, reason),
      },
    );
    let total = 0;
    let suppressed = 0;
    let previous = "";
    for (const row of value.reasons) {
      if (row.failure_code <= previous) fail();
      previous = row.failure_code;
      total += row.count;
      if (row.failure_code === "recipient_suppressed") suppressed = row.count;
    }
    if (total !== value.failed_count || suppressed !== value.suppressed_count) fail();
    return value;
  }
  #base(): string {
    return this.#transport.v1("/message-groups");
  }
}
