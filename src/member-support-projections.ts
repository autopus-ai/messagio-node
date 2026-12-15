import { MsgmcpError } from "./errors.js";
import { cursor, exact, identifier, instant, version } from "./member-projections.js";
import type {
  SupportAttachment,
  SupportContentType,
  SupportHistoryEntry,
  SupportHistoryPage,
  SupportHistoryQuery,
  SupportInquiry,
  SupportInquiryPage,
  SupportListQuery,
  SupportReply,
  SupportStatus,
  SupportUploadTarget,
} from "./member-types.js";

// The declared attachment bounds of the support family (SUP11-SUP12 and the attachment inputs
// the inquiry and reply bodies carry). They are the server's, restated so an obviously invalid
// request is refused before it is sent and a drifting answer is refused rather than absorbed.
export const supportContentTypes: readonly SupportContentType[] = [
  "image/jpeg",
  "image/png",
  "application/pdf",
];
export const supportFileLimit = 5;
export const supportFileBytesLimit = 10485760;
export const supportStatuses: readonly SupportStatus[] = [
  "STANDBY",
  "IN_PROGRESS",
  "FINISHED",
];
const credentialLength = 4096;
const historyLimit = 30;
const bodyPoints = 10000;
const listLimit = 100;

const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const replyText = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length >= 1 &&
  [...value].length <= bodyPoints;
// The inquiry body is plain text preserved verbatim, bounded by code points and non-blank.
export const supportBody = (value: unknown): value is string =>
  typeof value === "string" &&
  value.isWellFormed() &&
  value.trim().length > 0 &&
  !value.includes("\u0000") &&
  [...value].length <= bodyPoints;
export const supportFileCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) &&
  Number(value) >= 0 &&
  Number(value) <= supportFileLimit;
export const supportFileBytes = (value: unknown): value is number =>
  Number.isSafeInteger(value) &&
  Number(value) >= 1 &&
  Number(value) <= supportFileBytesLimit;
export const supportObjectKey = (value: unknown): value is string =>
  typeof value === "string" && /^[!-~]{1,255}$/.test(value);
export const supportContentType = (value: unknown): value is SupportContentType =>
  supportContentTypes.includes(value as SupportContentType);
// Both minted URLs are declared https and bounded in length. Neither is ever logged or stored.
const mintedURL = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= credentialLength &&
  value.startsWith("https://");

