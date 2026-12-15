import { MemberTransport, type MemberMethod } from "./member-transport.js";
import { version } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import { isDraft, runID, workflowID } from "./member-automation-flows-shape.js";
import { fields as crmFields } from "./member-crm-shape.js";
import { automationVersion, run, runPage, runStates, workflow, workflowList } from "./member-automation-flows-projections.js";
import { activationPage, activationRequest, preview, requestID, requestStates } from "./member-automation-flows-preview.js";
import type {
  AutomationActivationPage,
  AutomationActivationQuery,
  AutomationActivationRequest,
  AutomationFlowPreview,
  AutomationFlowPreviewInput,
  AutomationRun,
  AutomationRunPage,
  AutomationRunQuery,
  AutomationTransitionInput,
  AutomationVersion,
  AutomationWorkflow,
  AutomationWorkflowCreateInput,
  AutomationWorkflowList,
  AutomationWorkflowPatchInput,
  AutomationWorkflowQuery,
} from "./member-automation-flows-types.js";
import {
  conversionGoalID,
  splitGoal,
  splitNodeID,
  splitTest,
  splitTestList,
  workflowFunnel,
  type AutomationFunnelQuery,
  type AutomationSplitDecisionInput,
  type AutomationSplitTest,
  type AutomationSplitTestInput,
  type AutomationSplitTestList,
  type AutomationWorkflowFunnel,
} from "./member-automation-flows-splits.js";
export type * from "./member-automation-flows-types.js";
export type * from "./member-automation-flows-splits.js";

// The registry's request ceilings: a workflow body carries at most 33792 bytes, a transition 1 KiB.
const workflowBytes = 33792;
const transitionBytes = 1024;
// A run page is a hundred runs and a run carries up to twenty steps, so both reads state their
// own answer ceilings rather than the transport default; a workflow list is at most 200 drafts.
const listAnswerBytes = 4 * 1048576;
const workflowAnswerBytes = 262144;
const runAnswerBytes = 1048576;
const previewAnswerBytes = 131072;
const profileID = /^prf_[0-9a-f]{32}$/;

const caps: Record<string, [number, number]> = {
  daily_cost_cap_minor: [1, 100000000000],
  daily_send_cap: [1, 1000000],
  per_subject_runs_24h: [1, 100],
};

// fields copies the declared members a caller stated, refusing any other key, so the body is
// exactly what the caller wrote and never a value this client invented.
function fields(input: object, required: readonly string[], optional: readonly string[]): Record<string, unknown> {
  check(input && typeof input === "object" && !Array.isArray(input));
  const row = input as Record<string, unknown>;
  const keys = Object.keys(row);
  check(required.every((key) => keys.includes(key)));
  check(keys.every((key) => required.includes(key) || optional.includes(key)));
  if (keys.includes("name"))
    check(typeof row.name === "string" && row.name.length >= 1 && row.name.length <= 100);
  if (keys.includes("draft_definition")) check(isDraft(row.draft_definition));
  if (keys.includes("expected_row_version")) check(version(row.expected_row_version));
  for (const [key, [minimum, maximum]] of Object.entries(caps))
    if (keys.includes(key))
      check(Number.isSafeInteger(row[key]) && Number(row[key]) >= minimum && Number(row[key]) <= maximum);
  const body: Record<string, unknown> = {};
  for (const key of [...required, ...optional]) if (keys.includes(key)) body[key] = row[key];
  return body;
}
const editable = ["name", "draft_definition", "daily_cost_cap_minor", "daily_send_cap", "per_subject_runs_24h"];

