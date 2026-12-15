import {
  eventName,
  clock,
  filters,
  integer,
  matches,
  nodeID,
  only,
  propertyField,
  record,
  segmentID,
  text,
  values,
  type Row,
} from "./member-automation-flows-checks.js";

// Head 119's definition members (contract.md §1), checked member by member like the earlier
// kinds: the segment_exit trigger, the wait_event, update_profile and webhook nodes, and the
// optional goal and policy. Workspace references (registered events, ACTIVE tags, subscribed
// endpoints) are the server's to prove at publish.

const tagID = /^tag_[0-9a-f]{32}$/;
const endpointID = /^whe_[0-9a-f]{32}$/;
const includes = ["profile_id", "external_id", "event"];

// segmentWatch is a segment_entry or segment_exit trigger: a saved segment evaluated every
// 15 minutes to 7 days.
export const segmentWatch = (value: unknown) =>
  only(value, ["segment_id", "interval_minutes"]) &&
  matches(value.segment_id, segmentID) &&
  integer(value.interval_minutes, 15, 10080);

const successor = (value: unknown) => value === undefined || matches(value, nodeID);

function waitEvent(value: unknown): boolean {
  return (
    only(value, ["event_name", "timeout_seconds"], ["where", "on_event", "on_timeout"]) &&
    matches(value.event_name, eventName) &&
    (value.where === undefined || filters(value.where, propertyField)) &&
    integer(value.timeout_seconds, 60, 604800) &&
    successor(value.on_event) &&
    successor(value.on_timeout)
  );
}

function tagList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 10 && value.every((id) => matches(id, tagID));
}
function updateProfile(value: unknown): boolean {
  if (!only(value, [], ["tags_add", "tags_remove", "attributes"])) return false;
  const added = value.tags_add ?? [];
  const removed = value.tags_remove ?? [];
  if (!tagList(added) || !tagList(removed)) return false;
  const all = [...added, ...removed];
  if (new Set(all).size !== all.length) return false;
  if (value.attributes !== undefined && !values(value.attributes, 10)) return false;
  return all.length > 0 || Object.keys((value.attributes as Row | undefined) ?? {}).length > 0;
}

function webhook(value: unknown): boolean {
  if (!only(value, ["endpoint_id"], ["body", "include"]) || !matches(value.endpoint_id, endpointID)) return false;
  if (value.body !== undefined && !values(value.body, 32)) return false;
  if (value.include === undefined) return true;
  const list = value.include;
  return (
    Array.isArray(list) && list.every((one) => includes.includes(one as string)) && new Set(list).size === list.length
  );
}

// plusNode checks a head-119 node: exactly its own sub-object, and next only where the kind
// continues by it (a wait_event branches by on_event and on_timeout instead).
export function plusNode(value: Row, bodies: string[]): boolean {
  switch (value.kind) {
    case "wait_event":
      return bodies.join() === "wait_event" && !("next" in value) && waitEvent(value.wait_event);
    case "update_profile":
      return bodies.join() === "update_profile" && updateProfile(value.update_profile);
    case "webhook":
      return bodies.join() === "webhook" && webhook(value.webhook);
    default:
      return false;
  }
}

export const goal = (value: unknown) =>
  only(value, ["event_name"], ["where", "window_days"]) &&
  matches(value.event_name, eventName) &&
  (value.where === undefined || filters(value.where, propertyField)) &&
  (value.window_days === undefined || integer(value.window_days, 1, 30));

function entry(value: unknown): boolean {
  if (!only(value, ["mode"], ["period_days"])) return false;
  if (value.mode === "once_per_period") return integer(value.period_days, 1, 365);
  return ["always", "once"].includes(value.mode as string) && value.period_days === undefined;
}
const quietHours = (value: unknown) =>
  only(value, ["start", "end"], ["action"]) &&
  matches(value.start, clock) &&
  matches(value.end, clock) &&
  value.start !== value.end &&
  (value.action === undefined || ["defer", "skip"].includes(value.action as string));
function frequencyCap(value: unknown): boolean {
  if (!only(value, ["max", "window"], ["hours"]) || !integer(value.max, 1, 100)) return false;
  if (value.window === "rolling_hours") return integer(value.hours, 1, 168);
  return ["day", "week"].includes(value.window as string) && value.hours === undefined;
}
export const policy = (value: unknown) =>
  only(value, [], ["entry", "quiet_hours", "frequency_cap", "on_capped"]) &&
  (value.entry === undefined || entry(value.entry)) &&
  (value.quiet_hours === undefined || quietHours(value.quiet_hours)) &&
  (value.frequency_cap === undefined || frequencyCap(value.frequency_cap)) &&
  (value.on_capped === undefined || ["skip", "defer"].includes(value.on_capped as string));

// Each channel's one recipient: a phone channel the profile's contact, EMAIL its primary address
// and PUSH its subscribed devices.
export const recipients: Record<string, string> = {
  ALIMTALK: "profile_contact",
  BRAND: "profile_contact",
  RCS: "profile_contact",
  SMS: "profile_contact",
  EMAIL: "profile_email",
  PUSH: "profile_devices",
};
// sendExtras checks the members a later channel adds to a send: an RCS node's SMS/LMS fallback,
// an EMAIL node's display name and Reply-To, and a PUSH node's content. Their inner rules are the
// server's, proved at publish.
export function sendExtras(value: Row): boolean {
  if ("fallback" in value && (value.channel !== "RCS" || !record(value.fallback))) return false;
  if (("from_name" in value || "reply_to" in value) && value.channel !== "EMAIL") return false;
  if ("from_name" in value && !text(value.from_name, 64, 1)) return false;
  if ("reply_to" in value && !text(value.reply_to, 254, 3)) return false;
  return !("push" in value) || (value.channel === "PUSH" && record(value.push));
}
