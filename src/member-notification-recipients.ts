import { MemberTransport } from "./member-transport.js";
import { MsgmcpError } from "./errors.js";
import { exact, version } from "./member-projections.js";
import { check } from "./validation.js";
import type { RequestOptions } from "./types.js";

export type NotificationRecipientChannel = "ALL" | "SMS" | "KKO" | "RCS";

export interface NotificationRecipient {
  recipient_id: string;
  name: string;
  phone: string;
  email?: string;
  channels: NotificationRecipientChannel[];
  notify_enabled: boolean;
  version: number;
}
export interface NotificationRecipientList {
  recipients: NotificationRecipient[];
}
export interface NotificationRecipientCreateInput {
  name: string;
  phone: string;
  email?: string;
  channels?: NotificationRecipientChannel[];
  notify_enabled?: boolean;
}
export interface NotificationRecipientPatchInput {
  expected_version: number;
  name?: string;
  phone?: string;
  email?: string | null;
  channels?: NotificationRecipientChannel[];
  notify_enabled?: boolean;
}
export interface NotificationRecipientDeleteInput {
  expected_version: number;
}

const maxRecipients = 10;
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const phonePattern = /^01[016789][0-9]{7,8}$/;
const phoneInputPattern = /^(?:\+82-?|0)(1[016789])-?([0-9]{3,4})-?([0-9]{4})$/;
const emailPattern =
  /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const channelNames: Record<string, true> = {
  ALL: true,
  SMS: true,
  KKO: true,
  RCS: true,
};
// A response the client cannot fully describe is a protocol failure, never a repaired value.
const drift = (): never => {
  throw new MsgmcpError("protocol");
};

const displayName = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 10 &&
  !/[\p{Cc}\p{Cf}]/u.test(value) &&
  !/^\s|\s$/u.test(value);
const emailValue = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 512 &&
  emailPattern.test(value) &&
  !/^\.|\.@|\.\./.test(value);
// The contract bounds the channel set at one to four unique declared values; anything else is
// a caller error rather than a value this client silently repairs.
const channelSet = (value: unknown): value is NotificationRecipientChannel[] =>
  Array.isArray(value) &&
  value.length >= 1 &&
  value.length <= 4 &&
  value.every((item) => channelNames[item as string] === true) &&
  new Set(value).size === value.length;

function recipient(value: unknown): NotificationRecipient {
  const row = exact(
    value,
    [
      "recipient_id",
      "name",
      "phone",
      "channels",
      "notify_enabled",
      "version",
    ],
    ["email"],
  );
  if (
    !(typeof row.recipient_id === "string" && idPattern.test(row.recipient_id)) ||
    !displayName(row.name) ||
    !(typeof row.phone === "string" && phonePattern.test(row.phone)) ||
    !channelSet(row.channels) ||
    typeof row.notify_enabled !== "boolean" ||
    !version(row.version) ||
    (Object.hasOwn(row, "email") && !emailValue(row.email))
  )
    return drift();
  const projected: NotificationRecipient = {
    recipient_id: row.recipient_id,
    name: row.name,
    phone: row.phone,
    channels: [...row.channels],
    notify_enabled: row.notify_enabled,
    version: row.version,
  };
  if (Object.hasOwn(row, "email")) projected.email = row.email as string;
  return projected;
}
function recipientResult(value: unknown): NotificationRecipient {
  return recipient(exact(value, ["recipient"]).recipient);
}
function recipientList(value: unknown): NotificationRecipientList {
  const body = exact(value, ["recipients"]);
  const rows = body.recipients;
  if (!Array.isArray(rows) || rows.length > maxRecipients)
    return drift();
  const recipients = rows.map(recipient);
  const ids = new Set(recipients.map((row) => row.recipient_id));
  if (ids.size !== recipients.length)
    return drift();
  return { recipients };
}

