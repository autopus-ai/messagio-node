import { MsgmcpError } from "./errors.js";
import { exact, identifier, instant } from "./member-projections.js";
import type {
  MessagingExperiment,
  MessagingExperimentChannelCounts,
  MessagingExperimentDetail,
  MessagingExperimentStateCounts,
  MessagingExperimentVariant,
  MessagingExperimentVariantAnalysis,
} from "./member-messaging-experiments-types.js";

// The closed projections of head 88's experiment answers. They live beside the client rather
// than inside it so both files stay readable: an unknown field is a protocol failure here,
// which is what keeps a winner, a significance verdict, an interval or a p-value out of the
// answer - a server that started emitting one is refused rather than forwarded.
const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const deliveryStates: readonly string[] = [
  "accepted",
  "dispatching",
  "provider_accepted",
  "sent",
  "delivered",
  "failed",
  "delivery_unknown",
];
const coverages: Record<string, true> = { COMPLETE: true, PARTIAL: true };
const counted = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
// A name and a variant label are free text with a declared length bound: they carry spaces
// and non-ASCII words, so the printable-ASCII token rule the identifier surfaces use would
// refuse legitimate values here.
export const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= max;

function stateCounts(value: unknown): MessagingExperimentStateCounts {
  const fields = exact(value, deliveryStates);
  for (const state of deliveryStates)
    if (!counted(fields[state])) fail();
  return fields as unknown as MessagingExperimentStateCounts;
}
function channelCounts(value: unknown): MessagingExperimentChannelCounts {
  const fields = exact(value, ["total", "state_counts"]);
  if (!counted(fields.total)) fail();
  return {
    total: fields.total as number,
    state_counts: stateCounts(fields.state_counts),
  };
}
function variant(value: unknown): MessagingExperimentVariant {
  const fields = exact(value, ["variant_id", "label", "message_group_id"]);
  if (
    !identifier(fields.variant_id) ||
    !text(fields.label, 80) ||
    !identifier(fields.message_group_id)
  )
    fail();
  return fields as unknown as MessagingExperimentVariant;
}

const experimentRequired: readonly string[] = [
  "experiment_id",
  "name",
  "state",
  "window_from",
  "window_to",
  "created_at",
  "created_by",
  "variants",
];

export function messagingExperiment(value: unknown): MessagingExperiment {
  const fields = exact(value, experimentRequired, ["archived_at"]);
  const ok =
    identifier(fields.experiment_id) &&
    text(fields.name, 120) &&
    (fields.state === "ACTIVE" || fields.state === "ARCHIVED") &&
    instant(fields.window_from) &&
    instant(fields.window_to) &&
    instant(fields.created_at) &&
    identifier(fields.created_by) &&
    (fields.archived_at === undefined ||
      fields.archived_at === null ||
      instant(fields.archived_at)) &&
    Array.isArray(fields.variants) &&
    (fields.variants as unknown[]).length >= 2 &&
    (fields.variants as unknown[]).length <= 10;
  if (!ok) fail();
  return {
    ...(fields as unknown as MessagingExperiment),
    variants: (fields.variants as unknown[]).map(variant),
  };
}

// MXP02's envelope. The list carries no numbers at all by contract, so there is nothing here
// to aggregate: it is the experiment rows and the key they arrived under.
export function messagingExperiments(value: unknown): MessagingExperiment[] {
  const fields = exact(value, ["experiments"]);
  if (!Array.isArray(fields.experiments)) fail();
  return (fields.experiments as unknown[]).map(messagingExperiment);
}

// The coverage marker is required on every variant: an answer that left it out would be a
// partial history presented as a complete one, so it is a protocol failure rather than a
// missing optional field this client fills in with COMPLETE.
function variantAnalysis(value: unknown): MessagingExperimentVariantAnalysis {
  const fields = exact(value, [
    "variant_id",
    "label",
    "message_group_id",
    "total",
    "state_counts",
    "channels",
    "coverage",
    "unreported_accepted",
  ]);
  const ok =
    identifier(fields.variant_id) &&
    text(fields.label, 80) &&
    identifier(fields.message_group_id) &&
    counted(fields.total) &&
    coverages[fields.coverage as string] === true &&
    counted(fields.unreported_accepted) &&
    // A complete variant has nothing it cannot report; a non-zero count there would
    // contradict the marker it arrived with.
    (fields.coverage === "PARTIAL" || fields.unreported_accepted === 0) &&
    !!fields.channels &&
    typeof fields.channels === "object" &&
    !Array.isArray(fields.channels);
  if (!ok) fail();
  const channels: Record<string, MessagingExperimentChannelCounts> = {};
  for (const [channel, counts] of Object.entries(
    fields.channels as Record<string, unknown>,
  ))
    channels[channel] = channelCounts(counts);
  return {
    ...(fields as unknown as MessagingExperimentVariantAnalysis),
    state_counts: stateCounts(fields.state_counts),
    channels,
  };
}

export function messagingExperimentDetail(
  value: unknown,
): MessagingExperimentDetail {
  const fields = exact(value, [
    "experiment",
    "variants",
    "coverage",
    "analysis",
  ]);
  if (
    coverages[fields.coverage as string] !== true ||
    !Array.isArray(fields.variants)
  )
    fail();
  const analysis = exact(fields.analysis, ["kind", "source"]);
  if (
    analysis.kind !== "descriptive" ||
    analysis.source !== "message_ledger_group_aggregate"
  )
    fail();
  const variants = (fields.variants as unknown[]).map(variantAnalysis);
  // The experiment's coverage is PARTIAL whenever any variant's is. A COMPLETE answer over a
  // PARTIAL variant is refused rather than shown: the comparison would read as whole.
  if (
    fields.coverage === "COMPLETE" &&
    variants.some((row) => row.coverage === "PARTIAL")
  )
    fail();
  return {
    experiment: messagingExperiment(fields.experiment),
    variants,
    coverage: fields.coverage as MessagingExperimentDetail["coverage"],
    analysis: analysis as unknown as MessagingExperimentDetail["analysis"],
  };
}
