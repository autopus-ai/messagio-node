import { MemberTransport } from "./member-transport.js";
import { version } from "./member-projections.js";
import { check, segment } from "./validation.js";
import {
  kakaoAssetPage,
  kakaoBrandDeletionResult,
  kakaoBrandTemplate,
  kakaoBrandTemplatePage,
} from "./member-kakao-brand-projections.js";
import {
  kakaoAssetUploadBody,
  kakaoBrandDraftBody,
} from "./member-kakao-brand-validation.js";
import {
  KAKAO_BRAND_DELETION_BATCH_MAX,
  KAKAO_CATALOG_REQUEST_BYTES,
} from "./member-kakao-catalog-types.js";
import type { RequestOptions } from "./types.js";
import type {
  KakaoAsset,
  KakaoAssetUploadInput,
  KakaoBrandDeletionResult,
  KakaoBrandDraft,
  KakaoBrandTemplate,
} from "./member-kakao-catalog-types.js";

/**
 * MemberKakaoBrandTemplates speaks the brand-message template aggregate (KKC05-KKC11) and the
 * workspace-owned image assets it references (KKC12, KKC13).
 *
 * A draft is validated per format before the request is issued: which body members a format
 * declares, the component counts the contract states as numbers, the asset identifier shape and
 * the carousel's header-dependent card counts. Every vendor ceiling - content lengths, coupon
 * bounds, image dimensions, ratios, the upload maximum and the byte ceiling - is server-side
 * configuration carrying a vendor value and is not restated here, because this client would
 * have to invent it and would then refuse drafts the server accepts.
 *
 * Bytes never cross this client. The vendor image host is a separate server behind the CJ
 * credential and it is the vendor that mints the URL, so the asset route takes the caller's own
 * measurement of a file and the server gates it and calls that credential-blocked port. A
 * template therefore references an asset identifier this client did not create; nothing here
 * pretends to upload an image, and there is no byte-carrying route to expose.
 *
 * Variables are substituted at send. A saved body keeps its placeholders verbatim and nothing
 * here renders one. No route in this family declares an idempotency key, so none is sent or
 * minted; a write whose outcome is uncertain is read back at its version instead.
 */
