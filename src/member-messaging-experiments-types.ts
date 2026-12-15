// Head 88's messaging experiments (MXP01..MXP04 of contracts/v1/messaging-experiment.schema.json).
//
// THE ANALYSIS IS DESCRIPTIVE BY DECISION, AND THE TYPES SAY SO. There is no winner, no
// significance verdict, no confidence interval, no p-value and no minimum detectable effect,
// and there is no field in any type here that one could be read off: each of those needs a
// decided success metric, exposure definition, statistical test and stopping rule, and none of
// them is decided. `analysis` states what the numbers are - a descriptive read of the message
// ledger's own group aggregate - and the two constants are the only values it can hold.
//
// COVERAGE IS STATED, NEVER ASSUMED. The unified message read begins at head 65 and is not the
// whole past, so every variant carries a mandatory COMPLETE|PARTIAL marker and the number of
// accepted sends the ledger cannot report. `coverage` is not optional on any type here: a
// partial-history variant cannot be presented as complete by leaving the marker out.

/** The closed lifecycle. There is no concluded state: concluding is a statistical claim. */
export type MessagingExperimentState = "ACTIVE" | "ARCHIVED";
/** How much of the bound group's history the unified read can actually see. */
export type MessagingExperimentCoverage = "COMPLETE" | "PARTIAL";

/** The closed delivery vocabulary of the message ledger. Every state is always present. */
export interface MessagingExperimentStateCounts {
  readonly accepted: number;
  readonly dispatching: number;
  readonly provider_accepted: number;
  readonly sent: number;
  readonly delivered: number;
  readonly failed: number;
  readonly delivery_unknown: number;
}

export interface MessagingExperimentChannelCounts {
  readonly total: number;
  readonly state_counts: MessagingExperimentStateCounts;
}

/** One arm, as authored: a label and an existing message group of this workspace. */
export interface MessagingExperimentVariantInput {
  readonly label: string;
  readonly message_group_id: string;
}

/**
 * An experiment and its whole variant set, authored in one act. There is no draft and no later
 * edit: a variant set that could change after numbers had been read from it would let a
 * reported figure be attributed to a group substituted afterwards.
 */
export interface MessagingExperimentAuthorInput {
  readonly name: string;
  readonly window_from: string;
  /** At most 31 days after window_from, which is the message ledger's own filter ceiling. */
  readonly window_to: string;
  /**
   * At least two arms: one arm is not a comparison. The tuple carries the contract's own
   * minimum, so a single-arm experiment is not a value this API accepts; the maximum of ten
   * is a bound the client checks rather than a shape a type can state.
   */
  readonly variants: readonly [
    MessagingExperimentVariantInput,
    MessagingExperimentVariantInput,
    ...MessagingExperimentVariantInput[],
  ];
}

export interface MessagingExperimentVariant {
  readonly variant_id: string;
  readonly label: string;
  readonly message_group_id: string;
}

export interface MessagingExperiment {
  readonly experiment_id: string;
  readonly name: string;
  readonly state: MessagingExperimentState;
  readonly window_from: string;
  readonly window_to: string;
  readonly created_at: string;
  readonly created_by: string;
  readonly archived_at?: string | null;
  readonly variants: readonly MessagingExperimentVariant[];
}

/**
 * One variant's numbers. There is no rate, lift, interval or verdict field, and `coverage` is
 * mandatory: a variant whose history the ledger cannot fully see says so on its own answer.
 */
export interface MessagingExperimentVariantAnalysis {
  readonly variant_id: string;
  readonly label: string;
  readonly message_group_id: string;
  readonly total: number;
  readonly state_counts: MessagingExperimentStateCounts;
  readonly channels: Readonly<
    Record<string, MessagingExperimentChannelCounts>
  >;
  readonly coverage: MessagingExperimentCoverage;
  /** Accepted sends of the bound group the unified read cannot report. */
  readonly unreported_accepted: number;
}

/** What the numbers are and are not. Both fields are constants by contract. */
export interface MessagingExperimentAnalysisKind {
  readonly kind: "descriptive";
  readonly source: "message_ledger_group_aggregate";
}

/**
 * The detail answer. The experiment's own coverage is PARTIAL whenever any variant's is, so
 * one complete variant can never make an incomplete comparison read as complete.
 */
export interface MessagingExperimentDetail {
  readonly experiment: MessagingExperiment;
  readonly variants: readonly MessagingExperimentVariantAnalysis[];
  readonly coverage: MessagingExperimentCoverage;
  readonly analysis: MessagingExperimentAnalysisKind;
}
