import { MsgmcpError } from "../errors.js";
import { identity } from "./projections.js";
import { oauthRequest } from "./transport.js";
import { requestOptions } from "./validation.js";
import type {
  ClientConfiguration,
  OAuthIdentity,
  OAuthOptions,
  TokenProjection,
} from "./types.js";
export class PublicOAuthSession {
  #config: ClientConfiguration;
  #access: string;
  #refresh: string;
  #closed = false;
  #expires: number;
  constructor(config: ClientConfiguration, value: TokenProjection) {
    this.#config = config;
    this.#access = value.access_token;
    this.#refresh = value.refresh_token;
    this.#expires = Date.now() + value.expires_in * 1000;
  }
  get expiresAt(): number {
    return this.#expires;
  }
  #usable() {
    if (this.#closed)
      throw new MsgmcpError("validation", undefined, "oauth_session_closed");
    if (Date.now() >= this.#expires)
      throw new MsgmcpError("validation", undefined, "oauth_session_expired");
  }
  async getIdentity(options: OAuthOptions = {}): Promise<OAuthIdentity> {
    this.#usable();
    const access = this.#access,
      refresh = this.#refresh;
    const value = await oauthRequest(
      this.#config,
      "/oauth/me",
      "GET",
      options,
      undefined,
      access,
    );
    this.#usable();
    const raw = JSON.stringify(value);
    if (raw.includes(access) || raw.includes(refresh))
      throw new MsgmcpError("protocol");
    return identity(value, this.#config);
  }
  async logout(options: OAuthOptions = {}): Promise<void> {
    requestOptions(options);
    if (this.#closed)
      throw new MsgmcpError("validation", undefined, "oauth_session_closed");
    const access = this.#access;
    this.#closed = true;
    this.#access = "";
    this.#refresh = "";
    await oauthRequest(
      this.#config,
      "/oauth/logout",
      "POST",
      options,
      undefined,
      access,
      204,
    );
  }
  toJSON() {
    return { type: "PublicOAuthSession", closed: this.#closed };
  }
  toString() {
    return "PublicOAuthSession{redacted}";
  }
}
