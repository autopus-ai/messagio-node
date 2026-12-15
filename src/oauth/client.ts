import { configuration } from "./validation.js";
import { metadata } from "./projections.js";
import { oauthRequest } from "./transport.js";
import { PublicOAuthAttempt } from "./attempt.js";
import type {
  ClientConfiguration,
  OAuthOptions,
  PublicOAuthClientOptions,
} from "./types.js";
export class PublicOAuthClient {
  #config: ClientConfiguration;
  constructor(options: PublicOAuthClientOptions) {
    this.#config = configuration(options);
  }
  async beginAuthorization(
    options: OAuthOptions = {},
  ): Promise<PublicOAuthAttempt> {
    const value = await oauthRequest(
      this.#config,
      "/.well-known/oauth-authorization-server",
      "GET",
      options,
    );
    metadata(value, this.#config);
    return new PublicOAuthAttempt(this.#config);
  }
  toJSON() {
    return { type: "PublicOAuthClient" };
  }
  toString() {
    return "PublicOAuthClient{redacted}";
  }
}
