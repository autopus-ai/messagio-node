import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact, instant } from "./member-projections.js";
import type { RequestOptions } from "./types.js";

// The six reservation states the dashboard counts. All six are declared required, so a missing
// state is a protocol failure rather than an assumed zero.
const states = [
  "WAITING",
  "DISPATCHING",
  "COMPLETED",
  "CANCELLED",
  "FAILED",
  "PARTIAL",
] as const;

export type ReservationStateCounts = Record<(typeof states)[number], number>;

export interface ReservationDashboard {
  // The workspace day the aggregate was computed for, as the server reported it.
  day: string;
  state_counts: ReservationStateCounts;
  scheduled_today: number;
  pending_today: number;
  // Present only where the repeat and split families are declared for the workspace.
  waiting_repeat_rounds?: number;
  waiting_split_batches?: number;
}

const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const total = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

function stateCounts(value: unknown): ReservationStateCounts {
  const row = exact(value, states);
  const counts = {} as Record<string, number>;
  for (const state of states) {
    if (!total(row[state])) return fail();
    counts[state] = row[state] as number;
  }
  return counts as ReservationStateCounts;
}

export function reservationDashboard(value: unknown): ReservationDashboard {
  const optional = ["waiting_repeat_rounds", "waiting_split_batches"] as const;
  const row = exact(
    value,
    ["day", "state_counts", "scheduled_today", "pending_today"],
    optional,
  );
  if (
    !instant(row.day) ||
    !total(row.scheduled_today) ||
    !total(row.pending_today) ||
    optional.some((key) => Object.hasOwn(row, key) && !total(row[key]))
  )
    return fail();
  const extra: Record<string, number> = {};
  for (const key of optional)
    if (Object.hasOwn(row, key)) extra[key] = row[key] as number;
  return {
    day: row.day,
    state_counts: stateCounts(row.state_counts),
    scheduled_today: row.scheduled_today,
    pending_today: row.pending_today,
    ...extra,
  };
}

// MemberReservationDashboard speaks DSH01, the workspace reservation aggregate. It is a read
// with no parameters: the window is the server's workspace day, never one this client picks.
export class MemberReservationDashboard {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async get(options: RequestOptions = {}): Promise<ReservationDashboard> {
    return reservationDashboard(
      await this.#transport.request(
        this.#transport.v1("/reservation-dashboard"),
        "GET",
        200,
        options,
      ),
    );
  }
}