function createBody(input: NotificationRecipientCreateInput): string {
  check(input && typeof input === "object");
  const keys = Object.keys(input);
  check(
    keys.every((key) =>
      ["name", "phone", "email", "channels", "notify_enabled"].includes(key),
    ),
  );
  check(displayName(input.name));
  check(
    typeof input.phone === "string" &&
      input.phone.length <= 18 &&
      phoneInputPattern.test(input.phone),
  );
  const body: Record<string, unknown> = { name: input.name, phone: input.phone };
  if (keys.includes("email")) {
    check(emailValue(input.email));
    body.email = input.email;
  }
  if (keys.includes("channels")) {
    check(channelSet(input.channels));
    body.channels = input.channels;
  }
  if (keys.includes("notify_enabled")) {
    check(typeof input.notify_enabled === "boolean");
    body.notify_enabled = input.notify_enabled;
  }
  return JSON.stringify(body);
}
// The patch carries the caller's expected version plus at least one changed field: the
// contract declares both, and this client never reads the current version to fill one in.
function patchBody(input: NotificationRecipientPatchInput): string {
  check(input && typeof input === "object");
  const keys = Object.keys(input);
  check(
    keys.includes("expected_version") &&
      keys.length >= 2 &&
      keys.every((key) =>
        [
          "expected_version",
          "name",
          "phone",
          "email",
          "channels",
          "notify_enabled",
        ].includes(key),
      ),
  );
  check(version(input.expected_version));
  const body: Record<string, unknown> = {
    expected_version: input.expected_version,
  };
  if (keys.includes("name")) {
    check(displayName(input.name));
    body.name = input.name;
  }
  if (keys.includes("phone")) {
    check(
      typeof input.phone === "string" &&
        input.phone.length <= 18 &&
        phoneInputPattern.test(input.phone),
    );
    body.phone = input.phone;
  }
  if (keys.includes("email")) {
    check(input.email === null || emailValue(input.email));
    body.email = input.email;
  }
  if (keys.includes("channels")) {
    check(channelSet(input.channels));
    body.channels = input.channels;
  }
  if (keys.includes("notify_enabled")) {
    check(typeof input.notify_enabled === "boolean");
    body.notify_enabled = input.notify_enabled;
  }
  return JSON.stringify(body);
}

// MemberNotificationRecipients owns the account-scoped recipient roster (RCP01..RCP04). The
// routes carry no workspace segment, so they are built from MemberTransport.account.
export class MemberNotificationRecipients {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async list(
    options: RequestOptions = {},
  ): Promise<NotificationRecipientList> {
    return recipientList(
      await this.#transport.request(this.#path(), "GET", 200, options),
    );
  }
  // RCP02 and RCP04 declare no Idempotency-Key header, so no key is accepted or sent.
  async create(
    input: NotificationRecipientCreateInput,
    options: RequestOptions = {},
  ): Promise<NotificationRecipient> {
    return recipientResult(
      await this.#transport.request(
        this.#path(),
        "POST",
        201,
        options,
        createBody(input),
      ),
    );
  }
  async update(
    recipientID: string,
    input: NotificationRecipientPatchInput,
    options: RequestOptions = {},
  ): Promise<NotificationRecipient> {
    return recipientResult(
      await this.#transport.request(
        this.#path() + "/" + this.#id(recipientID),
        "PATCH",
        200,
        options,
        patchBody(input),
      ),
    );
  }
  async remove(
    recipientID: string,
    input: NotificationRecipientDeleteInput,
    options: RequestOptions = {},
  ): Promise<void> {
    check(
      input &&
        typeof input === "object" &&
        Object.keys(input).length === 1 &&
        version(input.expected_version),
    );
    await this.#transport.request(
      this.#path() + "/" + this.#id(recipientID),
      "DELETE",
      204,
      options,
      JSON.stringify({ expected_version: input.expected_version }),
    );
  }
  #id(value: string): string {
    check(typeof value === "string" && idPattern.test(value));
    return value;
  }
  #path(): string {
    return this.#transport.account("/notification-recipients");
  }
}
