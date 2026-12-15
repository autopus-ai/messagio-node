import { MsgmcpError } from "../errors.js";
import { runtimeDefaults } from "../generated/defaults.js";
import { guidanceRefusesRetry } from "./response.js";
import type { Operation } from "./operation.js";

// The retry rule of generated operations. The contract's x-msgmcp-retry on the
// descriptor decides whether a call may repeat at all; this file decides nothing else about the
// operation and never looks at its method or key. Only 429, 5xx and network failures repeat, the
// key and body bytes stay the ones the first attempt sent, and maxRetries 0 is one attempt.

const defaultMaxRetries = 2;
const defaultTotalTimeoutMs = 60_000;
const defaultTimeoutMs = runtimeDefaults.timeoutMs;
const maxTotalTimeoutMs = 90_000;
const maxAttemptTimeoutMs = 600_000;
// A longer Retry-After is not waited out: the failure returns at once, with retryAfter.
const maxRetryAfterWaitMs = 30_000;
const backoffBaseMs = 500;
const backoffCapMs = 8_000;

// RetryClock is the monotonic time, sleep, randomness and attempt timer the rule runs on.
export interface RetryClock {
  now(): number;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  random(): number;
  timeout(ms: number): { readonly signal: AbortSignal; clear(): void };
}

export const systemClock: RetryClock = {
  now: () => performance.now(),
  random: () => Math.random(),
  sleep: (ms, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new MsgmcpError("aborted"));
      const onAbort = () => {
        clearTimeout(timer);
        reject(new MsgmcpError("aborted"));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal?.addEventListener("abort", onAbort, { once: true });
    }),
  timeout: (ms) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return { signal: controller.signal, clear: () => clearTimeout(timer) };
  },
};

export interface RetrySettings {
  readonly maxRetries?: number;
  readonly totalTimeoutMs?: number;
  readonly timeoutMs?: number;
  readonly clock?: RetryClock;
}

const inRange = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

// RetryRun is the state of one call: how many attempts it started and when its deadline falls.
export class RetryRun {
  readonly clock: RetryClock;
  attempts = 0;
  readonly #maxRetries: number;
  readonly #timeoutMs: number;
  readonly #deadline: number | undefined;

  constructor(op: Operation, settings: RetrySettings, callMaxRetries: number | undefined) {
    const maxRetries = callMaxRetries ?? settings.maxRetries ?? defaultMaxRetries;
    const totalTimeoutMs = settings.totalTimeoutMs ?? defaultTotalTimeoutMs;
    this.#timeoutMs = settings.timeoutMs ?? defaultTimeoutMs;
    if (!inRange(maxRetries, 0, 5) || !inRange(totalTimeoutMs, 1, maxTotalTimeoutMs) || !inRange(this.#timeoutMs, 1, maxAttemptTimeoutMs))
      throw new MsgmcpError("validation");
    this.clock = settings.clock ?? systemClock;
    this.#maxRetries = op.retry === undefined ? 0 : maxRetries;
    this.#deadline = this.#maxRetries === 0 ? undefined : this.clock.now() + totalTimeoutMs;
  }

  // begin starts an attempt and answers its timeout: the rest of the deadline when that is shorter.
  begin(): number {
    this.attempts += 1;
    return this.#deadline === undefined ? this.#timeoutMs : Math.min(this.#timeoutMs, this.#remaining());
  }

  #remaining(): number {
    return (this.#deadline as number) - this.clock.now();
  }

  // waitAfter answers how long to wait before the next attempt, or nothing when the failure is final.
  waitAfter(error: unknown): number | undefined {
    if (this.attempts > this.#maxRetries || !retryable(error)) return undefined;
    const base = Math.min(backoffCapMs, backoffBaseMs * 2 ** (this.attempts - 1));
    const jitter = base / 2 + this.clock.random() * (base / 2);
    const retryAfter = (error as MsgmcpError).retryAfter;
    const wait = Math.max(retryAfter === undefined ? 0 : retryAfter * 1000, jitter);
    return wait > maxRetryAfterWaitMs || wait >= this.#remaining() ? undefined : wait;
  }

  // expired reports that the deadline passed during a wait, so no new attempt may start.
  expired(): boolean {
    return this.#deadline !== undefined && this.#remaining() <= 0;
  }
}

function retryable(error: unknown): boolean {
  if (!(error instanceof MsgmcpError)) return false;
  if (error.kind === "network") return true;
  return error.kind === "http" && error.status !== undefined && (error.status === 429 || error.status >= 500) &&
    !guidanceRefusesRetry(error);
}
