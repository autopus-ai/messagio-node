// The declared reporting channel set, generated from the contract, is part of the public
// surface so an adapter bounds its own inputs by the same list.
export { channels } from "./message-channels.js";
export { MsgmcpError } from "./errors.js";
export type { ErrorKind, PendingApproval, RefusalDetails, SendAuthRequirement } from "./errors.js";
export type * from "./types.js";
export * from "./member-client.js";
export * from "./message-detail.js";
// CRM event ingest uses its own secret key type and listener contract, so it is a separate
// client rather than methods on the API-key clients.
export * from "./crm-ingest.js";
export { signIdentityToken } from "./identity-token.js";
export type { IdentityTokenInput } from "./identity-token.js";
// The generated API-key surface (tools/sdkgen), models under the Api namespace.
export * from "./api-client.js";

export { MsgmcpClient } from "./client.js";
export { PublicOAuthClient } from "./oauth/client.js";
export { RESTOAuthClient } from "./oauth/rest.js";
export type { RESTOAuthClientOptions, RESTOAuthTokens, RESTAuthorizationRequest } from "./oauth/rest.js";
export type {
  PublicOAuthClientOptions,
  OAuthIdentity,
  OAuthOptions,
} from "./oauth/types.js";
export type { PublicOAuthAttempt, OAuthCompletion } from "./oauth/attempt.js";
export type { PublicOAuthSession } from "./oauth/session.js";
