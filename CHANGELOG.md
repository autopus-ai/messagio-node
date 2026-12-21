# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.0] - 2026-12-22

- Added the customer inbox member client and refreshed API types.

## [0.1.0]

### Removed

- `kakaoBrandMessages.price()` and `rcsMessages.rates()`, with their `BrandMessagePrice`, `RcsRate` and
  `RcsRates` types. The brand message unit price (KBS07) and
  the RCS unit rate (RCS03) now follow the member money rule: only an OWNER or ADMIN login
  session reads them, so an API key was refused anyway. A send still answers what it holds.

### Changed

- `MsgmcpMemberClient` and `CrmIngestClient` now end a request that is not answered within 30 s
  (`timeoutMs`, 1-600000) as kind `network`; before, only the caller's `signal` ended it. Pass a
  larger `timeoutMs` to wait longer.
- Retries are on by default for calls the contract marks safe: `GET`, and `POST` with an
  `Idempotency-Key` the server deduplicates. `maxRetries` defaults to 2, retries only 429, 5xx and network
  failures, honours `Retry-After` and stops at a total deadline. Calls that used to fail at once can
  now take up to 60 seconds by default before they fail.
- To restore one attempt per call, set `new MsgmcpClient({ maxRetries: 0 })`, or `{ maxRetries: 0 }` per call.
- The idempotency key deduplicates acceptance of a request. It does not make delivery exactly-once.

### Added

- `RESTOAuthClient` for platform apps (head 162): consent URL with PKCE, code redemption, refresh
  rotation and RFC 7009 revocation, authenticating with `client_secret_basic`. `MsgmcpApiClient` takes
  its access token as `accessToken` (refused together with `apiKey`).

- `timeoutMs` (one attempt, default 30 s), `totalTimeoutMs` and `maxRetries` on the client, `maxRetries` per call, and `attempts` on `MsgmcpError`.
