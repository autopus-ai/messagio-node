import { Buffer } from "node:buffer";
import { managementOptions } from "./management-request.js";
import { version } from "./member-projections.js";
import { check } from "./validation.js";
import {
  article,
  expect,
  fileLimit,
  inboxID,
  media,
  metrics,
  nonblank,
  page,
  ticket,
  validMetadata,
  type CustomerInboxArticle,
  type CustomerInboxAttachment,
  type CustomerInboxTicket,
} from "./member-customer-inbox-shape.js";
import type { MemberTransport } from "./member-transport.js";
import type { RequestOptions } from "./types.js";

export type {
  CustomerInboxMetrics,
  CustomerInboxArticle,
  CustomerInboxAttachment,
  CustomerInboxPage,
  CustomerInboxTicket,
} from "./member-customer-inbox-shape.js";
type Revision = { version: number };
type Text = Revision & { body: string };
type Upload = {
  content_type: CustomerInboxAttachment["content_type"];
  data: string;
};
export type CustomerInboxDraft = Text &
  (
    | { attachment?: Upload; attachment_id?: never }
    | { attachment?: never; attachment_id: string }
  );
export type CustomerInboxReply = Text & {
  approved: true;
  attachment_id?: string;
};

function fields(v: unknown, required: string[], optional: string[] = []) {
  check(
    v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      required.every((name) => Object.hasOwn(v, name)) &&
      Object.keys(v).every(
        (name) => required.includes(name) || optional.includes(name),
      ),
  );
}
function path(id: string) {
  check(inboxID(id));
  return "/tickets/" + id;
}
function signature(type: Upload["content_type"], bytes: Uint8Array) {
  const buf = Buffer.from(bytes);
  switch (type) {
    case "image/png":
      return buf.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    case "image/jpeg":
      return buf.subarray(0, 3).toString("hex") === "ffd8ff";
    case "application/pdf":
      return (
        buf.subarray(0, 5).toString("latin1") === "%PDF-" &&
        buf.toString("latin1").trimEnd().endsWith("%%EOF")
      );
  }
}
function upload(input: Upload) {
  fields(input, ["content_type", "data"]);
  const { content_type, data } = input;
  check(
    media(content_type) &&
      typeof data === "string" &&
      data.length <= Math.ceil(fileLimit / 3) * 4,
  );
  const bytes = Buffer.from(data, "base64");
  check(
    bytes.length <= fileLimit &&
      bytes.toString("base64") === data &&
      signature(content_type, bytes),
  );
  return { content_type, data };
}

export class MemberCustomerInbox {
  readonly #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }

  #request(suffix: string, options: RequestOptions, payload?: object) {
    managementOptions(options);
    return this.#transport.request(
      this.#transport.api("/inbox" + suffix),
      payload ? "POST" : "GET",
      200,
      options,
      payload ? JSON.stringify(payload) : undefined,
      undefined,
      1500000,
      3 * 1024 * 1024,
    );
  }
  async metrics(options: RequestOptions = {}) {
    return metrics(await this.#request("/metrics", options));
  }
  async list(options: RequestOptions = {}) {
    return page(await this.#request("", options));
  }
  async enable(options: RequestOptions = {}) {
    const result = page(await this.#request("/enable", options, {}));
    expect(result.public_id !== "");
    return result;
  }
  async disable(options: RequestOptions = {}) {
    const result = page(await this.#request("/disable", options, {}));
    expect(result.public_id === "");
    return result;
  }
  async publishArticle(
    input: Pick<CustomerInboxArticle, "title" | "body">,
    options: RequestOptions = {},
  ) {
    fields(input, ["title", "body"]);
    const { title, body } = input;
    check(nonblank(title, 120) && nonblank(body));
    return article(await this.#request("/articles", options, { title, body }));
  }
  async get(id: string, options: RequestOptions = {}) {
    return ticket(await this.#request(path(id), options), id);
  }
  async downloadAttachment(
    id: string,
    file: CustomerInboxAttachment,
    options: RequestOptions = {},
  ) {
    managementOptions(options);
    fields(file, ["id", "content_type", "size"]);
    const { id: fileID, content_type, size } = file;
    check(validMetadata({ id: fileID, content_type, size }));
    const ext = {
      "image/png": "png",
      "image/jpeg": "jpg",
      "application/pdf": "pdf",
    }[content_type];
    const result = await this.#transport.request(
      this.#transport.api("/inbox" + path(id) + "/attachments/" + fileID),
      "GET",
      200,
      options,
      undefined,
      undefined,
      undefined,
      fileLimit,
      {
        contentType: content_type,
        disposition: 'attachment; filename="attachment.' + ext + '"',
        size,
      },
    );
    expect(result instanceof Uint8Array && signature(content_type, result));
    return result;
  }
  async claim(id: string, input: Revision, options: RequestOptions = {}) {
    fields(input, ["version"]);
    return this.#change(
      id,
      "claim",
      { version: input.version },
      options,
      "ASSIGNED",
    );
  }
  async close(id: string, input: Revision, options: RequestOptions = {}) {
    fields(input, ["version"]);
    return this.#change(
      id,
      "close",
      { version: input.version },
      options,
      "CLOSED",
    );
  }
  async saveDraft(
    id: string,
    input: CustomerInboxDraft,
    options: RequestOptions = {},
  ) {
    fields(input, ["version", "body"], ["attachment_id", "attachment"]);
    const { version, body, attachment_id, attachment } = input;
    check(
      nonblank(body) &&
        (attachment_id === undefined ||
          (inboxID(attachment_id) && attachment === undefined)),
    );
    return this.#change(
      id,
      "draft",
      {
        version,
        body,
        attachment_id,
        attachment: attachment === undefined ? undefined : upload(attachment),
      },
      options,
    );
  }
  async reply(
    id: string,
    input: CustomerInboxReply,
    options: RequestOptions = {},
  ) {
    fields(input, ["version", "body", "approved"], ["attachment_id"]);
    const { version, body, attachment_id, approved } = input;
    check(
      approved === true &&
        nonblank(body) &&
        (attachment_id === undefined || inboxID(attachment_id)),
    );
    return this.#change(
      id,
      "reply",
      { version, body, attachment_id },
      options,
      "WAITING_CUSTOMER",
    );
  }
  async #change<T extends Revision>(
    id: string,
    action: string,
    payload: T,
    options: RequestOptions,
    status?: CustomerInboxTicket["status"],
  ) {
    check(
      version(payload.version) && payload.version < Number.MAX_SAFE_INTEGER,
    );
    const result = ticket(
      await this.#request(path(id) + "/" + action, options, payload),
      id,
      payload.version + 1,
    );
    expect(result.mine && (!status || result.status === status));
    return result;
  }
}
