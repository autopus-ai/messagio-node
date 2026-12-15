import { exact, version } from "./member-projections.js";
import {
  bounded,
  condition,
  listOf,
  named,
  oneOf,
  refuse,
  segmentID,
  stamped,
  tagID,
} from "./member-crm-shape.js";
import type {
  CrmContactTag,
  CrmSegment,
  CrmSegmentCount,
  CrmSegmentList,
  CrmTag,
  CrmTagColor,
  CrmTagList,
} from "./member-crm-types.js";

export const tagColors: readonly CrmTagColor[] = [
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
];
export const tagColor = oneOf(tagColors);
const states = oneOf(["ACTIVE", "DELETED"] as const);
const stamps = ["created_at", "updated_at"] as const;

export function tag(value: unknown): CrmTag {
  const row = exact(value, ["id", "name", "color", "state", "version", ...stamps]);
  refuse(typeof row.id === "string" && tagID.test(row.id));
  refuse(named(row.name) && tagColor(row.color) && states(row.state));
  stamped(row, stamps);
  return row as unknown as CrmTag;
}
export const tagList = (value: unknown): CrmTagList => listOf(value, "tags", tag) as unknown as CrmTagList;

export function contactTag(value: unknown, contactId: string, tagId: string): CrmContactTag {
  const row = exact(value, ["contact_id", "tag_id", "state", "version"]);
  // The answer names the very pair the caller addressed; another pair is not this write.
  refuse(row.contact_id === contactId && row.tag_id === tagId);
  refuse((row.state === "ACTIVE" || row.state === "REMOVED") && version(row.version));
  return row as unknown as CrmContactTag;
}

const segmentFields = ["id", "name", "condition", "condition_version", "state", "version", ...stamps];
export function segment(value: unknown): CrmSegment {
  const row = exact(value, segmentFields);
  refuse(typeof row.id === "string" && segmentID.test(row.id));
  refuse(named(row.name) && condition(row.condition) && states(row.state));
  refuse(row.condition_version === 1 || row.condition_version === 2);
  stamped(row, stamps);
  return row as unknown as CrmSegment;
}
export const segmentList = (value: unknown): CrmSegmentList =>
  listOf(value, "segments", segment) as unknown as CrmSegmentList;

export function segmentCount(value: unknown): CrmSegmentCount {
  const row = exact(value, ["count", "capped"]);
  refuse(bounded(row.count, 0, 5000) && typeof row.capped === "boolean");
  // A capped answer is the ceiling itself; a smaller capped count would claim a bound it is not.
  refuse(!row.capped || row.count === 5000);
  return row as unknown as CrmSegmentCount;
}
