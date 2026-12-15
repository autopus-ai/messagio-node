import type { CrmStyle } from "./member-crm-growth-types.js";
// Head 168's on-site messages (crm-onsite.schema.json, COS01-COS06): the modal, bottom sheet and
// banner messages the browser SDK shows on the workspace's own pages, and their results.
export type CrmOnsitePlacement = "MODAL" | "BOTTOM_SHEET" | "BANNER_TOP" | "BANNER_BOTTOM";
// url is required for LINK and refused for CLOSE; https only.
export type CrmOnsiteButton = { label: string; action: "LINK" | "CLOSE"; url?: string };
// At least one of title and body is non-empty; a button and a form exclude each other, and a
// banner carries no image and no form.
export type CrmOnsiteContent = {
  title: string;
  body: string;
  image_url?: string;
  image_alt?: string;
  button?: CrmOnsiteButton;
  form_id?: string;
  // The message's look (crm-onsite.schema.json style).
  style?: CrmStyle;
};
export type CrmOnsitePageRule = { match: "CONTAINS" | "EQUALS" | "STARTS_WITH"; value: string };
// segment_id is required for SEGMENT and refused for EVERYONE.
export type CrmOnsiteTargeting = { pages: CrmOnsitePageRule[]; audience: "EVERYONE" | "SEGMENT"; segment_id?: string };
export type CrmOnsiteTrigger = {
  kind: "ON_LOAD" | "AFTER_SECONDS" | "SCROLL_PERCENT" | "EXIT_INTENT";
  seconds?: number;
  percent?: number;
};
export type CrmOnsiteFrequency = { kind: "ONCE_PER_VISITOR" | "ONCE_PER_SESSION" | "EVERY_N_DAYS"; days?: number };
export type CrmOnsiteState = "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
export type CrmOnsiteMessage = {
  id: string;
  name: string;
  state: CrmOnsiteState;
  placement: CrmOnsitePlacement;
  content: CrmOnsiteContent;
  // Advertising content is delivered with the exact (광고) label at the start of the title or body.
  advertisement: boolean;
  targeting: CrmOnsiteTargeting;
  trigger: CrmOnsiteTrigger;
  frequency: CrmOnsiteFrequency;
  dismissible_forever: boolean;
  starts_at: string | null;
  ends_at: string | null;
  warnings: "looks_like_advertisement"[];
  version: number;
  created_at: string;
  updated_at: string;
};
export type CrmOnsiteMessageList = { messages: CrmOnsiteMessage[] };
type CrmOnsiteEditable = {
  advertisement?: boolean;
  targeting?: CrmOnsiteTargeting;
  trigger?: CrmOnsiteTrigger;
  frequency?: CrmOnsiteFrequency;
  dismissible_forever?: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
};
// A new message is DRAFT; omitted members take the server's defaults.
export type CrmOnsiteMessageCreateInput = CrmOnsiteEditable & {
  name: string;
  placement: CrmOnsitePlacement;
  content: CrmOnsiteContent;
};
// ARCHIVED is reached through archive() only; an archived message changes no more.
export type CrmOnsiteMessagePatchInput = CrmOnsiteEditable & {
  expected_version: number;
  name?: string;
  placement?: CrmOnsitePlacement;
  content?: CrmOnsiteContent;
  state?: "DRAFT" | "ACTIVE" | "PAUSED";
};
export type CrmOnsiteResultDay = { day: string; impressions: number; clicks: number; form_submissions: number };
// ctr is clicks / impressions, null without impressions; days are the last 30 KST days.
export type CrmOnsiteResults = {
  message_id: string;
  impressions: number;
  clicks: number;
  dismissals: number;
  form_submissions: number;
  ctr: number | null;
  since: string;
  as_of: string;
  days: CrmOnsiteResultDay[];
};
