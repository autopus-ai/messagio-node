import { MemberTransport } from "./member-transport.js";
import {
  autoReplyBody,
  bindingBody,
  contentPage,
  feedBody,
  slotSegment,
} from "./member-rcs-content-requests.js";
import { check, segment } from "./validation.js";
import { rcsBrandID } from "./member-rcs-templates-types.js";
import {
  rcsAttachmentRelease,
  rcsAutoReply,
  rcsAutoReplyDeletion,
  rcsAutoReplyPage,
  rcsContentAttachment,
  rcsFeedEntry,
  rcsFeedPage,
} from "./member-rcs-content-types.js";
import type {
  RcsAttachmentRelease,
  RcsAutoReply,
  RcsAutoReplyDeletion,
  RcsAutoReplyForm,
  RcsAutoReplyPage,
  RcsContentAssetRef,
  RcsContentAttachment,
  RcsContentPageQuery,
  RcsFeedEntry,
  RcsFeedForm,
  RcsFeedPage,
  RcsFeedPageQuery,
} from "./member-rcs-content-types.js";
import type { RequestOptions } from "./types.js";

export type * from "./member-rcs-content-types.js";

/** The declared request bound of every bodied JSON route of head 81. */
export const RCS_CONTENT_REQUEST_BYTES = 65536;
/** The declared response bound of head 81. A bounded page can exceed the envelope default. */
export const RCS_CONTENT_RESPONSE_BYTES = 4194304;

/**
 * MemberRcsContent speaks head 81's member surface: one agency's auto-replies (RCC01-RCC03),
 * one brand's news feed with its publication and retirement (RCC06-RCC10) and the release of
 * an attachment pin (RCC05 DELETE).
 *
 * Two rows of that head are absent, and neither is faked. The attachment intake (RCC04) takes
 * the image itself as the request body under its own image content type; the byte read (RCC05
 * GET) answers the image itself under the asset's mime. This client speaks JSON only - it
 * sends and accepts `application/json` and nothing else - so it can neither post those bytes
 * nor read them. What it can do it does: an attachment already stored is named by the
 * reference an auto-reply or a news entry carries, and that reference is what binds a slot
 * here, so reusing stored bytes needs no upload.
 *
 * Nothing is ever removed by this family. A deleted auto-reply and a retired feed entry stay
 * readable and terminal; deleting an auto-reply a live chatbot configuration still names is
 * refused with `content_in_use`, and writing to a retired entry with `content_conflict`.
 *
 * No route in this family declares an idempotency key, so none is sent; on an uncertain
 * outcome read the collection back rather than writing again.
 */
