import { MsgmcpError } from "./errors.js";
import { bodyByteCeilings, channels } from "./message-channels.js";
import type { MessageChannel } from "./message-channels.js";
import type { MessageState } from "./types.js";

// The single-message detail projection of the status route. It is the safe list row plus the
// facts the stored row itself holds: the channel axis, the delivery classification, the send
// group it belongs to when it belongs to one, and the Alimtalk contract version for a Kakao
// Alimtalk row. It carries no content: the body is reported as a byte count, exactly as the
// list does, and no provider identity or reachable recipient appears.
//
// The Kakao and RCS coverage begins at message store migration head 65. A row of those
// channels accepted before that head is answered as not found, so this read is not complete
// history for them.

/** The stored channel axis. It is the lower-case spelling of the resolved type. */
export type MessageDetailChannel =
  | "sms"
  | "lms"
  | "mms"
  | "alimtalk"
  | "friendtalk"
  | "rcs";
/** What the message was sent as. The two values carry different consent rules. */
export type MessageClassification = "transactional" | "advertisement";
/** The one declared Alimtalk contract version. */
export type AlimtalkContractVersion = "alimtalk-v1";

export interface MessageDetail {
  message_id: string;
  state: MessageState;
  resolved_type: MessageChannel;
  mode: "NORMAL" | "TEST";
  recipient_mask: string;
  title_bytes: number;
  body_bytes: number;
  media_count: number;
  created_at: string;
  channel: MessageDetailChannel;
  classification: MessageClassification;
  /** Absent on a row with no group linkage, never reported as an empty string. */
  message_group_id?: string;
  /** Present only on a Kakao Alimtalk row. */
  alimtalk_contract_version?: AlimtalkContractVersion;
}

const states: readonly MessageState[] = [
  "accepted",
  "dispatching",
  "provider_accepted",
  "sent",
  "delivered",
  "failed",
  "delivery_unknown",
];
const classifications = ["transactional", "advertisement"];
const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const count = (value: unknown, maximum: number, minimum = 0): number =>
  Number.isSafeInteger(value) &&
  (value as number) >= minimum &&
  (value as number) <= maximum
    ? (value as number)
    : fail();
const visibleID = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 128 && /^[!-~]+$/.test(value);

// The optional fields are the only shape freedom: everything else is stated by every row, and
// an unknown field is a protocol failure rather than a partly understood answer.
const required = [
  "message_id",
  "state",
  "resolved_type",
  "mode",
  "recipient_mask",
  "title_bytes",
  "body_bytes",
  "media_count",
  "created_at",
  "channel",
  "classification",
];
const optional = ["message_group_id", "alimtalk_contract_version"];

export function messageDetail(value: unknown): MessageDetail {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail();
  const row = value as Record<string, unknown>;
  for (const key of Object.keys(row))
    if (!required.includes(key) && !optional.includes(key)) return fail();
  for (const key of required) if (!Object.hasOwn(row, key)) return fail();
  if (
    !visibleID(row.message_id) ||
    !states.includes(row.state as MessageState) ||
    !channels.includes(row.resolved_type as MessageChannel) ||
    (row.mode !== "NORMAL" && row.mode !== "TEST") ||
    typeof row.recipient_mask !== "string" ||
    !/^\*{8}[0-9]{4}$/.test(row.recipient_mask) ||
    typeof row.created_at !== "string" ||
    !Number.isFinite(Date.parse(row.created_at)) ||
    typeof row.classification !== "string" ||
    !classifications.includes(row.classification)
  )
    return fail();
  const resolved = row.resolved_type as MessageChannel;
  // The channel and the resolved type are the same axis spelled twice; two answers that
  // disagreed would leave the caller choosing which one the row was sent on.
  if (row.channel !== resolved.toLowerCase()) return fail();
  const detail: MessageDetail = {
    message_id: row.message_id,
    state: row.state as MessageState,
    resolved_type: resolved,
    mode: row.mode,
    recipient_mask: row.recipient_mask,
    title_bytes: count(row.title_bytes, 64),
    // The ceiling is the contract's own per-channel bound, read from the generated table
    // rather than restated here, so a row over its channel's limit is refused, not clamped.
    body_bytes: count(row.body_bytes, bodyByteCeilings[resolved], 1),
    media_count: count(row.media_count, 1),
    created_at: row.created_at,
    channel: row.channel as MessageDetailChannel,
    classification: row.classification as MessageClassification,
  };
  if (Object.hasOwn(row, "message_group_id")) {
    if (!visibleID(row.message_group_id)) return fail();
    detail.message_group_id = row.message_group_id;
  }
  // The contract version belongs to the Alimtalk row alone. On any other channel it is a
  // field this client cannot account for.
  if (Object.hasOwn(row, "alimtalk_contract_version")) {
    if (row.alimtalk_contract_version !== "alimtalk-v1" || row.channel !== "alimtalk")
      return fail();
    detail.alimtalk_contract_version = "alimtalk-v1";
  }
  return detail;
}
