import type { AutomationDefinition } from "./member-automation-flows-types.js";
import {
  attributeKey,
  clock,
  conditionField,
  eventName,
  filters,
  integer,
  matches,
  nodeID,
  only,
  operand,
  predicate,
  record,
  segmentID,
  text,
  triggerField,
  variable,
  type Row,
} from "./member-automation-flows-checks.js";
import { goal, plusNode, policy, recipients, segmentWatch, sendExtras } from "./member-automation-flows-plus-shape.js";

// The definition of contracts/v1/automation-flow.schema.json, checked member by member. A
// published version must satisfy isDefinition; a saved draft only isDraft, because the server
// stores any draft that decodes and proves the graph at publish. Graph rules are the server's.

export { nodeID };
export const workflowID = /^awf_[0-9a-f]{32}$/;
export const runID = /^arn_[0-9a-f]{32}$/;
const visible = /^[!-~]{1,128}$/;
const variableName = /^[A-Za-z0-9_]{1,40}$/;
export const definitionBytes = 32768;

// Each trigger kind's own sub-object; event carries its members on the trigger itself.
const triggerKinds: Record<string, (value: unknown) => boolean> = {
  date_attribute: (value) =>
    only(value, ["key", "recurrence", "at"], ["offset_days"]) &&
    matches(value.key, attributeKey) &&
    ["annual", "once"].includes(value.recurrence as string) &&
    matches(value.at, clock) &&
    (value.offset_days === undefined || integer(value.offset_days, -365, 365)),
  segment_entry: segmentWatch,
  segment_exit: segmentWatch,
  schedule: (value) =>
    only(value, ["segment_id", "cadence", "at", "max_audience"], ["weekdays"]) &&
    matches(value.segment_id, segmentID) &&
    ["daily", "weekly"].includes(value.cadence as string) &&
    matches(value.at, clock) &&
    integer(value.max_audience, 1, 20000) &&
    (value.weekdays === undefined ||
      (Array.isArray(value.weekdays) &&
        value.weekdays.length >= 1 &&
        value.weekdays.length <= 7 &&
        value.weekdays.every((day) => integer(day, 1, 7)) &&
        new Set(value.weekdays).size === value.weekdays.length)),
  attribute_change: (value) =>
    only(value, ["key"], ["from", "to"]) &&
    matches(value.key, attributeKey) &&
    (value.from === undefined || predicate(value.from)) &&
    (value.to === undefined || predicate(value.to)),
};

function trigger(value: unknown): boolean {
  if (!record(value)) return false;
  const kind = value.kind;
  if (kind === "event") {
    if (!only(value, ["kind", "event_name"], ["where", "allow_client_sources", "allow_form_sources"])) return false;
    if (!matches(value.event_name, eventName) || !optIns(value)) return false;
    return value.where === undefined || filters(value.where, triggerField);
  }
  const check = typeof kind === "string" ? triggerKinds[kind] : undefined;
  if (!check) return false;
  const optional = kind === "attribute_change" ? ["allow_client_sources", "allow_form_sources"] : [];
  if (!only(value, ["kind", kind as string], optional) || !optIns(value)) return false;
  return check(value[kind as string]);
}

// optIns checks the source opt-ins a trigger may carry.
function optIns(value: Record<string, unknown>): boolean {
  return ["allow_client_sources", "allow_form_sources"].every((key) => value[key] === undefined || typeof value[key] === "boolean");
}

