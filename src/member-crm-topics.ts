import { MemberTransport, type MemberMethod } from "./member-transport.js";
import { exact } from "./member-projections.js";
import { queryString } from "./member-query.js";
import { check } from "./validation.js";
import type { RequestOptions } from "./types.js";
import { bounded, fields, instant, named, oneOf, patchFields, profileID, refuse } from "./member-crm-shape.js";

// Head 167's subscription topics (crm-topics.schema.json, CRT01-CRT06): the workspace's topics a
// profile subscribes to per channel, and one profile's choices beside its own channel consents.
export type CrmTopicChannel = "email" | "push" | "sms";
export type CrmTopic = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  channels: CrmTopicChannel[];
  default_subscribed: boolean;
  state: "ACTIVE" | "ARCHIVED";
  version: number;
  created_at: string;
  updated_at: string;
};
export type CrmTopicList = { topics: CrmTopic[] };
// Without key a stable key is generated; a key another ACTIVE topic holds is crm_duplicate.
export type CrmTopicCreateInput = {
  key?: string;
  name: string;
  description?: string;
  channels: CrmTopicChannel[];
  default_subscribed: boolean;
};
// The key never changes; an empty description clears it.
export type CrmTopicPatchInput = {
  expected_version: number;
  name?: string;
  description?: string;
  channels?: CrmTopicChannel[];
  default_subscribed?: boolean;
};
export type CrmTopicChoice = { topic_id: string; channel: CrmTopicChannel; subscribed: boolean };
// A choice the profile never made answers the topic's default with the zero time and an empty source.
export type CrmStoredTopicChoice = CrmTopicChoice & { at: string; source: string };
export type CrmChannelConsent = "GRANTED" | "DENIED" | "UNKNOWN";
export type CrmProfileTopics = {
  profile_id: string;
  channel_consents: Record<CrmTopicChannel, CrmChannelConsent>;
  topics: CrmTopic[];
  choices: CrmStoredTopicChoice[];
};
export type CrmProfileTopicsInput = { choices: CrmTopicChoice[] };

export const topicID = /^top_[0-9a-f]{32}$/;
const topicKey = /^[a-z][a-z0-9_]{0,39}$/;
const topicChannel = oneOf(["email", "push", "sms"] as const);
const consent = oneOf(["GRANTED", "DENIED", "UNKNOWN"] as const);
const bodyBytes = 4096;
const choicesBytes = 16384;
const answerBytes = 524288;
const channels = (value: unknown) =>
  Array.isArray(value) && value.length >= 1 && value.length <= 3 && new Set(value).size === value.length &&
  value.every(topicChannel);
const description = (value: unknown) => typeof value === "string" && [...value].length <= 200;
const topicChecks = {
  key: (value: unknown) => typeof value === "string" && topicKey.test(value),
  name: (value: unknown) => named(value, 60),
  description,
  channels,
  default_subscribed: (value: unknown) => typeof value === "boolean",
};
const choice = (value: unknown) => {
  try {
    fields(value, ["topic_id", "channel", "subscribed"], [], {
      topic_id: (id) => typeof id === "string" && topicID.test(id),
      channel: topicChannel,
      subscribed: (subscribed) => typeof subscribed === "boolean",
    });
    return true;
  } catch {
    return false;
  }
};

export function topic(value: unknown): CrmTopic {
  const row = exact(value, [
    "id", "key", "name", "description", "channels", "default_subscribed", "state", "version", "created_at", "updated_at",
  ]);
  refuse(typeof row.id === "string" && topicID.test(row.id) && typeof row.key === "string" && topicKey.test(row.key));
  refuse(named(row.name, 60) && (row.description === null || description(row.description)) && channels(row.channels));
  refuse(typeof row.default_subscribed === "boolean" && (row.state === "ACTIVE" || row.state === "ARCHIVED"));
  refuse(bounded(row.version, 1, Number.MAX_SAFE_INTEGER) && instant(row.created_at) && instant(row.updated_at));
  return { ...(row as unknown as CrmTopic), channels: [...(row.channels as CrmTopicChannel[])] };
}
function topics(value: unknown): CrmTopic[] {
  refuse(Array.isArray(value));
  return value.map(topic);
}
function storedChoice(value: unknown): CrmStoredTopicChoice {
  const row = exact(value, ["topic_id", "channel", "subscribed", "at", "source"]);
  refuse(typeof row.topic_id === "string" && topicID.test(row.topic_id) && topicChannel(row.channel));
  refuse(typeof row.subscribed === "boolean" && instant(row.at) && typeof row.source === "string");
  return row as unknown as CrmStoredTopicChoice;
}
export function profileTopics(value: unknown): CrmProfileTopics {
  const row = exact(value, ["profile_id", "channel_consents", "topics", "choices"]);
  refuse(typeof row.profile_id === "string" && profileID.test(row.profile_id));
  const consents = exact(row.channel_consents, ["email", "push", "sms"]);
  refuse(consent(consents.email) && consent(consents.push) && consent(consents.sms));
  refuse(Array.isArray(row.choices));
  return {
    profile_id: row.profile_id,
    channel_consents: consents as CrmProfileTopics["channel_consents"],
    topics: topics(row.topics),
    choices: (row.choices as unknown[]).map(storedChoice),
  };
}

