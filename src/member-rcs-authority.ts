import { MemberTransport } from "./member-transport.js";
import { check, segment } from "./validation.js";
import { rcsBrandID } from "./member-rcs-templates-types.js";
import {
  rcsAgencyContract,
  rcsAgencyWebhook,
  rcsAuthorityGrant,
  rcsAuthorityGrants,
  rcsBrandEffectiveAuthority,
} from "./member-rcs-authority-types.js";
import type {
  RcsAgencyContract,
  RcsAgencyWebhook,
  RcsAgencyWebhookInput,
  RcsAuthorityGrant,
  RcsBrandEffectiveAuthority,
  RcsGrantInput,
} from "./member-rcs-authority-types.js";
import type { RequestOptions } from "./types.js";

export type * from "./member-rcs-authority-types.js";
export { rcsBrandPermissions } from "./member-rcs-authority-types.js";

/** The declared request bound of every bodied head-80 route. */
export const RCS_AUTHORITY_REQUEST_BYTES = 8192;
/** The declared response bound of every head-80 route. */
export const RCS_AUTHORITY_RESPONSE_BYTES = 262144;

/**
 * MemberRcsAuthority speaks head 80's member surface: the agency contract link (RAU01), the
 * agency webhook (RAU02), the brand authority grants with their delegation and revocation
 * (RAU03-RAU05) and the caller's own effective authority over a brand (RAU06).
 *
 * Authority is not uniform across these rows and this client does not pretend it is: the
 * workspace owner originates a grant and confirms a contract, an account that already holds
 * authority reads and delegates, and the exact rule is enforced where the membership row and
 * the grant row are both locked. A refusal arrives as `authority_conflict`.
 *
 * Confirming a contract carries no body at all. Everything recorded comes from the provider's
 * answer, so there is no input here able to assert an agency relationship into existence.
 *
 * The webhook secret is accepted once, on the write, and never comes back: the read type has
 * no field for it. No route in this family declares an idempotency key, so none is sent and no
 * uncertain outcome is retried - read the grants back instead.
 */