export class MemberKakaoBrandTemplates {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  /** KKC05. The route declares no query, so none is sent. */
  async list(
    profileID: string,
    options: RequestOptions = {},
  ): Promise<readonly KakaoBrandTemplate[]> {
    return kakaoBrandTemplatePage(
      await this.#transport.request(
        this.#templates(profileID),
        "GET",
        200,
        options,
      ),
      profileID,
    );
  }
  /** KKC06. The saved template starts in DRAFT: creating one registers nothing with the vendor. */
  async create(
    profileID: string,
    draft: KakaoBrandDraft,
    options: RequestOptions = {},
  ): Promise<KakaoBrandTemplate> {
    return kakaoBrandTemplate(
      await this.#transport.request(
        this.#templates(profileID),
        "POST",
        200,
        options,
        kakaoBrandDraftBody(draft),
        undefined,
        KAKAO_CATALOG_REQUEST_BYTES,
      ),
      profileID,
    );
  }
  /** KKC07. */
  async get(
    profileID: string,
    templateID: string,
    options: RequestOptions = {},
  ): Promise<KakaoBrandTemplate> {
    return kakaoBrandTemplate(
      await this.#transport.request(
        this.#template(profileID, templateID),
        "GET",
        200,
        options,
      ),
      profileID,
    );
  }
  /**
   * KKC08: a whole-draft replacement at an exact version. The version is the caller's own read
   * of the aggregate, so a concurrent edit is refused by the server rather than overwritten.
   */
  async update(
    profileID: string,
    templateID: string,
    draft: KakaoBrandDraft,
    expectedVersion: number,
    options: RequestOptions = {},
  ): Promise<KakaoBrandTemplate> {
    check(version(expectedVersion));
    // The draft is validated before it is embedded, so an invalid body never reaches the wire.
    const body =
      '{"draft":' +
      kakaoBrandDraftBody(draft) +
      ',"expected_version":' +
      String(expectedVersion) +
      "}";
    return kakaoBrandTemplate(
      await this.#transport.request(
        this.#template(profileID, templateID),
        "PUT",
        200,
        options,
        body,
        undefined,
        KAKAO_CATALOG_REQUEST_BYTES,
      ),
      profileID,
    );
  }
  /** KKC09: the single delete. The answer counts what was deleted, which is at most one. */
  async remove(
    profileID: string,
    templateID: string,
    options: RequestOptions = {},
  ): Promise<KakaoBrandDeletionResult> {
    return kakaoBrandDeletionResult(
      await this.#transport.request(
        this.#template(profileID, templateID),
        "DELETE",
        200,
        options,
      ),
    );
  }
  /**
   * KKC10: registration with the vendor at an exact version. Approval arrives out of band, so
   * the answer is PENDING and never an approval. Minting the vendor template code needs the CJ
   * credential, so in this wave the answer carries no vendor code.
   */
  async submit(
    profileID: string,
    templateID: string,
    expectedVersion: number,
    options: RequestOptions = {},
  ): Promise<KakaoBrandTemplate> {
    check(version(expectedVersion));
    return kakaoBrandTemplate(
      await this.#transport.request(
        this.#template(profileID, templateID) + "/submission",
        "POST",
        200,
        options,
        JSON.stringify({ expected_version: expectedVersion }),
        undefined,
        KAKAO_CATALOG_REQUEST_BYTES,
      ),
      profileID,
    );
  }
  /**
   * KKC11: the batch delete. It sits outside the profile path because a batch may span
   * profiles. The answer counts what was deleted, which is not necessarily what was asked for:
   * an identifier the workspace does not own is skipped, not refused.
   */
  async removeBatch(
    templateIDs: readonly string[],
    options: RequestOptions = {},
  ): Promise<KakaoBrandDeletionResult> {
    check(
      Array.isArray(templateIDs) &&
        templateIDs.length >= 1 &&
        templateIDs.length <= KAKAO_BRAND_DELETION_BATCH_MAX,
    );
    const ids = templateIDs.map((id) => {
      check(typeof id === "string");
      // A path segment check is the right shape check here even though these travel in a body:
      // the server addresses them as identifiers.
      segment(id);
      return id;
    });
    check(new Set(ids).size === ids.length);
    return kakaoBrandDeletionResult(
      await this.#transport.request(
        this.#transport.v1("/kakao/brand-template-deletions"),
        "POST",
        200,
        options,
        JSON.stringify({ template_ids: ids }),
        undefined,
        KAKAO_CATALOG_REQUEST_BYTES,
      ),
    );
  }
  /** KKC12: the workspace's own image records. A foreign asset is never listed here. */
  async assets(options: RequestOptions = {}): Promise<readonly KakaoAsset[]> {
    return kakaoAssetPage(
      await this.#transport.request(this.#assets(), "GET", 200, options),
      this.#transport.workspace,
    );
  }
  /**
   * KKC13: declares measured images for one format. This is not a byte upload and must not be
   * described as one: the caller has already measured its own files, the server applies the
   * per-format dimension, ratio, count and size rules, and only then calls the vendor image
   * host, which is credential-blocked and is what mints each URL. An over-count batch is
   * refused outright rather than silently truncated, so a caller never believes an image was
   * stored that never was. The answer is the minted asset records.
   */
  async declareAssets(
    input: KakaoAssetUploadInput,
    options: RequestOptions = {},
  ): Promise<readonly KakaoAsset[]> {
    return kakaoAssetPage(
      await this.#transport.request(
        this.#assets(),
        "POST",
        200,
        options,
        kakaoAssetUploadBody(input),
        undefined,
        KAKAO_CATALOG_REQUEST_BYTES,
      ),
      this.#transport.workspace,
    );
  }
  #assets(): string {
    return this.#transport.v1("/kakao/brand-assets");
  }
  #templates(profileID: string): string {
    return (
      this.#transport.v1("/kakao/profiles/") +
      segment(profileID) +
      "/brand-templates"
    );
  }
  #template(profileID: string, templateID: string): string {
    return this.#templates(profileID) + "/" + segment(templateID);
  }
}
