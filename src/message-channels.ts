// Generated from contracts/v1/message-list.schema.json by
// scripts/client-ci-channels.mjs. Do not edit by hand.
// channels is the declared reporting channel set, in contract order. A per-channel map
// may omit a channel, which reads as zero; a key outside this set is refused.
export const channels = ["SMS", "LMS", "MMS", "ALIMTALK", "FRIENDTALK", "RCS", "NAVERTALK"] as const;
export type MessageChannel = (typeof channels)[number];
// bodyByteCeilings is the largest stored body each channel admits. A detail or list row
// whose body_bytes exceeds its own channel's ceiling is refused, not clamped.
export const bodyByteCeilings: Record<MessageChannel, number> = {
  SMS: 2000,
  LMS: 2000,
  MMS: 2000,
  ALIMTALK: 4000,
  FRIENDTALK: 4000,
  RCS: 2000,
  NAVERTALK: 4000,
};
