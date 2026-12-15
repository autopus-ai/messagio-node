import { MemberTransport } from "./member-transport.js";
import { exact, expectedVersionBody, version } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import {
  memberSenderFields,
  senderComplianceFields,
  senderDefault,
  senderFail,
  senderLifecycles,
  senderOptionalFields,
  senderRequestBytes,
} from "./member-sender-directory-types.js";
import { senderHistoryPage, senderQuery, senderResponse } from "./senders.js";
import { check, segment, visible } from "./validation.js";
import type { RequestOptions } from "./types.js";
import type { Sender, SenderCreateInput, SenderHistoryPage } from "./types.js";
import type {
  MemberSender,
  MemberSenderDetail,
  MemberSenderPage,
  MemberSenderQuery,
  SenderLifecycle,
  SenderLifecycleInput,
  SenderLifecycleState,
} from "./member-sender-directory-types.js";

export type * from "./member-sender-directory-types.js";

const listLimit = 100;
const cursorLength = 256;

// A directory row is the compliance projection the customer surface also serves, plus whatever
// capability groups the workspace has enabled.
function memberSender(value: unknown, expectedID?: string): MemberSender {
  const row = exact(value, senderComplianceFields, senderOptionalFields);
  const base = senderResponse(
    Object.fromEntries(
      senderComplianceFields.map((key) => [key, row[key]]),
    ),
    expectedID,
  );
  return { ...base, ...memberSenderFields(row) };
}
function memberSenderDetail(
  value: unknown,
  senderID: string,
): MemberSenderDetail {
  const row = exact(value, senderComplianceFields, [
    ...senderOptionalFields,
    "default",
  ]);
  const sender = memberSender(
    Object.fromEntries(
      Object.entries(row).filter(([key]) => key !== "default"),
    ),
    senderID,
  );
  // The default summary travels with the preference group: a detail that carries one without
  // the other is a shape no declared projection emits.
  if (Object.hasOwn(row, "default") !== (sender.is_default !== undefined))
    return senderFail();
  return Object.hasOwn(row, "default")
    ? { ...sender, default: senderDefault(row.default) }
    : sender;
}
function memberSenderPage(
  value: unknown,
  query: MemberSenderQuery,
): MemberSenderPage {
  const root = exact(value, ["senders"], ["default", "next_cursor"]);
  if (
    !Array.isArray(root.senders) ||
    root.senders.length > (query.limit ?? 50) ||
    (Object.hasOwn(root, "next_cursor") &&
      !visible(root.next_cursor, cursorLength))
  )
    return senderFail();
  const seen = new Set<string>();
  const senders = root.senders.map((entry) => {
    const row = memberSender(entry);
    if (seen.has(row.sender_id)) return senderFail();
    seen.add(row.sender_id);
    return row;
  });
  // A page whose rows carry the preference group is a page the default summary belongs to.
  if (
    senders.some((row) => row.is_default !== undefined) &&
    !Object.hasOwn(root, "default")
  )
    return senderFail();
  // The narrowed read answers only senders in the requested lifecycle.
  if (
    query.lifecycle !== undefined &&
    senders.some((row) => row.lifecycle !== query.lifecycle)
  )
    return senderFail();
  return {
    senders,
    ...(Object.hasOwn(root, "default")
      ? { default: senderDefault(root.default) }
      : {}),
    ...(Object.hasOwn(root, "next_cursor")
      ? { next_cursor: root.next_cursor as string }
      : {}),
  };
}
function lifecycle(
  value: unknown,
  senderID: string,
  expected: SenderLifecycleState,
): SenderLifecycle {
  const row = exact(value, ["sender_id", "lifecycle", "lifecycle_version"]);
  // Each route declares the one lifecycle it leaves behind, so an answer reporting the other
  // state is a protocol failure rather than a surprising success.
  if (
    !visible(row.sender_id, 128) ||
    row.sender_id !== senderID ||
    row.lifecycle !== expected ||
    !version(row.lifecycle_version)
  )
    return senderFail();
  return {
    sender_id: row.sender_id,
    lifecycle: expected,
    lifecycle_version: row.lifecycle_version,
  };
}

