import { version } from "./member-projections.js";
import { MemberTransport } from "./member-transport.js";
import { queryString, limitOf } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import {
  arrayOf,
  atField,
  audienceSnapshot,
  closed,
  composition,
  classes,
  deliveryStates,
  fail,
  failureCodes,
  filterInstant,
  idField,
  itemStates,
  mask,
  matching,
  num,
  oneOf,
  project,
  recipient,
  selection,
  states,
  types,
  str,
  versionField,
} from "./member-message-groups-types.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  Field,
  MessageGroupContextView,
  MessageGroupCreateInput,
  MessageGroupDetail,
  MessageGroupDetailQuery,
  MessageGroupFailedList,
  MessageGroupFailedQuery,
  MessageGroupList,
  MessageGroupListQuery,
  MessageGroupRecipientInput,
  MessageGroupResendInput,
  MessageGroupResendSelection,
  MessageGroupResendSource,
  MessageGroupResult,
  MessageGroupState,
} from "./member-message-groups-types.js";

export type * from "./member-message-groups-types.js";

const resultFields: Record<string, Field> = {
  message_group_id: idField,
  state: oneOf(states),
  version: versionField,
  total_count: num(1, 1000),
  accepted_at: atField,
};

const count = num(0, 1000);
const ordinal = num(1, 1000);
const headerFields: Record<string, Field> = {
  reservation_id: idField,
  state: oneOf(states),
  version: versionField,
  requested_type: oneOf(types),
  classification: oneOf(classes),
  scheduled_at: atField,
  due_at: atField,
  created_at: atField,
  pii_state: oneOf(["LIVE", "ERASED"]),
  total_count: num(1, 1000),
  pending_count: count,
  accepted_count: count,
  failed_count: count,
  cancelled_count: count,
};
const itemField: Field = (value) =>
  project(
    value,
    { ordinal, state: oneOf(itemStates) },
    {
      recipient_mask: matching(mask),
      message_id: idField,
      delivery_state: oneOf(deliveryStates),
      failure_code: oneOf(failureCodes),
    },
  );
const contentField: Field = (value) =>
  project(value, { sender_id: idField, body: str(65536, 0) }, { title: str(65536, 0) });
const failedField: Field = (value) =>
  project(
    value,
    { ordinal, failure_code: str(64) },
    { recipient_mask: matching(mask), message_id: str(128), delivery_state: str(32) },
  );
// variableNames keeps the sorted, de-duplicated name list the resend source exposes; a
// repeated name means the answer does not match the contract's uniqueItems.
const variableNames: Field = (value) => {
  const names = arrayOf(16, str(32))(value) as string[];
  return new Set(names).size === names.length ? names : fail();
};

// Both group mutations answer 202 on first acceptance and 200 on an exact replay of the
// caller's key, and both declare a 1 MiB body bound.
const accepted = [202, 200] as const;
const maximumBodyBytes = 1048576;

