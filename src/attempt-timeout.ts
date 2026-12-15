import { MsgmcpError } from "./errors.js";
import { runtimeDefaults } from "./generated/defaults.js";

// The timeout of one request sent by a hand-written transport (the member client and the CRM
// ingest client). It is the same default the generated operations use, and it reads the same
// way: an expired attempt is a "network" failure, because the request may or may not have
// reached the server; only the caller's own signal is "aborted".

const maximumTimeoutMs = 600_000;

// attemptTimeoutMs checks a client's timeoutMs option: an integer 1-600000, default 30000.
export function attemptTimeoutMs(value: number | undefined): number {
  const ms = value ?? runtimeDefaults.timeoutMs;
  if (!Number.isInteger(ms) || ms < 1 || ms > maximumTimeoutMs) throw new MsgmcpError("validation");
  return ms;
}

export interface AttemptTimer {
  // Aborts when the attempt times out or the caller's signal does, whichever comes first.
  readonly signal: AbortSignal;
  // True once the timeout itself fired.
  expired(): boolean;
  clear(): void;
}

export function attemptTimer(ms: number, caller?: AbortSignal): AttemptTimer {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return {
    signal: caller ? AbortSignal.any([caller, controller.signal]) : controller.signal,
    expired: () => controller.signal.aborted,
    clear: () => clearTimeout(timer),
  };
}
