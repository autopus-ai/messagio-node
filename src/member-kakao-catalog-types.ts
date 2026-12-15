// Closed types for the member half of the Kakao catalogue family (KKC01-KKC13): the
// provider-owned category catalogue, the single shared quick-use group with its account-keyed
// favourites, the brand-message template aggregate and the workspace-owned image assets.
//
// Two absences are typed values here rather than inferences. A catalogue that no credential has
// synced yet reports `populated: false`, which is a different state from a synced catalogue that
// happens to hold no row; the category gate on a template save is inert in the first state and
// not in the second. A quick-use read whose shared vendor group identifier is unset reports
// `group_configured: false`, which is a different state from a configured group with no eligible
// template. Neither is derived from an empty array by this client.
//
// Every vendor numeric bound - content ceilings, coupon bounds, image dimensions, ratios, the
// upload count maximum and the byte ceiling - is server-side configuration carrying a vendor
// value. None of them is restated here, because this client would have to invent it. The
// component counts the contract states as numbers are constants, below.

/** One normalised catalogue row. Grouping is the group name plus the six-digit code. */
export interface KakaoTemplateCategory {
  readonly code: string;
  readonly name: string;
  readonly group_name: string;
  readonly inclusion: string;
  readonly exclusion: string;
}

/** The provider's unclassified default. There is no category tree. */
export const KAKAO_UNCLASSIFIED_CATEGORY_CODE = "999999";

/**
 * The catalogue read. `populated` is the typed unsynced-versus-empty distinction: while it is
 * false no credential has synced the catalogue and a template's category is not gated at all.
 */
export interface KakaoTemplateCategoryPage {
  readonly populated: boolean;
  readonly categories: readonly KakaoTemplateCategory[];
}

/**
 * The quick-use narrowing. Eligibility is not part of it: an ineligible template is never
 * returned whatever the caller asks for. The keyword is matched case-insensitively by the
 * server over the code, the display name, the vendor template name and the content.
 */
export interface KakaoQuickUseQuery {
  readonly limit?: number;
  readonly category_code?: string;
  readonly keyword?: string;
  readonly favourites_only?: boolean;
}

/** One row of the single shared vendor group. It is catalogue data, not workspace data. */
export interface KakaoQuickUseTemplate {
  readonly id: string;
  readonly template_code: string;
  readonly display_name: string;
  readonly vendor_template_name: string;
  readonly content: string;
  readonly category_code: string;
  readonly updated_at: string;
  readonly created_at: string;
  readonly favourite: boolean;
}

/**
 * The quick-use read. `group_configured` is false when the shared vendor group identifier is
 * unset, which is the state this wave is in: the identifier is a vendor value we do not have.
 * That is not the same as a configured group holding no eligible row.
 */
export interface KakaoQuickUsePage {
  readonly group_configured: boolean;
  readonly templates: readonly KakaoQuickUseTemplate[];
  readonly favourite_ids: readonly string[];
}

/**
 * The favourite set, which is the answer of both the favourite write and its delete. A
 * favourite is keyed by the account and the template alone, so this set is the same set in
 * every workspace the account belongs to; the workspace in the path is only the authority that
 * admits the write.
 */
export interface KakaoFavouriteSet {
  readonly favourite_ids: readonly string[];
}

/** The closed set of brand-message shapes. */
export type KakaoBrandFormat =
  | "TEXT"
  | "IMAGE"
  | "WIDE"
  | "WIDE_ITEM_LIST"
  | "CAROUSEL_FEED";

/** The formats that own an image, and therefore the formats an asset can be uploaded for. */
export type KakaoAssetFormat = Exclude<KakaoBrandFormat, "TEXT">;

/** The template's own lifecycle. Approval arrives out of band from the vendor. */
export type KakaoBrandStatus =
  | "DRAFT"
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "DELETED";

/**
 * One message button. The link-type set is closed and owned by the vendor, so it is
 * configuration with no local default: this client requires a non-empty type and never
 * enumerates the set, which would mean inventing one.
 */
export interface KakaoBrandButton {
  readonly name: string;
  readonly link_type: string;
  readonly link_mobile?: string;
  readonly link_pc?: string;
}

/** The optional coupon component. */
export interface KakaoBrandCoupon {
  readonly title: string;
  readonly description?: string;
  readonly link_type: string;
  readonly link_mobile?: string;
  readonly link_pc?: string;
}

/** One row of the wide item list: the single main item or one of its sub-items. */
export interface KakaoBrandWideItem {
  readonly title: string;
  readonly summary?: string;
  readonly asset_id: string;
}

/** The wide item list: a header, exactly one main item and two or three sub-items. */
export interface KakaoBrandItemList {
  readonly header: string;
  readonly main: KakaoBrandWideItem;
  readonly subs: readonly KakaoBrandWideItem[];
}

/** One carousel card. A header on any card changes how many cards the feed may carry. */
export interface KakaoBrandCarouselItem {
  readonly header?: string;
  readonly content: string;
  readonly asset_id: string;
  readonly buttons?: readonly KakaoBrandButton[];
  readonly coupon?: KakaoBrandCoupon;
}

/** The carousel feed with its optional tail card. */
export interface KakaoBrandCarousel {
  readonly items: readonly KakaoBrandCarouselItem[];
  readonly tail?: string;
}

/** The text body: a bound content, up to five buttons, an optional coupon, no image. */
export interface KakaoBrandTextBody {
  readonly content: string;
  readonly buttons?: readonly KakaoBrandButton[];
  readonly coupon?: KakaoBrandCoupon;
}

