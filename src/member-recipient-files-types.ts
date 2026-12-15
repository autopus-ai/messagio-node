// The member types of head 82: the recipient file intake, the evidence it stores, the input
// composed from a parse, and the restoration of a resend's input.
//
// NONE OF THESE TYPES SENDS. A restored input is an input: it carries recipients, the
// resources the original send named and which of them are gone, and it has no schedule, no
// charge and no provider binding. Composing an actual send stays on the channel's own
// acceptance row, which is a different client family, so the restored shape below is
// deliberately a plain value with no send capability anywhere on it.

/** The two channels whose recipient files this intake accepts. */
export type RecipientFileChannel = "KAKAO" | "RCS";
/** The two content types the intake accepts. A spreadsheet is not one of them. */
export type RecipientFileContentType = "text/csv" | "text/plain";

/** The upload. The bytes are stored exactly as given and are never rewritten. */
export interface RecipientFileUploadInput {
  readonly channel: RecipientFileChannel;
  readonly original_name: string;
  readonly content_type: RecipientFileContentType;
  readonly content_base64: string;
}

/**
 * One stored file and the parse derived from it. The upload is content-addressed, so
 * re-posting identical bytes answers the same `file_id` with its original uploader and
 * instant, and still a new `parse_id`: a second reading of the same bytes is a new derived
 * artifact and must not be able to rewrite the first one.
 */
export interface RecipientFile {
  readonly file_id: string;
  readonly parse_id: string;
  readonly channel: RecipientFileChannel;
  readonly byte_size: number;
  readonly content_digest: string;
  readonly original_name: string;
  readonly content_type: RecipientFileContentType;
  readonly uploaded_by: string;
  readonly uploaded_at: string;
  readonly expires_at: string;
  readonly row_count: number;
  readonly variable_columns: readonly string[];
}

/** The stored bytes, read back under the same workspace key as the metadata. */
export interface RecipientFileDownload {
  readonly file_id: string;
  readonly original_name: string;
  readonly content_type: RecipientFileContentType;
  readonly content_digest: string;
  readonly content_base64: string;
}

/**
 * The resources an input names. Kakao names its original send group; RCS names its brand read
 * binding and brand. Everything else is recorded as stated and is not checked at composition.
 */
export interface RecipientInputResources {
  readonly parse_id: string;
  readonly channel: RecipientFileChannel;
  readonly kakao_group_id?: string;
  readonly kakao_template_id?: string;
  readonly kakao_fallback_id?: string;
  readonly rcs_connection_id?: string;
  readonly rcs_brand_id?: string;
  readonly rcs_chatbot_id?: string;
  readonly rcs_messagebase_id?: string;
  readonly rcs_product_code?: string;
  readonly rcs_fallback_id?: string;
}

/** One composed input. It is a record of what a send would name, not a send. */
export interface RecipientInput {
  readonly input_id: string;
  readonly parse_id: string;
  readonly file_id: string;
  readonly channel: RecipientFileChannel;
  readonly created_by: string;
  readonly created_at: string;
  readonly row_count: number;
  readonly resources: RecipientInputResources;
}

/** A resource the original send named that the restoration can no longer offer. */
export interface RecipientResourceUnavailable {
  readonly kind:
    | "kakao_template"
    | "kakao_fallback"
    | "rcs_brand"
    | "rcs_chatbot"
    | "rcs_fallback";
  readonly id: string;
  readonly reason: string;
}

/** One parsed row: its position in the file, its recipient and its variables. */
export interface RecipientRow {
  readonly ordinal: number;
  readonly recipient: string;
  readonly variables: Readonly<Record<string, string>>;
}

/**
 * A restored input. `sendable` is false whenever any resource the original input named is
 * gone; the missing ones are named in `unavailable`, never dropped and never substituted. It
 * is still a legitimate input - it is simply not one a send may be composed from as it stands.
 */
export interface RestoredRecipientInput {
  readonly restore_id: string;
  readonly restored_by: string;
  readonly restored_at: string;
  readonly row_count: number;
  readonly input: RecipientInput;
  readonly recipients: readonly RecipientRow[];
  readonly unavailable: readonly RecipientResourceUnavailable[];
  readonly sendable: boolean;
}