// MemberMessageGroups speaks the immediate message-group family (MGR01-MGR07): create, list,
// read, resend and the two narrow reads that locate a failure. Every mutation carries the
// caller's own idempotency key, declared by the route, and no outcome is ever retried.
export class MemberMessageGroups {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async create(
    input: MessageGroupCreateInput,
    options: SendOptions,
  ): Promise<MessageGroupResult> {
    check(visible(options?.idempotencyKey, 128));
    const row = closed(
      input,
      ["sender_id", "requested_type", "mode", "classification", "body"],
      ["title", "recipients", "audience_snapshot_id"],
    );
    const body = composition(row);
    // Exactly one audience is named and only that one is sent; neither is chosen for the caller.
    check((row.recipients === undefined) !== (row.audience_snapshot_id === undefined));
    if (row.audience_snapshot_id !== undefined) {
      const snapshot = row.audience_snapshot_id;
      check(typeof snapshot === "string" && audienceSnapshot.test(snapshot));
      body.audience_snapshot_id = snapshot;
    } else {
      const recipients = row.recipients as MessageGroupRecipientInput[];
      check(Array.isArray(recipients) && recipients.length >= 1 && recipients.length <= 1000);
      body.recipients = recipients.map(recipient);
    }
    return project(
      await this.#transport.request(
        this.#base(),
        "POST",
        accepted,
        options,
        JSON.stringify(body),
        options.idempotencyKey,
        maximumBodyBytes,
      ),
      resultFields,
    );
  }
  async list(
    query: MessageGroupListQuery = {},
    options: RequestOptions = {},
  ): Promise<MessageGroupList> {
    const row = closed(query, [], ["limit", "cursor", "state", "from", "until"]);
    // The window is a declared pair: both bounds or neither, and never a client-chosen one.
    check((row.from === undefined) === (row.until === undefined));
    for (const value of [row.from, row.until])
      check(value === undefined || (typeof value === "string" && filterInstant.test(value)));
    if (row.cursor !== undefined) check(visible(row.cursor, 512));
    if (row.state !== undefined) check(states.includes(row.state as MessageGroupState));
    const suffix = queryString({
      limit: limitOf(row.limit, 100),
      cursor: row.cursor as string | undefined,
      state: row.state as string | undefined,
      from: row.from as string | undefined,
      until: row.until as string | undefined,
    });
    return project(
      await this.#transport.request(this.#base() + suffix, "GET", 200, options),
      { message_groups: arrayOf(100, (entry) => project(entry, headerFields, { terminal_at: atField })) },
      { next_cursor: str(512) },
    );
  }
  async get(
    reservationID: string,
    query: MessageGroupDetailQuery = {},
    options: RequestOptions = {},
  ): Promise<MessageGroupDetail> {
    const id = segment(reservationID);
    const row = closed(query, [], ["item_limit", "item_cursor"]);
    if (row.item_cursor !== undefined) check(visible(row.item_cursor, 512));
    const suffix = queryString({
      item_limit: limitOf(row.item_limit, 100),
      item_cursor: row.item_cursor as string | undefined,
    });
    return project(
      await this.#transport.request(this.#base() + "/" + id + suffix, "GET", 200, options),
      { ...headerFields, items: arrayOf(100, itemField) },
      { terminal_at: atField, items_next_cursor: str(512), content: contentField },
    );
  }
  async resendSource(
    sourceGroupID: string,
    options: RequestOptions = {},
  ): Promise<MessageGroupResendSource> {
    const id = segment(sourceGroupID);
    return project(
      await this.#transport.request(
        this.#base() + "/" + id + "/resend-source",
        "GET",
        200,
        options,
      ),
      {
        source_group_id: str(128),
        source_version: versionField,
        sender_id: str(128),
        requested_type: oneOf(types),
        classification: oneOf(classes),
        body: str(65536),
        variable_names: variableNames,
      },
      { title: str(65536, 0) },
    );
  }
  async resend(
    sourceGroupID: string,
    input: MessageGroupResendInput,
    options: SendOptions,
  ): Promise<MessageGroupResult> {
    check(visible(options?.idempotencyKey, 128));
    const id = segment(sourceGroupID);
    const row = closed(
      input,
      ["source_version", "selection", "sender_id", "requested_type", "mode", "classification", "body"],
      ["title"],
    );
    check(version(row.source_version));
    const body: Record<string, unknown> = {
      source_version: row.source_version,
      selection: selection(row.selection as MessageGroupResendSelection),
      ...composition(row),
    };
    return project(
      await this.#transport.request(
        this.#base() + "/" + id + "/resend",
        "POST",
        accepted,
        options,
        JSON.stringify(body),
        options.idempotencyKey,
        maximumBodyBytes,
      ),
      resultFields,
    );
  }
  async listFailedRecipients(
    reservationID: string,
    query: MessageGroupFailedQuery = {},
    options: RequestOptions = {},
  ): Promise<MessageGroupFailedList> {
    const id = segment(reservationID);
    const row = closed(query, [], ["limit", "cursor"]);
    if (row.cursor !== undefined) check(visible(row.cursor, 512));
    const suffix = queryString({
      limit: limitOf(row.limit, 100),
      cursor: row.cursor as string | undefined,
    });
    return project(
      await this.#transport.request(
        this.#base() + "/" + id + "/failed-recipients" + suffix,
        "GET",
        200,
        options,
      ),
      { reservation_id: str(128), failed_count: count, recipients: arrayOf(100, failedField) },
      { next_cursor: str(512) },
    );
  }
  async groupContext(
    messageID: string,
    options: RequestOptions = {},
  ): Promise<MessageGroupContextView> {
    const id = segment(messageID);
    return project(
      await this.#transport.request(
        this.#base() + "/messages/" + id + "/group-context",
        "GET",
        200,
        options,
      ),
      { reservation_id: str(128), ordinal, item_state: oneOf(itemStates) },
      { recipient_mask: matching(mask), delivery_state: str(32), failure_code: str(64) },
    );
  }
  #base(): string {
    return this.#transport.v1("/message-groups");
  }
}
