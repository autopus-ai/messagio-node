import { MemberTransport } from "./member-transport.js";
import { exact } from "./member-projections.js";
import { count } from "./member-kakao-catalog-shape.js";
import { KAKAO_CATALOG_REQUEST_BYTES } from "./member-kakao-catalog-types.js";
import { check, segment } from "./validation.js";
import { KAKAO_BROADCAST_START_INSTANT } from "./member-kakao-broadcast-types.js";
import {
  broadcastOutcome,
  broadcastProjection,
  broadcastRow,
  kakaoSendGroup,
} from "./member-kakao-broadcast-projections.js";
import type { RequestOptions } from "./types.js";
import type {
  KakaoBroadcast,
  KakaoBroadcastBubbleFormat,
  KakaoBroadcastEstimate,
  KakaoBroadcastEstimateQuery,
  KakaoBroadcastOutcome,
  KakaoBroadcastProjection,
  KakaoBroadcastRequest,
  KakaoSendGroup,
} from "./member-kakao-broadcast-types.js";

export type * from "./member-kakao-broadcast-types.js";

const formats: Record<string, true> = {
  TEXT: true,
  IMAGE: true,
  WIDE: true,
  WIDE_ITEM_LIST: true,
  CAROUSEL_FEED: true,
};


// The two input validations this client owns. The instant's meaning is the vendor's; only its
// fourteen-digit shape is ours, and a broadcast of nothing is not a broadcast.
function scheduled(profileID: string, startInstant: string, total: unknown): void {
  check(typeof profileID === "string" && profileID.length > 0);
  check(typeof startInstant === "string" && KAKAO_BROADCAST_START_INSTANT.test(startInstant));
  check(Number.isSafeInteger(total) && Number(total) >= 1);
}

/**
 * MemberKakaoBroadcast speaks head 72's broadcast half: the estimate query (KBF06), the
 * scheduled broadcast request (KBF01), the broadcast read (KBF02), pause, resume and terminate
 * (KBF03-KBF05), and the Kakao send-group dispatch-now claim and cancellation (KBF07, KBF08).
 *
 * There is no immediate-broadcast method, and the request type cannot express one: a broadcast
 * is schedule-only, so an immediate send is not a call this client can make.
 *
 * The provider's status is authoritative. Pause, resume and terminate answer with the state the
 * vendor reported, and this client records it rather than assuming the transition happened.
 *
 * No route in this family declares an idempotency key, so none is sent or minted, and no
 * uncertain outcome is retried: read the broadcast back with `get` instead of asking again.
 */
export class MemberKakaoBroadcast {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  /** KBF06: the expected count and the estimated duration, both the vendor's to answer. */
  async estimate(
    query: KakaoBroadcastEstimateQuery,
    options: RequestOptions = {},
  ): Promise<KakaoBroadcastEstimate> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(Object.keys(query).length === 3);
    scheduled(query.profile_id, query.start_instant, query.total);
    const row = exact(
      await this.#post("/kakao/broadcast-estimates", options, {
        profile_id: query.profile_id,
        start_instant: query.start_instant,
        total: query.total,
      }),
      ["expected_count", "estimated_duration_seconds"],
    );
    return {
      expected_count: count(row.expected_count),
      estimated_duration_seconds: count(row.estimated_duration_seconds),
    };
  }
  /**
   * KBF01: schedules one broadcast. It is pre-charged, so the answer carries the
   * reconciliation of that charge alongside the stored broadcast.
   */
  async schedule(
    request: KakaoBroadcastRequest,
    options: RequestOptions = {},
  ): Promise<KakaoBroadcastOutcome> {
    check(!!request && typeof request === "object" && !Array.isArray(request));
    check(Object.keys(request).length === 5);
    scheduled(request.profile_id, request.start_instant, request.total);
    check(typeof request.template_id === "string" && request.template_id.length > 0);
    check(!!formats[request.bubble_format as KakaoBroadcastBubbleFormat]);
    return broadcastOutcome(
      await this.#post("/kakao/broadcasts", options, {
        profile_id: request.profile_id,
        template_id: request.template_id,
        bubble_format: request.bubble_format,
        start_instant: request.start_instant,
        total: request.total,
      }),
    );
  }
  /** KBF02: the reader's view, carrying the prefixed group id and the derived total. */
  async get(
    broadcastID: string,
    options: RequestOptions = {},
  ): Promise<KakaoBroadcastProjection> {
    return broadcastProjection(
      await this.#transport.request(this.#broadcast(broadcastID), "GET", 200, options),
    );
  }
  /** KBF03. Only a sending broadcast pauses; the vendor's answer is what is recorded. */
  async pause(broadcastID: string, options: RequestOptions = {}): Promise<KakaoBroadcast> {
    return this.#act(broadcastID, "/pause", options);
  }
  /** KBF04. Only a paused broadcast resumes. */
  async resume(broadcastID: string, options: RequestOptions = {}): Promise<KakaoBroadcast> {
    return this.#act(broadcastID, "/resume", options);
  }
  /** KBF05. Terminating is irreversible and refunds what was not sent. */
  async terminate(broadcastID: string, options: RequestOptions = {}): Promise<KakaoBroadcast> {
    return this.#act(broadcastID, "/termination", options);
  }
  /** KBF07: claims one Kakao send group for immediate dispatch and spends its deduction. */
  async dispatchGroupNow(
    groupID: string,
    options: RequestOptions = {},
  ): Promise<KakaoSendGroup> {
    return kakaoSendGroup(
      await this.#transport.request(
        this.#group(groupID) + "/dispatch-now",
        "POST",
        200,
        options,
      ),
      groupID,
    );
  }
  /** KBF08: cancels one Kakao send group; the refund owner is decided server-side. */
  async cancelGroup(groupID: string, options: RequestOptions = {}): Promise<KakaoSendGroup> {
    return kakaoSendGroup(
      await this.#transport.request(
        this.#group(groupID) + "/cancellation",
        "POST",
        200,
        options,
      ),
      groupID,
    );
  }
  async #act(
    broadcastID: string,
    suffix: string,
    options: RequestOptions,
  ): Promise<KakaoBroadcast> {
    return broadcastRow(
      await this.#transport.request(
        this.#broadcast(broadcastID) + suffix,
        "POST",
        200,
        options,
      ),
    );
  }
  async #post(
    suffix: string,
    options: RequestOptions,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    return this.#transport.request(
      this.#transport.v1(suffix),
      "POST",
      200,
      options,
      JSON.stringify(body),
      undefined,
      KAKAO_CATALOG_REQUEST_BYTES,
    );
  }
  #broadcast(broadcastID: string): string {
    return this.#transport.v1("/kakao/broadcasts/") + segment(broadcastID);
  }
  #group(groupID: string): string {
    return this.#transport.v1("/kakao/send-groups/") + segment(groupID);
  }
}
