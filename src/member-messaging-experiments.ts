import { MemberTransport } from "./member-transport.js";
import { identifier, instant } from "./member-projections.js";
import { check, segment } from "./validation.js";
import {
  messagingExperiment,
  messagingExperiments,
  messagingExperimentDetail,
  text,
} from "./member-messaging-experiments-projections.js";
import {
  assignmentBody,
  messagingExperimentAssignment,
  type MessagingExperimentAssignment,
} from "./member-messaging-experiment-assignment.js";
import type { RequestOptions } from "./types.js";
import type {
  MessagingExperiment,
  MessagingExperimentAuthorInput,
  MessagingExperimentDetail,
} from "./member-messaging-experiments-types.js";
export type * from "./member-messaging-experiments-types.js";
export {
  messagingExperiment,
  messagingExperimentDetail,
} from "./member-messaging-experiments-projections.js";

const day = 86400000;
function authorBody(input: MessagingExperimentAuthorInput): string {
  check(!!input && typeof input === "object");
  check(text(input.name, 120));
  check(instant(input.window_from) && instant(input.window_to));
  const from = Date.parse(input.window_from);
  const to = Date.parse(input.window_to);
  // The declared ceiling is the message ledger's own 31-day filter bound.
  check(to > from && to - from <= 31 * day);
  check(
    Array.isArray(input.variants) &&
      input.variants.length >= 2 &&
      input.variants.length <= 10,
  );
  for (const arm of input.variants) {
    check(!!arm && typeof arm === "object");
    check(text(arm.label, 80));
    check(identifier(arm.message_group_id));
  }
  return JSON.stringify({
    name: input.name,
    window_from: input.window_from,
    window_to: input.window_to,
    variants: input.variants.map((arm) => ({
      label: arm.label,
      message_group_id: arm.message_group_id,
    })),
  });
}

/**
 * MemberMessagingExperiments authors a declaration over message groups that already exist,
 * lists a workspace's experiments, reads one experiment's descriptive analysis and files one
 * away.
 *
 * NOTHING HERE SENDS AND NOTHING HERE CHARGES. An experiment is a statement about groups that
 * were already sent, so none of these four methods reaches a provider or moves money.
 *
 * The list carries no numbers at all, by contract: aggregating every variant of every
 * experiment on a page would be an unbounded ledger read behind a cheap-looking answer. Read
 * one experiment to get numbers.
 */
export class MemberMessagingExperiments {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // MXP01: the variant set and the window are immutable after this call. The route declares no
  // idempotency key, so none is sent.
  async author(
    input: MessagingExperimentAuthorInput,
    options: RequestOptions = {},
  ): Promise<MessagingExperiment> {
    return messagingExperiment(
      await this.#transport.request(
        this.#base(),
        "POST",
        201,
        options,
        authorBody(input),
        undefined,
        4096,
      ),
    );
  }
  // MXP02: bindings and windows, newest first, with no numbers.
  async list(options: RequestOptions = {}): Promise<MessagingExperiment[]> {
    return messagingExperiments(
      await this.#transport.request(this.#base(), "GET", 200, options),
    );
  }
  // MXP03: the descriptive analysis. No winner and no verdict: see the types.
  async get(
    experimentID: string,
    options: RequestOptions = {},
  ): Promise<MessagingExperimentDetail> {
    return messagingExperimentDetail(
      await this.#transport.request(
        this.#base() + "/" + segment(experimentID),
        "GET",
        200,
        options,
      ),
    );
  }
  // MXP04: filing it away declares no outcome. It is a bodyless POST.
  async archive(
    experimentID: string,
    options: RequestOptions = {},
  ): Promise<MessagingExperiment> {
    return messagingExperiment(
      await this.#transport.request(
        this.#base() + "/" + segment(experimentID) + "/archive",
        "POST",
        200,
        options,
      ),
    );
  }
  // MXP05: the arm this recipient belongs to. The answer is DERIVED, not stored: the same
  // recipient always resolves to the same variant and retrying cannot reshuffle it, and a
  // different experiment answers independently because the salt is per experiment.
  async assignment(
    experimentID: string,
    recipient: string,
    options: RequestOptions = {},
  ): Promise<MessagingExperimentAssignment> {
    return messagingExperimentAssignment(
      await this.#transport.request(
        this.#base() + "/" + segment(experimentID) + "/assignment",
        "POST",
        200,
        options,
        assignmentBody(recipient),
        undefined,
        256,
      ),
    );
  }
  #base(): string {
    return this.#transport.v1("/messaging-experiments");
  }
}
