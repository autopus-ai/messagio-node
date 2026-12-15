import { MsgmcpError } from "../errors.js";
import { visible } from "../validation.js";
import { exact, object, opaque } from "./validation.js";
import type {
  ClientConfiguration,
  OAuthIdentity,
  TokenProjection,
} from "./types.js";
const protocol = (valid: unknown): void => {
  if (!valid) throw new MsgmcpError("protocol");
};
// Authorization server metadata is extensible (RFC 8414 section 2), so keys this SDK does not
// use, such as the connector fields a deployment may add, are ignored. Every key it does use
// must be present and exactly as configured.
const usedMetadata = [
  "issuer",
  "authorization_endpoint",
  "token_endpoint",
  "introspection_endpoint",
  "code_challenge_methods_supported",
];
export function metadata(value: unknown, c: ClientConfiguration): void {
  protocol(object(value));
  const v = value as Record<string, unknown>;
  protocol(
    usedMetadata.every((key) => Object.hasOwn(v, key)) &&
      v.issuer === c.issuer &&
      v.authorization_endpoint === c.authorizationEndpoint &&
      v.token_endpoint === c.base + "/oauth/token" &&
      v.introspection_endpoint === c.base + "/internal/oauth/introspect" &&
      JSON.stringify(v.code_challenge_methods_supported) ===
        JSON.stringify(["S256"]),
  );
}
export function tokens(
  value: unknown,
  c: ClientConfiguration,
): TokenProjection {
  protocol(object(value));
  const v = value as Record<string, unknown>;
  protocol(
    exact(v, [
      "access_token",
      "refresh_token",
      "token_type",
      "expires_in",
      "scope",
      "resource",
    ]) &&
      opaque(v.access_token) &&
      opaque(v.refresh_token) &&
      v.access_token !== v.refresh_token &&
      v.token_type === "Bearer" &&
      v.expires_in === 3600 &&
      v.scope === c.scope &&
      v.resource === c.resource,
  );
  return v as unknown as TokenProjection;
}
export function identity(
  value: unknown,
  c: ClientConfiguration,
): OAuthIdentity {
  protocol(object(value));
  const v = value as Record<string, unknown>;
  protocol(
    exact(v, ["sub", "client_id", "scope", "resource"]) &&
      visible(v.sub, 128) &&
      v.client_id === c.clientId &&
      v.scope === c.scope &&
      v.resource === c.resource,
  );
  return {
    sub: v.sub as string,
    client_id: c.clientId,
    scope: c.scope,
    resource: c.resource,
  };
}
