import { MsgmcpError } from "./errors.js";
import { exact, version } from "./member-projections.js";
import { visible } from "./validation.js";
import type { Sender } from "./types.js";

// The declared bounds of the member sender routes (M24-M27, SND03, SND04).
export const senderRequestBytes = 16384;
const nameLength = 128;
export const senderLifecycles = ["active", "retired"] as const;

export type SenderLifecycleState = (typeof senderLifecycles)[number];

// The workspace default instrument summary the preference-bearing reads carry. sender_id is
// null when the workspace has chosen no default; available is the server's own eligibility
// verdict and is never derived from the states here.
export interface MemberSenderDefault {
  sender_id: string | null;
  version: number;
  available: boolean;
}
// A workspace sender. The compliance fields are always present. The preference group
// (display_name, metadata_version, is_default) and the lifecycle group (lifecycle,
// lifecycle_version) are present only where the workspace has those capabilities: an absent
// group means "not enabled here", which is not the same as an empty name or an active sender.
export interface MemberSender extends Sender {
  display_name?: string;
  metadata_version?: number;
  is_default?: boolean;
  lifecycle?: SenderLifecycleState;
  lifecycle_version?: number;
}
export interface MemberSenderDetail extends MemberSender {
  default?: MemberSenderDefault;
}
export interface MemberSenderPage {
  senders: MemberSender[];
  default?: MemberSenderDefault;
  next_cursor?: string;
}
export interface MemberSenderQuery {
  limit?: number;
  cursor?: string;
  // Only the retirement-bearing read accepts a lifecycle narrowing; elsewhere the server
  // refuses the parameter, so it is sent only when the caller states it.
  lifecycle?: SenderLifecycleState;
}
// A retirement or re-registration answer. The lifecycle version is a counter of its own: it is
// not the registration or metadata version and the two are never substituted for each other.
export interface SenderLifecycle {
  sender_id: string;
  lifecycle: SenderLifecycleState;
  lifecycle_version: number;
}
export interface SenderLifecycleInput {
  expected_version: number;
}

export const senderFail = (): never => {
  throw new MsgmcpError("protocol");
};
const compliance = [
  "sender_id",
  "sender_mask",
  "registration_status",
  "registration_version",
  "review_state",
  "policy_version",
  "effective_state",
] as const;
const preference = ["display_name", "metadata_version", "is_default"] as const;
const lifecycleGroup = ["lifecycle", "lifecycle_version"] as const;

export function senderDefault(value: unknown): MemberSenderDefault {
  const row = exact(value, ["sender_id", "version", "available"]);
  if (
    !(row.sender_id === null || visible(row.sender_id, 128)) ||
    !version(row.version) ||
    typeof row.available !== "boolean"
  )
    return senderFail();
  return {
    sender_id: row.sender_id as string | null,
    version: row.version,
    available: row.available,
  };
}
// memberSenderFields reads the optional capability groups off an already-projected row. A
// half-present group is refused: the server emits each group whole or not at all, so a partial
// one would leave the caller guessing which half to trust.
export function memberSenderFields(
  row: Record<string, unknown>,
): Partial<MemberSender> {
  const hasPreference = preference.some((key) => Object.hasOwn(row, key));
  const hasLifecycle = lifecycleGroup.some((key) => Object.hasOwn(row, key));
  if (
    (hasPreference && !preference.every((key) => Object.hasOwn(row, key))) ||
    (hasLifecycle && !lifecycleGroup.every((key) => Object.hasOwn(row, key))) ||
    // The lifecycle projection extends the preference projection, never replaces it.
    (hasLifecycle && !hasPreference)
  )
    return senderFail();
  const out: Partial<MemberSender> = {};
  if (hasPreference) {
    if (
      typeof row.display_name !== "string" ||
      [...(row.display_name as string)].length > nameLength ||
      !version(row.metadata_version) ||
      typeof row.is_default !== "boolean"
    )
      return senderFail();
    out.display_name = row.display_name;
    out.metadata_version = row.metadata_version;
    out.is_default = row.is_default;
  }
  if (hasLifecycle) {
    if (
      !(senderLifecycles as readonly string[]).includes(
        row.lifecycle as string,
      ) ||
      !version(row.lifecycle_version)
    )
      return senderFail();
    out.lifecycle = row.lifecycle as SenderLifecycleState;
    out.lifecycle_version = row.lifecycle_version;
    // A retired sender is never the workspace default.
    if (row.lifecycle === "retired" && row.is_default === true)
      return senderFail();
  }
  return out;
}
export const senderComplianceFields = compliance;
export const senderOptionalFields = [...preference, ...lifecycleGroup];
