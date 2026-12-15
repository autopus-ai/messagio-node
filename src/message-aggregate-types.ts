import type {
  MessageChannel,
  MessageChannelCounts,
  MessageFilter,
  MessageState,
} from "./types.js";

// group buckets the send group each message belongs to; a message with no group is no bucket.
// template buckets one template version; a message with no template lineage is no bucket.
export type MessageAggregateDimension = "day" | "sender" | "group" | "template";
export interface MessageAggregateQuery extends MessageFilter {
  dimension: MessageAggregateDimension;
}
export type MessageTemplateKind = "ALIMTALK" | "KAKAO_BRAND" | "RCS" | "NAVERTALK";
// Short-link evidence of one template version's messages. Only a message whose body was
// shortened has a link, so linked_messages - never the bucket total - is a click rate's
// denominator. clicks are human-class clicks including repeats; there is no read metric.
export interface MessageTemplateLinks {
  linked_messages: number;
  clicks: number;
  unique_recipients: number;
}
// name is the template's current catalog name (an Alimtalk template's code), or null when none
// is available; show the identifier and version then. links is null where no short links exist.
export interface MessageTemplateRef {
  kind: MessageTemplateKind;
  id: string;
  version: number;
  name: string | null;
  name_status: "current" | "deleted" | "unresolved";
  links: MessageTemplateLinks | null;
}
export interface MessageTemplateLinkCoverage {
  swept_before: string;
  truncated: boolean;
}
export interface MessageAggregateBucket {
  key: string;
  total: number;
  state_counts: Record<MessageState, number>;
  channels: Record<MessageChannel, MessageChannelCounts>;
  // Present on the template axis alone.
  template?: MessageTemplateRef;
}
export interface MessageAggregate {
  from: string;
  to: string;
  dimension: MessageAggregateDimension;
  total: number;
  buckets: MessageAggregateBucket[];
  // The template axis alone states its top-100 cut and its click coverage.
  truncated?: boolean;
  omitted_total?: number;
  link_clicks?: MessageTemplateLinkCoverage | null;
}