export class MemberRcsAuthority {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  /** RAU01 GET. The recorded contract, or not-found while none is confirmed. */
  async agencyContract(
    connectionID: string,
    agencyID: string,
    corpRegNum: string,
    options: RequestOptions = {},
  ): Promise<RcsAgencyContract> {
    return rcsAgencyContract(
      await this.#read(this.#agency(connectionID, agencyID, corpRegNum, "/contract"), options),
    );
  }
  /**
   * RAU01 POST. Asks the provider to confirm the relationship. It carries no body, and a
   * provider that does not answer leaves nothing recorded.
   */
  async confirmAgencyContract(
    connectionID: string,
    agencyID: string,
    corpRegNum: string,
    options: RequestOptions = {},
  ): Promise<RcsAgencyContract> {
    const path = this.#agency(connectionID, agencyID, corpRegNum, "/contract");
    return rcsAgencyContract(
      await this.#transport.request(
        path,
        "POST",
        200,
        options,
        undefined,
        undefined,
        undefined,
        RCS_AUTHORITY_RESPONSE_BYTES,
      ),
    );
  }
  /** RAU02 GET. The endpoint and who last set it; never the secret. */
  async agencyWebhook(
    connectionID: string,
    agencyID: string,
    corpRegNum: string,
    options: RequestOptions = {},
  ): Promise<RcsAgencyWebhook> {
    return rcsAgencyWebhook(
      await this.#read(this.#agency(connectionID, agencyID, corpRegNum, "/webhook"), options),
    );
  }
  /**
   * RAU02 PUT. The secret is stated here exactly once. The answer cannot contain it, so a
   * caller that loses it mints a new one rather than reading the old one back.
   */
  async replaceAgencyWebhook(
    connectionID: string,
    agencyID: string,
    corpRegNum: string,
    input: RcsAgencyWebhookInput,
    options: RequestOptions = {},
  ): Promise<RcsAgencyWebhook> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(
      typeof input.endpoint === "string" &&
        input.endpoint.length <= 2048 &&
        input.endpoint.startsWith("https://"),
    );
    // A credential, a query or a fragment on the endpoint is refused at the boundary, so it is
    // refused here too rather than sent to be rejected.
    const endpoint = new URL(input.endpoint);
    check(
      !endpoint.username &&
        !endpoint.password &&
        !endpoint.search &&
        !endpoint.hash,
    );
    check(
      typeof input.secret === "string" &&
        input.secret.length >= 32 &&
        input.secret.length <= 256,
    );
    const body = JSON.stringify({
      endpoint: input.endpoint,
      secret: input.secret,
    });
    const path = this.#agency(connectionID, agencyID, corpRegNum, "/webhook");
    return rcsAgencyWebhook(await this.#write(path, "PUT", options, body));
  }
  /** RAU03 GET. Every grant over the brand, revoked ones included as history. */
  async listBrandAuthority(
    connectionID: string,
    brandID: string,
    options: RequestOptions = {},
  ): Promise<RcsAuthorityGrant[]> {
    return rcsAuthorityGrants(await this.#read(this.#brand(connectionID, brandID, ""), options));
  }
  /** RAU03 POST. Originating a grant answers the brand's grants as they now stand. */
  async grantBrandAuthority(
    connectionID: string,
    brandID: string,
    input: RcsGrantInput,
    options: RequestOptions = {},
  ): Promise<RcsAuthorityGrant[]> {
    const path = this.#brand(connectionID, brandID, "");
    return rcsAuthorityGrants(
      await this.#write(path, "POST", options, this.#grantBody(input)),
    );
  }
  /**
   * RAU04. Delegating from a grant the caller holds. A delegate cannot name a permission it
   * does not hold, cannot grant to itself or back to the owner and cannot outlive its parent;
   * all three are the domain's refusals, not guesses made here.
   */
  async delegateBrandAuthority(
    connectionID: string,
    brandID: string,
    grantID: string,
    input: RcsGrantInput,
    options: RequestOptions = {},
  ): Promise<RcsAuthorityGrant> {
    const path =
      this.#brand(connectionID, brandID, "/" + segment(grantID) + "/delegations");
    return rcsAuthorityGrant(
      await this.#write(path, "POST", options, this.#grantBody(input)),
    );
  }
  /**
   * RAU05. Revoking answers the revoked grant. Revocation is terminal: the row stays readable
   * and every descendant becomes ineffective in the same instant.
   */
  async revokeBrandAuthority(
    connectionID: string,
    brandID: string,
    grantID: string,
    options: RequestOptions = {},
  ): Promise<RcsAuthorityGrant> {
    const path = this.#brand(connectionID, brandID, "/" + segment(grantID));
    return rcsAuthorityGrant(
      await this.#transport.request(
        path,
        "DELETE",
        200,
        options,
        undefined,
        undefined,
        undefined,
        RCS_AUTHORITY_RESPONSE_BYTES,
      ),
    );
  }
  /**
   * RAU06. The caller's own view of the check every brand operation makes. An empty
   * permission set is the answer when a parent grant has just been revoked, not an absence.
   */
  async effectiveBrandAuthority(
    connectionID: string,
    brandID: string,
    options: RequestOptions = {},
  ): Promise<RcsBrandEffectiveAuthority> {
    const answer = await this.#read(
      this.#brand(connectionID, brandID, "/self"),
      options,
    );
    return rcsBrandEffectiveAuthority(answer, brandID);
  }
  #grantBody(input: RcsGrantInput): string {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(typeof input.agency_id === "string" && input.agency_id.length >= 1);
    check(input.agency_id.length <= 64);
    check(/^[0-9]{10}$/.test(input.corp_reg_num));
    check(
      typeof input.grantee_account_id === "string" &&
        input.grantee_account_id.length >= 1 &&
        input.grantee_account_id.length <= 128,
    );
    // The permission set is closed by the type; the shape - non-empty and without a repeat -
    // is the contract's and is checked before a request is issued.
    check(Array.isArray(input.permissions) && input.permissions.length >= 1);
    check(new Set(input.permissions).size === input.permissions.length);
    check(
      typeof input.expires_at === "string" &&
        Number.isFinite(Date.parse(input.expires_at)),
    );
    return JSON.stringify({
      agency_id: input.agency_id,
      corp_reg_num: input.corp_reg_num,
      grantee_account_id: input.grantee_account_id,
      permissions: [...input.permissions],
      expires_at: input.expires_at,
    });
  }
  async #read(path: string, options: RequestOptions): Promise<unknown> {
    return this.#transport.request(
      path,
      "GET",
      200,
      options,
      undefined,
      undefined,
      undefined,
      RCS_AUTHORITY_RESPONSE_BYTES,
    );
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
      RCS_AUTHORITY_REQUEST_BYTES,
      RCS_AUTHORITY_RESPONSE_BYTES,
    );
  }
  #connection(connectionID: string): string {
    return this.#transport.v1("/rcs/connections/" + segment(connectionID));
  }
  // The corporation number is part of the path, so the ten-digit shape is checked before a
  // request is issued rather than after the server refuses it.
  #agency(
    connectionID: string,
    agencyID: string,
    corpRegNum: string,
    suffix: string,
  ): string {
    check(/^[0-9]{10}$/.test(corpRegNum));
    return (
      this.#connection(connectionID) +
      "/agencies/" +
      segment(agencyID) +
      "/corporations/" +
      corpRegNum +
      suffix
    );
  }
  #brand(connectionID: string, brandID: string, suffix: string): string {
    check(rcsBrandID.test(brandID));
    return (
      this.#connection(connectionID) +
      "/brands/" +
      segment(brandID) +
      "/authority" +
      suffix
    );
  }
}
