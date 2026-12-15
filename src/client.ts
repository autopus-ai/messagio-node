import { MsgmcpApiClient } from "./api-client.js";
import type { Api } from "./api-client.js";
import { messageDetail } from "./message-detail.js";
import type { MessageDetail } from "./message-detail.js";
import type {
  ClientOptions, Composition, ExportDownload, GroupComposition, MediaAsset, Message, MessageAggregateQuery,
  MessageFilter, MessageGroup, MessageListQuery, MessageSearchQuery, MetricsWindow, QuoteInput,
  RequestOptions, SenderCreateInput, SenderQuery, SendOptions, SingleComposition, SuppressionCreateInput,
  SuppressionQuery, SuppressionReleaseInput, WalletEntriesQuery, WalletExportWindow,
} from "./types.js";
import { check } from "./validation.js";

// MsgmcpClient is the customer API-key client with the method names it has always had. Every
// method delegates to the generated operation of the same name (src/generated), so it shares
// the runtime core's behaviour: safe calls retried under the contract's rule (maxRetries 0 turns
// that off), refused redirects, per-route byte bounds, strict JSON and server error codes passed
// through. Results are the server's answer as typed by the contract; only getMessageDetail adds a
// projection.

const workbook = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" as const;

export class MsgmcpClient {
  readonly #api: MsgmcpApiClient;
  constructor(options: ClientOptions) {
    check(options && typeof options === "object");
    check(typeof options.publicBaseURL === "string" && typeof options.p5BaseURL === "string");
    check(typeof options.apiKey === "string");
    const settings = {
      publicBaseURL: options.publicBaseURL,
      p5BaseURL: options.p5BaseURL,
      apiKey: options.apiKey,
      fetch: options.fetch,
      maxRetries: options.maxRetries,
      timeoutMs: options.timeoutMs,
      totalTimeoutMs: options.totalTimeoutMs,
      retryClock: options.retryClock,
    };
    this.#api = new MsgmcpApiClient(settings);
  }
  listSuppressions(query?: SuppressionQuery, options?: RequestOptions): Promise<Api.PublicP3SuppressionListResponse> {
    return this.#api.suppressions.listSuppressions(query, options);
  }
  createSuppression(input: SuppressionCreateInput, options?: RequestOptions): Promise<Api.PublicP3SuppressionResponse> {
    return this.#api.suppressions.createSuppression(input, options);
  }
  releaseSuppression(id: string, input: SuppressionReleaseInput, options?: RequestOptions): Promise<Api.PublicP3SuppressionResponse> {
    return this.#api.suppressions.releaseSuppression(id, input, options);
  }
  async exportMessages(filter: MessageFilter, options?: RequestOptions): Promise<ExportDownload> {
    const bytes = await this.#api.messages.exportMessages(filter, options);
    return { bytes, filename: "message-results.xlsx", contentType: workbook };
  }
  async exportWalletEntries(window: WalletExportWindow, options?: RequestOptions): Promise<ExportDownload> {
    const bytes = await this.#api.billing.exportWalletEntries(window, options);
    return { bytes, filename: "wallet-ledger.xlsx", contentType: workbook };
  }
  createQuote(input: QuoteInput, options: SendOptions): Promise<Api.BillingPublicQuoteResponse> {
    return this.#api.billing.createQuote(input as Api.BillingPublicQuoteRequest, options);
  }
  listWalletEntries(query?: WalletEntriesQuery, options?: RequestOptions): Promise<Api.BillingPublicWalletEntriesResponse> {
    return this.#api.billing.listWalletEntries(query, options);
  }
  getWalletBalance(options?: RequestOptions): Promise<Api.BillingPublicWalletBalanceResponse> {
    return this.#api.billing.getWalletBalance(options);
  }
  getCurrentPricing(options?: RequestOptions): Promise<Api.BillingPublicPricingCatalogResponse> {
    return this.#api.billing.getCurrentPricing(options);
  }
  // createMedia uploads one JPEG as the multipart "media" part.
  async createMedia(bytes: Uint8Array, options: SendOptions): Promise<MediaAsset> {
    const parts = [{ name: "media", contentType: "image/jpeg", data: bytes }];
    return this.#api.messages.createMedia({ parts }, options);
  }
  getMedia(assetId: string, options?: RequestOptions): Promise<MediaAsset> {
    return this.#api.messages.getMedia(assetId, options);
  }
  preview(input: SingleComposition, options?: RequestOptions): Promise<Api.MessageCompositionPreviewResult> {
    return this.#api.messages.preview(input as Api.MessageComposition, options);
  }
  // The contract answers either send form (accept_answer); the overloads state which
  // addressing form answers which shape.
  send(input: SingleComposition, options: SendOptions): Promise<Message>;
  send(input: GroupComposition, options: SendOptions): Promise<MessageGroup>;
  async send(input: Composition, options: SendOptions): Promise<Message | MessageGroup> {
    return (await this.#api.messages.send(input as Api.MessageComposition, options)) as Message | MessageGroup;
  }
  getMessage(id: string, options?: RequestOptions): Promise<Api.MessageListDetail> {
    return this.#api.messages.getMessage(id, options);
  }
  // getMessageDetail reads the same status route as getMessage and checks the channel-aware
  // detail projection: channel, delivery classification, group linkage and, for a Kakao
  // Alimtalk row, the contract version. The body is still only its byte count.
  async getMessageDetail(id: string, options?: RequestOptions): Promise<MessageDetail> {
    return messageDetail(await this.#api.messages.getMessage(id, options));
  }
  listMessages(query?: MessageListQuery, options?: RequestOptions): Promise<Api.MessageListPage> {
    return this.#api.messages.listMessages(query, options);
  }
  // body_contains narrows the page only for a workspace that opted in to body search; any
  // other workspace is refused with body_search_not_enabled. No body is ever projected.
  searchMessages(query: MessageSearchQuery, options?: RequestOptions): Promise<Api.MessageSearchPage> {
    return this.#api.messages.searchMessages(query, options);
  }
  summarizeMessages(query: MessageFilter, options?: RequestOptions): Promise<Api.MessageSummarySummary> {
    return this.#api.messages.summarizeMessages(query, options);
  }
  messageMetrics(window: MetricsWindow, options?: RequestOptions): Promise<Api.MessageMetricsMetrics> {
    return this.#api.messages.messageMetrics(window, options);
  }
  aggregateMessages(query: MessageAggregateQuery, options?: RequestOptions): Promise<Api.MessageAggregateAggregate> {
    return this.#api.messages.aggregateMessages(query, options);
  }
  listSenders(query?: SenderQuery, options?: RequestOptions): Promise<Api.PublicP3SenderListResponse> {
    return this.#api.senders.listSenders(query, options);
  }
  createSender(input: SenderCreateInput, options?: RequestOptions): Promise<Api.PublicP3SenderResponse> {
    return this.#api.senders.createSender(input, options);
  }
  getSender(senderID: string, options?: RequestOptions): Promise<Api.PublicP3SenderResponse> {
    return this.#api.senders.getSender(senderID, options);
  }
  listSenderHistory(senderID: string, query?: SenderQuery, options?: RequestOptions): Promise<Api.PublicP3SenderHistoryResponse> {
    return this.#api.senders.listSenderHistory(senderID, query, options);
  }
}
