import { MemberTransport } from "./member-transport.js";
import { queryString } from "./member-query.js";
import { check, segment } from "./validation.js";
import { rcsBrandID } from "./member-rcs-templates-types.js";
import { exact } from "./member-projections.js";
import { required } from "./member-kakao-catalog-shape.js";
import {
  chatbotBody,
  fallbackBody,
  layoutBody,
} from "./member-rcs-admin-requests.js";
import {
  rcsAvailability,
  rcsChatbot,
  rcsChatbotList,
  rcsChatbotPage,
  rcsFallback,
  rcsFallbackPage,
  rcsLayout,
  rcsLayoutSurface,
  rcsStatisticKinds,
  rcsStatisticPage,
} from "./member-rcs-admin-projections.js";
import { RCS_STATISTIC_DATE } from "./member-rcs-admin-types.js";
import type { RequestOptions } from "./types.js";
import type {
  RcsAdminDeletion,
  RcsAdminPageQuery,
  RcsChatbot,
  RcsChatbotAvailability,
  RcsChatbotForm,
  RcsChatbotPage,
  RcsLayout,
  RcsLayoutInput,
  RcsLayoutSurface,
  RcsStatisticKind,
  RcsStatisticPage,
  RcsStatisticQuery,
  RcsTemplateFallback,
  RcsTemplateFallbackInput,
  RcsTemplateFallbackPage,
} from "./member-rcs-admin-types.js";

export type * from "./member-rcs-admin-types.js";
export {
  rcsChatbotStates,
  rcsProviderChatbotStates,
} from "./member-rcs-admin-projections.js";

/** The declared request bound of every bodied head-73 route. */
export const RCS_ADMIN_REQUEST_BYTES = 262144;
/**
 * MemberRcsChatbotAdmin speaks head 73's member surface: the chatbot administration rows
 * (RCA01-RCA03, RCA05), the per-brand template fallback (RCA06, RCA07), the brand layouts
 * (RCA08-RCA10) and the four daily statistics aggregates (RCA11).
 *
 * The subscription-certificate upload (RCA04) is absent. Its body is provider certificate
 * material whose accepted type set and size cap are operator configuration, and the call
 * itself needs an RBC credential this client does not carry, so no method pretends to make it.
 *
 * Approval belongs to the provider: these calls forward and record, they never decide. A
 * chatbot status outside our eleven-state vocabulary is refused as a protocol failure rather
 * than coerced. Layout validation is inert until the provider's rules are fetched, and the
 * surface read carries that state as `rules_fetched`.
 *
 * No route in this family declares an idempotency key, so none is sent and no uncertain
 * outcome is retried: read the collection back instead.
 */
