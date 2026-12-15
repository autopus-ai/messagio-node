import type { RequestOptions } from "../types.js";
export interface PublicOAuthClientOptions {
  publicBaseURL: string;
  issuer: string;
  authorizationEndpoint: string;
  clientId: string;
  redirectURI: string;
  scope: string;
  resource: string;
  fetch?: typeof globalThis.fetch;
}
export interface OAuthIdentity {
  sub: string;
  client_id: string;
  scope: string;
  resource: string;
}
export type OAuthOptions = RequestOptions;
export interface ClientConfiguration {
  readonly base: string;
  readonly issuer: string;
  readonly authorizationEndpoint: string;
  readonly clientId: string;
  readonly redirectURI: string;
  readonly scope: string;
  readonly resource: string;
  readonly fetcher: typeof globalThis.fetch;
}
export interface TokenProjection {
  access_token: string;
  refresh_token: string;
  token_type: "Bearer";
  expires_in: 3600;
  scope: string;
  resource: string;
}
