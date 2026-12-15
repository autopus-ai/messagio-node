import { exact, identifier, version } from "./member-projections.js";
import { senderProtocolCheck } from "./member-sender-evidence.js";
import { check, segment } from "./validation.js";
import type { MemberTransport } from "./member-transport.js";
import type { RequestOptions } from "./types.js";

// Member sender preferences family (contracts/v1/sender-preferences.schema.json, SND01/SND02).
// Both routes carry the caller's expected version and forbid Idempotency-Key, so neither
// method accepts a key. Sender retirement (SND03/SND04) is out of scope for this family.
export interface SenderDisplayNameInput {
  display_name: string;
  expected_version: number;
}
export interface SenderDisplayNameMetadata {
  sender_id: string;
  display_name: string;
  metadata_version: number;
}
export interface SenderPreferencesDefaultInput {
  sender_id: string;
  expected_version: number;
}
export interface SenderPreferencesDefault {
  sender_id: string;
  version: number;
  available: boolean;
}

// The display name is preserved verbatim: no trim, no normalisation. It is bounded by unicode
// scalar count and encoded byte count, and rejects the control and bidi characters the
// contract excludes, which is also what keeps a name from rewriting a rendered line.
const forbidden =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
export function senderDisplayName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.isWellFormed() &&
    [...value].length <= 128 &&
    new TextEncoder().encode(value).length <= 512 &&
    !forbidden.test(value)
  );
}

export class MemberSenderPreferences {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // SND01: compare-and-set on the sender's metadata version.
  async setDisplayName(
    senderID: string,
    input: SenderDisplayNameInput,
    options: RequestOptions = {},
  ): Promise<SenderDisplayNameMetadata> {
    check(identifier(senderID));
    check(!!input && typeof input === "object");
    check(senderDisplayName(input.display_name) && version(input.expected_version));
    const raw = exact(
      await this.#transport.request(
        this.#transport.v1("/senders/" + segment(senderID) + "/display-name"),
        "POST",
        200,
        options,
        JSON.stringify({
          display_name: input.display_name,
          expected_version: input.expected_version,
        }),
      ),
      ["sender_id", "display_name", "metadata_version"],
    );
    senderProtocolCheck(
      raw.sender_id === senderID &&
        senderDisplayName(raw.display_name) &&
        version(raw.metadata_version),
    );
    return raw as unknown as SenderDisplayNameMetadata;
  }
  // SND02: compare-and-set on the workspace's default sender.
  async setDefault(
    input: SenderPreferencesDefaultInput,
    options: RequestOptions = {},
  ): Promise<SenderPreferencesDefault> {
    check(!!input && typeof input === "object");
    check(identifier(input.sender_id) && version(input.expected_version));
    const raw = exact(
      await this.#transport.request(
        this.#transport.v1("/sender-default"),
        "POST",
        200,
        options,
        JSON.stringify({
          sender_id: input.sender_id,
          expected_version: input.expected_version,
        }),
      ),
      ["sender_id", "version", "available"],
    );
    senderProtocolCheck(
      raw.sender_id === input.sender_id &&
        version(raw.version) &&
        typeof raw.available === "boolean",
    );
    return raw as unknown as SenderPreferencesDefault;
  }
}