export class MemberRcsContent {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  /** RCC01 GET. The limit is required: the route refuses a listing that states none. */
  async listAutoReplies(connectionID: string, agencyID: string,
    query: RcsContentPageQuery, options: RequestOptions = {}): Promise<RcsAutoReplyPage> {
    const path = this.#autoReplies(connectionID, agencyID) + contentPage(query);
    return rcsAutoReplyPage(await this.#read(path, options), agencyID);
  }
  /** RCC01 POST. The keyword is unique among the agency's active auto-replies. */
  async createAutoReply(connectionID: string, agencyID: string, form: RcsAutoReplyForm,
    options: RequestOptions = {}): Promise<RcsAutoReply> {
    const path = this.#autoReplies(connectionID, agencyID);
    const answer = await this.#write(path, "POST", options, autoReplyBody(form));
    return rcsAutoReply(answer, agencyID);
  }
  /** RCC02 GET. A deleted auto-reply is still readable, with its terminal status. */
  async autoReply(connectionID: string, agencyID: string, autoReplyID: string,
    options: RequestOptions = {}): Promise<RcsAutoReply> {
    const path = this.#autoReply(connectionID, agencyID, autoReplyID);
    return rcsAutoReply(await this.#read(path, options), agencyID);
  }
  /** RCC02 PUT. The whole form is replaced; a deleted auto-reply cannot be edited. */
  async updateAutoReply(connectionID: string, agencyID: string, autoReplyID: string,
    form: RcsAutoReplyForm, options: RequestOptions = {}): Promise<RcsAutoReply> {
    const path = this.#autoReply(connectionID, agencyID, autoReplyID);
    const answer = await this.#write(path, "PUT", options, autoReplyBody(form));
    return rcsAutoReply(answer, agencyID);
  }
  /**
   * RCC02 DELETE. Terminal: the row stays readable as DELETED and there is no restore. While
   * a live chatbot configuration still names it the deletion is refused with `content_in_use`.
   */
  async deleteAutoReply(connectionID: string, agencyID: string, autoReplyID: string,
    options: RequestOptions = {}): Promise<RcsAutoReplyDeletion> {
    const path = this.#autoReply(connectionID, agencyID, autoReplyID);
    const answer = await this.#transport.request(
      path,
      "DELETE",
      200,
      options,
      undefined,
      undefined,
      undefined,
      RCS_CONTENT_RESPONSE_BYTES,
    );
    return rcsAutoReplyDeletion(answer, autoReplyID);
  }
  /**
   * RCC03. Pins stored bytes to one slot of one auto-reply. The reference comes from an
   * attachment this client read; binding a slot that already holds one mints a new pin and
   * releases the old one, which stays the only path to the old bytes.
   */
  async bindAutoReplyAttachment(connectionID: string, agencyID: string, autoReplyID: string,
    slot: number, asset: RcsContentAssetRef,
    options: RequestOptions = {}): Promise<RcsContentAttachment> {
    const path =
      this.#autoReply(connectionID, agencyID, autoReplyID) +
      "/attachments/" +
      slotSegment(slot);
    return rcsContentAttachment(
      await this.#write(path, "PUT", options, bindingBody(asset)),
    );
  }
  /** RCC06 GET. `live` narrows the page to the entries that are not retired. */
  async listNews(connectionID: string, brandID: string, query: RcsFeedPageQuery,
    options: RequestOptions = {}): Promise<RcsFeedPage> {
    const path = this.#news(connectionID, brandID, "") + contentPage(query);
    return rcsFeedPage(await this.#read(path, options), brandID);
  }
  /** RCC06 POST. A new entry is a DRAFT: it is exposed to nobody until it is published. */
  async createNewsEntry(connectionID: string, brandID: string, form: RcsFeedForm,
    options: RequestOptions = {}): Promise<RcsFeedEntry> {
    const path = this.#news(connectionID, brandID, "");
    const answer = await this.#write(path, "POST", options, feedBody(form));
    return rcsFeedEntry(answer, brandID);
  }
  /** RCC07 GET. A retired entry is still readable, with its terminal exposure. */
  async newsEntry(connectionID: string, brandID: string, feedID: string,
    options: RequestOptions = {}): Promise<RcsFeedEntry> {
    const path = this.#news(connectionID, brandID, "/" + segment(feedID));
    return rcsFeedEntry(await this.#read(path, options), brandID);
  }
  /** RCC07 PUT. Editing a retired entry is refused with `content_conflict`. */
  async updateNewsEntry(connectionID: string, brandID: string, feedID: string,
    form: RcsFeedForm, options: RequestOptions = {}): Promise<RcsFeedEntry> {
    const path = this.#news(connectionID, brandID, "/" + segment(feedID));
    const answer = await this.#write(path, "PUT", options, feedBody(form));
    return rcsFeedEntry(answer, brandID);
  }
  /** RCC08. Publishes a draft. Only a draft can be published. */
  async publishNewsEntry(connectionID: string, brandID: string, feedID: string,
    options: RequestOptions = {}): Promise<RcsFeedEntry> {
    const path = this.#news(connectionID, brandID, "/" + segment(feedID) + "/publish");
    return rcsFeedEntry(await this.#act(path, options), brandID);
  }
  /**
   * RCC09. Retires a published entry. Terminal and one-way: a retired entry stays readable
   * and never returns to live, and retiring anything else is refused with `content_conflict`.
   */
  async retireNewsEntry(connectionID: string, brandID: string, feedID: string,
    options: RequestOptions = {}): Promise<RcsFeedEntry> {
    const path = this.#news(connectionID, brandID, "/" + segment(feedID) + "/retire");
    return rcsFeedEntry(await this.#act(path, options), brandID);
  }
  /** RCC10. The same immutable pin, over one slot of one news entry. */
  async bindNewsAttachment(connectionID: string, brandID: string, feedID: string,
    slot: number, asset: RcsContentAssetRef,
    options: RequestOptions = {}): Promise<RcsContentAttachment> {
    const path =
      this.#news(connectionID, brandID, "/" + segment(feedID)) +
      "/attachments/" +
      slotSegment(slot);
    return rcsContentAttachment(
      await this.#write(path, "PUT", options, bindingBody(asset)),
    );
  }
  /**
   * RCC05 DELETE. Releases one pin. The bytes are not deleted: the released pin remains the
   * only path to them, which is why this answers the pin rather than the asset.
   */
  async releaseAttachment(connectionID: string, attachmentID: string,
    options: RequestOptions = {}): Promise<RcsAttachmentRelease> {
    const path =
      this.#connection(connectionID) +
      "/content-attachments/" +
      segment(attachmentID);
    const answer = await this.#transport.request(
      path,
      "DELETE",
      200,
      options,
      undefined,
      undefined,
      undefined,
      RCS_CONTENT_RESPONSE_BYTES,
    );
    return rcsAttachmentRelease(answer, attachmentID);
  }
  async #read(path: string, options: RequestOptions): Promise<unknown> {
    return this.#transport.request(
      path,
      "GET",
      200,
      options,
      undefined,
      undefined,
      undefined,
      RCS_CONTENT_RESPONSE_BYTES,
    );
  }
  // The two exposure transitions carry no body at all: the act is the route.
  async #act(path: string, options: RequestOptions): Promise<unknown> {
    return this.#transport.request(
      path,
      "POST",
      200,
      options,
      undefined,
      undefined,
      undefined,
      RCS_CONTENT_RESPONSE_BYTES,
    );
  }
  async #write(
    path: string,
    method: "POST" | "PUT",
    options: RequestOptions,
    body: string,
  ): Promise<unknown> {
    return this.#transport.request(
      path,
      method,
      200,
      options,
      body,
      undefined,
      RCS_CONTENT_REQUEST_BYTES,
      RCS_CONTENT_RESPONSE_BYTES,
    );
  }
  #connection(connectionID: string): string {
    return this.#transport.v1("/rcs/connections/" + segment(connectionID));
  }
  #autoReplies(connectionID: string, agencyID: string): string {
    return (
      this.#connection(connectionID) +
      "/agencies/" +
      segment(agencyID) +
      "/auto-replies"
    );
  }
  #autoReply(connectionID: string, agencyID: string, autoReplyID: string): string {
    return (
      this.#autoReplies(connectionID, agencyID) + "/" + segment(autoReplyID)
    );
  }
  #news(connectionID: string, brandID: string, suffix: string): string {
    check(rcsBrandID.test(brandID));
    return (
      this.#connection(connectionID) +
      "/brands/" +
      segment(brandID) +
      "/news" +
      suffix
    );
  }
}
