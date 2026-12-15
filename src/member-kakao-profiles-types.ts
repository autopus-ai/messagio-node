import { MsgmcpError } from "./errors.js";
import { exact, identifier, instant } from "./member-projections.js";

// The declared bounds of the Kakao profile routes (KKP01-KKP07). They are the server's,
// restated so an obviously invalid request is refused before it is sent; nothing is defaulted.
export const kakaoRequestBytes = 4096;
export const kakaoPageLimit = 100;
const profileStates = ["REGISTERED", "SYNTHETIC_REGISTERED"] as const;
const resultStates = ["UNKNOWN", "SUCCEEDED", "REJECTED"] as const;

export interface KakaoChallengeInput {
  channel_id: string;
  phone: string;
  category_code: string;
}
export interface KakaoRegisterInput {
  challenge_id: string;
  token: string;
}
export interface KakaoProfileChallenge {
  id: string;
  expires_at: string;
}
export interface KakaoProfile {
  id: string;
  channel_id: string;
  // SYNTHETIC_REGISTERED is a profile the provider accepted without a live channel binding.
  state: (typeof profileStates)[number];
  created_at: string;
}
// One attempt outcome. UNKNOWN is reported as given: it is the provider's undecided answer and
// is never resolved into a success or a rejection here. replayed says the server recognised
// the caller's idempotency key, and is never inferred from the status.
export interface KakaoProfileResult {
  status: (typeof resultStates)[number];
  replayed: boolean;
  challenge?: KakaoProfileChallenge;
  profile?: KakaoProfile;
}
export interface KakaoProfileQuery {
  limit?: number;
  after_id?: string;
}
export interface KakaoProfilePage {
  profiles: KakaoProfile[];
  // Empty when no further page exists; it is always present.
  next_after_id: string;
}

const fail = (): never => {
  throw new MsgmcpError("protocol");
};
export const kakaoChannel = (value: unknown): value is string =>
  typeof value === "string" && /^[!-~]{1,128}$/.test(value);

export function kakaoProfile(value: unknown): KakaoProfile {
  const row = exact(value, ["id", "channel_id", "state", "created_at"]);
  if (
    !identifier(row.id) ||
    !kakaoChannel(row.channel_id) ||
    !(profileStates as readonly string[]).includes(row.state as string) ||
    !instant(row.created_at)
  )
    return fail();
  return {
    id: row.id,
    channel_id: row.channel_id,
    state: row.state as KakaoProfile["state"],
    created_at: row.created_at,
  };
}
export function kakaoAttempt(value: unknown): KakaoProfileResult {
  const row = exact(value, ["status", "replayed"], ["challenge", "profile"]);
  if (
    !(resultStates as readonly string[]).includes(row.status as string) ||
    typeof row.replayed !== "boolean"
  )
    return fail();
  const result: KakaoProfileResult = {
    status: row.status as KakaoProfileResult["status"],
    replayed: row.replayed,
  };
  if (Object.hasOwn(row, "challenge")) {
    const challenge = exact(row.challenge, ["id", "expires_at"]);
    if (!identifier(challenge.id) || !instant(challenge.expires_at))
      return fail();
    result.challenge = {
      id: challenge.id,
      expires_at: challenge.expires_at,
    };
  }
  if (Object.hasOwn(row, "profile")) result.profile = kakaoProfile(row.profile);
  return result;
}
export function kakaoProfilePage(
  value: unknown,
  query: KakaoProfileQuery,
): KakaoProfilePage {
  const root = exact(value, ["profiles", "next_after_id"]);
  if (
    !Array.isArray(root.profiles) ||
    root.profiles.length > (query.limit ?? kakaoPageLimit) ||
    (root.next_after_id !== "" && !identifier(root.next_after_id))
  )
    return fail();
  const seen = new Set<string>();
  const profiles = root.profiles.map((entry) => {
    const row = kakaoProfile(entry);
    if (seen.has(row.id)) return fail();
    seen.add(row.id);
    return row;
  });
  return { profiles, next_after_id: root.next_after_id as string };
}
