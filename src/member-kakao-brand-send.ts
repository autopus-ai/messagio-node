import { MemberTransport } from "./member-transport.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import { closed } from "./member-message-groups-types.js";
import { fail } from "./member-alimtalk-shape.js";
import { groupBody, sendBody } from "./member-kakao-brand-send-requests.js";
import {
  brandGroupDetail,
  brandMessage,
  groupPage,
  groupResult,
  messagePage,
  sendResult,
} from "./member-kakao-brand-send-projections.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  BrandMessage,
  BrandMessageGroupDetail,
  BrandMessageGroupInput,
  BrandMessageGroupPage,
  BrandMessageGroupResult,
  BrandMessageListQuery,
  BrandMessagePage,
  BrandMessageSendInput,
  BrandMessageSendResult,
} from "./member-kakao-brand-send-types.js";

export type * from "./member-kakao-brand-send-types.js";

// The declared body ceilings of KBS01 and KBS04, and a response ceiling large enough for a full
// page or a 1000-message group detail at its declared maxima.
const sendBodyBytes = 16384;
const groupBodyBytes = 1 << 20;
const maximumResponseBytes = 1 << 20;

// MemberKakaoBrandMessages speaks the head-105 Kakao brand message send (KKO-013). Both writes
// spend money: each accepted message holds one unit that is captured only on a confirmed
// delivery. They carry the caller's own idempotency key and are never retried here, so a repeat
// is the caller's deliberate replay. Accepted is not delivered, and a local run proves no real
// provider delivery.
export class MemberKakaoBrandMessages {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async send(input: BrandMessageSendInput, options: SendOptions): Promise<BrandMessageSendResult> {
    check(visible(options?.idempotencyKey, 128));
    const body = sendBody(input);
    return sendResult(
      await this.#transport.request(
        this.#transport.v1("/kakao/brand-messages"), "POST", 202, options, body,
        options.idempotencyKey, sendBodyBytes,
      ),
    );
  }
  async list(query: BrandMessageListQuery = {}, options: RequestOptions = {}): Promise<BrandMessagePage> {
    return messagePage(await this.#read("/kakao/brand-messages" + this.#page(query), options));
  }
  async get(messageID: string, options: RequestOptions = {}): Promise<BrandMessage> {
    const id = segment(messageID);
    const answer = brandMessage(await this.#read("/kakao/brand-messages/" + id, options));
    // The read answers the message it was addressed to, never another.
    return answer.message_id === messageID ? answer : fail();
  }
  async createGroup(input: BrandMessageGroupInput, options: SendOptions): Promise<BrandMessageGroupResult> {
    check(visible(options?.idempotencyKey, 128));
    const body = groupBody(input);
    return groupResult(
      await this.#transport.request(
        this.#transport.v1("/kakao/brand-message-groups"), "POST", 202, options, body,
        options.idempotencyKey, groupBodyBytes,
      ),
    );
  }
  async listGroups(query: BrandMessageListQuery = {}, options: RequestOptions = {}): Promise<BrandMessageGroupPage> {
    return groupPage(await this.#read("/kakao/brand-message-groups" + this.#page(query), options));
  }
  async getGroup(groupID: string, options: RequestOptions = {}): Promise<BrandMessageGroupDetail> {
    const id = segment(groupID);
    return brandGroupDetail(await this.#read("/kakao/brand-message-groups/" + id, options), groupID);
  }
  #page(query: BrandMessageListQuery): string {
    const row = closed(query, [], ["limit", "cursor"]);
    if (row.cursor !== undefined) check(visible(row.cursor, 256));
    return queryString({ limit: limitOf(row.limit, 100), cursor: row.cursor as string | undefined });
  }
  async #read(suffix: string, options: RequestOptions): Promise<unknown> {
    return this.#transport.request(
      this.#transport.v1(suffix), "GET", 200, options, undefined, undefined, undefined,
      maximumResponseBytes,
    );
  }
}
