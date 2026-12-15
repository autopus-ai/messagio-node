import { MemberTransport } from "./member-transport.js";
import { queryString } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import {
  rcsBrandID, rcsCardTypes, rcsFail, rcsOperations, rcsPageQuery, rcsPathID, rcsProducts,
  rcsProviderID, rcsServices, rcsTemplateID, rcsText,
} from "./member-rcs-templates-types.js";
import {
  rcsDetail, rcsFormDetail, rcsFormSummary, rcsLogo, rcsPage, rcsSummary,
} from "./member-rcs-templates-catalog-types.js";
import { rcsAttempt, rcsBinding } from "./member-rcs-templates-command-types.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  RcsTemplateCommonQuery, RcsTemplateFormLogo, RcsTemplateFormQuery, RcsTemplatePageQuery,
} from "./member-rcs-templates-types.js";
import type {
  RcsTemplateCommonDetail, RcsTemplateCommonPage, RcsTemplateDetail, RcsTemplateFormDetail,
  RcsTemplateFormPage, RcsTemplatePage,
} from "./member-rcs-templates-catalog-types.js";
import type {
  RcsTemplateAttempt, RcsTemplateCommand, RcsTemplateFileBinding,
} from "./member-rcs-templates-command-types.js";

export type * from "./member-rcs-templates-types.js";
export type * from "./member-rcs-templates-catalog-types.js";
export type * from "./member-rcs-templates-command-types.js";

