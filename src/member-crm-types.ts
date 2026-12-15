// Head 108's member CRM tags, contact tags and segments (CRM01-CRM13), as
// contracts/v1/crm.schema.json declares them. VIEWER reaches no row; deleting a tag or a segment
// is OWNER/ADMIN only. Every edit names the version the caller read, so a stale write is refused
// as 409 crm_version_conflict instead of silently overwriting a newer one.

export type CrmTagColor =
  | "gray"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink";
export type CrmTagState = "ACTIVE" | "DELETED";

export interface CrmTag {
  id: string;
  name: string;
  color: CrmTagColor;
  state: CrmTagState;
  version: number;
  created_at: string;
  updated_at: string;
}
export interface CrmTagList {
  tags: CrmTag[];
}
export interface CrmTagCreateInput {
  name: string;
  color: CrmTagColor;
}
export interface CrmTagPatchInput {
  expected_version: number;
  name?: string;
  color?: CrmTagColor;
}
export interface CrmVersionInput {
  expected_version: number;
}
export interface CrmContactTag {
  contact_id: string;
  tag_id: string;
  state: "ACTIVE" | "REMOVED";
  version: number;
}

// A segment condition is the server's AST (internal/crmsegment): ids, enums, dates and numbers
// only, never personal data. The client bounds its size and shape; the server alone decides
// whether it is a valid tree and answers 422 crm_segment_invalid when it is not.
export type CrmCondition = Record<string, unknown>;
export interface CrmSegment {
  id: string;
  name: string;
  condition: CrmCondition;
  condition_version: 1 | 2;
  state: "ACTIVE" | "DELETED";
  version: number;
  created_at: string;
  updated_at: string;
}
export interface CrmSegmentList {
  segments: CrmSegment[];
}
export interface CrmSegmentCreateInput {
  name: string;
  condition: CrmCondition;
}
export interface CrmSegmentPatchInput {
  expected_version: number;
  name?: string;
  condition?: CrmCondition;
}
// The live count stops at 5000: capped true means "at least this many", never an exact figure.
export interface CrmSegmentCount {
  count: number;
  capped: boolean;
}
