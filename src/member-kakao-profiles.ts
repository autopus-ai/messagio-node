import { MemberTransport } from "./member-transport.js";
import {
  groupAssignment,
  groupAssignmentPage,
  identifier,
  pageQuery,
  version,
} from "./member-projections.js";
import {
  kakaoAttempt,
  kakaoChannel,
  kakaoPageLimit,
  kakaoProfile,
  kakaoProfilePage,
  kakaoRequestBytes,
} from "./member-kakao-profiles-types.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  KakaoGroupAssignInput,
  KakaoGroupAssignment,
  KakaoGroupAssignmentPage,
  KakaoGroupAssignmentQuery,
  KakaoGroupReleaseInput,
} from "./member-types.js";
import type {
  KakaoChallengeInput,
  KakaoProfile,
  KakaoProfilePage,
  KakaoProfileQuery,
  KakaoProfileResult,
  KakaoRegisterInput,
} from "./member-kakao-profiles-types.js";

export type * from "./member-kakao-profiles-types.js";

// MemberKakaoProfiles speaks the Kakao profile family: the registration handshake the member
// drives (KKP01/KKP02), the profile reads (KKP03/KKP04) and the group assignments
// (KKP05-KKP07). Registration is a two-step exchange whose token is issued by the KakaoTalk
// console and supplied by the caller; this client never mints or guesses one.
export class MemberKakaoProfiles {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // KKP01 declares Idempotency-Key, so the caller's own key is required.
  async createChallenge(
    input: KakaoChallengeInput,
    options: SendOptions,
  ): Promise<KakaoProfileResult> {
    check(visible(options?.idempotencyKey, 128));
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      Object.keys(input).length === 3 &&
        kakaoChannel(input.channel_id) &&
        typeof input.phone === "string" &&
        /^010[0-9]{8}$/.test(input.phone) &&
        typeof input.category_code === "string" &&
        /^[0-9]{1,32}$/.test(input.category_code),
    );
    return kakaoAttempt(
      await this.#transport.request(
        this.#transport.v1("/kakao/profile-challenges"),
        "POST",
        200,
        options,
        JSON.stringify({
          channel_id: input.channel_id,
          phone: input.phone,
          category_code: input.category_code,
        }),
        options?.idempotencyKey,
        kakaoRequestBytes,
      ),
    );
  }
  // KKP02 completes the challenge with the token the KakaoTalk console issued to the member.
  async register(
    input: KakaoRegisterInput,
    options: SendOptions,
  ): Promise<KakaoProfileResult> {
    check(visible(options?.idempotencyKey, 128));
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      Object.keys(input).length === 2 &&
        identifier(input.challenge_id) &&
        visible(input.token, 128),
    );
    return kakaoAttempt(
      await this.#transport.request(
        this.#profiles(),
        "POST",
        200,
        options,
        JSON.stringify({
          challenge_id: input.challenge_id,
          token: input.token,
        }),
        options?.idempotencyKey,
        kakaoRequestBytes,
      ),
    );
  }
  async list(
    query: KakaoProfileQuery = {},
    options: RequestOptions = {},
  ): Promise<KakaoProfilePage> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(
      Object.keys(query).every((key) => key === "limit" || key === "after_id"),
    );
    if (query.after_id !== undefined) check(identifier(query.after_id));
    const suffix = queryString({
      limit: limitOf(query.limit, kakaoPageLimit),
      after_id: query.after_id,
    });
    return kakaoProfilePage(
      await this.#transport.request(
        this.#profiles() + suffix,
        "GET",
        200,
        options,
      ),
      query,
    );
  }
  async get(
    profileID: string,
    options: RequestOptions = {},
  ): Promise<KakaoProfile> {
    return kakaoProfile(
      await this.#transport.request(
        this.#profiles() + "/" + segment(profileID),
        "GET",
        200,
        options,
      ),
    );
  }
  async assignGroup(
    profileID: string,
    input: KakaoGroupAssignInput,
    options: SendOptions,
  ): Promise<KakaoGroupAssignment> {
    check(
      input &&
        typeof input === "object" &&
        Object.keys(input).length === 1 &&
        identifier(input.group_id) &&
        visible(options?.idempotencyKey, 128),
    );
    return groupAssignment(
      await this.#transport.request(
        this.#assignments(profileID),
        "POST",
        200,
        options,
        JSON.stringify({ group_id: input.group_id }),
        options?.idempotencyKey,
      ),
      profileID,
      input.group_id,
    );
  }
  async releaseGroup(
    profileID: string,
    groupID: string,
    input: KakaoGroupReleaseInput,
    options: SendOptions,
  ): Promise<KakaoGroupAssignment> {
    check(
      input &&
        typeof input === "object" &&
        Object.keys(input).length === 1 &&
        version(input.version) &&
        visible(options?.idempotencyKey, 128),
    );
    return groupAssignment(
      await this.#transport.request(
        this.#assignments(profileID) + "/" + segment(groupID) + "/release",
        "POST",
        200,
        options,
        JSON.stringify({ version: input.version }),
        options?.idempotencyKey,
      ),
      profileID,
      groupID,
    );
  }
  async listGroupAssignments(
    profileID: string,
    query: KakaoGroupAssignmentQuery = {},
    options: RequestOptions = {},
  ): Promise<KakaoGroupAssignmentPage> {
    const suffix = pageQuery(query, "after_group_id", kakaoPageLimit);
    return groupAssignmentPage(
      await this.#transport.request(
        this.#assignments(profileID) + suffix,
        "GET",
        200,
        options,
      ),
      profileID,
      query,
    );
  }
  #profiles(): string {
    return this.#transport.v1("/kakao/profiles");
  }
  #assignments(profileID: string): string {
    return this.#profiles() + "/" + segment(profileID) + "/group-assignments";
  }
}
