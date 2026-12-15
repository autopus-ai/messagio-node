import { MemberTransport } from "./member-transport.js";
import { exact } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import {
  cutoffToken,
  inboxCategories,
  inboxFail,
  inboxPageLimit,
  noticeCount,
  noticeID,
  noticeShared,
} from "./member-inbox-types.js";
import { check, segment } from "./validation.js";
import type { RequestOptions } from "./types.js";
import type {
  InboxCategory,
  InboxCutoff,
  InboxNotice,
  InboxPage,
  InboxQuery,
  InboxReadAllInput,
  InboxReadAllResult,
  OperatorNotice,
  RecipientNotice,
  SupportReplyNotice,
} from "./member-inbox-types.js";

export type * from "./member-inbox-types.js";

// The recipient and support-reply notices share one closed field set and differ only by kind,
// so one projection reads both rather than two that would drift apart.
function flatNotice(
  value: unknown,
  kind: "recipient_registered" | "support_reply_notice",
): RecipientNotice | SupportReplyNotice {
  const row = exact(
    value,
    [
      "notification_id",
      "kind",
      "template_version",
      "title",
      "body",
      "created_at",
    ],
    ["read_at"],
  );
  noticeShared(row);
  if (!noticeID(row.notification_id)) return inboxFail();
  return {
    notification_id: row.notification_id,
    kind,
    template_version: 1,
    title: row.title as string,
    body: row.body as string,
    created_at: row.created_at as string,
    ...(Object.hasOwn(row, "read_at")
      ? { read_at: row.read_at as string }
      : {}),
  } as RecipientNotice | SupportReplyNotice;
}
function operatorNotice(value: unknown): OperatorNotice {
  const row = exact(
    value,
    [
      "notification_id",
      "kind",
      "template_version",
      "category",
      "workspace_id",
      "title",
      "body",
      "created_at",
    ],
    ["read_at"],
  );
  noticeShared(row);
  if (
    typeof row.notification_id !== "string" ||
    !/^notice_[0-9a-f]{32}$/.test(row.notification_id) ||
    !(inboxCategories as readonly string[]).includes(row.category as string) ||
    typeof row.workspace_id !== "string" ||
    !/^[!-~]{1,128}$/.test(row.workspace_id)
  )
    return inboxFail();
  return {
    notification_id: row.notification_id,
    kind: "operator_notice",
    template_version: 1,
    category: row.category as InboxCategory,
    workspace_id: row.workspace_id,
    title: row.title as string,
    body: row.body as string,
    created_at: row.created_at as string,
    ...(Object.hasOwn(row, "read_at")
      ? { read_at: row.read_at as string }
      : {}),
  };
}
export function inboxNotice(value: unknown): InboxNotice {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return inboxFail();
  const kind = (value as Record<string, unknown>).kind;
  if (kind === "recipient_registered")
    return flatNotice(value, "recipient_registered");
  if (kind === "support_reply_notice")
    return flatNotice(value, "support_reply_notice");
  if (kind === "operator_notice") return operatorNotice(value);
  return inboxFail();
}
function inboxPage(value: unknown, query: InboxQuery): InboxPage {
  const root = exact(
    value,
    ["notifications", "page_unread_count"],
    ["next_cursor"],
  );
  if (
    !Array.isArray(root.notifications) ||
    root.notifications.length > (query.limit ?? inboxPageLimit) ||
    !noticeCount(root.page_unread_count, inboxPageLimit) ||
    (Object.hasOwn(root, "next_cursor") && !noticeID(root.next_cursor))
  )
    return inboxFail();
  const notifications = root.notifications.map(inboxNotice);
  // The page count counts this page's unread notices, so it cannot exceed the page itself.
  if (root.page_unread_count > notifications.length) return inboxFail();
  return {
    notifications,
    ...(Object.hasOwn(root, "next_cursor")
      ? { next_cursor: root.next_cursor as string }
      : {}),
    page_unread_count: root.page_unread_count,
  };
}
function readAllResult(value: unknown): InboxReadAllResult {
  const row = exact(value, ["marked_count", "next_before_notification_id"]);
  const next = row.next_before_notification_id;
  if (
    !noticeCount(row.marked_count, inboxPageLimit) ||
    !(next === null || noticeID(next))
  )
    return inboxFail();
  return {
    marked_count: row.marked_count,
    next_before_notification_id: next as string | null,
  };
}

// MemberAccountInbox speaks the account-scoped inbox routes INB01-INB06. The family carries no
// workspace segment and no route in it declares Idempotency-Key, so none is ever sent: marking
// a notice read and archiving it are idempotent on the notice itself.
export class MemberAccountInbox {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async list(
    query: InboxQuery = {},
    options: RequestOptions = {},
  ): Promise<InboxPage> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(
      Object.keys(query).every((key) => key === "limit" || key === "cursor"),
    );
    if (query.cursor !== undefined) check(noticeID(query.cursor));
    const suffix = queryString({
      limit: limitOf(query.limit, inboxPageLimit),
      cursor: query.cursor,
    });
    return inboxPage(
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
    notificationID: string,
    options: RequestOptions = {},
  ): Promise<InboxNotice> {
    return inboxNotice(
      exact(
        await this.#transport.request(
          this.#item(notificationID),
          "GET",
          200,
          options,
        ),
        ["notification"],
      ).notification,
    );
  }
  // The read request is the declared empty document: the route takes no field, so nothing is
  // invented to fill it.
  async markRead(
    notificationID: string,
    options: RequestOptions = {},
  ): Promise<InboxNotice> {
    return inboxNotice(
      exact(
        await this.#transport.request(
          this.#item(notificationID) + "/read",
          "POST",
          200,
          options,
          "{}",
        ),
        ["notification"],
      ).notification,
    );
  }
  async markAllRead(
    input: InboxReadAllInput,
    options: RequestOptions = {},
  ): Promise<InboxReadAllResult> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      Object.keys(input).every(
        (key) =>
          key === "cutoff_notification_id" || key === "before_notification_id",
      ),
    );
    check(cutoffToken(input.cutoff_notification_id));
    const body: Record<string, string> = {
      cutoff_notification_id: input.cutoff_notification_id,
    };
    if (input.before_notification_id !== undefined) {
      check(noticeID(input.before_notification_id));
      body.before_notification_id = input.before_notification_id;
    }
    return readAllResult(
      await this.#transport.request(
        this.#bulk(),
        "POST",
        200,
        options,
        JSON.stringify(body),
      ),
    );
  }
  // The cutoff read is how a caller learns the anchor the bulk read requires.
  async readAllCutoff(options: RequestOptions = {}): Promise<InboxCutoff> {
    const row = exact(
      await this.#transport.request(this.#bulk(), "GET", 200, options),
      ["cutoff_notification_id"],
    );
    const token = row.cutoff_notification_id;
    if (!(token === null || cutoffToken(token))) return inboxFail();
    return { cutoff_notification_id: token as string | null };
  }
  // Archive declares 204, so there is nothing to project. A support_reply_notice entry has no
  // archive relation: the server answers unavailable for it. That refusal is surfaced as the
  // HTTP error it is and is never absorbed into a silent success.
  async archive(
    notificationID: string,
    options: RequestOptions = {},
  ): Promise<void> {
    await this.#transport.request(
      this.#item(notificationID) + "/archive",
      "POST",
      204,
      options,
      "{}",
    );
  }
  #collection(): string {
    return this.#transport.account("/inbox");
  }
  #bulk(): string {
    return this.#collection() + "/read-all";
  }
  #item(notificationID: string): string {
    return this.#collection() + "/" + segment(notificationID);
  }
}