// MemberAutomationFlows owns head 109's workflows and run history (AFL01-AFL12), and head 166's
// funnel and split tests (AFL22-AFL25). OWNER, ADMIN
// and DEVELOPER draft; OWNER and ADMIN publish, pause, resume, archive and cancel; every member
// role reads runs, a VIEWER masked. Only the create declares an Idempotency-Key, and it is always
// the caller's; every other write names the row version the caller read.
export class MemberAutomationFlows {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // AFL01, newest first with archived ones included; pass next_cursor back as cursor.
  async listWorkflows(query: AutomationWorkflowQuery = {}, options: RequestOptions = {}): Promise<AutomationWorkflowList> {
    check(query && typeof query === "object");
    check(Object.keys(query).every((key) => key === "cursor" || key === "limit"));
    if (query.cursor !== undefined) check(typeof query.cursor === "string" && workflowID.test(query.cursor));
    const search = queryString({ cursor: query.cursor, limit: limitOf(query.limit, 100) });
    return workflowList(await this.#call("/workflows" + search, "GET", 200, options, undefined, undefined, listAnswerBytes));
  }
  // AFL02. A draft need only decode: the graph is proved when it is published.
  async createWorkflow(input: AutomationWorkflowCreateInput, options: SendOptions): Promise<AutomationWorkflow> {
    check(visible(options?.idempotencyKey, 128));
    const body = fields(input, ["name", "draft_definition"], editable.slice(2));
    return workflow(await this.#call("/workflows", "POST", 201, options, body, options.idempotencyKey));
  }
  // AFL03
  async getWorkflow(workflowId: string, options: RequestOptions = {}): Promise<AutomationWorkflow> {
    return workflow(await this.#call(this.#workflow(workflowId), "GET", 200, options));
  }
  // AFL04. An absent member is unchanged and a cap can be changed but never removed; the live version changes
  // only by publishing.
  async updateWorkflow(
    workflowId: string,
    input: AutomationWorkflowPatchInput,
    options: RequestOptions = {},
  ): Promise<AutomationWorkflow> {
    const body = fields(input, ["expected_row_version"], editable);
    check(Object.keys(body).length >= 2);
    return workflow(await this.#call(this.#workflow(workflowId), "PATCH", 200, options, body));
  }
  // AFL05 freezes the draft as an immutable version after proving every send node under the
  // publisher's authority; a refusal names the node in its message.
  async publishWorkflow(
    workflowId: string,
    input: AutomationTransitionInput,
    options: RequestOptions = {},
  ): Promise<AutomationVersion> {
    return automationVersion(await this.#transition(workflowId, "publish", 201, input, options));
  }
  // AFL06
  async pauseWorkflow(workflowId: string, input: AutomationTransitionInput, options: RequestOptions = {}) {
    return workflow(await this.#transition(workflowId, "pause", 200, input, options));
  }
  // AFL07
  async resumeWorkflow(workflowId: string, input: AutomationTransitionInput, options: RequestOptions = {}) {
    return workflow(await this.#transition(workflowId, "resume", 200, input, options));
  }
  // AFL08
  async archiveWorkflow(workflowId: string, input: AutomationTransitionInput, options: RequestOptions = {}) {
    return workflow(await this.#transition(workflowId, "archive", 200, input, options));
  }
  // AFL09
  async getVersion(workflowId: string, versionNumber: number, options: RequestOptions = {}): Promise<AutomationVersion> {
    check(version(versionNumber));
    const path = this.#workflow(workflowId) + "/versions/" + versionNumber;
    return automationVersion(await this.#call(path, "GET", 200, options, undefined, undefined, workflowAnswerBytes));
  }
  // AFL10. An omitted limit is left to the server's declared default rather than restated.
  async listRuns(query: AutomationRunQuery = {}, options: RequestOptions = {}): Promise<AutomationRunPage> {
    check(query && typeof query === "object");
    check(Object.keys(query).every((key) => ["workflow_id", "state", "cursor", "limit"].includes(key)));
    if (query.workflow_id !== undefined) check(typeof query.workflow_id === "string" && workflowID.test(query.workflow_id));
    if (query.state !== undefined) check(runStates.includes(query.state));
    if (query.cursor !== undefined) check(typeof query.cursor === "string" && runID.test(query.cursor));
    const search = queryString({
      workflow_id: query.workflow_id,
      state: query.state,
      cursor: query.cursor,
      limit: limitOf(query.limit, 100),
    });
    return runPage(await this.#call("/runs" + search, "GET", 200, options, undefined, undefined, listAnswerBytes));
  }
  // AFL11
  async getRun(runId: string, options: RequestOptions = {}): Promise<AutomationRun> {
    return run(await this.#call(this.#run(runId), "GET", 200, options, undefined, undefined, runAnswerBytes));
  }
  // AFL13 dry-runs the draft (or the live version) without sending, writing or holding anything;
  // head 119 only. An invalid draft answers valid false with its first issue, not a refusal.
  async previewWorkflow(
    workflowId: string,
    input: AutomationFlowPreviewInput = {},
    options: RequestOptions = {},
  ): Promise<AutomationFlowPreview> {
    check(input && typeof input === "object" && !Array.isArray(input));
    check(Object.keys(input).every((key) => key === "source" || key === "sample_profile_ids"));
    if (input.source !== undefined) check(input.source === "draft" || input.source === "live");
    const samples = input.sample_profile_ids;
    if (samples !== undefined)
      check(Array.isArray(samples) && samples.length <= 5 && samples.every((id) => typeof id === "string" && profileID.test(id)));
    const text = JSON.stringify(input);
    const path = this.#workflow(workflowId) + "/preview";
    return preview(await this.#transport.request(path, "POST", 200, options, text, undefined, workflowBytes, previewAnswerBytes));
  }
  // AFL14: the agents' activation requests, newest first; pass next_cursor back while it is not "".
  async listActivationRequests(
    query: AutomationActivationQuery = {},
    options: RequestOptions = {},
  ): Promise<AutomationActivationPage> {
    check(query && typeof query === "object");
    check(Object.keys(query).every((key) => ["state", "workflow_id", "cursor", "limit"].includes(key)));
    if (query.state !== undefined) check(requestStates.includes(query.state));
    if (query.workflow_id !== undefined) check(typeof query.workflow_id === "string" && workflowID.test(query.workflow_id));
    if (query.cursor !== undefined) check(typeof query.cursor === "string" && requestID.test(query.cursor));
    const search = queryString({ ...query, limit: limitOf(query.limit, 100) });
    return activationPage(await this.#call("/activation-requests" + search, "GET", 200, options, undefined, undefined, listAnswerBytes));
  }
  // AFL15 publishes the exact draft the agent previewed, under the approver's authority (OWNER or
  // ADMIN). A changed draft is refused draft_changed and a decided one request_not_pending.
  async approveActivationRequest(requestId: string, options: RequestOptions = {}): Promise<AutomationActivationRequest> {
    const path = this.#request(requestId) + "/approve";
    return activationRequest(await this.#transport.request(path, "POST", 200, options, "{}", undefined, 256));
  }
  // AFL16 rejects a pending request with an optional note of at most 500 characters.
  async rejectActivationRequest(
    requestId: string,
    input: { note?: string } = {},
    options: RequestOptions = {},
  ): Promise<AutomationActivationRequest> {
    check(input && typeof input === "object" && Object.keys(input).every((key) => key === "note"));
    if (input.note !== undefined)
      check(typeof input.note === "string" && [...input.note].length >= 1 && [...input.note].length <= 500 && !/\p{Cc}/u.test(input.note));
    const path = this.#request(requestId) + "/reject";
    return activationRequest(await this.#transport.request(path, "POST", 200, options, JSON.stringify(input), undefined, 1024));
  }
  // AFL22: how far the runs created in the last days days (1-90, the server defaults to 30) got,
  // per version and node.
  async getWorkflowFunnel(
    workflowId: string,
    query: AutomationFunnelQuery = {},
    options: RequestOptions = {},
  ): Promise<AutomationWorkflowFunnel> {
    check(query && typeof query === "object" && Object.keys(query).every((key) => key === "days"));
    if (query.days !== undefined) check(Number.isSafeInteger(query.days) && query.days >= 1 && query.days <= 90);
    const path = this.#workflow(workflowId) + "/funnel" + queryString({ days: query.days });
    return workflowFunnel(await this.#call(path, "GET", 200, options), workflowId);
  }
  // AFL23: the A/B tests of the split nodes of the workflow's published versions.
  async listSplitTests(workflowId: string, options: RequestOptions = {}): Promise<AutomationSplitTestList> {
    const path = this.#workflow(workflowId) + "/split-tests";
    return splitTestList(await this.#call(path, "GET", 200, options), workflowId);
  }
  // AFL24 sets the live version's split node's test (OWNER, ADMIN, DEVELOPER); a conversion goal
  // names its goal_id. A decided test is refused automation_state_conflict.
  async setSplitTest(
    workflowId: string,
    nodeId: string,
    input: AutomationSplitTestInput,
    options: RequestOptions = {},
  ): Promise<AutomationSplitTest> {
    const nullable = (value: unknown, minimum: number, maximum: number) =>
      value === null || (Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum);
    const body = crmFields(input, ["goal"], ["goal_id", "decide_after_hours", "min_per_branch", "fallback_branch"], {
      goal: splitGoal,
      goal_id: (value) => value === null || (typeof value === "string" && conversionGoalID.test(value)),
      decide_after_hours: (value) => nullable(value, 1, 720),
      min_per_branch: (value) => nullable(value, 1, 1000000),
      fallback_branch: (value) => nullable(value, 0, 3),
    });
    const path = this.#split(workflowId, nodeId);
    return splitTest(await this.#transport.request(path, "PUT", 200, options, JSON.stringify(body), undefined, 1024));
  }
  // AFL25 decides the test by hand: every later run takes branch (0-3).
  async decideSplitTest(
    workflowId: string,
    nodeId: string,
    input: AutomationSplitDecisionInput,
    options: RequestOptions = {},
  ): Promise<AutomationSplitTest> {
    const body = crmFields(input, ["branch"], [], {
      branch: (value) => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 3,
    });
    const path = this.#split(workflowId, nodeId) + "/decision";
    return splitTest(await this.#transport.request(path, "POST", 200, options, JSON.stringify(body), undefined, 256));
  }
  // AFL12 is bodyless. A cancel that commits before a send means nothing is sent; one after a
  // send is refused already_accepted and still cancels the rest.
  async cancelRun(runId: string, options: RequestOptions = {}): Promise<AutomationRun> {
    const path = this.#run(runId) + "/cancel";
    return run(await this.#call(path, "POST", 200, options, undefined, undefined, runAnswerBytes));
  }
  #transition(
    workflowId: string,
    action: string,
    expected: number,
    input: AutomationTransitionInput,
    options: RequestOptions,
  ): Promise<unknown> {
    const body = fields(input, ["expected_row_version"], []);
    const text = JSON.stringify(body);
    const path = this.#workflow(workflowId) + "/" + action;
    return this.#transport.request(path, "POST", expected, options, text, undefined, transitionBytes, workflowAnswerBytes);
  }
  #call(
    suffix: string,
    method: MemberMethod,
    expected: number,
    options: RequestOptions,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
    answerBytes = workflowAnswerBytes,
  ): Promise<unknown> {
    const path = suffix.startsWith("/v1/") ? suffix : this.#transport.v1("/automation" + suffix);
    const text = body === undefined ? undefined : JSON.stringify(body);
    const maximum = body === undefined ? undefined : workflowBytes;
    return this.#transport.request(path, method, expected, options, text, idempotencyKey, maximum, answerBytes);
  }
  // Item paths are built only from well-formed ids, so a missing or traversing id can never
  // address the collection or a sibling route instead.
  #workflow(workflowId: string): string {
    check(typeof workflowId === "string" && workflowID.test(workflowId));
    return this.#transport.v1("/automation/workflows/" + workflowId);
  }
  #split(workflowId: string, nodeId: string): string {
    check(typeof nodeId === "string" && splitNodeID.test(nodeId));
    return this.#workflow(workflowId) + "/split-tests/" + nodeId;
  }
  #request(requestId: string): string {
    check(typeof requestId === "string" && requestID.test(requestId));
    return this.#transport.v1("/automation/activation-requests/" + requestId);
  }
  #run(runId: string): string {
    check(typeof runId === "string" && runID.test(runId));
    return this.#transport.v1("/automation/runs/" + runId);
  }
}
