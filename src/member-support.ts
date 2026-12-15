import { MemberTransport } from "./member-transport.js";
import { cursor, expectedVersionBody, version } from "./member-projections.js";
import {
  supportBody,
  supportContentType,
  supportFileBytes,
  supportFileLimit,
  supportHistoryPage,
  supportInquiry,
  supportInquiryPage,
  supportObjectKey,
  supportStatuses,
  supportUploadTarget,
} from "./member-support-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment } from "./validation.js";
import type { RequestOptions } from "./types.js";
import type {
  SupportArchiveInput,
  SupportAttachmentInput,
  SupportCreateInput,
  SupportHistoryPage,
  SupportHistoryQuery,
  SupportInquiry,
  SupportInquiryPage,
  SupportListQuery,
  SupportUpdateInput,
  SupportUploadRequest,
  SupportUploadTarget,
} from "./member-types.js";

// The declared bounds of the member support routes (SUP01-SUP03, SUP08-SUP12). They are the
// server's, restated so an obviously invalid request is refused before it is sent.
const listLimit = 100;
const requestBytes = 131072;

// attachmentInputs restates the declared bounds of an attachment input list: at most five
// entries, each an exact triple of a key the caller received from an upload target, one of the
// three accepted content types and the byte size of the object it uploaded. Nothing is minted
// and nothing is defaulted: an absent list stays absent from the request body.
function attachmentInputs(
  value: readonly SupportAttachmentInput[],
): SupportAttachmentInput[] {
  check(Array.isArray(value) && value.length <= supportFileLimit);
  const keys = new Set<string>();
  return value.map((entry) => {
    check(!!entry && typeof entry === "object" && !Array.isArray(entry));
    check(
      Object.keys(entry).length === 3 &&
        supportObjectKey(entry.object_key) &&
        supportContentType(entry.content_type) &&
        supportFileBytes(entry.byte_size),
    );
    // The same object submitted twice would ask the server to attach one file as two.
    check(!keys.has(entry.object_key));
    keys.add(entry.object_key);
    return {
      object_key: entry.object_key,
      content_type: entry.content_type,
      byte_size: entry.byte_size,
    };
  });
}

// MemberSupport speaks the member's own support inquiries: the live list and detail, authoring
// and editing, the member's logical archive, and the retained history read. No route in the
// family declares Idempotency-Key, so none is ever sent; the two edit routes are guarded by
// the caller's expected version instead. Operator claim and reply routes are an operator
// surface and are absent from this client.
export class MemberSupport {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async list(
    query: SupportListQuery = {},
    options: RequestOptions = {},
  ): Promise<SupportInquiryPage> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(
      Object.keys(query).every(
        (key) => key === "limit" || key === "cursor" || key === "status",
      ),
    );
    if (query.cursor !== undefined) check(cursor(query.cursor));
    if (query.status !== undefined) check(supportStatuses.includes(query.status));
    const suffix = queryString({
      limit: limitOf(query.limit, listLimit),
      cursor: query.cursor,
      status: query.status,
    });
    return supportInquiryPage(
      await this.#transport.request(
        this.#collection() + suffix,
        "GET",
        200,
        options,
      ),
      query,
    );
  }
  // SUP11: asks for one indirect upload target. The answer is exactly a content-addressed
  // object key, an https upload URL and the instant that URL stops working; no object is read
  // or written by this route. The URL is a credential: it is returned to the caller and is
  // never logged, stored or cached here, and it must not be used after expires_at - ask for a
  // new target instead. Upload the bytes to it, then submit object_key with create().
  async createUploadTarget(
    input: SupportUploadRequest,
    options: RequestOptions = {},
  ): Promise<SupportUploadTarget> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      Object.keys(input).length === 3 &&
        typeof input.digest === "string" &&
        /^[0-9a-f]{64}$/.test(input.digest) &&
        supportContentType(input.content_type) &&
        supportFileBytes(input.byte_size),
    );
    return supportUploadTarget(
      await this.#transport.request(
        this.#collection() + "/uploads",
        "POST",
        200,
        options,
        JSON.stringify({
          digest: input.digest,
          content_type: input.content_type,
          byte_size: input.byte_size,
        }),
        undefined,
        requestBytes,
      ),
    );
  }
  async create(
    input: SupportCreateInput,
    options: RequestOptions = {},
  ): Promise<SupportInquiry> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      Object.keys(input).every(
        (key) => key === "body" || key === "attachments",
      ) && supportBody(input.body),
    );
    const body: Record<string, unknown> = { body: input.body };
    if (input.attachments !== undefined)
      body.attachments = attachmentInputs(input.attachments);
    return supportInquiry(
      await this.#transport.request(
        this.#collection(),
        "POST",
        200,
        options,
        JSON.stringify(body),
        undefined,
        requestBytes,
      ),
    );
  }
  async get(
    supportID: string,
    options: RequestOptions = {},
  ): Promise<SupportInquiry> {
    return supportInquiry(
      await this.#transport.request(this.#item(supportID), "GET", 200, options),
    );
  }
  // The route accepts an edit only while the inquiry is still unassigned and in STANDBY. That
  // is the server's decision; the client carries the caller's expected version and nothing more.
  async update(
    supportID: string,
    input: SupportUpdateInput,
    options: RequestOptions = {},
  ): Promise<SupportInquiry> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      Object.keys(input).length === 2 &&
        supportBody(input.body) &&
        version(input.expected_version),
    );
    return supportInquiry(
      await this.#transport.request(
        this.#item(supportID),
        "PATCH",
        200,
        options,
        JSON.stringify({
          body: input.body,
          expected_version: input.expected_version,
        }),
        undefined,
        requestBytes,
      ),
    );
  }
  // The member's own archive. It preserves the evidence the inquiry carries and answers the
  // declared 204, so there is nothing to project.
  async archive(
    supportID: string,
    input: SupportArchiveInput,
    options: RequestOptions = {},
  ): Promise<void> {
    await this.#transport.request(
      this.#item(supportID),
      "DELETE",
      204,
      options,
      expectedVersionBody(input),
      undefined,
      requestBytes,
    );
  }
  // The retained read: the member's own archived-or-answered set, newest first. It reports the
  // server's retention reason, which the live list does not carry.
  async history(
    query: SupportHistoryQuery = {},
    options: RequestOptions = {},
  ): Promise<SupportHistoryPage> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(
      Object.keys(query).every((key) => key === "limit" || key === "cursor"),
    );
    if (query.cursor !== undefined) check(cursor(query.cursor));
    const suffix = queryString({
      limit: limitOf(query.limit, listLimit),
      cursor: query.cursor,
    });
    return supportHistoryPage(
      await this.#transport.request(
        this.#collection() + "/history" + suffix,
        "GET",
        200,
        options,
      ),
      query,
    );
  }
  #collection(): string {
    return this.#transport.api("/support");
  }
  #item(supportID: string): string {
    return this.#collection() + "/" + segment(supportID);
  }
}