export class MemberRcsChatbotAdmin {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  /** RCA01 GET. The limit is required: a listing with none cannot be answered. */
  async listChatbots(
    connectionID: string,
    brand: string,
    query: RcsAdminPageQuery,
    options: RequestOptions = {},
  ): Promise<RcsChatbotPage> {
    const path = this.#path(connectionID, brand, "/chatbot-admin") + this.#page(query);
    return rcsChatbotPage(
      await this.#transport.request(path, "GET", 200, options),
      brand,
    );
  }
  /** RCA01 POST. The provider decides approval; the states it reports arrive back here. */
  async createChatbots(
    connectionID: string,
    brand: string,
    forms: readonly RcsChatbotForm[],
    options: RequestOptions = {},
  ): Promise<readonly RcsChatbot[]> {
    check(Array.isArray(forms) && forms.length > 0);
    const body = JSON.stringify({ chatbots: forms.map(chatbotBody) });
    const path = this.#path(connectionID, brand, "/chatbot-admin");
    return rcsChatbotList(await this.#write(path, "POST", options, body), brand);
  }
  /** RCA02 PUT. The whole form is replaced; the chatbot id is the path's. */
  async updateChatbot(
    connectionID: string,
    brand: string,
    chatbotID: string,
    form: RcsChatbotForm,
    options: RequestOptions = {},
  ): Promise<RcsChatbot> {
    const path = this.#chatbot(connectionID, brand, chatbotID);
    const body = JSON.stringify(chatbotBody(form));
    return rcsChatbot(await this.#write(path, "PUT", options, body), brand);
  }
  /** RCA02 DELETE. The answer names the chatbot that was removed. */
  async deleteChatbot(connectionID: string, brand: string, chatbotID: string,
    options: RequestOptions = {}): Promise<RcsAdminDeletion> {
    return this.#delete(this.#chatbot(connectionID, brand, chatbotID), options);
  }
  /** RCA03. Withdrawing a submission is forwarded, and the provider's state comes back. */
  async cancelChatbotApproval(connectionID: string, brand: string, chatbotID: string,
    options: RequestOptions = {}): Promise<RcsChatbot> {
    const path = this.#chatbot(connectionID, brand, chatbotID) + "/cancel-approval";
    return rcsChatbot(
      await this.#transport.request(path, "POST", 200, options),
      brand,
    );
  }
  /** RCA05. Three answers, not two: elsewhere is refused for a different reason than ours. */
  async chatbotAvailability(connectionID: string, brand: string, chatbotID: string,
    options: RequestOptions = {}): Promise<RcsChatbotAvailability> {
    const path = this.#chatbot(connectionID, brand, chatbotID) + "/availability";
    return rcsAvailability(await this.#transport.request(path, "GET", 200, options));
  }
  /** RCA06. One page of the brand's stored fallbacks. */
  async listTemplateFallbacks(
    connectionID: string,
    brand: string,
    query: RcsAdminPageQuery,
    options: RequestOptions = {},
  ): Promise<RcsTemplateFallbackPage> {
    const path = this.#path(connectionID, brand, "/template-fallbacks") + this.#page(query);
    return rcsFallbackPage(
      await this.#transport.request(path, "GET", 200, options),
      brand,
    );
  }
  /** RCA07 GET. `advertising` is the fail-closed decision, not the raw flag. */
  async templateFallback(connectionID: string, brand: string, messagebaseID: string,
    options: RequestOptions = {}): Promise<RcsTemplateFallback> {
    const path = this.#fallback(connectionID, brand, messagebaseID);
    return rcsFallback(await this.#transport.request(path, "GET", 200, options), brand);
  }
  /** RCA07 PUT. The advertiser name and both unsubscribe halves are required here. */
  async replaceTemplateFallback(
    connectionID: string,
    brand: string,
    messagebaseID: string,
    input: RcsTemplateFallbackInput,
    options: RequestOptions = {},
  ): Promise<RcsTemplateFallback> {
    const path = this.#fallback(connectionID, brand, messagebaseID);
    const body = JSON.stringify(fallbackBody(input));
    return rcsFallback(await this.#write(path, "PUT", options, body), brand);
  }
  /** RCA08 GET. `rules_fetched` is the inert-validation state, read rather than inferred. */
  async listLayouts(connectionID: string, brand: string,
    options: RequestOptions = {}): Promise<RcsLayoutSurface> {
    const path = this.#path(connectionID, brand, "/brand-layouts");
    return rcsLayoutSurface(await this.#transport.request(path, "GET", 200, options));
  }
  /** RCA08 POST. While the provider rules are unfetched the arrangement is not validated. */
  async createLayout(connectionID: string, brand: string, input: RcsLayoutInput,
    options: RequestOptions = {}): Promise<RcsLayout> {
    const path = this.#path(connectionID, brand, "/brand-layouts");
    return rcsLayout(await this.#write(path, "POST", options, JSON.stringify(layoutBody(input))));
  }
  /** RCA09 PUT. */
  async updateLayout(
    connectionID: string,
    brand: string,
    layoutID: string,
    input: RcsLayoutInput,
    options: RequestOptions = {},
  ): Promise<RcsLayout> {
    const path = this.#layout(connectionID, brand, layoutID);
    return rcsLayout(await this.#write(path, "PUT", options, JSON.stringify(layoutBody(input))));
  }
  /** RCA09 DELETE. */
  async deleteLayout(connectionID: string, brand: string, layoutID: string,
    options: RequestOptions = {}): Promise<RcsAdminDeletion> {
    return this.#delete(this.#layout(connectionID, brand, layoutID), options);
  }
  /** RCA10. The usage toggle is its own route and its own write. */
  async setLayoutUsage(
    connectionID: string,
    brand: string,
    layoutID: string,
    inUse: boolean,
    options: RequestOptions = {},
  ): Promise<RcsLayout> {
    check(typeof inUse === "boolean");
    const path = this.#layout(connectionID, brand, layoutID) + "/usage";
    return rcsLayout(
      await this.#write(path, "PUT", options, JSON.stringify({ in_use: inUse })),
    );
  }
  /** RCA11. The rows carry the provider's sentinels and nothing rewrites them. */
  async statistics(
    connectionID: string,
    brand: string,
    kind: RcsStatisticKind,
    query: RcsStatisticQuery,
    options: RequestOptions = {},
  ): Promise<RcsStatisticPage> {
    check(!!rcsStatisticKinds[kind]);
    check(!!query && typeof query === "object" && !Array.isArray(query));
    for (const value of [query.start_date, query.end_date])
      check(typeof value === "string" && RCS_STATISTIC_DATE.test(value));
    check(query.start_date <= query.end_date);
    check(typeof query.group_id === "string" && query.group_id.length > 0);
    if (query.chatbot_id !== undefined)
      check(typeof query.chatbot_id === "string" && query.chatbot_id.length > 0);
    const path =
      this.#path(connectionID, brand, "/rcs-statistics/" + segment(kind)) +
      queryString({
        start_date: query.start_date,
        end_date: query.end_date,
        group_id: query.group_id,
        chatbot_id: query.chatbot_id,
      });
    return rcsStatisticPage(
      await this.#transport.request(path, "GET", 200, options),
      brand,
    );
  }
  // Both deletions answer the id they removed, so a repeat is legible rather than silent.
  async #delete(path: string, options: RequestOptions): Promise<RcsAdminDeletion> {
    const row = exact(
      await this.#transport.request(path, "DELETE", 200, options),
      ["deleted"],
    );
    return { deleted: required(row.deleted) };
  }
  #page(query: RcsAdminPageQuery): string {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(Number.isInteger(query.limit) && query.limit >= 1);
    if (query.offset !== undefined)
      check(Number.isInteger(query.offset) && query.offset >= 0);
    return queryString({ offset: query.offset, limit: query.limit });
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
      RCS_ADMIN_REQUEST_BYTES,
    );
  }
  // Every row is parented by the exact NORMAL connection and the exact brand it administers.
  #path(connectionID: string, brand: string, suffix: string): string {
    check(rcsBrandID.test(brand));
    return this.#transport.v1(
      "/rcs/connections/" + segment(connectionID) + "/brands/" + segment(brand) + suffix,
    );
  }
  #chatbot(connectionID: string, brand: string, chatbotID: string): string {
    return this.#path(connectionID, brand, "/chatbot-admin/" + segment(chatbotID));
  }
  #fallback(connectionID: string, brand: string, messagebaseID: string): string {
    return this.#path(connectionID, brand, "/template-fallbacks/" + segment(messagebaseID));
  }
  #layout(connectionID: string, brand: string, layoutID: string): string {
    return this.#path(connectionID, brand, "/brand-layouts/" + segment(layoutID));
  }
}