// MemberRcsTemplates covers the member RCS template routes that declare a closed projection.
// RTM11 (raw image upload) is deliberately absent: its request is opaque file bytes, which no
// closed public request type can describe.
export class MemberRcsTemplates {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // Every route is parented by the exact NORMAL connection and its exact brand.
  #path(connectionID: string, brand: string, suffix: string): string {
    check(rcsBrandID.test(brand));
    return this.#transport.v1(
      "/rcs/connections/" + segment(connectionID) + "/brands/" + segment(brand) + suffix,
    );
  }
  // RTM01
  async listTemplates(
    connectionID: string,
    brand: string,
    query: RcsTemplatePageQuery = {},
    options: RequestOptions = {},
  ): Promise<RcsTemplatePage> {
    const window = rcsPageQuery(query, []);
    const path = this.#path(connectionID, brand, "/templates") + queryString(window);
    const row = rcsPage(
      await this.#transport.request(path, "GET", 200, options),
      "templates",
      window.offset,
      window.limit,
    );
    row.templates = (row.templates as unknown[]).map((item) => rcsSummary(item, brand));
    return row as unknown as RcsTemplatePage;
  }
  // RTM02
  async getTemplate(
    connectionID: string,
    brand: string,
    messagebaseID: string,
    options: RequestOptions = {},
  ): Promise<RcsTemplateDetail> {
    check(rcsTemplateID.test(messagebaseID));
    const path = this.#path(connectionID, brand, "/templates/" + segment(messagebaseID));
    return rcsDetail(
      await this.#transport.request(path, "GET", 200, options),
      brand,
      messagebaseID,
      false,
    );
  }
  // RTM03
  async listCommonFormats(
    connectionID: string,
    brand: string,
    query: RcsTemplateCommonQuery = {},
    options: RequestOptions = {},
  ): Promise<RcsTemplateCommonPage> {
    const window = rcsPageQuery(query, ["product_code", "card_type"]);
    if (query.product_code !== undefined) check(rcsProducts.includes(query.product_code));
    if (query.card_type !== undefined) check(rcsCardTypes.includes(query.card_type));
    const path =
      this.#path(connectionID, brand, "/template-common-formats") +
      queryString({
        ...window,
        product_code: query.product_code,
        card_type: query.card_type,
      });
    const row = rcsPage(
      await this.#transport.request(path, "GET", 200, options),
      "formats",
      window.offset,
      window.limit,
    );
    row.formats = (row.formats as unknown[]).map((item) => rcsSummary(item, "common", undefined, true));
    return row as unknown as RcsTemplateCommonPage;
  }
  // RTM04
  async getCommonFormat(
    connectionID: string,
    brand: string,
    messagebaseID: string,
    options: RequestOptions = {},
  ): Promise<RcsTemplateCommonDetail> {
    check(rcsProviderID.test(messagebaseID));
    const path = this.#path(
      connectionID,
      brand,
      "/template-common-formats/" + segment(messagebaseID),
    );
    return rcsDetail(
      await this.#transport.request(path, "GET", 200, options),
      "common",
      messagebaseID,
      true,
    ) as RcsTemplateCommonDetail;
  }
  // RTM05
  async listForms(
    connectionID: string,
    brand: string,
    query: RcsTemplateFormQuery = {},
    options: RequestOptions = {},
  ): Promise<RcsTemplateFormPage> {
    const window = rcsPageQuery(query, [
      "card_type",
      "biz_condition",
      "biz_category",
      "biz_service",
    ]);
    if (query.card_type !== undefined) check(rcsCardTypes.includes(query.card_type));
    if (query.biz_service !== undefined) check(rcsServices.includes(query.biz_service));
    for (const value of [query.biz_condition, query.biz_category])
      if (value !== undefined) check(rcsText(value, 200));
    const path =
      this.#path(connectionID, brand, "/template-forms") +
      queryString({
        ...window,
        card_type: query.card_type,
        biz_condition: query.biz_condition,
        biz_category: query.biz_category,
        biz_service: query.biz_service,
      });
    const row = rcsPage(
      await this.#transport.request(path, "GET", 200, options),
      "forms",
      window.offset,
      window.limit,
    );
    row.forms = (row.forms as unknown[]).map((item) => rcsFormSummary(item));
    return row as unknown as RcsTemplateFormPage;
  }
  // RTM06
  async getForm(
    connectionID: string,
    brand: string,
    formID: string,
    options: RequestOptions = {},
  ): Promise<RcsTemplateFormDetail> {
    check(rcsTemplateID.test(formID));
    const path = this.#path(connectionID, brand, "/template-forms/" + segment(formID));
    return rcsFormDetail(await this.#transport.request(path, "GET", 200, options), formID);
  }
  // RTM07: the logo read returns closed logo metadata; provider URLs are absent by design.
  async listFormLogos(
    connectionID: string,
    brand: string,
    formID: string,
    options: RequestOptions = {},
  ): Promise<readonly RcsTemplateFormLogo[]> {
    check(rcsTemplateID.test(formID));
    const path = this.#path(connectionID, brand, "/template-forms/" + segment(formID) + "/logo");
    const value = await this.#transport.request(path, "GET", 200, options);
    if (!Array.isArray(value) || (value as unknown[]).length > 1000) rcsFail();
    const seen = new Set<string>();
    return (value as unknown[]).map((item) => {
      const one = rcsLogo(item);
      if (seen.has(one.id)) rcsFail();
      seen.add(one.id);
      return one;
    });
  }
  // RTM08: the command and the Idempotency-Key are the caller's. A newly observed rejection
  // arrives through the error envelope, so a submission result is UNKNOWN or SUCCEEDED.
  async submitOperation(
    connectionID: string,
    brand: string,
    command: RcsTemplateCommand,
    options: SendOptions,
  ): Promise<RcsTemplateAttempt> {
    check(
      command &&
        typeof command === "object" &&
        Object.keys(command).length === 2 &&
        rcsOperations.includes(command.operation) &&
        Object.hasOwn(command, command.operation),
    );
    check(visible(options?.idempotencyKey, 128));
    const { idempotencyKey, ...rest } = options;
    const path = this.#path(connectionID, brand, "/template-operations");
    return rcsAttempt(
      await this.#transport.request(
        path,
        "POST",
        200,
        rest,
        JSON.stringify(command),
        idempotencyKey,
      ),
      brand,
      { rejected: false, replayed: false },
    );
  }
  // RTM09: the authoritative attempt read always reports replayed evidence.
  async getOperation(
    connectionID: string,
    brand: string,
    attemptID: string,
    options: RequestOptions = {},
  ): Promise<RcsTemplateAttempt> {
    check(rcsPathID.test(attemptID));
    const path = this.#path(connectionID, brand, "/template-operations/" + segment(attemptID));
    return rcsAttempt(await this.#transport.request(path, "GET", 200, options), brand, {
      rejected: true,
      replayed: true,
    });
  }
  // RTM10: the read-only key lookup carries the caller's key in the header and no query. It
  // resolves an uncertain submission without repeating it.
  async lookupOperation(
    connectionID: string,
    brand: string,
    options: SendOptions,
  ): Promise<RcsTemplateAttempt> {
    check(visible(options?.idempotencyKey, 128));
    const { idempotencyKey, ...rest } = options;
    const path = this.#path(connectionID, brand, "/template-operation-lookups");
    return rcsAttempt(
      await this.#transport.request(path, "GET", 200, rest, undefined, idempotencyKey),
      brand,
      { rejected: true, replayed: true },
    );
  }
  // RTM12
  async getFile(
    connectionID: string,
    brand: string,
    fileID: string,
    options: RequestOptions = {},
  ): Promise<RcsTemplateFileBinding> {
    check(rcsPathID.test(fileID));
    const path = this.#path(connectionID, brand, "/template-files/" + segment(fileID));
    return rcsBinding(
      await this.#transport.request(path, "GET", 200, options),
      brand,
      fileID,
      false,
    );
  }
  // RTM13: local retirement only, and this route declares no Idempotency-Key, so none is
  // accepted or sent.
  async retireFile(
    connectionID: string,
    brand: string,
    fileID: string,
    options: RequestOptions = {},
  ): Promise<RcsTemplateFileBinding> {
    check(rcsPathID.test(fileID));
    const path = this.#path(connectionID, brand, "/template-files/" + segment(fileID));
    return rcsBinding(
      await this.#transport.request(path, "DELETE", 200, options),
      brand,
      fileID,
      true,
    );
  }
}
