import { MsgmcpError } from "./errors.js";
import { exact, identifier, instant } from "./member-projections.js";

// The member types of head 80: the agency contract link, the agency webhook, and the brand
// authority grant with its delegation, its revocation and the caller's own effective view.
//
// Two facts are carried by the types rather than by prose. A permission is the closed
// vocabulary the contract declares, so a grant names one of four values and a foreign string
// does not compile. And the webhook's shared secret exists on the input type only: the read
// type has no field for it, because the server accepts it once, stores a digest and never
// projects it back, so a client that could hold it would be holding something the surface
// cannot return.

const fail = (): never => {
  throw new MsgmcpError("protocol");
};

/** The closed permission vocabulary a grant may name. */
export const rcsBrandPermissions = [
  "brand:read",
  "brand:write",
  "chatbot:admin",
  "template:write",
] as const;
/** One permission of that vocabulary. A free string is not one. */
export type RcsBrandPermission = (typeof rcsBrandPermissions)[number];
const permitted: Record<string, true> = {
  "brand:read": true,
  "brand:write": true,
  "chatbot:admin": true,
  "template:write": true,
};

declare const contractReference: unique symbol;
/**
 * The provider's own immutable contract reference. It is minted by the provider, recorded on
 * confirmation and never rewritten, so it is nominal here: a caller may read it and pass it
 * on, and cannot construct or edit one, because a value this client invented would be a claim
 * the provider never made.
 */
export type RcsAgencyContractRef = string & {
  readonly [contractReference]: true;
};

/** A recorded agency contract. POST carries no body; every field here is the provider's. */
export interface RcsAgencyContract {
  readonly agency_id: string;
  readonly corp_reg_num: string;
  readonly contract_ref: RcsAgencyContractRef;
  readonly confirmed_at: string;
}

/** The stored agency webhook. There is deliberately no secret field on this type. */
export interface RcsAgencyWebhook {
  readonly agency_id: string;
  readonly corp_reg_num: string;
  readonly endpoint: string;
  readonly updated_at: string;
  readonly updated_by: string;
}

/** The webhook write. The secret is accepted once here and is never read back. */
export interface RcsAgencyWebhookInput {
  readonly endpoint: string;
  readonly secret: string;
}

/**
 * One authority grant. `parent_id`, `revoked_at` and `revoked_by` collapse to the empty
 * string when absent, so a caller never distinguishes a missing key from an empty value. A
 * revoked grant stays readable as history and can never be revived.
 */
export interface RcsAuthorityGrant {
  readonly id: string;
  readonly brand_id: string;
  readonly agency_id: string;
  readonly corp_reg_num: string;
  readonly granter_account_id: string;
  readonly grantee_account_id: string;
  readonly parent_id: string;
  readonly depth: 0 | 1;
  readonly permissions: readonly RcsBrandPermission[];
  readonly granted_at: string;
  readonly expires_at: string;
  readonly revoked_at: string;
  readonly revoked_by: string;
}

/** What the caller itself may do over one brand right now. An empty set is an answer. */
export interface RcsBrandEffectiveAuthority {
  readonly brand_id: string;
  readonly permissions: readonly RcsBrandPermission[];
}

/**
 * A grant or a delegation request. The granter is absent on purpose: it is the authenticated
 * member, and a field able to name it would be an actor the caller could choose. At least one
 * permission is required by the type, not only by the server.
 */
export interface RcsGrantInput {
  readonly agency_id: string;
  readonly corp_reg_num: string;
  readonly grantee_account_id: string;
  readonly permissions: readonly [RcsBrandPermission, ...RcsBrandPermission[]];
  readonly expires_at: string;
}

const corporation = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9]{10}$/.test(value);
const text = (value: unknown, maximum: number): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= maximum;
const optional = (value: unknown, maximum: number): string => {
  if (value === undefined) return "";
  return text(value, maximum) ? value : fail();
};
const reference = (value: unknown): value is RcsAgencyContractRef =>
  typeof value === "string" &&
  value.length >= 8 &&
  value.length <= 128 &&
  /^[A-Za-z0-9_:.-]+$/.test(value);

