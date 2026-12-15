import { MsgmcpError } from "../errors.js";
import { check, origin, visible } from "../validation.js";
import { authorizationSecrets } from "./crypto.js";
import { callback } from "./validation.js";

// RESTOAuthClient is the server side of a platform app the Messagio operator registered (head 162):
// it builds the consent URL, redeems the code, rotates refresh tokens and revokes them, authenticating
// with client_secret_basic. Keep it on your server: the client secret and every token are credentials.
// Give the access token to MsgmcpApiClient as accessToken, with the workspaceId the token response named.

export interface RESTOAuthClientOptions {
  // The authorization server origin, https://messag.io in production.
  readonly issuer: string;
  // The platform client id (mgo_pc_...) and its secret, from the operator console.
  readonly clientId: string;
  readonly clientSecret: string;
  // A redirect URI registered for the client, matched exactly.
  readonly redirectURI: string;
  // The REST resource, https://api.messag.io in production.
  readonly resource: string;
  readonly fetch?: typeof globalThis.fetch;
}

export interface RESTAuthorizationRequest {
  // Send the member's browser here.
  readonly url: string;
  // Keep both on your server, bound to the member's browser session, until the callback.
  readonly state: string;
  readonly verifier: string;
}

export interface RESTOAuthTokens {
  readonly accessToken: string;
  // Rotates on every refresh: store the new one and drop the old. Presenting a spent one again ends
  // the whole grant.
  readonly refreshToken: string;
  readonly expiresIn: number;
  readonly scope: string;
  readonly resource: string;
  readonly workspaceId: string;
  readonly workspaceName: string;
}

const accessForm = /^mgo_at_[A-Za-z0-9_-]{43}$/;
const refreshForm = /^mgo_rt_[A-Za-z0-9_-]{43}$/;
const scopeForm = /^[a-z]+:[a-z]+( [a-z]+:[a-z]+)*$/;

export class RESTOAuthClient {
  #issuer: string;
  #clientId: string;
  #authorization: string;
  #redirectURI: string;
  #resource: string;
  #fetch: typeof globalThis.fetch;

  constructor(options: RESTOAuthClientOptions) {
    check(options && typeof options === "object" && !Array.isArray(options));
    this.#issuer = origin(options.issuer);
    check(typeof options.clientId === "string" && /^mgo_pc_[a-z0-9_-]{1,64}$/.test(options.clientId));
    // The secret is <public id>.<secret>; the server reads the Basic pair without form-decoding it.
    check(typeof options.clientSecret === "string" && /^[A-Za-z0-9_-]{1,128}\.[A-Za-z0-9_-]{43,128}$/.test(options.clientSecret));
    check(typeof options.redirectURI === "string" && new URL(options.redirectURI).protocol === "https:");
    check(typeof options.resource === "string" && new URL(options.resource).protocol === "https:");
    const fetcher = options.fetch ?? globalThis.fetch;
    check(typeof fetcher === "function");
    this.#clientId = options.clientId;
    this.#authorization =
      "Basic " + Buffer.from(`${options.clientId}:${options.clientSecret}`).toString("base64");
    this.#redirectURI = options.redirectURI;
    this.#resource = options.resource;
    this.#fetch = fetcher;
  }

  // authorizationRequest starts a connection for the space-separated scopes.
  authorizationRequest(scope: string): RESTAuthorizationRequest {
    check(typeof scope === "string" && scopeForm.test(scope));
    const secret = authorizationSecrets();
    const url = new URL(this.#issuer + "/oauth/consent");
    url.search = new URLSearchParams({
      client_id: this.#clientId,
      redirect_uri: this.#redirectURI,
      response_type: "code",
      scope,
      resource: this.#resource,
      state: secret.state,
      code_challenge: secret.challenge,
      code_challenge_method: "S256",
    }).toString();
    return { url: url.href, state: secret.state, verifier: secret.verifier };
  }

  // complete reads the callback URL against the stored state and redeems the code; a member who
  // declined answers { status: "denied" }.
  async complete(
    callbackURL: string,
    state: string,
    verifier: string,
  ): Promise<{ status: "denied" } | { status: "authorized"; tokens: RESTOAuthTokens }> {
    const result = callback(callbackURL, this.#redirectURI, state, this.#issuer);
    if (result.denied) return { status: "denied" };
    const tokens = await this.#token({
      grant_type: "authorization_code",
      code: result.code,
      redirect_uri: this.#redirectURI,
      code_verifier: verifier,
      resource: this.#resource,
    });
    return { status: "authorized", tokens };
  }

  // refresh trades a refresh token for a new pair.
  async refresh(refreshToken: string): Promise<RESTOAuthTokens> {
    check(typeof refreshToken === "string" && refreshForm.test(refreshToken));
    return this.#token({ grant_type: "refresh_token", refresh_token: refreshToken, resource: this.#resource });
  }

  // revoke ends the grant a token belongs to (RFC 7009): both of its tokens stop working.
  async revoke(token: string): Promise<void> {
    check(typeof token === "string" && (accessForm.test(token) || refreshForm.test(token)));
    const answer = await this.#post("/oauth/revoke", { token });
    if (answer.status !== 200) throw new MsgmcpError("http", answer.status, "oauth_revocation_failed");
  }

  async #token(form: Record<string, string>): Promise<RESTOAuthTokens> {
    const answer = await this.#post("/oauth/token", form);
    let value: unknown;
    try {
      value = await answer.json();
    } catch {
      throw new MsgmcpError("protocol");
    }
    if (answer.status !== 200) {
      const code = (value as { error?: unknown } | null)?.error;
      throw new MsgmcpError("http", answer.status, typeof code === "string" && /^[a-z_]{1,64}$/.test(code) ? code : "oauth_error");
    }
    return tokens(value, this.#resource);
  }

  async #post(path: string, form: Record<string, string>): Promise<Response> {
    try {
      return await this.#fetch(this.#issuer + path, {
        method: "POST",
        headers: {
          Authorization: this.#authorization,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams(form).toString(),
        redirect: "error",
      });
    } catch {
      throw new MsgmcpError("network");
    }
  }

  toJSON() {
    return { type: "RESTOAuthClient" };
  }
  toString() {
    return "RESTOAuthClient{redacted}";
  }
}

// tokens reads a REST token response: exactly its fields, prefixed bearers, a lifetime of at most an hour.
function tokens(value: unknown, resource: string): RESTOAuthTokens {
  const v = value as Record<string, unknown>;
  const keys = ["access_token", "refresh_token", "token_type", "expires_in", "scope", "resource", "workspace_id", "workspace_name"];
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).length !== keys.length ||
    !keys.every((key) => key in v) ||
    typeof v.access_token !== "string" ||
    !accessForm.test(v.access_token) ||
    typeof v.refresh_token !== "string" ||
    !refreshForm.test(v.refresh_token) ||
    v.token_type !== "Bearer" ||
    !Number.isInteger(v.expires_in) ||
    (v.expires_in as number) < 1 ||
    (v.expires_in as number) > 3600 ||
    typeof v.scope !== "string" ||
    !scopeForm.test(v.scope) ||
    v.resource !== resource ||
    !visible(v.workspace_id, 128) ||
    !visible(v.workspace_name, 256)
  )
    throw new MsgmcpError("protocol");
  return {
    accessToken: v.access_token,
    refreshToken: v.refresh_token,
    expiresIn: v.expires_in as number,
    scope: v.scope,
    resource,
    workspaceId: v.workspace_id as string,
    workspaceName: v.workspace_name as string,
  };
}