// MemberSenders speaks the workspace sender directory the member session owns: registration of
// a canonical number, the directory reads, the review history and the retirement pair. The
// identity and ARS attempts a browser drives are absent, and nothing here is irreversible:
// retirement is undone by re-registration on the same sender.
export class MemberSenders {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // M24 answers 201, declares no Idempotency-Key and always projects the bare compliance
  // shape, so none is sent: the canonical number is itself the identity the server binds.
  async create(
    input: SenderCreateInput,
    options: RequestOptions = {},
  ): Promise<Sender> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      Object.keys(input).length === 1 &&
        typeof input.canonical_sender === "string" &&
        /^\+[1-9][0-9]{7,14}$/.test(input.canonical_sender),
    );
    return senderResponse(
      await this.#transport.request(
        this.#collection(),
        "POST",
        201,
        options,
        JSON.stringify({ canonical_sender: input.canonical_sender }),
        undefined,
        senderRequestBytes,
      ),
      undefined,
      input.canonical_sender,
    );
  }
  async list(
    query: MemberSenderQuery = {},
    options: RequestOptions = {},
  ): Promise<MemberSenderPage> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(
      Object.keys(query).every(
        (key) => key === "limit" || key === "cursor" || key === "lifecycle",
      ),
    );
    if (query.lifecycle !== undefined)
      check((senderLifecycles as readonly string[]).includes(query.lifecycle));
    if (query.cursor !== undefined) check(visible(query.cursor, cursorLength));
    const suffix = queryString({
      limit: limitOf(query.limit, listLimit),
      cursor: query.cursor,
      lifecycle: query.lifecycle,
    });
    return memberSenderPage(
      await this.#transport.request(
        this.#collection() + suffix,
        "GET",
        200,
        options,
      ),
      query,
    );
  }
  async get(
    senderID: string,
    options: RequestOptions = {},
  ): Promise<MemberSenderDetail> {
    return memberSenderDetail(
      await this.#transport.request(this.#item(senderID), "GET", 200, options),
      senderID,
    );
  }
  async history(
    senderID: string,
    query: { limit?: number; cursor?: string } = {},
    options: RequestOptions = {},
  ): Promise<SenderHistoryPage> {
    const { snapshot, suffix } = senderQuery(query);
    return senderHistoryPage(
      await this.#transport.request(
        this.#item(senderID) + "/history" + suffix,
        "GET",
        200,
        options,
      ),
      snapshot,
    );
  }
  // SND03 retires a sender under the caller's expected lifecycle version. The server refuses a
  // sender that is the workspace default or still carries active reservations.
  async retire(
    senderID: string,
    input: SenderLifecycleInput,
    options: RequestOptions = {},
  ): Promise<SenderLifecycle> {
    return lifecycle(
      await this.#transport.request(
        this.#item(senderID) + "/delete",
        "POST",
        200,
        options,
        expectedVersionBody(input),
        undefined,
        senderRequestBytes,
      ),
      senderID,
      "retired",
    );
  }
  // SND04 is the exact inverse of SND03 on the same sender.
  async reRegister(
    senderID: string,
    input: SenderLifecycleInput,
    options: RequestOptions = {},
  ): Promise<SenderLifecycle> {
    return lifecycle(
      await this.#transport.request(
        this.#item(senderID) + "/re-register",
        "POST",
        200,
        options,
        expectedVersionBody(input),
        undefined,
        senderRequestBytes,
      ),
      senderID,
      "active",
    );
  }
  #collection(): string {
    return this.#transport.v1("/senders");
  }
  #item(senderID: string): string {
    return this.#collection() + "/" + segment(senderID);
  }
}
