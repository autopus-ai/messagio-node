import { MsgmcpError } from "./errors.js";
import { closed, version } from "./member-projections.js";

export type CustomerInboxAttachment = {
  id: string;
  content_type: "image/png" | "image/jpeg" | "application/pdf";
  size: number;
};
export type CustomerInboxArticle = { id: string; title: string; body: string };
export type CustomerInboxTicket = {
  id: string;
  subject: string;
  version: number;
  status: "OPEN" | "ASSIGNED" | "WAITING_CUSTOMER" | "CLOSED";
  updated_at: string;
  mine: boolean;
  draft: string;
  ai_draft?: true;
  draft_attachment?: CustomerInboxAttachment;
  messages: {
    author: "customer" | "agent";
    body: string;
    created_at: string;
    attachment?: CustomerInboxAttachment;
  }[];
};
export type CustomerInboxPage = {
  role: "OWNER" | "ADMIN";
  plan: "free" | "starter" | "plus" | "growth" | "enterprise";
  limit: number;
  used: number;
  public_id: string;
  tickets: CustomerInboxTicket[];
  articles: CustomerInboxArticle[];
};

export const fileLimit = 1024 * 1024;
export type CustomerInboxMetrics = {
  unanswered: number;
  first_reply_seconds: number | null;
  replies: number;
  ai_approved: number | null;
  pending_review: number | null;
};

export function metrics(value: unknown): CustomerInboxMetrics {
  const row = closed(value, [
    "unanswered", "first_reply_seconds", "replies", "ai_approved", "pending_review",
  ]);
  const count = (v: unknown): v is number =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  expect(
    count(row.unanswered) && count(row.replies) &&
    (row.first_reply_seconds === null || count(row.first_reply_seconds)) &&
    (row.ai_approved === null || (count(row.ai_approved) && row.ai_approved <= row.replies)) &&
    (row.replies === 0) === (row.first_reply_seconds === null) &&
    (row.ai_approved === null) === (row.pending_review === null) &&
    (row.pending_review === null || (count(row.pending_review) && row.pending_review <= row.unanswered)),
  );
  return row as CustomerInboxMetrics;
}
export const inboxID = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
export const nonblank = (v: unknown, max = 4000): v is string =>
  typeof v === "string" &&
  v.length <= max * 2 &&
  v.isWellFormed() &&
  v.trim().length > 0 &&
  !v.includes("\0") &&
  [...v].length <= max;
const date = (v: unknown) =>
  typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));
export function expect(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}
export const media = (
  v: unknown,
): v is CustomerInboxAttachment["content_type"] =>
  v === "image/png" || v === "image/jpeg" || v === "application/pdf";

export function validMetadata(v: Record<string, unknown>) {
  return (
    inboxID(v.id) &&
    media(v.content_type) &&
    version(v.size) &&
    v.size <= fileLimit
  );
}
function metadata(v: unknown) {
  expect(validMetadata(closed(v, ["id", "content_type", "size"])));
}
export function article(v: unknown): CustomerInboxArticle {
  const row = closed(v, ["id", "title", "body"]);
  expect(inboxID(row.id) && nonblank(row.title, 120) && nonblank(row.body));
  return row as CustomerInboxArticle;
}

export function ticket(
  v: unknown,
  id?: string,
  nextVersion?: number,
): CustomerInboxTicket {
  const row = closed(
    v,
    [
      "id",
      "subject",
      "version",
      "status",
      "updated_at",
      "mine",
      "draft",
      "messages",
    ],
    ["ai_draft", "draft_attachment"],
  );
  expect(
    inboxID(row.id) &&
      (id === undefined || row.id === id) &&
      version(row.version) &&
      (nextVersion === undefined || row.version === nextVersion) &&
      nonblank(row.subject, 120) &&
      date(row.updated_at) &&
      typeof row.mine === "boolean" &&
      (row.status === "OPEN" ||
        row.status === "ASSIGNED" ||
        row.status === "WAITING_CUSTOMER" ||
        row.status === "CLOSED") &&
      Array.isArray(row.messages) &&
      row.messages.length <= 100,
  );
  if (id === undefined) expect(row.draft === "" && row.messages.length === 0);
  if (row.draft !== "") expect(row.mine && nonblank(row.draft));
  if ("ai_draft" in row)
    expect(
      row.ai_draft === true && row.draft !== "" && !("draft_attachment" in row),
    );
  if ("draft_attachment" in row) {
    expect(row.draft !== "");
    metadata(row.draft_attachment);
    row.draft_attachment = {
      ...(row.draft_attachment as CustomerInboxAttachment),
    };
  }
  row.messages = row.messages.map((m) => {
    const msg = closed(m, ["author", "body", "created_at"], ["attachment"]);
    expect(
      (msg.author === "agent" || msg.author === "customer") &&
        nonblank(msg.body) &&
        date(msg.created_at),
    );
    if ("attachment" in msg) {
      metadata(msg.attachment);
      msg.attachment = { ...(msg.attachment as CustomerInboxAttachment) };
    }
    return msg;
  });
  return row as CustomerInboxTicket;
}

export function page(v: unknown): CustomerInboxPage {
  const row = closed(v, [
    "role",
    "plan",
    "limit",
    "used",
    "public_id",
    "tickets",
    "articles",
  ]);
  expect(
    (row.role === "OWNER" || row.role === "ADMIN") &&
      (row.plan === "free" ||
        row.plan === "starter" ||
      row.plan === "plus" ||
        row.plan === "growth" ||
        row.plan === "enterprise") &&
      version(row.limit) &&
      Number.isSafeInteger(row.used) &&
      Number(row.used) >= 0 &&
      (row.public_id === "" || inboxID(row.public_id)) &&
      Array.isArray(row.tickets) &&
      row.tickets.length <= 100 &&
      Array.isArray(row.articles) &&
      row.articles.length <= 50,
  );
  row.tickets = row.tickets.map((item) => ticket(item));
  row.articles = row.articles.map(article);
  return row as CustomerInboxPage;
}