/** The image and wide bodies: a content, one owned asset and its name, buttons, coupon. */
export interface KakaoBrandImageBody extends KakaoBrandTextBody {
  readonly asset_id: string;
  readonly asset_name: string;
}

/** The wide item list body. It carries no content and no top-level asset of its own. */
export interface KakaoBrandItemListBody {
  readonly item_list: KakaoBrandItemList;
  readonly buttons?: readonly KakaoBrandButton[];
  readonly coupon?: KakaoBrandCoupon;
}

/** The carousel body. Buttons and coupons live on the cards, never beside them. */
export interface KakaoBrandCarouselBody {
  readonly carousel: KakaoBrandCarousel;
}

/**
 * A save request. The format is the discriminant, so a body member a format does not declare
 * is a type error before it is a refusal: a text template carrying an image would be saved as
 * text and sent as something else.
 */
export type KakaoBrandDraft =
  | { readonly name: string; readonly format: "TEXT"; readonly body: KakaoBrandTextBody }
  | { readonly name: string; readonly format: "IMAGE"; readonly body: KakaoBrandImageBody }
  | { readonly name: string; readonly format: "WIDE"; readonly body: KakaoBrandImageBody }
  | {
      readonly name: string;
      readonly format: "WIDE_ITEM_LIST";
      readonly body: KakaoBrandItemListBody;
    }
  | {
      readonly name: string;
      readonly format: "CAROUSEL_FEED";
      readonly body: KakaoBrandCarouselBody;
    };

/** The stored body, as the server echoes it. Only the members its format declares appear. */
export interface KakaoBrandBody {
  readonly content?: string;
  readonly asset_id?: string;
  readonly asset_name?: string;
  readonly buttons?: readonly KakaoBrandButton[];
  readonly coupon?: KakaoBrandCoupon;
  readonly item_list?: KakaoBrandItemList;
  readonly carousel?: KakaoBrandCarousel;
}

/**
 * The stored aggregate. `vendor_code` is absent until the vendor registration mints one, which
 * is credential-blocked in this wave, and a saved body keeps its variable placeholders
 * verbatim: substitution happens at send and nothing here renders one.
 */
export interface KakaoBrandTemplate {
  readonly id: string;
  readonly workspace_id: string;
  readonly profile_id: string;
  readonly name: string;
  readonly format: KakaoBrandFormat;
  readonly body: KakaoBrandBody;
  readonly status: KakaoBrandStatus;
  readonly vendor_code?: string;
  readonly version: number;
  readonly created_at?: string;
  readonly updated_at?: string;
}

/** The batch-deletion answer, and the answer of the single delete. */
export interface KakaoBrandDeletionResult {
  readonly deleted: number;
}

/**
 * One image measurement. The bytes never cross this client: the route takes the measurement,
 * the vendor image server holds the bytes and mints the URL, and that vendor call is
 * credential-blocked. A caller measures its own file and declares it here.
 */
export interface KakaoAssetUpload {
  readonly name: string;
  readonly content_type: "image/jpeg" | "image/png";
  readonly width: number;
  readonly height: number;
  readonly byte_size: number;
}

/** A batch of measurements for one format. An over-count batch is refused, never truncated. */
export interface KakaoAssetUploadInput {
  readonly format: KakaoAssetFormat;
  readonly uploads: readonly KakaoAssetUpload[];
}

/** A stored, workspace-owned image record. A template may only reference its own workspace's. */
export interface KakaoAsset {
  readonly id: string;
  readonly workspace_id: string;
  readonly format: KakaoAssetFormat;
  readonly width: number;
  readonly height: number;
  readonly byte_size: number;
  readonly content_type: "image/jpeg" | "image/png";
  readonly url: string;
  readonly created_at?: string;
}

/**
 * The component counts the contract states as numbers. These are adopted rules rather than
 * configuration, so they are validated before the request is issued.
 */
export const KAKAO_BRAND_TEXT_BUTTON_MAX = 5;
export const KAKAO_BRAND_IMAGE_BUTTON_MAX = 5;
export const KAKAO_BRAND_WIDE_BUTTON_MAX = 2;
export const KAKAO_BRAND_ITEM_LIST_BUTTON_MAX = 2;
export const KAKAO_BRAND_ITEM_LIST_SUB_MIN = 2;
export const KAKAO_BRAND_ITEM_LIST_SUB_MAX = 3;
export const KAKAO_BRAND_CAROUSEL_ITEM_MIN = 1;
export const KAKAO_BRAND_CAROUSEL_ITEM_MAX = 6;
export const KAKAO_BRAND_CAROUSEL_HEADERED_MAX = 5;
export const KAKAO_BRAND_CAROUSEL_HEADERLESS_MIN = 2;
/** The declared page maximum of the quick-use read. */
export const KAKAO_QUICK_USE_PAGE_LIMIT = 100;
/** The declared keyword ceiling of the quick-use read. */
export const KAKAO_QUICK_USE_KEYWORD_MAX = 200;
/** The declared batch ceiling of the brand-template deletion. */
export const KAKAO_BRAND_DELETION_BATCH_MAX = 100;
/** The declared request-body ceiling of every bodied route in this family. */
export const KAKAO_CATALOG_REQUEST_BYTES = 65536;
/** The asset identifier shape the contract declares. */
export const KAKAO_ASSET_ID_PATTERN = /^kba_[A-Za-z0-9_-]{16,43}$/;
/** The category code shape: six digits, hierarchical, with no tree. */
export const KAKAO_CATEGORY_CODE_PATTERN = /^[0-9]{6}$/;