// MemberCrmTopics owns head 167's topic rows. OWNER, ADMIN and DEVELOPER read; OWNER and ADMIN
// write. No row takes an Idempotency-Key: a retried create answers crm_duplicate for a stated key,
// and every other write names the version the caller read or replaces the stated choices whole.
export class MemberCrmTopics {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // CRT01: at most 30 topics.
  async list(options: RequestOptions = {}): Promise<CrmTopicList> {
    const row = exact(await this.#call("/topics", "GET", 200, options), ["topics"]);
    refuse(Array.isArray(row.topics) && row.topics.length <= 30);
    return { topics: topics(row.topics) };
  }
  // CRT02 (OWNER/ADMIN). Past 30 ACTIVE topics the server answers crm_limit_reached.
  async create(input: CrmTopicCreateInput, options: RequestOptions = {}): Promise<CrmTopic> {
    const body = fields(input, ["name", "channels", "default_subscribed"], ["key", "description"], topicChecks);
    return topic(await this.#call("/topics", "POST", 201, options, body));
  }
  // CRT03 (OWNER/ADMIN) changes at least one member at the version read.
  async update(topicId: string, input: CrmTopicPatchInput, options: RequestOptions = {}): Promise<CrmTopic> {
    const body = patchFields(input, ["name", "description", "channels", "default_subscribed"], topicChecks);
    const answer = topic(await this.#call(this.#topic(topicId), "PATCH", 200, options, body));
    refuse(answer.id === topicId);
    return answer;
  }
  // CRT04 (OWNER/ADMIN) archives the topic at the version read.
  async archive(topicId: string, input: { expected_version: number }, options: RequestOptions = {}): Promise<void> {
    const { expected_version } = fields(input, ["expected_version"], [], {
      expected_version: (value) => bounded(value, 1, Number.MAX_SAFE_INTEGER),
    });
    const path = this.#topic(topicId) + queryString({ expected_version: expected_version as number });
    await this.#call(path, "DELETE", 204, options);
  }
  // CRT05: the profile (or an alias of it) with its channel consents, the topics and its choices.
  async getProfileTopics(profileId: string, options: RequestOptions = {}): Promise<CrmProfileTopics> {
    return profileTopics(await this.#call(this.#profile(profileId), "GET", 200, options));
  }
  // CRT06 (OWNER/ADMIN) stores 1-90 choices. A topic never grants a channel the profile denied.
  async setProfileTopics(
    profileId: string,
    input: CrmProfileTopicsInput,
    options: RequestOptions = {},
  ): Promise<CrmProfileTopics> {
    const body = fields(input, ["choices"], [], {
      choices: (value) => Array.isArray(value) && value.length >= 1 && value.length <= 90 && value.every(choice),
    });
    return profileTopics(await this.#call(this.#profile(profileId), "PUT", 200, options, body));
  }
  #call(
    suffix: string,
    method: MemberMethod,
    expected: number,
    options: RequestOptions,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    const path = this.#transport.v1("/crm" + suffix);
    const text = body === undefined ? undefined : JSON.stringify(body);
    const limit = text === undefined ? undefined : suffix.startsWith("/profiles/") ? choicesBytes : bodyBytes;
    return this.#transport.request(path, method, expected, options, text, undefined, limit, answerBytes);
  }
  // Item paths are built only from well-formed ids, so a missing or traversing id can never
  // address the collection or a sibling route instead.
  #topic(topicId: string): string {
    check(typeof topicId === "string" && topicID.test(topicId));
    return "/topics/" + topicId;
  }
  #profile(profileId: string): string {
    check(typeof profileId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(profileId));
    return "/profiles/" + profileId + "/topics";
  }
}