// permissions refuses a value outside the declared four rather than dropping it: a grant read
// back with a permission this client cannot name is a permission it cannot honour either.
function permissions(value: unknown, minimum: number): RcsBrandPermission[] {
  if (!Array.isArray(value) || value.length < minimum || value.length > 4)
    return fail();
  const out: RcsBrandPermission[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || permitted[entry] !== true) return fail();
    if (out.includes(entry as RcsBrandPermission)) return fail();
    out.push(entry as RcsBrandPermission);
  }
  return out;
}

export function rcsAgencyContract(value: unknown): RcsAgencyContract {
  const row = exact(value, [
    "agency_id",
    "corp_reg_num",
    "contract_ref",
    "confirmed_at",
  ]);
  if (
    !text(row.agency_id, 64) ||
    !corporation(row.corp_reg_num) ||
    !reference(row.contract_ref) ||
    !instant(row.confirmed_at)
  )
    return fail();
  return {
    agency_id: row.agency_id,
    corp_reg_num: row.corp_reg_num,
    contract_ref: row.contract_ref,
    confirmed_at: row.confirmed_at,
  };
}

// The webhook projection names five fields and no sixth. A body that carried a secret back
// would fail here rather than be quietly dropped, because the surface promises it cannot.
export function rcsAgencyWebhook(value: unknown): RcsAgencyWebhook {
  const row = exact(value, [
    "agency_id",
    "corp_reg_num",
    "endpoint",
    "updated_at",
    "updated_by",
  ]);
  if (
    !text(row.agency_id, 64) ||
    !corporation(row.corp_reg_num) ||
    typeof row.endpoint !== "string" ||
    row.endpoint.length > 2048 ||
    !row.endpoint.startsWith("https://") ||
    !instant(row.updated_at) ||
    !text(row.updated_by, 128)
  )
    return fail();
  return {
    agency_id: row.agency_id,
    corp_reg_num: row.corp_reg_num,
    endpoint: row.endpoint,
    updated_at: row.updated_at,
    updated_by: row.updated_by,
  };
}

export function rcsAuthorityGrant(value: unknown): RcsAuthorityGrant {
  const row = exact(
    value,
    [
      "id",
      "brand_id",
      "agency_id",
      "corp_reg_num",
      "granter_account_id",
      "grantee_account_id",
      "depth",
      "permissions",
      "granted_at",
      "expires_at",
    ],
    ["parent_id", "revoked_at", "revoked_by"],
  );
  const revoked = row.revoked_at === undefined ? "" : row.revoked_at;
  if (
    !identifier(row.id) ||
    !text(row.brand_id, 128) ||
    !text(row.agency_id, 64) ||
    !corporation(row.corp_reg_num) ||
    !text(row.granter_account_id, 128) ||
    !text(row.grantee_account_id, 128) ||
    (row.depth !== 0 && row.depth !== 1) ||
    !instant(row.granted_at) ||
    !instant(row.expires_at) ||
    (revoked !== "" && !instant(revoked))
  )
    return fail();
  // A delegation is depth one and names its parent; an originated grant is depth zero and has
  // none. The two cannot be mixed, so the pair is checked rather than each half alone.
  const parent = optional(row.parent_id, 128);
  if ((row.depth === 1) !== (parent !== "")) return fail();
  return {
    id: row.id,
    brand_id: row.brand_id,
    agency_id: row.agency_id,
    corp_reg_num: row.corp_reg_num,
    granter_account_id: row.granter_account_id,
    grantee_account_id: row.grantee_account_id,
    parent_id: parent,
    depth: row.depth,
    permissions: permissions(row.permissions, 1),
    granted_at: row.granted_at,
    expires_at: row.expires_at,
    revoked_at: revoked as string,
    revoked_by: optional(row.revoked_by, 128),
  };
}

export function rcsAuthorityGrants(value: unknown): RcsAuthorityGrant[] {
  const row = exact(value, ["grants"]);
  if (!Array.isArray(row.grants) || row.grants.length > 512) return fail();
  return row.grants.map(rcsAuthorityGrant);
}

export function rcsBrandEffectiveAuthority(
  value: unknown,
  brandID: string,
): RcsBrandEffectiveAuthority {
  const row = exact(value, ["brand_id", "permissions"]);
  if (row.brand_id !== brandID) return fail();
  return {
    brand_id: row.brand_id,
    permissions: permissions(row.permissions, 0),
  };
}
