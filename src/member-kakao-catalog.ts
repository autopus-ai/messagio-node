import { MemberTransport } from "./member-transport.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment } from "./validation.js";
import {
  kakaoCategoryPage,
  kakaoFavouriteSet,
  kakaoQuickUsePage,
} from "./member-kakao-catalog-projections.js";
import {
  KAKAO_CATEGORY_CODE_PATTERN,
  KAKAO_QUICK_USE_KEYWORD_MAX,
  KAKAO_QUICK_USE_PAGE_LIMIT,
} from "./member-kakao-catalog-types.js";
import type { RequestOptions } from "./types.js";
import type {
  KakaoFavouriteSet,
  KakaoQuickUsePage,
  KakaoQuickUseQuery,
  KakaoTemplateCategoryPage,
} from "./member-kakao-catalog-types.js";

export type * from "./member-kakao-catalog-types.js";

/**
 * MemberKakaoCatalog speaks the shared Kakao catalogue: the provider-owned category list
 * (KKC01), the single shared quick-use group (KKC02) and the favourite write and delete
 * (KKC03, KKC04).
 *
 * None of this is workspace data. The categories and the quick-use rows are one shared vendor
 * catalogue every member sees, and a favourite is keyed by the account and the template alone,
 * so favouriting in one workspace is visible in every workspace the account belongs to. The
 * workspace the transport carries is the authority that admits the write, not the scope of the
 * row, and this client states that rather than implying a per-workspace favourite.
 *
 * Neither read infers an absence. `populated` distinguishes a catalogue no credential has
 * synced from a synced empty one, and `group_configured` distinguishes an unset shared group
 * identifier - the state this wave is in - from a configured group with no eligible template.
 *
 * Neither write declares an idempotency key, and neither needs one: the favourite write is an
 * upsert and its delete is idempotent, so a repeat is the same answer rather than a second
 * effect. None is sent and none is minted.
 */
export class MemberKakaoCatalog {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  /** KKC01. The route declares no query, so none is sent. */
  async categories(
    options: RequestOptions = {},
  ): Promise<KakaoTemplateCategoryPage> {
    return kakaoCategoryPage(
      await this.#transport.request(
        this.#transport.v1("/kakao/template-categories"),
        "GET",
        200,
        options,
      ),
    );
  }
  /**
   * KKC02. Eligibility is the server's: an unapproved or deleted template is never returned
   * whatever is asked for. The keyword is matched case-insensitively over the template code,
   * the display name, the vendor template name and the content, and the order is
   * updated-then-created descending; none of that is re-sorted here.
   */
  async quickUseTemplates(
    query: KakaoQuickUseQuery = {},
    options: RequestOptions = {},
  ): Promise<KakaoQuickUsePage> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    const declared = ["limit", "category_code", "keyword", "favourites_only"];
    check(Object.keys(query).every((key) => declared.includes(key)));
    if (query.category_code !== undefined)
      check(
        typeof query.category_code === "string" &&
          KAKAO_CATEGORY_CODE_PATTERN.test(query.category_code),
      );
    if (query.keyword !== undefined)
      check(
        typeof query.keyword === "string" &&
          query.keyword.length > 0 &&
          query.keyword.length <= KAKAO_QUICK_USE_KEYWORD_MAX &&
          query.keyword.isWellFormed(),
      );
    if (query.favourites_only !== undefined)
      check(typeof query.favourites_only === "boolean");
    const suffix = queryString({
      limit: limitOf(query.limit, KAKAO_QUICK_USE_PAGE_LIMIT),
      category_code: query.category_code,
      keyword: query.keyword,
      favourites_only: query.favourites_only,
    });
    return kakaoQuickUsePage(
      await this.#transport.request(
        this.#quickUse() + suffix,
        "GET",
        200,
        options,
      ),
      query.favourites_only === true,
    );
  }
  /**
   * KKC03: an upsert. Favouriting re-checks server-side that the template is still in the
   * shared group and still eligible, so a stale identifier is refused rather than stored. The
   * answer is the whole favourite set, which is why a repeat is indistinguishable from a first
   * call and needs no idempotency key.
   */
  async favourite(
    templateID: string,
    options: RequestOptions = {},
  ): Promise<KakaoFavouriteSet> {
    return kakaoFavouriteSet(
      await this.#transport.request(
        this.#favourite(templateID),
        "PUT",
        200,
        options,
      ),
    );
  }
  /**
   * KKC04: an idempotent delete. Unfavouriting a template that is not favourited is not an
   * error; the answer is the same set either way, so a caller can retry safely.
   */
  async unfavourite(
    templateID: string,
    options: RequestOptions = {},
  ): Promise<KakaoFavouriteSet> {
    return kakaoFavouriteSet(
      await this.#transport.request(
        this.#favourite(templateID),
        "DELETE",
        200,
        options,
      ),
    );
  }
  #quickUse(): string {
    return this.#transport.v1("/kakao/quick-use-templates");
  }
  #favourite(templateID: string): string {
    return this.#quickUse() + "/" + segment(templateID) + "/favorite";
  }
}
