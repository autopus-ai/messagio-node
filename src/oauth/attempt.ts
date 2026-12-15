import { MsgmcpError } from "../errors.js";
import { callback, requestOptions } from "./validation.js";
import { authorizationSecrets } from "./crypto.js";
import { tokens } from "./projections.js";
import { oauthRequest } from "./transport.js";
import { PublicOAuthSession } from "./session.js";
import type { ClientConfiguration, OAuthOptions } from "./types.js";
export type OAuthCompletion =
  { status: "denied" } | { status: "authorized"; session: PublicOAuthSession };
export class PublicOAuthAttempt {
  #config: ClientConfiguration;
  #state: string;
  #verifier: string;
  #url: string;
  #used = false;
  constructor(config: ClientConfiguration) {
    this.#config = config;
    const secret = authorizationSecrets();
    this.#state = secret.state;
    this.#verifier = secret.verifier;
    const url = new URL(config.authorizationEndpoint);
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectURI,
      response_type: "code",
      scope: config.scope,
      resource: config.resource,
      state: secret.state,
      code_challenge: secret.challenge,
      code_challenge_method: "S256",
    }).toString();
    this.#url = url.href;
  }
  get authorizationURL(): string {
    if (this.#used)
      throw new MsgmcpError("validation", undefined, "oauth_attempt_used");
    return this.#url;
  }
  async complete(
    callbackURL: string,
    options: OAuthOptions = {},
  ): Promise<OAuthCompletion> {
    if (this.#used)
      throw new MsgmcpError("validation", undefined, "oauth_attempt_used");
    requestOptions(options);
    const result = callback(
      callbackURL,
      this.#config.redirectURI,
      this.#state,
      this.#config.issuer,
    );
    const verifier = this.#verifier;
    this.#used = true;
    this.#state = "";
    this.#verifier = "";
    this.#url = "";
    if (result.denied) return { status: "denied" };
    const value = await oauthRequest(
      this.#config,
      "/oauth/token",
      "POST",
      options,
      {
        grant_type: "authorization_code",
        client_id: this.#config.clientId,
        code: result.code,
        redirect_uri: this.#config.redirectURI,
        code_verifier: verifier,
        scope: this.#config.scope,
        resource: this.#config.resource,
      },
    );
    return {
      status: "authorized",
      session: new PublicOAuthSession(
        this.#config,
        tokens(value, this.#config),
      ),
    };
  }
  cancel(): void {
    this.#used = true;
    this.#state = "";
    this.#verifier = "";
    this.#url = "";
  }
  toJSON() {
    return { type: "PublicOAuthAttempt", used: this.#used };
  }
  toString() {
    return "PublicOAuthAttempt{redacted}";
  }
}