// A detail read mints a fresh, time-limited download URL for every visible attachment. The
// stored object key is not part of this projection, so a caller cannot read one off an answer.
export function supportAttachment(value: unknown): SupportAttachment {
  const row = exact(value, [
    "id",
    "content_type",
    "byte_size",
    "created_at",
    "download_url",
    "download_expires_at",
  ]);
  if (
    !identifier(row.id) ||
    !supportContentType(row.content_type) ||
    !supportFileBytes(row.byte_size) ||
    !instant(row.created_at) ||
    !mintedURL(row.download_url) ||
    !instant(row.download_expires_at)
  )
    return fail();
  return {
    id: row.id,
    content_type: row.content_type,
    byte_size: row.byte_size,
    created_at: row.created_at,
    download_url: row.download_url,
    download_expires_at: row.download_expires_at,
  };
}
// The parent's file count counts the attachments the read makes visible: a hidden attachment
// leaves the list and takes the count with it, so a count that disagrees is drift.
export function supportFiles(row: Record<string, unknown>): {
  file_count: number;
  attachments: SupportAttachment[];
} {
  if (!supportFileCount(row.file_count) || !Array.isArray(row.attachments))
    return fail();
  const attachments = row.attachments.map(supportAttachment);
  if (attachments.length !== row.file_count) return fail();
  if (new Set(attachments.map((entry) => entry.id)).size !== attachments.length)
    return fail();
  return { file_count: row.file_count, attachments };
}
// An upload target is exactly its three fields. It is returned to the caller and never kept:
// the URL is a credential that stops working at expires_at.
export function supportUploadTarget(value: unknown): SupportUploadTarget {
  const row = exact(value, ["object_key", "upload_url", "expires_at"]);
  if (
    !supportObjectKey(row.object_key) ||
    !mintedURL(row.upload_url) ||
    !instant(row.expires_at)
  )
    return fail();
  return {
    object_key: row.object_key,
    upload_url: row.upload_url,
    expires_at: row.expires_at,
  };
}
export function supportReply(value: unknown): SupportReply {
  const row = exact(value, [
    "id",
    "body",
    "created_at",
    "file_count",
    "attachments",
  ]);
  if (!identifier(row.id) || !replyText(row.body) || !instant(row.created_at))
    return fail();
  return {
    id: row.id,
    body: row.body,
    created_at: row.created_at,
    ...supportFiles(row),
  };
}
export function supportHistoryEntry(value: unknown): SupportHistoryEntry {
  const row = exact(
    value,
    [
      "id",
      "body",
      "status",
      "version",
      "replies",
      "created_at",
      "updated_at",
      "retention",
      "file_count",
      "attachments",
    ],
    ["replied_at"],
  );
  if (
    !identifier(row.id) ||
    !replyText(row.body) ||
    !["STANDBY", "IN_PROGRESS", "FINISHED"].includes(row.status as string) ||
    !version(row.version) ||
    !Array.isArray(row.replies) ||
    !instant(row.created_at) ||
    !instant(row.updated_at) ||
    (Object.hasOwn(row, "replied_at") && !instant(row.replied_at)) ||
    (row.retention !== "ARCHIVED" && row.retention !== "ANSWERED")
  )
    return fail();
  return {
    id: row.id,
    body: row.body,
    status: row.status as SupportHistoryEntry["status"],
    version: row.version,
    replies: row.replies.map(supportReply),
    created_at: row.created_at,
    updated_at: row.updated_at,
    ...supportFiles(row),
    ...(Object.hasOwn(row, "replied_at")
      ? { replied_at: row.replied_at as string }
      : {}),
    retention: row.retention,
  };
}
export function supportHistoryPage(
  value: unknown,
  query: SupportHistoryQuery,
): SupportHistoryPage {
  const root = exact(value, ["items"], ["next_cursor"]);
  if (
    !Array.isArray(root.items) ||
    root.items.length > (query.limit ?? historyLimit) ||
    (Object.hasOwn(root, "next_cursor") && !cursor(root.next_cursor))
  )
    return fail();
  return {
    items: root.items.map(supportHistoryEntry),
    ...(Object.hasOwn(root, "next_cursor")
      ? { next_cursor: root.next_cursor as string }
      : {}),
  };
}
export function supportInquiry(value: unknown): SupportInquiry {
  const row = exact(
    value,
    [
      "id",
      "body",
      "status",
      "version",
      "replies",
      "created_at",
      "updated_at",
      "file_count",
      "attachments",
    ],
    ["replied_at"],
  );
  if (
    !identifier(row.id) ||
    !supportBody(row.body) ||
    !supportStatuses.includes(row.status as SupportStatus) ||
    !version(row.version) ||
    !Array.isArray(row.replies) ||
    !instant(row.created_at) ||
    !instant(row.updated_at) ||
    (Object.hasOwn(row, "replied_at") && !instant(row.replied_at))
  )
    return fail();
  // A reply timestamp is set when an inquiry is finished, so an inquiry that is answered and
  // reopened carries replies and a timestamp that are deliberately not in lockstep.
  const replies = row.replies.map(supportReply);
  return {
    id: row.id,
    body: row.body,
    status: row.status as SupportStatus,
    version: row.version,
    replies,
    created_at: row.created_at,
    updated_at: row.updated_at,
    ...supportFiles(row),
    ...(Object.hasOwn(row, "replied_at")
      ? { replied_at: row.replied_at as string }
      : {}),
  };
}
export function supportInquiryPage(
  value: unknown,
  query: SupportListQuery,
): SupportInquiryPage {
  const root = exact(value, ["items"], ["next_cursor"]);
  if (
    !Array.isArray(root.items) ||
    root.items.length > (query.limit ?? listLimit) ||
    (Object.hasOwn(root, "next_cursor") && !cursor(root.next_cursor))
  )
    return fail();
  return {
    items: root.items.map(supportInquiry),
    ...(Object.hasOwn(root, "next_cursor")
      ? { next_cursor: root.next_cursor as string }
      : {}),
  };
}
