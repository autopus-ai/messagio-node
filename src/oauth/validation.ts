import { timingSafeEqual } from "node:crypto";
import { MsgmcpError } from "../errors.js";
import { check, origin, visible } from "../validation.js";
import type {
  ClientConfiguration,
  PublicOAuthClientOptions,
  OAuthOptions,
} from "./types.js";
export const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
export const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
export function opaque(v: unknown): v is string {
  if (!visible(v, 43) || v.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(v))
    return false;
  const raw = Buffer.from(v, "base64url");
  return raw.length === 32 && raw.toString("base64url") === v;
}
export function validURI(v: unknown, resource = false): v is string {
  if (
    !visible(v, 2048) ||
    v.includes("#") ||
    v.includes("\\") ||
    /%(?![0-9a-f]{2})/i.test(v)
  )
    return false;
  try {
    const url = new URL(v);
    if (url.username || url.password) return false;
    if (v.startsWith("https://") && url.hostname) return true;
    if (resource && v.startsWith("urn:") && /^urn:[^:]{2,}:.+$/.test(v))
      return true;
    const labels = url.protocol.slice(0, -1).split(".");
    return (
      !url.host &&
      url.pathname.startsWith("/") &&
      labels.length > 1 &&
      labels.every((label) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))
    );
  } catch {
    return false;
  }
}
export function scopes(v: unknown): string {
  check(typeof v === "string" && v.length > 0 && v.length <= 512);
  const parts = v.split(" ");
  check(
    parts.length <= 64 &&
      new Set(parts).size === parts.length &&
      parts.every((s) => /^[A-Za-z0-9._:/-]{1,128}$/.test(s)),
  );
  return parts.sort().join(" ");
}
export function configuration(
  options: PublicOAuthClientOptions,
): ClientConfiguration {
  try {
    check(
      object(options) &&
        Object.keys(options).every((k) =>
          [
            "publicBaseURL",
            "issuer",
            "authorizationEndpoint",
            "clientId",
            "redirectURI",
            "scope",
            "resource",
            "fetch",
          ].includes(k),
        ),
    );
    check(
      typeof options.publicBaseURL === "string" &&
        typeof options.issuer === "string" &&
        typeof options.authorizationEndpoint === "string",
    );
    const base = origin(options.publicBaseURL),
      issuer = origin(options.issuer),
      endpoint = new URL(options.authorizationEndpoint);
    origin(endpoint.origin);
    check(
      endpoint.pathname === "/oauth/consent" &&
        !endpoint.username &&
        !endpoint.password &&
        !options.authorizationEndpoint.includes("?") &&
        !options.authorizationEndpoint.includes("#") &&
        !options.authorizationEndpoint.includes("\\"),
    );
    check(
      visible(options.clientId, 128) &&
        validURI(options.redirectURI) &&
        validURI(options.resource, true),
    );
    const redirect = new URL(options.redirectURI);
    check(
      ![...redirect.searchParams.keys()].some((k) =>
        ["code", "state", "error", "error_description"].includes(
          k.toLowerCase(),
        ),
      ),
    );
    const fetcher = options.fetch ?? globalThis.fetch;
    check(typeof fetcher === "function");
    return Object.freeze({
      base,
      issuer,
      authorizationEndpoint: options.authorizationEndpoint,
      clientId: options.clientId,
      redirectURI: options.redirectURI,
      scope: scopes(options.scope),
      resource: options.resource,
      fetcher,
    });
  } catch {
    throw new MsgmcpError(
      "validation",
      undefined,
      "oauth_configuration_invalid",
    );
  }
}
export function requestOptions(options: OAuthOptions): void {
  check(
    object(options) &&
      Object.keys(options).every((k) => k === "signal") &&
      (options.signal === undefined || options.signal instanceof AbortSignal),
  );
}
export function callback(
  callbackURL: unknown,
  redirectURI: string,
  state: string,
  issuer?: string,
): { denied: true } | { denied: false; code: string } {
  const fail = (): never => {
    throw new MsgmcpError("validation", undefined, "oauth_callback_invalid");
  };
  if (
    !visible(callbackURL, 4096) ||
    callbackURL.includes("#") ||
    callbackURL.includes("\\") ||
    /%(?![0-9a-f]{2})/i.test(callbackURL)
  )
    return fail();
  const bases = [redirectURI, new URL(redirectURI).href];
  const prefix = bases
    .map(
      (base) =>
        base +
        (base.endsWith("?") || base.endsWith("&")
          ? ""
          : base.includes("?")
            ? "&"
            : "?"),
    )
    .find((v) => callbackURL.startsWith(v));
  if (!prefix) return fail();
  const q = new URLSearchParams(callbackURL.slice(prefix.length));
  // RFC 9207: a server that names itself with iss must name the configured issuer, which stops
  // a response minted by another authorization server from being accepted here.
  const iss = q.getAll("iss");
  if (iss.length > 1 || (iss.length === 1 && iss[0] !== issuer)) return fail();
  if (
    [...q.keys()].length !== 2 + iss.length ||
    q.getAll("state").length !== 1 ||
    !opaque(q.get("state")) ||
    !opaque(state) ||
    !timingSafeEqual(Buffer.from(q.get("state")!), Buffer.from(state))
  )
    return fail();
  if (q.getAll("error").length === 1 && q.get("error") === "access_denied")
    return { denied: true };
  if (q.getAll("code").length === 1 && opaque(q.get("code")))
    return { denied: false, code: q.get("code")! };
  return fail();
}
