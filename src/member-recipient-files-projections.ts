import { MsgmcpError } from "./errors.js";
import { exact, instant } from "./member-projections.js";
import type {
  RecipientFile,
  RecipientFileChannel,
  RecipientFileContentType,
  RecipientFileDownload,
  RecipientInput,
  RecipientInputResources,
  RecipientResourceUnavailable,
  RecipientRow,
  RestoredRecipientInput,
} from "./member-recipient-files-types.js";

// The projections of head 82. Every bound is the contract's own, an unknown field is a
// protocol failure rather than an ignored key, and the one cross-field invariant worth
// checking is checked: a restoration that names a missing resource is never sendable.

const fail = (): never => {
  throw new MsgmcpError("protocol");
};

const channels: Record<string, true> = { KAKAO: true, RCS: true };
const contentTypes: Record<string, true> = {
  "text/csv": true,
  "text/plain": true,
};
const kinds: Record<string, true> = {
  kakao_template: true,
  kakao_fallback: true,
  rcs_brand: true,
  rcs_chatbot: true,
  rcs_fallback: true,
};
const optionalResources = [
  "kakao_group_id",
  "kakao_template_id",
  "kakao_fallback_id",
  "rcs_connection_id",
  "rcs_brand_id",
  "rcs_chatbot_id",
  "rcs_messagebase_id",
  "rcs_product_code",
  "rcs_fallback_id",
] as const;
const name = (value: unknown, maximum: number): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= maximum;
const rows = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= 50000;
const base64 = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length >= 4 &&
  value.length <= 1398104 &&
  /^[A-Za-z0-9+/]+={0,2}$/.test(value) &&
  value.length % 4 === 0;

export function recipientFile(value: unknown): RecipientFile {
  const row = exact(value, [
    "file_id",
    "parse_id",
    "channel",
    "byte_size",
    "content_digest",
    "original_name",
    "content_type",
    "uploaded_by",
    "uploaded_at",
    "expires_at",
    "row_count",
    "variable_columns",
  ]);
  if (
    !name(row.file_id, 64) ||
    !name(row.parse_id, 64) ||
    typeof row.channel !== "string" ||
    channels[row.channel] !== true ||
    !Number.isSafeInteger(row.byte_size) ||
    Number(row.byte_size) < 1 ||
    Number(row.byte_size) > 1048576 ||
    typeof row.content_digest !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.content_digest) ||
    !name(row.original_name, 255) ||
    typeof row.content_type !== "string" ||
    contentTypes[row.content_type] !== true ||
    !name(row.uploaded_by, 64) ||
    !instant(row.uploaded_at) ||
    !instant(row.expires_at) ||
    !rows(row.row_count) ||
    !Array.isArray(row.variable_columns) ||
    row.variable_columns.length > 63 ||
    row.variable_columns.some((column) => !name(column, 128))
  )
    return fail();
  return {
    file_id: row.file_id,
    parse_id: row.parse_id,
    channel: row.channel as RecipientFileChannel,
    byte_size: row.byte_size as number,
    content_digest: row.content_digest,
    original_name: row.original_name,
    content_type: row.content_type as RecipientFileContentType,
    uploaded_by: row.uploaded_by,
    uploaded_at: row.uploaded_at,
    expires_at: row.expires_at,
    row_count: row.row_count as number,
    variable_columns: row.variable_columns as string[],
  };
}

export function recipientFileDownload(
  value: unknown,
  fileID: string,
): RecipientFileDownload {
  const row = exact(value, [
    "file_id",
    "original_name",
    "content_type",
    "content_digest",
    "content_base64",
  ]);
  if (
    row.file_id !== fileID ||
    !name(row.original_name, 255) ||
    typeof row.content_type !== "string" ||
    contentTypes[row.content_type] !== true ||
    typeof row.content_digest !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.content_digest) ||
    !base64(row.content_base64)
  )
    return fail();
  return {
    file_id: row.file_id as string,
    original_name: row.original_name,
    content_type: row.content_type as RecipientFileContentType,
    content_digest: row.content_digest,
    content_base64: row.content_base64,
  };
}

