import { MemberTransport } from "./member-transport.js";
import { check, segment } from "./validation.js";
import {
  recipientFile,
  recipientFileDownload,
  recipientInput,
  restoredRecipientInput,
} from "./member-recipient-files-projections.js";
import type {
  RecipientFile,
  RecipientFileDownload,
  RecipientFileUploadInput,
  RecipientInput,
  RecipientInputResources,
  RestoredRecipientInput,
} from "./member-recipient-files-types.js";
import type { RequestOptions } from "./types.js";

export type * from "./member-recipient-files-types.js";

/** The declared request bound of the intake: the file inline, base64, plus its envelope. */
export const RECIPIENT_FILE_REQUEST_BYTES = 1441792;
/** The declared request bound of a composed input. */
export const RECIPIENT_INPUT_REQUEST_BYTES = 2048;
/** The file is answered inline on the download, so the answer is bounded by the same size. */
export const RECIPIENT_FILE_RESPONSE_BYTES = 1572864;
/** A restoration carries up to fifty thousand rows with their variables. */
export const RECIPIENT_RESTORE_RESPONSE_BYTES = 8388608;

const resourceKeys = [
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

/**
 * MemberRecipientFiles speaks head 82's member surface: the recipient file intake (RFL01), the
 * file and its parse (RFL02), the stored bytes (RFL03), a composed input (RFL04), the
 * restoration of one (RFL05) and the restoration read (RFL06).
 *
 * NOTHING HERE SENDS. The intake stores evidence and derives a parse; the restore rebuilds an
 * input and reports what the original send no longer has. Nothing is charged, no provider is
 * reached, and the restored value carries no send method: composing an actual send is a
 * separate, explicit act on the channel's own acceptance row, in another family of this
 * client.
 *
 * The intake is JSON with the file inline as base64, so this client can perform it whole -
 * there is no multipart part and no separate byte channel to fake. It is idempotent on
 * content: identical bytes answer the same file with its original uploader and instant, and
 * still a new parse, because a second reading of the same bytes must not rewrite the first.
 *
 * A file the intake refuses is refused whole: nothing is persisted, so there is no partial
 * list to go on to send. That refusal arrives as the `recipient_file_refused` code with the
 * line, the column and the reason on the error's `position`.
 */
export class MemberRecipientFiles {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  /**
   * RFL01. The bytes are stored exactly as stated and are content-addressed. The base64 is
   * the caller's: this client neither re-encodes nor repairs padding, because a payload it
   * rewrote would no longer be the file the member uploaded.
   */
  async upload(
    input: RecipientFileUploadInput,
    options: RequestOptions = {},
  ): Promise<RecipientFile> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(input.channel === "KAKAO" || input.channel === "RCS");
    check(
      input.content_type === "text/csv" || input.content_type === "text/plain",
    );
    check(
      typeof input.original_name === "string" &&
        input.original_name.length >= 1 &&
        input.original_name.length <= 255,
    );
    check(
      typeof input.content_base64 === "string" &&
        input.content_base64.length >= 4 &&
        input.content_base64.length <= 1398104 &&
        input.content_base64.length % 4 === 0 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(input.content_base64),
    );
    const body = JSON.stringify({
      channel: input.channel,
      original_name: input.original_name,
      content_type: input.content_type,
      content_base64: input.content_base64,
    });
    return recipientFile(
      await this.#transport.request(
        this.#transport.v1("/recipient-files"),
        "POST",
        201,
        options,
        body,
        undefined,
        RECIPIENT_FILE_REQUEST_BYTES,
        RECIPIENT_FILE_RESPONSE_BYTES,
      ),
    );
  }
  /** RFL02. The file, its parse and the variable columns the parse found. */
  async file(fileID: string, options: RequestOptions = {}): Promise<RecipientFile> {
    const path = this.#transport.v1("/recipient-files/" + segment(fileID));
    return recipientFile(
      await this.#transport.request(
        path,
        "GET",
        200,
        options,
        undefined,
        undefined,
        undefined,
        RECIPIENT_FILE_RESPONSE_BYTES,
      ),
    );
  }
  /**
   * RFL03. The stored bytes, inline and base64, under the same workspace key as the metadata.
   * The digest is answered beside them so a caller can check the bytes it got are the bytes
   * that were stored; this client does not hash them for it.
   */
  async download(
    fileID: string,
    options: RequestOptions = {},
  ): Promise<RecipientFileDownload> {
    const path = this.#transport.v1(
      "/recipient-files/" + segment(fileID) + "/download",
    );
    const answer = await this.#transport.request(
      path,
      "GET",
      200,
      options,
      undefined,
      undefined,
      undefined,
      RECIPIENT_FILE_RESPONSE_BYTES,
    );
    return recipientFileDownload(answer, fileID);
  }
  /**
   * RFL04. Records what a send would name, against one parse. Every identifier beyond the
   * parse and the channel is recorded as stated and is not resolved here.
   */
  async composeInput(
    request: RecipientInputResources,
    options: RequestOptions = {},
  ): Promise<RecipientInput> {
    check(!!request && typeof request === "object" && !Array.isArray(request));
    check(
      typeof request.parse_id === "string" &&
        request.parse_id.length >= 1 &&
        request.parse_id.length <= 64,
    );
    check(request.channel === "KAKAO" || request.channel === "RCS");
    const body: Record<string, string> = {
      parse_id: request.parse_id,
      channel: request.channel,
    };
    for (const key of resourceKeys) {
      const value = request[key];
      if (value === undefined) continue;
      check(typeof value === "string" && value.length >= 1 && value.length <= 128);
      body[key] = value;
    }
    return recipientInput(
      await this.#transport.request(
        this.#transport.v1("/recipient-file-inputs"),
        "POST",
        201,
        options,
        JSON.stringify(body),
        undefined,
        RECIPIENT_INPUT_REQUEST_BYTES,
      ),
    );
  }
  /**
   * RFL05. Rebuilds the input from the group the original send named. It spends nothing and
   * reaches no provider, and what it answers is an input: when `sendable` is false the
   * resources that are gone are named rather than dropped or substituted.
   */
  async restoreInput(
    inputID: string,
    options: RequestOptions = {},
  ): Promise<RestoredRecipientInput> {
    const path = this.#transport.v1(
      "/recipient-file-inputs/" + segment(inputID) + "/restore",
    );
    return restoredRecipientInput(
      await this.#transport.request(
        path,
        "POST",
        201,
        options,
        undefined,
        undefined,
        undefined,
        RECIPIENT_RESTORE_RESPONSE_BYTES,
      ),
    );
  }
  /** RFL06. Reads a restoration back, unchanged: restoring again would mint a new one. */
  async restore(
    restoreID: string,
    options: RequestOptions = {},
  ): Promise<RestoredRecipientInput> {
    const path = this.#transport.v1(
      "/recipient-file-restores/" + segment(restoreID),
    );
    return restoredRecipientInput(
      await this.#transport.request(
        path,
        "GET",
        200,
        options,
        undefined,
        undefined,
        undefined,
        RECIPIENT_RESTORE_RESPONSE_BYTES,
      ),
    );
  }
}
