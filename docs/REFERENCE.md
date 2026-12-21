# @messagio/sdk — Messagio server SDK for TypeScript

[설치 안내 · Installation](../README.md)

ESM package, Node >=22.13.0, no runtime dependencies. One entry point exports:

- `MsgmcpClient`: the hand-written customer API-key client (messages, media, senders,
  suppressions, wallet, pricing, reporting, XLSX exports) used in the examples below.
- `MsgmcpApiClient`: the generated client with every API-key operation of the OpenAPI contract
  (messages, email, push, contacts, webhooks and the rest), see
  [Generated API client](#generated-api-client-every-api-key-operation).
- `MsgmcpMemberClient`: the member-session client for the console's workspace routes.
- `CrmIngestClient` and `signIdentityToken`: CRM event ingest with its own secret key, see
  [CRM event ingest](#crm-event-ingest).
- `PublicOAuthClient`: the public-client OAuth helper, see
  [Separate public-client OAuth helper](#separate-public-client-oauth-helper).
- `verifyWebhookSignature`, `MsgmcpError`, `userAgent` and the contract's `channels` list.

`MsgmcpClient` and `MsgmcpApiClient` require separately
configured public and P5 listener origins. The same origin is allowed only if your
deployment explicitly routes both; the SDK never guesses or falls back. Production does:
`https://api.messag.io` serves the public routes and bridges the P5 routes to the private P5
listener, so both origins are `https://api.messag.io`.

```ts
import { MsgmcpClient, MsgmcpError } from "@messagio/sdk";

const client = new MsgmcpClient({
  publicBaseURL: "https://api.messag.io",
  p5BaseURL: "https://api.messag.io", // the public listener bridges the P5 routes
  apiKey: process.env.MSGMCP_CUSTOMER_API_KEY!,
});
const page = await client.listSenders({ limit: 20 });
const next = page.next_cursor
  ? await client.listSenders({ limit: 20, cursor: page.next_cursor })
  : undefined;

const composition = {
  sender_id: "approved-sender",
  recipient: "+821012345678",
  classification: "TRANSACTIONAL",
  mode: "TEST",
  requested_type: "SMS",
  body: "Hello #{name}",
  variables: { name: "Kim" },
} as const;
const preview = await client.preview(composition);
// Sending requires the caller to explicitly authorize it and persist a stable key.
const accepted = await client.send(composition, {
  idempotencyKey: "order-123-notice",
});
const status = await client.getMessage(accepted.message_id);
```

Use only a customer API key, not a member bridge credential or durable session.
API keys and bridge credentials have similar syntax: the server enforces audience.
Never embed an API key in a browser bundle. Fetch injection is for a trusted caller.

Every `MsgmcpClient` method delegates to the generated operation of the same name (see
[Generated API client](#generated-api-client-every-api-key-operation)), so it behaves exactly
as the shared conformance vectors require. One call is one request: there are no automatic
retries (not on 429, 5xx or a network failure), no background pagination, polling or cookie
credentials, and redirects are refused with a `protocol` error coded `redirect`. Answers are
read under the route's byte bound and as strict JSON (duplicate keys, excessive depth or token
counts are refused) and checked against the contract's types (scalar types, enum values and
required fields; unknown fields are tolerated). Results are the server's answer, typed by the contract models
(`Api.*`); `getMessageDetail` additionally checks the channel-aware detail projection.

Every method accepts an optional AbortSignal; `send`, `createQuote` and `createMedia` take it
beside the caller's `idempotencyKey`, which the SDK never mints or reuses. Aborting, losing the
network or a malformed answer after a send do **not** prove the server rejected it: retain the
same body and key for deliberate reconciliation. `MsgmcpError` exposes `kind`, `status`, the
server's code-shaped `code`, `envelope`, `requestId`, `retryAfter` and the `idempotencyKey` the
request carried; raw response messages
and fetch exceptions are discarded. A held send is the `post_approval_pending` error with
`approval`; a step-up refusal keeps its code and `sendAuth`.

To attach one JPEG, use `createMedia(jpegBytes, { idempotencyKey })` (uploaded as the
multipart `media` part), then pass `media: [{ asset_id }]` with requested type `MMS` or
`AUTO`. `getMedia(assetId)` reads metadata, not image bytes.

Message reads (`listMessages`, `searchMessages`, `summarizeMessages`, `aggregateMessages`,
`messageMetrics`, `exportMessages`) take the contract's query parameters; an undeclared
parameter is refused before sending, and window rules (canonical UTC, at most 31 days) are the
server's. Keep timestamps as strings to preserve microseconds. `body_contains` on search is
answered `body_search_not_enabled` for a workspace that has not opted in.

```ts
const filter = {
  from: "2026-09-01T00:00:00.000001Z",
  to: "2026-09-02T00:00:00.000001Z",
  type: "SMS",
} as const;
const results = await client.searchMessages({ ...filter, limit: 20 });
const following = results.next_after_id
  ? await client.searchMessages({
      ...filter,
      limit: 20,
      after_id: results.next_after_id,
    })
  : undefined;
const summary = await client.summarizeMessages(filter);
```

Wallet and pricing reads (`getWalletBalance`, `getCurrentPricing`, `listWalletEntries`) and
`createQuote({ product_code, quantity }, { idempotencyKey })` use the public listener with the
configured key and no workspace override. Amounts keep the KRW scale-2 integer wire format.
A quote does not debit the wallet.

```ts
const quote = await client.createQuote(
  { product_code: "message.sms", quantity: 100 },
  { idempotencyKey: "persisted-quote-intent" },
);
const entries = await client.listWalletEntries({ limit: 50 });
const nextEntries = entries.next_cursor
  ? await client.listWalletEntries({ limit: 50, cursor: entries.next_cursor })
  : undefined;
```

TEST mode is not a promise of free delivery or absence of balance holds. An accepted
response is not a delivery confirmation. Preserve the page limit when following a
cursor because the server binds pagination context.

See the [Java SDK](https://github.com/autopus-ai/messagio-java) and [MCP adapter](https://github.com/autopus-ai/messagio-mcp).

## Retries

Retries are on by default and apply only to calls that are safe to repeat. The contract's
`x-msgmcp-retry` on each operation decides, so the SDK never works it out from the method or the
key:

| Call | Class | On a 429, a 5xx or a network failure |
|---|---|---|
| `GET` | `safe` | retried |
| `POST` whose `Idempotency-Key` the server deduplicates | `keyed` | retried with the same key and body bytes |
| any other `POST`, `PUT`, `PATCH`, `DELETE` | `never` | one attempt, whatever the settings say |

- Two retries by default (three attempts), 0-5 allowed. The wait before retry n is uniformly random
  in `[base/2, base]` with `base = min(8 s, 500 ms x 2^(n-1))`.
- `Retry-After` in delta-seconds raises the wait. A wait above 30 s, or past the deadline, is not
  taken: the failure returns at once with its Retry-After. An HTTP-date is ignored.
- A retried call has a total deadline from its first attempt: 60 s by default, 90 s at most. Each
  attempt gets at most what remains. With zero retries the deadline does not apply, so a single
  attempt longer than 90 s needs zero retries.
- A P1 guidance of `retryable: false` stops the retries; `retryable: true` widens nothing, so a
  409 `idempotency_in_progress` returns at once for you to read the state.
- The key is made once per call, the body is encoded once, and every failure reports the key and
  how many attempts the call started.

The idempotency key deduplicates acceptance of a request. It does not make delivery exactly-once.

Set it on the client with `new MsgmcpClient({ maxRetries, timeoutMs, totalTimeoutMs })` or
`new MsgmcpApiClient({ ... })`, and per call with `{ maxRetries: 0 }`, which wins. `maxRetries: 0`
restores one attempt per call. `timeoutMs` is one attempt's timeout, 30 s by default; an expired
attempt is kind `network`. A caller `signal` is kind `aborted` and also wakes a wait at once.

A custom `fetch` that ignores the attempt's `signal` may run an attempt longer than its share; a
new attempt still starts only inside the deadline. The member client (`MsgmcpMemberClient`) and CRM
ingest use their own transports and retry rules, and the MCP server pins `maxRetries: 0`. Both take
the same `timeoutMs` option (1-600000, 30 s by default) for one request: an expired request is kind
`network` (CRM ingest retries it when `maxRetries` allows), and the caller's `signal` is `aborted`.

An answer whose operation declares no bound of its own is read up to 4 MiB and 64 levels of
nesting.

## Generated API client (every API-key operation)

`MsgmcpApiClient` exposes every operation of the Messagio OpenAPI specification as
`client.<family>.<method>`. The methods and models in `src/generated/` are generated. They call
the hand-written core in `src/core/`. Method names follow the contract's `x-msgmcp-sdk-name`,
so the customer routes keep the names `MsgmcpClient` uses; `MsgmcpClient` delegates to these
operations. `MsgmcpMemberClient` (member session) stays hand-written.

```ts
import { MsgmcpApiClient, MsgmcpError, type Api } from "@messagio/sdk";

const api = new MsgmcpApiClient({
  publicBaseURL: "https://api.messag.io",
  p5BaseURL: "https://api.messag.io", // the public listener bridges the P5 routes
  apiKey: process.env.MSGMCP_CUSTOMER_API_KEY!,
  workspaceId: "ws_123", // bound once; workspace paths never take it per call
});
const endpoints = await api.webhooks.listEndpoints();
const body: Api.MessageComposition = {
  sender_id: "approved-sender", recipient: "+821012345678", classification: "TRANSACTIONAL",
  mode: "TEST", requested_type: "SMS", body: "Hello",
};
try {
  await api.messages.send(body, { idempotencyKey: "order-123-notice" });
} catch (error) {
  if (error instanceof MsgmcpError && error.code === "post_approval_pending") {
    // Held for an OWNER/ADMIN in the console: error.approval has approvalId and expiresAt.
  }
}
```

Arguments are positional: path parameters in path order, then the JSON body, then a query
object and a header object where the route has them, then `{ signal?, idempotencyKey?, maxRetries? }`
(`idempotencyKey` is required by the type wherever the route requires `Idempotency-Key`).
Retries follow the rules under Retries below, redirects are
refused, request bodies are canonical JSON, and answers are read under the route's byte,
depth and token bounds with duplicate keys refused. Errors are one `MsgmcpError`: `validation`
(nothing was sent), `network` or `aborted` (the outcome is unknown), `http` (with `status`, a
code-shaped `code`, `envelope` `p1`/`p2`/`error_string`, `requestId` and `retryAfter`
seconds) or `protocol` (`code` names it: `redirect`, `response_too_large`, `duplicate_key`,
`depth_exceeded`, `token_limit`, `type_mismatch`, `invalid_json`, `content_type`, `unexpected_status`,
`unexpected_body`, `credential_echo`).

### Idempotency keys on email writes

The customer email writes (`emails.send`, `emails.batch`, `emails.update`, `emails.cancel`,
`templates.test`, `templates.create`, `templates.createVersion`, `domains.create` and
`suppressions.create`; "optional Idempotency-Key" in the table below) take an optional key,
like Resend: pass `{ idempotencyKey }` (1-256 visible ASCII) and it is sent verbatim. When you
omit it, the SDK generates a fresh UUID v4 for that one call and repeats it on every attempt of
that call. Every error of a call that
carried a key, supplied or generated, reports it as `error.idempotencyKey`: after a `network`
or `aborted` error the outcome is unknown, and calling again with that key and the same body
replays the first answer (`Idempotent-Replayed: true`) instead of sending another email.
Supply your own key up front when the retry may come from another process. Message sends
(SMS, 알림톡, RCS) and the other keyed routes still require the caller's persisted key (1-128).

```ts
const email = { from: "news@example.com", to: "user@example.com", subject: "Hi", html: "<p>Hi</p>" };
try {
  await api.emails.send(email);
} catch (error) {
  if (error instanceof MsgmcpError && error.kind === "network" && error.idempotencyKey) {
    // Reconcile deliberately with the same key: one email at most.
    await api.emails.send(email, { idempotencyKey: error.idempotencyKey });
  }
}
```

| Method | Route | Origin | Scope | Notes |
| --- | --- | --- | --- | --- |
| `automation.archiveWorkflow` | POST `/v1/workspaces/{workspace_id}/automation/workflows/{workflow_id}/archive` | public | automation:write |  |
| `automation.cancelRun` | POST `/v1/workspaces/{workspace_id}/automation/runs/{run_id}/cancel` | public | automation:write |  |
| `automation.createExclusion` | POST `/v1/workspaces/{workspace_id}/automation-exclusions` | public | automation:write | Idempotency-Key |
| `automation.createExclusionLink` | POST `/v1/workspaces/{workspace_id}/automation-exclusions/links` | public | automation:write | Idempotency-Key |
| `automation.createRoutineEvent` | POST `/v1/workspaces/{workspace_id}/automation-routines/{feature_key}/events` | public | automation:trigger | Idempotency-Key, may be held (202) |
| `automation.getCommerceConnection` | GET `/v1/workspaces/{workspace_id}/automation/commerce/connections/{connection_id}` | public | automation:read |  |
| `automation.getRun` | GET `/v1/workspaces/{workspace_id}/automation/runs/{run_id}` | public | automation:read |  |
| `automation.getWorkflow` | GET `/v1/workspaces/{workspace_id}/automation/workflows/{workflow_id}` | public | automation:read |  |
| `automation.getWorkflowVersion` | GET `/v1/workspaces/{workspace_id}/automation/workflows/{workflow_id}/versions/{version}` | public | automation:read |  |
| `automation.listActivationRequests` | GET `/v1/workspaces/{workspace_id}/automation/activation-requests` | public | automation:read |  |
| `automation.listCommerceConnections` | GET `/v1/workspaces/{workspace_id}/automation/commerce/connections` | public | automation:read |  |
| `automation.listExclusions` | GET `/v1/workspaces/{workspace_id}/automation-exclusions` | public | automation:read |  |
| `automation.listRoutinePendingPreview` | GET `/v1/workspaces/{workspace_id}/automation-routines/{feature_key}/pending-preview` | public | automation:read |  |
| `automation.listRoutines` | GET `/v1/workspaces/{workspace_id}/automation-routines` | public | automation:read |  |
| `automation.listRuns` | GET `/v1/workspaces/{workspace_id}/automation/runs` | public | automation:read |  |
| `automation.listWorkflows` | GET `/v1/workspaces/{workspace_id}/automation/workflows` | public | automation:read |  |
| `automation.pauseWorkflow` | POST `/v1/workspaces/{workspace_id}/automation/workflows/{workflow_id}/pause` | public | automation:write |  |
| `automation.previewWorkflow` | POST `/v1/workspaces/{workspace_id}/automation/workflows/{workflow_id}/preview` | public | automation:read |  |
| `automation.releaseExclusion` | POST `/v1/workspaces/{workspace_id}/automation-exclusions/{exclusion_id}/release` | public | automation:write | Idempotency-Key |
| `billing.createQuote` | POST `/v1/pricing/quotes` | public | billing:quote | Idempotency-Key |
| `billing.exportWalletEntries` | GET `/v1/wallet/entries/export` | public | wallet:read |  |
| `billing.getCurrentPricing` | GET `/v1/pricing/rates` | public | billing:quote |  |
| `billing.getProofDocument` | GET `/v1/workspaces/{workspace_id}/proof-documents/{document_id}` | public | wallet:read |  |
| `billing.getWalletBalance` | GET `/v1/wallet/balance` | public | wallet:read |  |
| `billing.listAutoRechargeAttempts` | GET `/v1/workspaces/{workspace_id}/auto-recharge-attempts` | public | wallet:read |  |
| `billing.listAutoRechargeSettings` | GET `/v1/workspaces/{workspace_id}/auto-recharge-settings` | public | wallet:read |  |
| `billing.listGrantedCredit` | GET `/v1/workspaces/{workspace_id}/granted-credit` | public | wallet:read |  |
| `billing.listProofDocumentView` | GET `/v1/workspaces/{workspace_id}/proof-documents/{document_id}/view` | public | wallet:read |  |
| `billing.listProofDocuments` | GET `/v1/workspaces/{workspace_id}/proof-documents` | public | wallet:read |  |
| `billing.listPurchasedBalanceExpiry` | GET `/v1/workspaces/{workspace_id}/purchased-balance-expiry` | public | wallet:read |  |
| `billing.listSettlementPeriods` | GET `/v1/workspaces/{workspace_id}/settlement-periods` | public | wallet:read |  |
| `billing.listVirtualAccount` | GET `/v1/workspaces/{workspace_id}/virtual-account` | public | wallet:read |  |
| `billing.listWalletAlertSettings` | GET `/v1/workspaces/{workspace_id}/wallet-alert-settings` | public | wallet:read |  |
| `billing.listWalletEntries` | GET `/v1/wallet/entries` | public | wallet:read |  |
| `broadcasts.cancel` | POST `/v1/broadcasts/{id}/cancel` | public | email:send |  |
| `broadcasts.create` | POST `/v1/broadcasts` | public | email:send | optional Idempotency-Key |
| `broadcasts.get_` | GET `/v1/broadcasts/{id}` | public | email:read |  |
| `broadcasts.list` | GET `/v1/broadcasts` | public | email:read |  |
| `broadcasts.recipients` | GET `/v1/broadcasts/{id}/recipients` | public | email:read |  |
| `broadcasts.send` | POST `/v1/broadcasts/{id}/send` | public | email:send | optional Idempotency-Key |
| `broadcasts.update` | PATCH `/v1/broadcasts/{id}` | public | email:send |  |
| `channels.getKakaoProfile` | GET `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}` | public | channel:read |  |
| `channels.getNavertalkPartnerAccount` | GET `/v1/workspaces/{workspace_id}/navertalk/partner-accounts/{partner_account_id}` | public | channel:read |  |
| `channels.getRcsConnectionBrandRcsStatistics` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/rcs-statistics/{kind}` | public | channel:read |  |
| `channels.getRcsConnectionBrandTemplateFallback` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-fallbacks/{messagebase_id}` | public | channel:read |  |
| `channels.listKakaoProfileAdChannel` | GET `/v1/workspaces/{workspace_id}/kakao-profiles/{profile_id}/ad-channel` | public | channel:read |  |
| `channels.listKakaoProfileAdChannelEligibility` | GET `/v1/workspaces/{workspace_id}/kakao-profiles/{profile_id}/ad-channel/eligibility` | public | channel:read |  |
| `channels.listKakaoProfileGroupAssignments` | GET `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/group-assignments` | public | channel:read |  |
| `channels.listKakaoProfiles` | GET `/v1/workspaces/{workspace_id}/kakao/profiles` | public | channel:read |  |
| `channels.listNavertalkPartnerAccounts` | GET `/v1/workspaces/{workspace_id}/navertalk/partner-accounts` | public | channel:read |  |
| `channels.listRcsConnectionBrandBrandLayouts` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/brand-layouts` | public | channel:read |  |
| `channels.listRcsConnectionBrandChatbotAdminAvailability` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/chatbot-admin/{chatbot_id}/availability` | public | channel:read |  |
| `channels.listRcsConnectionBrandTemplateFallbacks` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-fallbacks` | public | channel:read |  |
| `contacts.applyImport` | POST `/v1/workspaces/{workspace_id}/contact-imports/{import_id}/apply` | public | contact:write | Idempotency-Key |
| `contacts.cancelImport` | POST `/v1/workspaces/{workspace_id}/contact-imports/{resource_id}/cancel` | public | contact:write | Idempotency-Key |
| `contacts.cancelTransferJob` | POST `/v1/workspaces/{workspace_id}/contact-transfer-jobs/{resource_id}/cancel` | public | contact:write | Idempotency-Key |
| `contacts.cleanGroupMembership` | POST `/v1/workspaces/{workspace_id}/group-memberships:clean` | public | contact:write | Idempotency-Key |
| `contacts.cleanPreviewGroupMembership` | POST `/v1/workspaces/{workspace_id}/group-memberships:clean-preview` | public | contact:write |  |
| `contacts.compareGroup` | GET `/v1/workspaces/{workspace_id}/groups:compare` | public | contact:read |  |
| `contacts.copyGroupMembership` | POST `/v1/workspaces/{workspace_id}/group-memberships:copy` | public | contact:write | Idempotency-Key |
| `contacts.create` | POST `/v1/contacts` | public | crm:write | optional Idempotency-Key |
| `contacts.createBlock` | POST `/v1/workspaces/{workspace_id}/contact-blocks` | public | suppression:write | Idempotency-Key |
| `contacts.createContact` | POST `/v1/workspaces/{workspace_id}/contacts` | public | contact:write | Idempotency-Key |
| `contacts.createGroup` | POST `/v1/workspaces/{workspace_id}/groups` | public | contact:write | Idempotency-Key |
| `contacts.createImport` | POST `/v1/workspaces/{workspace_id}/contact-imports` | public | contact:write | Idempotency-Key |
| `contacts.createImportUpload` | POST `/v1/workspaces/{workspace_id}/contact-import-uploads` | public | contact:write | Idempotency-Key |
| `contacts.createImportUploadContent` | POST `/v1/workspaces/{workspace_id}/contact-import-uploads/{resource_id}/content` | public | contact:write | Idempotency-Key |
| `contacts.createRecipientFile` | POST `/v1/workspaces/{workspace_id}/recipient-files` | public | contact:write |  |
| `contacts.createRecipientFileInput` | POST `/v1/workspaces/{workspace_id}/recipient-file-inputs` | public | contact:write |  |
| `contacts.createUnsubscribe080Import` | POST `/v1/workspaces/{workspace_id}/unsubscribe-080-imports` | public | suppression:write | Idempotency-Key |
| `contacts.deleteBlock` | DELETE `/v1/workspaces/{workspace_id}/contact-blocks/{resource_id}` | public | suppression:write | Idempotency-Key |
| `contacts.deleteContact` | DELETE `/v1/workspaces/{workspace_id}/contacts/{contact_id}` | public | contact:write | Idempotency-Key |
| `contacts.deleteGroup` | DELETE `/v1/workspaces/{workspace_id}/groups/{group_id}` | public | contact:write | Idempotency-Key |
| `contacts.deleteGroupMember` | DELETE `/v1/workspaces/{workspace_id}/groups/{group_id}/members/{contact_id}` | public | contact:write | Idempotency-Key |
| `contacts.getBlock` | GET `/v1/workspaces/{workspace_id}/contact-blocks/{resource_id}` | public | suppression:read |  |
| `contacts.getContact` | GET `/v1/workspaces/{workspace_id}/contacts/{contact_id}` | public | contact:read |  |
| `contacts.getGroup` | GET `/v1/workspaces/{workspace_id}/groups/{group_id}` | public | contact:read |  |
| `contacts.getImport` | GET `/v1/workspaces/{workspace_id}/contact-imports/{import_id}` | public | contact:read |  |
| `contacts.getRecipientFile` | GET `/v1/workspaces/{workspace_id}/recipient-files/{file_id}` | public | contact:read |  |
| `contacts.getRecipientFileRestore` | GET `/v1/workspaces/{workspace_id}/recipient-file-restores/{restore_id}` | public | contact:read |  |
| `contacts.getTransferJob` | GET `/v1/workspaces/{workspace_id}/contact-transfer-jobs/{resource_id}` | public | contact:read |  |
| `contacts.get_` | GET `/v1/contacts/{id}` | public | crm:read |  |
| `contacts.importImportUpload` | POST `/v1/workspaces/{workspace_id}/contact-import-uploads/{resource_id}/import` | public | contact:write | Idempotency-Key |
| `contacts.list` | GET `/v1/contacts` | public | crm:read |  |
| `contacts.listBlocklistUnification` | GET `/v1/workspaces/{workspace_id}/blocklist-unification` | public | suppression:read |  |
| `contacts.listBlocks` | GET `/v1/workspaces/{workspace_id}/contact-blocks` | public | suppression:read |  |
| `contacts.listContacts` | GET `/v1/workspaces/{workspace_id}/contacts` | public | contact:read |  |
| `contacts.listGroups` | GET `/v1/workspaces/{workspace_id}/groups` | public | contact:read |  |
| `contacts.listImportReport` | GET `/v1/workspaces/{workspace_id}/contact-imports/{resource_id}/report` | public | contact:read |  |
| `contacts.listImportRows` | GET `/v1/workspaces/{workspace_id}/contact-imports/{import_id}/rows` | public | contact:read |  |
| `contacts.listImports` | GET `/v1/workspaces/{workspace_id}/contact-imports` | public | contact:read |  |
| `contacts.listTransferJobs` | GET `/v1/workspaces/{workspace_id}/contact-transfer-jobs` | public | contact:read |  |
| `contacts.moveGroupMembership` | POST `/v1/workspaces/{workspace_id}/group-memberships:move` | public | contact:write | Idempotency-Key |
| `contacts.peekImportUpload` | GET `/v1/workspaces/{workspace_id}/contact-import-uploads/{resource_id}/peek` | public | contact:read |  |
| `contacts.remove` | DELETE `/v1/contacts/{id}` | public | crm:write |  |
| `contacts.removeGroupMembership` | POST `/v1/workspaces/{workspace_id}/group-memberships:remove` | public | contact:write | Idempotency-Key |
| `contacts.restoreBlock` | POST `/v1/workspaces/{workspace_id}/contact-blocks/{resource_id}/restore` | public | suppression:write | Idempotency-Key |
| `contacts.restoreContact` | POST `/v1/workspaces/{workspace_id}/contacts/{contact_id}/restore` | public | contact:write | Idempotency-Key |
| `contacts.restoreGroup` | POST `/v1/workspaces/{workspace_id}/groups/{group_id}/restore` | public | contact:write | Idempotency-Key |
| `contacts.restoreRecipientFileInput` | POST `/v1/workspaces/{workspace_id}/recipient-file-inputs/{input_id}/restore` | public | contact:write |  |
| `contacts.searchAddressBook` | GET `/v1/workspaces/{workspace_id}/address-book/search` | public | contact:read |  |
| `contacts.setGroupMember` | PUT `/v1/workspaces/{workspace_id}/groups/{group_id}/members/{contact_id}` | public | contact:write | Idempotency-Key |
| `contacts.update` | PATCH `/v1/contacts/{id}` | public | crm:write |  |
| `contacts.updateContact` | PATCH `/v1/workspaces/{workspace_id}/contacts/{contact_id}` | public | contact:write | Idempotency-Key |
| `contacts.updateGroup` | PATCH `/v1/workspaces/{workspace_id}/groups/{group_id}` | public | contact:write | Idempotency-Key |
| `crm.archiveOnsiteMessage` | DELETE `/v1/workspaces/{workspace_id}/crm/onsite-messages/{message_id}` | public | crm:write |  |
| `crm.countSegment` | POST `/v1/workspaces/{workspace_id}/crm/segments:count` | public | crm:read |  |
| `crm.createAttribute` | POST `/v1/workspaces/{workspace_id}/crm/attributes` | public | crm:write |  |
| `crm.createConversionGoal` | POST `/v1/workspaces/{workspace_id}/crm/conversion-goals` | public | crm:write |  |
| `crm.createEventName` | POST `/v1/workspaces/{workspace_id}/crm/event-names` | public | crm:write | Idempotency-Key |
| `crm.createForm` | POST `/v1/workspaces/{workspace_id}/crm/forms` | public | crm:write | Idempotency-Key |
| `crm.createFormSubmissionReview` | POST `/v1/workspaces/{workspace_id}/crm/forms/{form_id}/submissions/{submission_id}/review` | public | crm:write |  |
| `crm.createOnsiteMessage` | POST `/v1/workspaces/{workspace_id}/crm/onsite-messages` | public | crm:write | Idempotency-Key |
| `crm.createScoreRule` | POST `/v1/workspaces/{workspace_id}/crm/score-rules` | public | crm:write | Idempotency-Key |
| `crm.createSegment` | POST `/v1/workspaces/{workspace_id}/crm/segments` | public | crm:write | Idempotency-Key |
| `crm.createTag` | POST `/v1/workspaces/{workspace_id}/crm/tags` | public | crm:write | Idempotency-Key |
| `crm.createTopic` | POST `/v1/workspaces/{workspace_id}/crm/topics` | public | crm:write |  |
| `crm.deleteContactTag` | DELETE `/v1/workspaces/{workspace_id}/crm/contacts/{contact_id}/tags/{tag_id}` | public | crm:write |  |
| `crm.deleteForm` | DELETE `/v1/workspaces/{workspace_id}/crm/forms/{form_id}` | public | crm:write |  |
| `crm.deleteProfile` | DELETE `/v1/workspaces/{workspace_id}/crm/profiles/{profile_id}` | public | crm:privacy |  |
| `crm.deleteScoreRule` | DELETE `/v1/workspaces/{workspace_id}/crm/score-rules/{rule_id}` | public | crm:write |  |
| `crm.deleteSegment` | DELETE `/v1/workspaces/{workspace_id}/crm/segments/{segment_id}` | public | crm:write |  |
| `crm.deleteTag` | DELETE `/v1/workspaces/{workspace_id}/crm/tags/{tag_id}` | public | crm:write |  |
| `crm.deleteTopic` | DELETE `/v1/workspaces/{workspace_id}/crm/topics/{topic_id}` | public | crm:write |  |
| `crm.exportProfile` | GET `/v1/workspaces/{workspace_id}/crm/profiles/{profile_id}/export` | public | crm:privacy |  |
| `crm.getAgentSettings` | GET `/v1/workspaces/{workspace_id}/crm/agent-settings` | public | crm:read |  |
| `crm.getConversionGoal` | GET `/v1/workspaces/{workspace_id}/crm/conversion-goals/{goal_id}` | public | crm:read |  |
| `crm.getForm` | GET `/v1/workspaces/{workspace_id}/crm/forms/{form_id}` | public | crm:read |  |
| `crm.getFrequencyPolicy` | GET `/v1/workspaces/{workspace_id}/crm/frequency-policy` | public | crm:read |  |
| `crm.getOnsiteMessage` | GET `/v1/workspaces/{workspace_id}/crm/onsite-messages/{message_id}` | public | crm:read |  |
| `crm.getOnsiteMessageResults` | GET `/v1/workspaces/{workspace_id}/crm/onsite-messages/{message_id}/results` | public | crm:read |  |
| `crm.getProfile` | GET `/v1/workspaces/{workspace_id}/crm/profiles/{profile_id}` | public | crm:read |  |
| `crm.getProfileImport` | GET `/v1/workspaces/{workspace_id}/crm/imports/{import_id}` | public | crm:read |  |
| `crm.getProfileImportReport` | GET `/v1/workspaces/{workspace_id}/crm/imports/{import_id}/report` | public | crm:read |  |
| `crm.getSegment` | GET `/v1/workspaces/{workspace_id}/crm/segments/{segment_id}` | public | crm:read |  |
| `crm.listAttributes` | GET `/v1/workspaces/{workspace_id}/crm/attributes` | public | crm:read |  |
| `crm.listCampaigns` | GET `/v1/workspaces/{workspace_id}/crm/campaigns` | public | crm:read |  |
| `crm.listContactSends` | GET `/v1/workspaces/{workspace_id}/crm/contacts/{contact_id}/sends` | public | crm:read |  |
| `crm.listContactTags` | GET `/v1/workspaces/{workspace_id}/crm/contacts/{contact_id}/tags` | public | crm:read |  |
| `crm.listConversionGoals` | GET `/v1/workspaces/{workspace_id}/crm/conversion-goals` | public | crm:read |  |
| `crm.listEventNames` | GET `/v1/workspaces/{workspace_id}/crm/event-names` | public | crm:read |  |
| `crm.listEvents` | GET `/v1/workspaces/{workspace_id}/crm/events` | public | crm:read |  |
| `crm.listFormSubmissions` | GET `/v1/workspaces/{workspace_id}/crm/forms/{form_id}/submissions` | public | crm:read |  |
| `crm.listForms` | GET `/v1/workspaces/{workspace_id}/crm/forms` | public | crm:read |  |
| `crm.listOnsiteMessages` | GET `/v1/workspaces/{workspace_id}/crm/onsite-messages` | public | crm:read |  |
| `crm.listProfile` | POST `/v1/workspaces/{workspace_id}/crm/profiles:list` | public | crm:read |  |
| `crm.listProfileImportRows` | GET `/v1/workspaces/{workspace_id}/crm/imports/{import_id}/rows` | public | crm:read |  |
| `crm.listProfileImports` | GET `/v1/workspaces/{workspace_id}/crm/imports` | public | crm:read |  |
| `crm.listProfileScore` | GET `/v1/workspaces/{workspace_id}/crm/profiles/{profile_id}/score` | public | crm:read |  |
| `crm.listProfileTags` | GET `/v1/workspaces/{workspace_id}/crm/profiles/{profile_id}/tags` | public | crm:read |  |
| `crm.listProfileTopics` | GET `/v1/workspaces/{workspace_id}/crm/profiles/{profile_id}/topics` | public | crm:read |  |
| `crm.listProfileTouches` | GET `/v1/workspaces/{workspace_id}/crm/profiles/{profile_id}/touches` | public | crm:read |  |
| `crm.listScoreRules` | GET `/v1/workspaces/{workspace_id}/crm/score-rules` | public | crm:read |  |
| `crm.listScoreSettings` | GET `/v1/workspaces/{workspace_id}/crm/score-settings` | public | crm:read |  |
| `crm.listSegments` | GET `/v1/workspaces/{workspace_id}/crm/segments` | public | crm:read |  |
| `crm.listSettings` | GET `/v1/workspaces/{workspace_id}/crm/settings` | public | crm:read |  |
| `crm.listTags` | GET `/v1/workspaces/{workspace_id}/crm/tags` | public | crm:read |  |
| `crm.listTopics` | GET `/v1/workspaces/{workspace_id}/crm/topics` | public | crm:read |  |
| `crm.listUsage` | GET `/v1/workspaces/{workspace_id}/crm/usage` | public | crm:read |  |
| `crm.setContactTag` | PUT `/v1/workspaces/{workspace_id}/crm/contacts/{contact_id}/tags/{tag_id}` | public | crm:write |  |
| `crm.tagProfile` | PUT `/v1/workspaces/{workspace_id}/crm/profiles/{profile_id}/tags/{tag_id}` | public | crm:write |  |
| `crm.tagProfiles` | POST `/v1/workspaces/{workspace_id}/crm/tags/{tag_id}/profiles` | public | crm:write |  |
| `crm.untagProfile` | DELETE `/v1/workspaces/{workspace_id}/crm/profiles/{profile_id}/tags/{tag_id}` | public | crm:write |  |
| `crm.updateAttribute` | PATCH `/v1/workspaces/{workspace_id}/crm/attributes/{key}` | public | crm:write |  |
| `crm.updateConversionGoal` | PATCH `/v1/workspaces/{workspace_id}/crm/conversion-goals/{goal_id}` | public | crm:write |  |
| `crm.updateEventName` | PATCH `/v1/workspaces/{workspace_id}/crm/event-names/{name_id}` | public | crm:write |  |
| `crm.updateForm` | PATCH `/v1/workspaces/{workspace_id}/crm/forms/{form_id}` | public | crm:write |  |
| `crm.updateOnsiteMessage` | PATCH `/v1/workspaces/{workspace_id}/crm/onsite-messages/{message_id}` | public | crm:write |  |
| `crm.updateScoreRule` | PATCH `/v1/workspaces/{workspace_id}/crm/score-rules/{rule_id}` | public | crm:write |  |
| `crm.updateScoreSettings` | PATCH `/v1/workspaces/{workspace_id}/crm/score-settings` | public | crm:write |  |
| `crm.updateSegment` | PATCH `/v1/workspaces/{workspace_id}/crm/segments/{segment_id}` | public | crm:write |  |
| `crm.updateTag` | PATCH `/v1/workspaces/{workspace_id}/crm/tags/{tag_id}` | public | crm:write |  |
| `crm.updateTopic` | PATCH `/v1/workspaces/{workspace_id}/crm/topics/{topic_id}` | public | crm:write |  |
| `crmIngest.batch` | POST `/v1/batch` | crm_ingest | crm ingest key |  |
| `crmIngest.createClientBatch` | POST `/v1/client/batch` | crm_ingest | crm publishable key |  |
| `crmIngest.identify` | POST `/v1/identify` | crm_ingest | crm ingest key |  |
| `crmIngest.track` | POST `/v1/track` | crm_ingest | crm ingest key |  |
| `domains.autoConfigure` | POST `/v1/domains/{id}/auto-configure` | public | domain:write |  |
| `domains.bimi` | GET `/v1/domains/{id}/bimi` | public | domain:read |  |
| `domains.create` | POST `/v1/domains` | public | domain:write | optional Idempotency-Key |
| `domains.dmarc` | GET `/v1/domains/{id}/dmarc` | public | domain:read |  |
| `domains.get_` | GET `/v1/domains/{id}` | public | domain:read |  |
| `domains.list` | GET `/v1/domains` | public | domain:read |  |
| `domains.remove` | DELETE `/v1/domains/{id}` | public | domain:write |  |
| `domains.update` | PATCH `/v1/domains/{id}` | public | domain:write |  |
| `domains.verify` | POST `/v1/domains/{id}/verify` | public | domain:write |  |
| `emailImages.list` | GET `/v1/email-images` | public | template:read |  |
| `emailImages.upload` | POST `/v1/email-images` | public | template:write | optional Idempotency-Key |
| `emails.batch` | POST `/v1/emails/batch` | public | email:send | optional Idempotency-Key |
| `emails.cancel` | POST `/v1/emails/{id}/cancel` | public | email:send | optional Idempotency-Key |
| `emails.cancelBatch` | POST `/v1/emails/batches/{batch_id}/cancel` | public | email:send | optional Idempotency-Key |
| `emails.getBatch` | GET `/v1/emails/batches/{batch_id}` | public | email:read |  |
| `emails.get_` | GET `/v1/emails/{id}` | public | email:read |  |
| `emails.list` | GET `/v1/emails` | public | email:read |  |
| `emails.send` | POST `/v1/emails` | public | email:send | optional Idempotency-Key |
| `emails.update` | PATCH `/v1/emails/{id}` | public | email:send | optional Idempotency-Key |
| `emails.updateBatch` | PATCH `/v1/emails/batches/{batch_id}` | public | email:send | optional Idempotency-Key |
| `inboundRoutes.changes` | GET `/v1/inbound-routes/changes` | public | domain:read |  |
| `inboundRoutes.create` | POST `/v1/inbound-routes` | public | domain:write | optional Idempotency-Key |
| `inboundRoutes.get_` | GET `/v1/inbound-routes/{id}` | public | domain:read |  |
| `inboundRoutes.list` | GET `/v1/inbound-routes` | public | domain:read |  |
| `inboundRoutes.remove` | DELETE `/v1/inbound-routes/{id}` | public | domain:write |  |
| `inboundRoutes.simulate` | POST `/v1/inbound-routes/simulate` | public | domain:read |  |
| `inboundRoutes.update` | PATCH `/v1/inbound-routes/{id}` | public | domain:write |  |
| `messages.aggregateMessages` | GET `/v1/messages/aggregate` | p5 | message:read |  |
| `messages.cancelKakaoAlimtalkMessage` | POST `/v1/workspaces/{workspace_id}/kakao/alimtalk/messages/{message_id}/cancel` | public | message:send | may be held (202) |
| `messages.cancelKakaoAlimtalkMessageGroup` | POST `/v1/workspaces/{workspace_id}/kakao/alimtalk/message-groups/{group_id}/cancel` | public | message:send | may be held (202) |
| `messages.cancelKakaoBrandMessage` | POST `/v1/workspaces/{workspace_id}/kakao/brand-messages/{message_id}/cancel` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.cancelKakaoBrandMessageGroup` | POST `/v1/workspaces/{workspace_id}/kakao/brand-message-groups/{group_id}/cancel` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.cancelNavertalkMessage` | POST `/v1/workspaces/{workspace_id}/navertalk/messages/{message_id}/cancel` | public | message:send | may be held (202) |
| `messages.cancelNavertalkMessageGroup` | POST `/v1/workspaces/{workspace_id}/navertalk/message-groups/{group_id}/cancel` | public | message:send | may be held (202) |
| `messages.cancelRcsMessage` | POST `/v1/workspaces/{workspace_id}/rcs/messages/{message_id}/cancel` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.cancelRcsMessageGroup` | POST `/v1/workspaces/{workspace_id}/rcs/message-groups/{group_id}/cancel` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createAudienceSnapshot` | POST `/v1/workspaces/{workspace_id}/audience-snapshots` | public | message:send |  |
| `messages.createBatch` | POST `/v1/workspaces/{workspace_id}/message-batches` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createKakaoAlimtalkMessage` | POST `/v1/workspaces/{workspace_id}/kakao/alimtalk/messages` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createKakaoAlimtalkMessageGroup` | POST `/v1/workspaces/{workspace_id}/kakao/alimtalk/message-groups` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createKakaoBrandMessage` | POST `/v1/workspaces/{workspace_id}/kakao/brand-messages` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createKakaoBrandMessageGroup` | POST `/v1/workspaces/{workspace_id}/kakao/brand-message-groups` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createKakaoBroadcast` | POST `/v1/workspaces/{workspace_id}/kakao/broadcasts` | public | message:send | may be held (202) |
| `messages.createKakaoBroadcastEstimate` | POST `/v1/workspaces/{workspace_id}/kakao/broadcast-estimates` | public | billing:quote |  |
| `messages.createKakaoBroadcastTermination` | POST `/v1/workspaces/{workspace_id}/kakao/broadcasts/{broadcast_id}/termination` | public | message:send | may be held (202) |
| `messages.createKakaoSendGroupCancellation` | POST `/v1/workspaces/{workspace_id}/kakao/send-groups/{group_id}/cancellation` | public | message:send | may be held (202) |
| `messages.createMedia` | POST `/v1/media` | p5 | message:send | Idempotency-Key |
| `messages.createNavertalkMessage` | POST `/v1/workspaces/{workspace_id}/navertalk/messages` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createNavertalkMessageGroup` | POST `/v1/workspaces/{workspace_id}/navertalk/message-groups` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createRcsMessage` | POST `/v1/workspaces/{workspace_id}/rcs/messages` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createRcsMessageGroup` | POST `/v1/workspaces/{workspace_id}/rcs/message-groups` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.createWorkspaceMessageGroup` | POST `/v1/workspaces/{workspace_id}/message-groups` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.dispatchNowKakaoSendGroup` | POST `/v1/workspaces/{workspace_id}/kakao/send-groups/{group_id}/dispatch-now` | public | message:send | may be held (202) |
| `messages.estimateMessageGroup` | POST `/v1/workspaces/{workspace_id}/message-estimates` | public | billing:quote |  |
| `messages.exportMessages` | GET `/v1/messages/export` | p5 | message:read |  |
| `messages.getBatch` | GET `/v1/workspaces/{workspace_id}/message-batches/{batch_id}` | public | message:read |  |
| `messages.getKakaoAlimtalkMessage` | GET `/v1/workspaces/{workspace_id}/kakao/alimtalk/messages/{message_id}` | public | message:read |  |
| `messages.getKakaoAlimtalkMessageGroup` | GET `/v1/workspaces/{workspace_id}/kakao/alimtalk/message-groups/{group_id}` | public | message:read |  |
| `messages.getKakaoBrandMessage` | GET `/v1/workspaces/{workspace_id}/kakao/brand-messages/{message_id}` | public | message:read |  |
| `messages.getKakaoBrandMessageGroup` | GET `/v1/workspaces/{workspace_id}/kakao/brand-message-groups/{group_id}` | public | message:read |  |
| `messages.getKakaoBroadcast` | GET `/v1/workspaces/{workspace_id}/kakao/broadcasts/{broadcast_id}` | public | message:read |  |
| `messages.getMedia` | GET `/v1/media/{media_id}` | p5 | message:read |  |
| `messages.getMessage` | GET `/v1/messages/{message_id}` | p5 | message:read |  |
| `messages.getMessagingExperiment` | GET `/v1/workspaces/{workspace_id}/messaging-experiments/{experiment_id}` | public | message:read |  |
| `messages.getNavertalkMessage` | GET `/v1/workspaces/{workspace_id}/navertalk/messages/{message_id}` | public | message:read |  |
| `messages.getNavertalkMessageGroup` | GET `/v1/workspaces/{workspace_id}/navertalk/message-groups/{group_id}` | public | message:read |  |
| `messages.getWorkspaceMessageGroup` | GET `/v1/workspaces/{workspace_id}/message-groups/{reservation_id}` | public | message:read |  |
| `messages.listGroupFailedRecipients` | GET `/v1/workspaces/{workspace_id}/message-groups/{reservation_id}/failed-recipients` | public | message:read |  |
| `messages.listGroupFailureSummary` | GET `/v1/workspaces/{workspace_id}/message-groups/{reservation_id}/failure-summary` | public | message:read |  |
| `messages.listGroupMessageGroupContext` | GET `/v1/workspaces/{workspace_id}/message-groups/messages/{message_id}/group-context` | public | message:read |  |
| `messages.listGroupRates` | GET `/v1/workspaces/{workspace_id}/message-groups/rates` | public | billing:quote |  |
| `messages.listKakaoAlimtalkMessageGroups` | GET `/v1/workspaces/{workspace_id}/kakao/alimtalk/message-groups` | public | message:read |  |
| `messages.listKakaoAlimtalkMessages` | GET `/v1/workspaces/{workspace_id}/kakao/alimtalk/messages` | public | message:read |  |
| `messages.listKakaoBrandMessageGroups` | GET `/v1/workspaces/{workspace_id}/kakao/brand-message-groups` | public | message:read |  |
| `messages.listKakaoBrandMessageSchedules` | GET `/v1/workspaces/{workspace_id}/kakao/brand-message-schedules` | public | message:read |  |
| `messages.listKakaoBrandMessages` | GET `/v1/workspaces/{workspace_id}/kakao/brand-messages` | public | message:read |  |
| `messages.listKakaoBrandTemplateFallback` | GET `/v1/workspaces/{workspace_id}/kakao/brand-templates/{template_id}/fallback` | public | template:read |  |
| `messages.listMessages` | GET `/v1/messages` | p5 | message:read |  |
| `messages.listMessagingExperiments` | GET `/v1/workspaces/{workspace_id}/messaging-experiments` | public | message:read |  |
| `messages.listNavertalkMessageGroups` | GET `/v1/workspaces/{workspace_id}/navertalk/message-groups` | public | message:read |  |
| `messages.listNavertalkMessages` | GET `/v1/workspaces/{workspace_id}/navertalk/messages` | public | message:read |  |
| `messages.listRcsScheduleGroups` | GET `/v1/workspaces/{workspace_id}/rcs/schedule-groups` | public | message:read |  |
| `messages.listRcsSchedules` | GET `/v1/workspaces/{workspace_id}/rcs/schedules` | public | message:read |  |
| `messages.listShortLinkMetrics` | GET `/v1/messages/short-link-metrics` | public | message:read |  |
| `messages.listWorkspaceMessageGroups` | GET `/v1/workspaces/{workspace_id}/message-groups` | public | message:read |  |
| `messages.messageMetrics` | GET `/v1/messages/metrics` | p5 | message:read |  |
| `messages.pauseKakaoBroadcast` | POST `/v1/workspaces/{workspace_id}/kakao/broadcasts/{broadcast_id}/pause` | public | message:send | may be held (202) |
| `messages.preview` | POST `/v1/messages/preview` | p5 | message:send |  |
| `messages.rescheduleKakaoBrandMessage` | POST `/v1/workspaces/{workspace_id}/kakao/brand-messages/{message_id}/reschedule` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.rescheduleKakaoBrandMessageGroup` | POST `/v1/workspaces/{workspace_id}/kakao/brand-message-groups/{group_id}/reschedule` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.rescheduleRcsMessage` | POST `/v1/workspaces/{workspace_id}/rcs/messages/{message_id}/reschedule` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.rescheduleRcsMessageGroup` | POST `/v1/workspaces/{workspace_id}/rcs/message-groups/{group_id}/reschedule` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.resendGroup` | POST `/v1/workspaces/{workspace_id}/message-groups/{source_group_id}/resend` | public | message:send | Idempotency-Key, may be held (202) |
| `messages.resendSourceGroup` | GET `/v1/workspaces/{workspace_id}/message-groups/{source_group_id}/resend-source` | public | message:read |  |
| `messages.resumeKakaoBroadcast` | POST `/v1/workspaces/{workspace_id}/kakao/broadcasts/{broadcast_id}/resume` | public | message:send | may be held (202) |
| `messages.searchMessages` | GET `/v1/messages/search` | p5 | message:read |  |
| `messages.send` | POST `/v1/messages` | p5 | message:send | Idempotency-Key, may be held (202) |
| `messages.summarizeMessages` | GET `/v1/messages/summary` | p5 | message:read |  |
| `push.batch` | POST `/v1/push/batch` | public | push:send | optional Idempotency-Key |
| `push.cancel` | POST `/v1/push/{id}/cancel` | public | push:send | optional Idempotency-Key |
| `push.get_` | GET `/v1/push/{id}` | public | push:read |  |
| `push.list` | GET `/v1/push` | public | push:read |  |
| `push.send` | POST `/v1/push` | public | push:send | optional Idempotency-Key |
| `push.update` | PATCH `/v1/push/{id}` | public | push:send | optional Idempotency-Key |
| `pushApps.create` | POST `/v1/push/apps` | public | push:manage | optional Idempotency-Key |
| `pushApps.get_` | GET `/v1/push/apps/{id}` | public | push:read |  |
| `pushApps.health` | GET `/v1/push/apps/{id}/health` | public | push:read |  |
| `pushApps.list` | GET `/v1/push/apps` | public | push:read |  |
| `pushApps.listCredentials` | GET `/v1/push/apps/{id}/credentials` | public | push:read |  |
| `pushApps.remove` | DELETE `/v1/push/apps/{id}` | public | push:manage |  |
| `pushApps.removeCredential` | DELETE `/v1/push/apps/{id}/credentials/{kind}` | public | push:manage |  |
| `pushApps.setCredential` | POST `/v1/push/apps/{id}/credentials` | public | push:manage | optional Idempotency-Key |
| `pushApps.test` | POST `/v1/push/apps/{id}/test` | public | push:send | optional Idempotency-Key |
| `pushApps.update` | PATCH `/v1/push/apps/{id}` | public | push:manage |  |
| `pushBroadcasts.cancel` | POST `/v1/push/broadcasts/{id}/cancel` | public | push:send |  |
| `pushBroadcasts.create` | POST `/v1/push/broadcasts` | public | push:send | optional Idempotency-Key |
| `pushBroadcasts.estimate` | GET `/v1/push/broadcasts/{id}/estimate` | public | push:read |  |
| `pushBroadcasts.get_` | GET `/v1/push/broadcasts/{id}` | public | push:read |  |
| `pushBroadcasts.list` | GET `/v1/push/broadcasts` | public | push:read |  |
| `pushBroadcasts.recipients` | GET `/v1/push/broadcasts/{id}/recipients` | public | push:read |  |
| `pushBroadcasts.send` | POST `/v1/push/broadcasts/{id}/send` | public | push:send | optional Idempotency-Key |
| `pushBroadcasts.update` | PATCH `/v1/push/broadcasts/{id}` | public | push:send |  |
| `pushDevices.list` | GET `/v1/push/devices` | public | push:read |  |
| `pushDevices.remove` | DELETE `/v1/push/devices/{id}` | public | push:manage |  |
| `receivedEmails.getAttachment` | GET `/v1/received-emails/{id}/attachments/{attachment_id}` | public | inbound:read |  |
| `receivedEmails.get_` | GET `/v1/received-emails/{id}` | public | inbound:read |  |
| `receivedEmails.list` | GET `/v1/received-emails` | public | inbound:read |  |
| `receivedEmails.raw` | GET `/v1/received-emails/{id}/raw` | public | inbound:read |  |
| `receivedEmails.remove` | DELETE `/v1/received-emails/{id}` | public | inbound:read |  |
| `reservations.cancelRepeatPlan` | POST `/v1/workspaces/{workspace_id}/reservation-repeat-plans/{plan_id}/cancel` | public | message:send | Idempotency-Key, may be held (202) |
| `reservations.cancelRepeatPlanRound` | POST `/v1/workspaces/{workspace_id}/reservation-repeat-plans/{plan_id}/rounds/{ordinal}/cancel` | public | message:send | Idempotency-Key, may be held (202) |
| `reservations.cancelReservation` | POST `/v1/workspaces/{workspace_id}/reservations/{reservation_id}/cancel` | public | message:send | Idempotency-Key, may be held (202) |
| `reservations.cancelSplitGroup` | POST `/v1/workspaces/{workspace_id}/reservation-split-groups/{group_id}/cancel` | public | message:send | Idempotency-Key, may be held (202) |
| `reservations.cancelSplitGroupBatch` | POST `/v1/workspaces/{workspace_id}/reservation-split-groups/{group_id}/batches/{ordinal}/cancel` | public | message:send | Idempotency-Key, may be held (202) |
| `reservations.createRepeatPlan` | POST `/v1/workspaces/{workspace_id}/reservation-repeat-plans` | public | message:send | Idempotency-Key, may be held (202) |
| `reservations.createReservation` | POST `/v1/workspaces/{workspace_id}/reservations` | public | message:send | Idempotency-Key, may be held (202) |
| `reservations.createSplitGroup` | POST `/v1/workspaces/{workspace_id}/reservation-split-groups` | public | message:send | Idempotency-Key, may be held (202) |
| `reservations.dispatchNowReservation` | POST `/v1/workspaces/{workspace_id}/reservations/{reservation_id}/dispatch-now` | public | message:send | Idempotency-Key, may be held (202) |
| `reservations.getRepeatPlan` | GET `/v1/workspaces/{workspace_id}/reservation-repeat-plans/{plan_id}` | public | message:read |  |
| `reservations.getReservation` | GET `/v1/workspaces/{workspace_id}/reservations/{reservation_id}` | public | message:read |  |
| `reservations.getSplitGroup` | GET `/v1/workspaces/{workspace_id}/reservation-split-groups/{group_id}` | public | message:read |  |
| `reservations.listDashboard` | GET `/v1/workspaces/{workspace_id}/reservation-dashboard` | public | message:read |  |
| `reservations.listRepeatPlans` | GET `/v1/workspaces/{workspace_id}/reservation-repeat-plans` | public | message:read |  |
| `reservations.listReservations` | GET `/v1/workspaces/{workspace_id}/reservations` | public | message:read |  |
| `reservations.listSplitGroups` | GET `/v1/workspaces/{workspace_id}/reservation-split-groups` | public | message:read |  |
| `reservations.rescheduleReservation` | POST `/v1/workspaces/{workspace_id}/reservations/{reservation_id}/reschedule` | public | message:send | Idempotency-Key, may be held (202) |
| `senders.createSender` | POST `/v1/senders` | public | sender:write |  |
| `senders.getAdIdentity` | GET `/v1/workspaces/{workspace_id}/ad-identity` | public | sender:read |  |
| `senders.getBlockCallOptOut` | GET `/v1/workspaces/{workspace_id}/block-call/opt-out` | public | suppression:read |  |
| `senders.getCompanyRegistration` | GET `/v1/workspaces/{workspace_id}/company-registrations/{company_id}` | public | sender:read |  |
| `senders.getSender` | GET `/v1/senders/{sender_id}` | public | sender:read |  |
| `senders.getWorkspaceSender` | GET `/v1/workspaces/{workspace_id}/senders/{sender_id}` | public | sender:read |  |
| `senders.listBlockCallAssignment` | GET `/v1/workspaces/{workspace_id}/block-call-assignment` | public | suppression:read |  |
| `senders.listComposerSenders` | GET `/v1/composer-senders` | public | sender:read |  |
| `senders.listHistory` | GET `/v1/workspaces/{workspace_id}/senders/{sender_id}/history` | public | sender:read |  |
| `senders.listNumberLimits` | GET `/v1/workspaces/{workspace_id}/sender-number-limits` | public | sender:read |  |
| `senders.listRegistration` | GET `/v1/workspaces/{workspace_id}/senders/{sender_id}/registration` | public | sender:read |  |
| `senders.listSendRestriction` | GET `/v1/workspaces/{workspace_id}/send-restriction` | public | sender:read |  |
| `senders.listSenderHistory` | GET `/v1/senders/{sender_id}/history` | public | sender:read |  |
| `senders.listSenders` | GET `/v1/senders` | public | sender:read |  |
| `senders.listWorkspaceSenders` | GET `/v1/workspaces/{workspace_id}/senders` | public | sender:read |  |
| `suppressions.create` | POST `/v1/email-suppressions` | public | email:send | optional Idempotency-Key |
| `suppressions.createSuppression` | POST `/v1/suppressions` | public | suppression:write |  |
| `suppressions.list` | GET `/v1/email-suppressions` | public | email:read |  |
| `suppressions.listSuppressions` | GET `/v1/suppressions` | public | suppression:read |  |
| `suppressions.releaseSuppression` | POST `/v1/suppressions/{suppression_id}/release` | public | suppression:write |  |
| `suppressions.remove` | DELETE `/v1/email-suppressions/{id}` | public | email:send |  |
| `templates.create` | POST `/v1/email-templates` | public | template:write | optional Idempotency-Key |
| `templates.createKakaoBrandAsset` | POST `/v1/workspaces/{workspace_id}/kakao/brand-assets` | public | template:write |  |
| `templates.createKakaoBrandTemplateDeletion` | POST `/v1/workspaces/{workspace_id}/kakao/brand-template-deletions` | public | template:write |  |
| `templates.createKakaoProfileBrandTemplate` | POST `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/brand-templates` | public | template:write |  |
| `templates.createKakaoProfileBrandTemplateSubmission` | POST `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/brand-templates/{template_id}/submission` | public | template:write |  |
| `templates.createKakaoProfileTemplate` | POST `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates` | public | template:write | Idempotency-Key |
| `templates.createKakaoProfileTemplateReview` | POST `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates/{template_id}/review` | public | template:write | Idempotency-Key |
| `templates.createNavertalkTemplate` | POST `/v1/workspaces/{workspace_id}/navertalk/templates` | public | template:write |  |
| `templates.createRcsConnectionBrandTemplateFile` | POST `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-files` | public | template:write | Idempotency-Key |
| `templates.createRcsConnectionBrandTemplateOperation` | POST `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-operations` | public | template:write | Idempotency-Key |
| `templates.createSavedText` | POST `/v1/workspaces/{workspace_id}/saved-texts` | p5 | template:write | Idempotency-Key |
| `templates.createVersion` | POST `/v1/email-templates/{id}/versions` | public | template:write | optional Idempotency-Key |
| `templates.deleteKakaoProfileBrandTemplate` | DELETE `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/brand-templates/{template_id}` | public | template:write |  |
| `templates.deleteKakaoProfileTemplate` | DELETE `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates/{template_id}` | public | template:write | Idempotency-Key |
| `templates.deleteKakaoProfileTemplateReview` | DELETE `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates/{template_id}/review` | public | template:write | Idempotency-Key |
| `templates.deleteNavertalkTemplate` | DELETE `/v1/workspaces/{workspace_id}/navertalk/templates/{template_id}` | public | template:write |  |
| `templates.deleteRcsConnectionBrandTemplateFile` | DELETE `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-files/{file_id}` | public | template:write |  |
| `templates.deleteSavedText` | DELETE `/v1/workspaces/{workspace_id}/saved-texts/{saved_text_id}` | p5 | template:write | Idempotency-Key |
| `templates.getKakaoProfileBrandTemplate` | GET `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/brand-templates/{template_id}` | public | template:read |  |
| `templates.getKakaoProfileTemplate` | GET `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates/{template_id}` | public | template:read |  |
| `templates.getNavertalkTemplate` | GET `/v1/workspaces/{workspace_id}/navertalk/templates/{template_id}` | public | template:read |  |
| `templates.getRcsConnectionBrandTemplate` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/templates/{messagebase_id}` | public | template:read |  |
| `templates.getRcsConnectionBrandTemplateCommonFormat` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-common-formats/{messagebase_id}` | public | template:read |  |
| `templates.getRcsConnectionBrandTemplateFile` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-files/{file_id}` | public | template:read |  |
| `templates.getRcsConnectionBrandTemplateForm` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-forms/{form_id}` | public | template:read |  |
| `templates.getRcsConnectionBrandTemplateOperation` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-operations/{attempt_id}` | public | template:read |  |
| `templates.getSavedText` | GET `/v1/workspaces/{workspace_id}/saved-texts/{saved_text_id}` | p5 | template:read |  |
| `templates.get_` | GET `/v1/email-templates/{id}` | public | template:read |  |
| `templates.list` | GET `/v1/email-templates` | public | template:read |  |
| `templates.listKakaoBrandAssets` | GET `/v1/workspaces/{workspace_id}/kakao/brand-assets` | public | template:read |  |
| `templates.listKakaoProfileBrandTemplates` | GET `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/brand-templates` | public | template:read |  |
| `templates.listKakaoProfileTemplateTrash` | GET `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates/trash` | public | template:read |  |
| `templates.listKakaoProfileTemplates` | GET `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates` | public | template:read |  |
| `templates.listKakaoQuickUseTemplates` | GET `/v1/workspaces/{workspace_id}/kakao/quick-use-templates` | public | template:read |  |
| `templates.listKakaoTemplateCategories` | GET `/v1/workspaces/{workspace_id}/kakao/template-categories` | public | template:read |  |
| `templates.listNavertalkTemplates` | GET `/v1/workspaces/{workspace_id}/navertalk/templates` | public | template:read |  |
| `templates.listRcsConnectionBrandTemplateCommonFormats` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-common-formats` | public | template:read |  |
| `templates.listRcsConnectionBrandTemplateFormLogo` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-forms/{form_id}/logo` | public | template:read |  |
| `templates.listRcsConnectionBrandTemplateForms` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-forms` | public | template:read |  |
| `templates.listRcsConnectionBrandTemplateOperationLookups` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/template-operation-lookups` | public | template:read | Idempotency-Key |
| `templates.listRcsConnectionBrandTemplates` | GET `/v1/workspaces/{workspace_id}/rcs/connections/{connection_id}/brands/{brand_id}/templates` | public | template:read |  |
| `templates.listSavedTexts` | GET `/v1/workspaces/{workspace_id}/saved-texts` | p5 | template:read |  |
| `templates.listVersions` | GET `/v1/email-templates/{id}/versions` | public | template:read |  |
| `templates.remove` | DELETE `/v1/email-templates/{id}` | public | template:write |  |
| `templates.render` | POST `/v1/email-templates/{id}/render` | public | template:read |  |
| `templates.restoreKakaoProfileTemplate` | POST `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates/{template_id}/restore` | public | template:write | Idempotency-Key |
| `templates.setKakaoProfileBrandTemplate` | PUT `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/brand-templates/{template_id}` | public | template:write |  |
| `templates.setKakaoProfileTemplate` | PUT `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates/{template_id}` | public | template:write | Idempotency-Key |
| `templates.submitNavertalkTemplate` | POST `/v1/workspaces/{workspace_id}/navertalk/templates/{template_id}/submit` | public | template:write |  |
| `templates.syncKakaoProfileTemplate` | POST `/v1/workspaces/{workspace_id}/kakao/profiles/{profile_id}/templates/{template_id}/sync` | public | template:write |  |
| `templates.syncNavertalkTemplate` | POST `/v1/workspaces/{workspace_id}/navertalk/templates/{template_id}/sync` | public | template:write |  |
| `templates.test` | POST `/v1/email-templates/{id}/test` | public | email:send | optional Idempotency-Key |
| `templates.update` | PATCH `/v1/email-templates/{id}` | public | template:write |  |
| `templates.updateNavertalkTemplate` | PATCH `/v1/workspaces/{workspace_id}/navertalk/templates/{template_id}` | public | template:write |  |
| `templates.updateSavedText` | PATCH `/v1/workspaces/{workspace_id}/saved-texts/{saved_text_id}` | p5 | template:write | Idempotency-Key |
| `webhooks.createEndpoint` | POST `/v1/workspaces/{workspace_id}/webhook-endpoints` | public | webhook:write |  |
| `webhooks.createReplay` | POST `/v1/workspaces/{workspace_id}/webhook-endpoints/{endpoint_id}/replays` | public | webhook:write |  |
| `webhooks.deleteEndpoint` | DELETE `/v1/workspaces/{workspace_id}/webhook-endpoints/{endpoint_id}` | public | webhook:write |  |
| `webhooks.getEventDelivery` | GET `/v1/workspaces/{workspace_id}/webhook-endpoints/{endpoint_id}/deliveries/{event_id}` | public | webhook:read |  |
| `webhooks.listEmailDeliveries` | GET `/v1/workspaces/{workspace_id}/webhook-deliveries` | public | webhook:read |  |
| `webhooks.listEndpointDeliveries` | GET `/v1/workspaces/{workspace_id}/webhook-endpoints/{endpoint_id}/deliveries` | public | webhook:read |  |
| `webhooks.listEndpoints` | GET `/v1/workspaces/{workspace_id}/webhook-endpoints` | public | webhook:read |  |
| `webhooks.listReplays` | GET `/v1/workspaces/{workspace_id}/webhook-endpoints/{endpoint_id}/replays` | public | webhook:read |  |
| `webhooks.previewReplay` | POST `/v1/workspaces/{workspace_id}/webhook-endpoints/{endpoint_id}/replays/preview` | public | webhook:write |  |
| `webhooks.rotateSecretEndpoint` | POST `/v1/workspaces/{workspace_id}/webhook-endpoints/{endpoint_id}/rotate-secret` | public | webhook:write |  |
| `webhooks.testEndpoint` | POST `/v1/workspaces/{workspace_id}/webhook-endpoints/{endpoint_id}/test` | public | webhook:write |  |
| `webhooks.updateEndpoint` | PATCH `/v1/workspaces/{workspace_id}/webhook-endpoints/{endpoint_id}` | public | webhook:write |  |

## Verifying delivery-result webhooks

`verifyWebhookSignature({ payload, headers | { signature, timestamp }, secret,
toleranceSeconds = 300, now? })` checks one webhook delivery. Pass the raw
request body (`string` or `Uint8Array`), never a re-serialized JSON value. The
signed content is `${Msgmcp-Timestamp}.${rawBody}`, HMAC-SHA256 keyed by the UTF-8
bytes of the whole `whsec_...` secret, compared in constant time. Any one of several
comma-separated `v1=` entries may match. A malformed, stale or future (beyond the
tolerance) or mismatched request answers `false`; only caller misuse such as a
malformed secret or both header forms at once throws `MsgmcpError` of kind
`validation`. The member client's `webhookEndpoints` family manages the endpoints
(WH01–WH07); the secret is returned only by `create` and `rotateSecret`.

## Suppression lookup and XLSX downloads

`listSuppressions({ sender_id?, limit?, cursor? }, { signal? })` reads one public customer
opt-out page with `suppression:read`; `createSuppression` and `releaseSuppression` manage
entries. There is no automatic pagination.

```ts
const suppressed = await client.listSuppressions({
  sender_id: "sender-a",
  limit: 20,
});
const messages = await client.exportMessages(filter);
const ledger = await client.exportWalletEntries({
  from: filter.from,
  until: filter.to,
});
// Saving is an explicit caller action; the SDK never chooses a path or writes files.
// await writeFile("./message-results.xlsx", messages.bytes);
```

Both export methods return `{ bytes: Uint8Array, filename, contentType }` with the workbook
bytes exactly as served (bounded by the route's 8 MiB response limit). Message export uses the
P5 listener and `message:read`; wallet export uses the public listener and `wallet:read`.
Their end parameters differ: messages use `to`, wallet uses `until`. The
`message_export_limit` code asks callers to narrow the query. A download is not silently
truncated. OAuth access tokens and member-session cookies are not accepted as
substitutes for the configured customer API key.

## Separate public-client OAuth helper

`PublicOAuthClient` is a separate local public-client flow. It does not change
`MsgmcpClient`'s customer-key audience and does not make the MCP adapter accept
OAuth tokens. The current server advertises the fixed canonical
`https://messag.io` issuer/token/introspection endpoints; configure those values
as deployed rather than trusting arbitrary URLs returned by discovery.

```ts
import { PublicOAuthClient } from "@messagio/sdk";

const oauth = new PublicOAuthClient({
  publicBaseURL: "https://messag.io",
  issuer: "https://messag.io",
  authorizationEndpoint: "https://messag.io/oauth/consent",
  clientId: "your-registered-public-client",
  redirectURI: "https://your-client.example/oauth/callback",
  scope: "openid",
  resource: "urn:your-client:messages",
});
const attempt = await oauth.beginAuthorization();
// Explicitly present/open attempt.authorizationURL in the user's browser.
// The helper never opens a browser or decides consent automatically.
const completed = await attempt.complete(receivedCallbackURL);
if (completed.status === "authorized") {
  const identity = await completed.session.getIdentity();
  // Explicit local/session logout, when the caller requests it:
  await completed.session.logout();
}
```

Client registration, allowed scope/resource, an ACTIVE browser session and the
physical 40 consent flow remain server prerequisites. Discovery must exactly
match the configured endpoints and S256. Tests using loopback metadata are
controlled wire-contract fixtures, not proof of live issuer or client setup.
The helper speaks this project's **JSON** `/oauth/token` protocol; it is not a
generic form-encoded OAuth/OIDC SDK and does not verify ID tokens.

Each attempt has independently generated cryptographic state and PKCE verifier.
The callback must preserve the registered destination/query and exact state,
with one code or access_denied and no duplicate/reserved extras. The original
registered redirect spelling is sent during exchange; browser-standard URL
serialization, such as adding a root slash or removing a default port, is
recognized only for callback destination comparison. Private reverse-domain
callbacks are supported. A wrong callback is rejected without substituting its
state or target. Valid denial consumes the attempt without a token request.

A valid code consumes its local attempt before its **one** exchange. Network
failure, abort, rejection or malformed/mismatched output does not make it
retryable; start a new explicit authorization flow. `attempt.cancel()` discards
an abandoned local attempt without any network call. HTTP operations support
AbortSignal and 10 second transport bounds with 16 KiB JSON response limits,
no redirect following and no cookie credentials.

Attempt and session objects use private fields and redacted serialization.
They do not expose raw verifier/access/refresh tokens or persist them. Session
operations are limited to bound identity lookup and explicit logout; there is
no token-export/storage integration, automatic refresh or confidential-client
secret support in this slice. Never log authorization/callback URLs or put
credentials into MCP tool arguments.

Logout forgets local credentials before sending its one request. **If its
response is lost or aborted, local forgetting is complete but server-side
revocation is unconfirmed.** The session stays locally closed and does not
restore tokens or retry. The caller must not report confirmed server revocation
from that error. Actual external authorization, public publishing and remote
OAuth-protected MCP hosting remain outside this local helper.

## Platform apps: REST OAuth

A platform app the Messagio operator registered (a `mgo_pc_` client id and a secret issued in the
operator console) connects to a member's workspace with OAuth 2.0 instead of an API key the member
copies. The server must support REST OAuth.

```ts
import { MsgmcpApiClient, RESTOAuthClient } from "@messagio/sdk";

const oauth = new RESTOAuthClient({
  issuer: "https://messag.io",
  clientId: "mgo_pc_your_app",
  clientSecret: process.env.MESSAGIO_CLIENT_SECRET!, // never in the browser, a log or a repository
  redirectURI: "https://your-app.example/messageo/callback", // matched exactly
  resource: "https://api.messag.io",
});

// 1. Send the member to the consent page; keep state and verifier on your server.
const request = oauth.authorizationRequest("email:send email:read crm:read");
// 2. On the callback, redeem the code.
const result = await oauth.complete(callbackURL, request.state, request.verifier);
if (result.status === "authorized") {
  const { accessToken, refreshToken, workspaceId } = result.tokens;
  const api = new MsgmcpApiClient({ publicBaseURL: "https://api.messag.io", accessToken, workspaceId });
}
// 3. Before the access token's hour ends, rotate the pair and store the new refresh token.
const next = await oauth.refresh(storedRefreshToken);
// 4. On uninstall, end the grant (both tokens stop working).
await oauth.revoke(next.refreshToken);
```

- Access tokens (`mgo_at_`) live an hour. Refresh tokens (`mgo_rt_`) last 30 days from their last use,
  and a grant ends 365 days after consent. Every refresh rotates the pair. Presenting a spent refresh
  token again ends the whole grant, so store the new one before you use it.
- Only OWNER, ADMIN and DEVELOPER members can consent, and the first connection in a workspace needs an
  OWNER or ADMIN. On every call the member's current role must still allow the scope. A demotion, a
  removal, an OAuth logout or a disconnection in the console ends the app's access.
- A token reaches only the operations whose contract carries the `restOAuth` requirement (see
  `x-msgmcp-oauth` in the OpenAPI specification), and only in the workspace it was issued for. This covers
  email, templates, broadcasts, contacts, push, the CRM reads and profile tags, and, with the optional
  `webhook:write` scope, webhook endpoints the app registers itself. An app sees and changes only its
  own endpoints, and they are disabled when it is disconnected.
- `GET /v1/me` answers the workspace, the app and the granted scopes for a token, and the workspace and
  scopes for an API key.
- Each app is also limited to 200 requests a second per server replica, on top of the workspace limits.

## CRM event ingest

`CrmIngestClient` writes `track`, `identify` and `batch` calls from your backend with a
secret ingest key (`msk_ev_<id>.<secret>`, sent as a bearer token). It is not a customer
API key and is never embedded in a browser or app. The routes are write-only: every answer
is `{accepted, duplicate, rejected}` and no call reads a profile back. These routes need
CRM ingest support; a deployment without it answers 404.

```ts
import { CrmIngestClient, signIdentityToken } from "@messagio/sdk";

const crm = new CrmIngestClient({ baseURL: publicOrigin, secretKey: process.env.MSGMCP_EVENT_KEY! });
const { event_id } = await crm.track({ event: "order.completed", user_id: "user-42", properties: { total: 39000 } });
await crm.identify({ user_id: "user-42", traits: { plan: "pro" }, consent: { marketing: "GRANTED" } });
const result = await crm.batch(items); // cut at 500 items / 512 KB per request
// Hand a device a token so it may send user_id with a publishable key (at most 7 days).
const token = signIdentityToken({ externalId: "user-42", workspaceId, ttl: 3600 }, identitySecret, kid);
```

- `event_id` (a lowercase UUIDv4) and `timestamp` (now) are filled when omitted, and the id is
  returned. Resending the same event with the same id and body counts as `duplicate`, so keep
  the id (and timestamp) if you may resend it.
- Items are checked locally in the contract's precedence order; a refused single call throws
  `MsgmcpError` with kind `validation` and the contract code (for example `invalid_event_name`).
  An item the server could only refuse as `too_old` is refused locally.
- `batch` reports refused items by caller index. If one request fails as a whole, delivery
  stops and the remaining indexes are returned in `unsent` with the `error`; nothing already
  committed is hidden.
- There are no automatic retries by default. Because ingest is deduplicated by `event_id`,
  `maxRetries` (0-10) may be set to retry 429, 5xx and network failures with the contract's
  backoff (1 s doubling to 60 s with jitter, at least `Retry-After`). A retry resends the
  identical item; only `sent_at` changes.

## Beta: member client

`MsgmcpMemberClient` and its sub-clients call the console's workspace-management routes with a
member session instead of an API key. They are **beta**: they may change before 1.0 and are not
covered by the semver stability promise. The API-key operations (messages, email, push, CRM
ingest, webhooks) are the stable public surface.

`MsgmcpMemberClient`와 하위 클라이언트는 API 키가 아니라 콘솔 멤버 세션으로 워크스페이스 관리
경로를 부릅니다. **베타**이므로 1.0 전에 바뀔 수 있고 SemVer 호환 약속에 포함되지 않습니다. 안정
공개 범위는 API 키 기능(메시지, 이메일, 푸시, CRM 수집, 웹훅)입니다.

### Customer Inbox

`member.customerInbox` is for an OWNER or ADMIN managing their workspace's
customer conversations. `accountInbox` contains the member's own notifications.
Keep session credentials and ticket contents server-side. Treat all customer
text, submitted files and AI suggestions as untrusted.

Use `enable()` or `disable()` to change public availability. `publishArticle({ title, body })`
publishes immediately. `list()` includes articles, plan usage and the latest 100
ticket summaries. Load the conversation with `get(id)` before editing it.

```ts
const box = member.customerInbox;
// Tickets opened within 24 hours. Null automation counts mean unavailable.
const metrics = await box.metrics();
const open = await box.get(ticketID);
if (open.status === "OPEN") {
  const mine = await box.claim(open.id, { version: open.version });
  const saved = await box.saveDraft(mine.id, {
    version: mine.version,
    body: agentText,
  });
  // Display saved.draft, saved.version and any attachment for human review.
}
```

Only after the reviewer approves that exact snapshot, call
`reply(id, { version, body, attachment_id, approved: true })` with its version,
draft text and optional draft attachment ID. Never auto-approve an AI draft.
On conflict, reload and review again. `close(id, { version })` discards the draft.

To attach a file to `saveDraft`, pass `attachment: { content_type, data }`
(PNG, JPEG or PDF, up to 1 MiB, standard base64). To keep a previous file pass
`attachment_id` instead. Omitting both removes the file. Call
`downloadAttachment(id, metadata)` with a message attachment or `draft_attachment`
to retrieve bytes. Never execute or render downloaded files inline.

### SMS batches

For workspaces with live SMS enabled, `member.messageBatches.create` submits one
plain message with either `recipients` (an array of up to 10,000 numbers) or
`recipient_list` (up to 1,000,000 comma-separated numbers). Each number must
start with `+8210` followed by eight digits. The entire JSON request must fit
within 16 MiB. Use the existing message groups for recipient-specific variables.

```ts
// This requests a billable send. Keep one durable key per intended batch.
const batch = await member.messageBatches.create({
  sender_id: approvedSenderId,
  requested_type: "AUTO",
  mode: "NORMAL",
  classification: "TRANSACTIONAL",
  body: "Your order is ready.",
  recipient_list: mobileNumbers.join(","),
}, { idempotencyKey: savedBatchKey });
const progress = await member.messageBatches.get(batch.batch_id);
```

After an uncertain response, retry with the same payload and key. The server
deduplicates numbers within the batch. `accepted_count` measures admission
to the send queue. Confirm delivery separately from the delivery reports.

## License

Apache License 2.0; see `LICENSE`. Copyright 2026 주식회사 메시지오 (Messagio Inc.).