function resources(value: unknown): RecipientInputResources {
  const row = exact(value, ["parse_id", "channel"], optionalResources);
  if (
    !name(row.parse_id, 64) ||
    typeof row.channel !== "string" ||
    channels[row.channel] !== true
  )
    return fail();
  const out: Record<string, string> = {
    parse_id: row.parse_id,
    channel: row.channel,
  };
  for (const key of optionalResources) {
    if (row[key] === undefined) continue;
    if (!name(row[key], 128)) return fail();
    out[key] = row[key] as string;
  }
  return out as unknown as RecipientInputResources;
}

export function recipientInput(value: unknown): RecipientInput {
  const row = exact(value, [
    "input_id",
    "parse_id",
    "file_id",
    "channel",
    "created_by",
    "created_at",
    "row_count",
    "resources",
  ]);
  const named = resources(row.resources);
  if (
    !name(row.input_id, 64) ||
    !name(row.parse_id, 64) ||
    !name(row.file_id, 64) ||
    typeof row.channel !== "string" ||
    channels[row.channel] !== true ||
    !name(row.created_by, 64) ||
    !instant(row.created_at) ||
    !rows(row.row_count) ||
    // The input names the parse it was composed from, so the two statements of it must agree.
    named.parse_id !== row.parse_id ||
    named.channel !== row.channel
  )
    return fail();
  return {
    input_id: row.input_id,
    parse_id: row.parse_id,
    file_id: row.file_id,
    channel: row.channel as RecipientFileChannel,
    created_by: row.created_by,
    created_at: row.created_at,
    row_count: row.row_count as number,
    resources: named,
  };
}

function recipientRow(value: unknown): RecipientRow {
  const row = exact(value, ["ordinal", "recipient", "variables"]);
  if (
    !rows(row.ordinal) ||
    typeof row.recipient !== "string" ||
    !/^\+[1-9][0-9]{7,14}$/.test(row.recipient) ||
    !row.variables ||
    typeof row.variables !== "object" ||
    Array.isArray(row.variables)
  )
    return fail();
  const variables = row.variables as Record<string, unknown>;
  for (const key of Object.keys(variables))
    if (typeof variables[key] !== "string" || (variables[key] as string).length > 4096)
      return fail();
  return {
    ordinal: row.ordinal as number,
    recipient: row.recipient,
    // The parsed map is copied rather than handed on, so a caller reads an ordinary object
    // instead of whatever prototype the decoder produced.
    variables: { ...(variables as Record<string, string>) },
  };
}

function unavailable(value: unknown): RecipientResourceUnavailable {
  const row = exact(value, ["kind", "id", "reason"]);
  if (
    typeof row.kind !== "string" ||
    kinds[row.kind] !== true ||
    !name(row.id, 128) ||
    !name(row.reason, 200)
  )
    return fail();
  return {
    kind: row.kind as RecipientResourceUnavailable["kind"],
    id: row.id,
    reason: row.reason,
  };
}

export function restoredRecipientInput(value: unknown): RestoredRecipientInput {
  const row = exact(value, [
    "restore_id",
    "restored_by",
    "restored_at",
    "row_count",
    "input",
    "recipients",
    "unavailable",
    "sendable",
  ]);
  if (
    !name(row.restore_id, 64) ||
    !name(row.restored_by, 64) ||
    !instant(row.restored_at) ||
    !rows(row.row_count) ||
    !Array.isArray(row.recipients) ||
    row.recipients.length < 1 ||
    row.recipients.length > 50000 ||
    !Array.isArray(row.unavailable) ||
    typeof row.sendable !== "boolean"
  )
    return fail();
  const missing = row.unavailable.map(unavailable);
  // The one invariant worth checking: a restoration with a missing resource is never sendable.
  // A body that claimed otherwise would be inviting a send against a resource that is gone.
  if (row.sendable && missing.length > 0) return fail();
  const recipients = row.recipients.map(recipientRow);
  if (recipients.length !== row.row_count) return fail();
  return {
    restore_id: row.restore_id,
    restored_by: row.restored_by,
    restored_at: row.restored_at,
    row_count: row.row_count as number,
    input: recipientInput(row.input),
    recipients,
    unavailable: missing,
    sendable: row.sendable,
  };
}