const sendOptional = [
  "template_id",
  "template_version",
  "classification",
  "title",
  "body",
  "brand_id",
  "messagebase_id",
  "product_code",
  "targeting",
  "consent_reference",
  "variables",
  "fallback",
  "from_name",
  "reply_to",
  "push",
];
function send(value: unknown): boolean {
  if (!only(value, ["channel", "sender_id", "recipient"], sendOptional)) return false;
  if (typeof value.channel !== "string" || !Object.hasOwn(recipients, value.channel)) return false;
  if (!matches(value.sender_id, visible) || value.recipient !== recipients[value.channel]) return false;
  if (!sendExtras(value)) return false;
  for (const key of ["template_id", "brand_id", "messagebase_id", "product_code", "consent_reference"])
    if (key in value && !matches(value[key], visible)) return false;
  if ("template_version" in value && !integer(value.template_version, 1)) return false;
  if ("classification" in value && !["TRANSACTIONAL", "ADVERTISEMENT"].includes(value.classification as string))
    return false;
  if ("title" in value && !text(value.title, 120)) return false;
  if ("body" in value && !text(value.body, 2000, 1)) return false;
  if ("targeting" in value && !["I", "M", "N"].includes(value.targeting as string)) return false;
  if (!("variables" in value)) return true;
  const variables = value.variables;
  return (
    record(variables) &&
    Object.keys(variables).length <= 32 &&
    Object.entries(variables).every(([name, row]) => variableName.test(name) && variable(row))
  );
}

function split(value: unknown): boolean {
  if (!only(value, ["branches"]) || !Array.isArray(value.branches)) return false;
  const branches = value.branches;
  return (
    branches.length >= 2 &&
    branches.length <= 4 &&
    branches.every(
      (row) => only(row, ["percent"], ["next"]) && integer(row.percent, 1, 99) && (row.next === undefined || matches(row.next, nodeID)),
    ) &&
    branches.reduce((sum, row) => sum + (row as Row & { percent: number }).percent, 0) === 100
  );
}

const nodeBodies = ["condition", "wait", "send", "split", "wait_event", "update_profile", "webhook"];
// node checks that exactly the sub-object of the node's kind is present, that stop carries no
// successor and that a condition or a split branches instead of naming next.
function node(value: unknown): boolean {
  if (!only(value, ["id", "kind"], ["next", ...nodeBodies])) return false;
  if (!matches(value.id, nodeID)) return false;
  if ("next" in value && !matches(value.next, nodeID)) return false;
  const bodies = nodeBodies.filter((key) => key in value);
  switch (value.kind) {
    case "stop":
      return bodies.length === 0 && !("next" in value);
    case "condition": {
      const row = value.condition;
      return (
        bodies.join() === "condition" &&
        !("next" in value) &&
        only(row, ["field", "op"], ["value", "then", "else"]) &&
        matches(row.field, conditionField) &&
        operand(row) &&
        [row.then, row.else].every((next) => next === undefined || matches(next, nodeID))
      );
    }
    case "wait":
      return bodies.join() === "wait" && only(value.wait, ["duration_seconds"]) && integer(value.wait.duration_seconds, 60, 604800);
    case "send":
      return bodies.join() === "send" && send(value.send);
    case "split":
      return bodies.join() === "split" && !("next" in value) && split(value.split);
    default:
      return plusNode(value, bodies);
  }
}

const size = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

export function isDefinition(value: unknown): value is AutomationDefinition {
  if (!only(value, ["trigger", "start", "nodes"], ["goal", "policy"])) return false;
  if (!trigger(value.trigger) || !matches(value.start, nodeID)) return false;
  if (value.goal !== undefined && !goal(value.goal)) return false;
  if (value.policy !== undefined && !policy(value.policy)) return false;
  const nodes = value.nodes;
  if (!Array.isArray(nodes) || nodes.length < 1 || nodes.length > 20 || !nodes.every(node)) return false;
  return size(value) <= definitionBytes;
}

// isDraft is the lenient draft_definition: any of the five members, a trigger, goal and policy
// object, a start string and node objects, within the size the server stores. Everything else is
// proved at publish.
export function isDraft(value: unknown): value is Partial<AutomationDefinition> {
  if (!only(value, [], ["trigger", "start", "nodes", "goal", "policy"])) return false;
  if ([value.goal, value.policy].some((member) => member !== undefined && !record(member))) return false;
  if (value.trigger !== undefined && !record(value.trigger)) return false;
  if (value.start !== undefined && typeof value.start !== "string") return false;
  if (value.nodes !== undefined && !(Array.isArray(value.nodes) && value.nodes.every(record))) return false;
  return size(value) <= definitionBytes;
}

// copy returns a structural copy, so neither a caller's later edit nor the decoded answer is
// shared with what the client returned.
export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
