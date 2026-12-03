/**
 * Retries an idempotent startup step (for example applyV1Schema) when the
 * database is temporarily unreachable. Serverless PostgreSQL can take longer
 * than the pool connect timeout to wake; one failed attempt would otherwise
 * exit the process and force a platform restart loop.
 *
 * Only errors classified as transient are retried. Authentication, catalog and
 * schema errors fail immediately so misconfiguration is visible, not hidden
 * behind a long retry window. Unknown errors are treated as permanent.
 */
/** Thrown when the total startup deadline expires while an attempt is still running. */
export class StartupDeadlineError extends Error {
  readonly code = 'STARTUP_DEADLINE';
  constructor(label: string, deadlineMs: number) {
    super(`${label} did not finish within the ${deadlineMs}ms startup budget`);
    this.name = 'StartupDeadlineError';
  }
}

export interface StartupRetryOptions {
  /** Total attempts including the first. Default 5. */
  attempts?: number;
  /** Delay before the first retry. Default 1000 ms. Must be > 0. */
  baseDelayMs?: number;
  /** Upper bound for any single delay. Default 8000 ms. */
  maxDelayMs?: number;
  /** Total wall-clock budget from the first attempt. Default 30000 ms. */
  deadlineMs?: number;
  /** Relative jitter applied to each delay, 0 to 1. Default 0.2. */
  jitter?: number;
  random?: () => number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
  isTransient?: (error: unknown) => boolean;
}

const TRANSIENT_NODE_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN', 'EPIPE',
]);
// SQLSTATE: class 08 connection exception, 57P01 admin shutdown, 57P03 cannot connect now, 53300 too many connections,
// 55P03 lock not available (another migrator holds the lock), 57014 query canceled (statement timeout).
const TRANSIENT_SQLSTATE = /^08|^57P0[13]$|^53300$|^55P03$|^57014$/;
const TRANSIENT_MESSAGE = /Connection terminated|timeout exceeded when trying to connect|connection timeout/i;

export function isTransientDatabaseError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code === 'string' && (TRANSIENT_NODE_CODES.has(code) || TRANSIENT_SQLSTATE.test(code))) return true;
  return typeof message === 'string' && TRANSIENT_MESSAGE.test(message);
}

/** Removes connection strings and password assignments before anything is logged. */
export function redactForLog(message: string): string {
  return message
    .replace(/postgres(?:ql)?:\/\/\S+/gi, 'postgres://<redacted>')
    .replace(/password=\S+/gi, 'password=<redacted>');
}

function assertPositiveFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be a positive number`);
}

/** Resolves or rejects with the promise, or rejects with onTimeout() once ms elapse. Clears its timer in all cases. */
async function raceDeadline<T>(work: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(onTimeout()), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function withStartupRetry<T>(
  label: string,
  step: () => Promise<T>,
  options: StartupRetryOptions = {},
): Promise<T> {
  const attempts = options.attempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 1_000;
  const maxDelayMs = options.maxDelayMs ?? 8_000;
  const deadlineMs = options.deadlineMs ?? 30_000;
  const jitter = options.jitter ?? 0.2;
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const log = options.log ?? ((message: string) => console.warn(message));
  const isTransient = options.isTransient ?? isTransientDatabaseError;

  if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError('attempts must be a positive integer');
  assertPositiveFinite('baseDelayMs', baseDelayMs);
  assertPositiveFinite('maxDelayMs', maxDelayMs);
  assertPositiveFinite('deadlineMs', deadlineMs);
  if (!Number.isFinite(jitter) || jitter < 0 || jitter > 1) throw new RangeError('jitter must be between 0 and 1');

  const startedAt = now();
  for (let attempt = 1; ; attempt += 1) {
    try {
      const remainingMs = deadlineMs - (now() - startedAt);
      if (remainingMs <= 0) throw new StartupDeadlineError(label, deadlineMs);
      return await raceDeadline(step(), remainingMs, () => new StartupDeadlineError(label, deadlineMs));
    } catch (error) {
      if (error instanceof StartupDeadlineError) {
        log(`[startup] ${error.message}`);
        throw error;
      }
      const reason = redactForLog(error instanceof Error ? error.message : String(error));
      if (!isTransient(error)) {
        log(`[startup] ${label} failed with a permanent error (${reason}); not retrying`);
        throw error;
      }
      if (attempt >= attempts) throw error;

      const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const factor = 1 + jitter * (2 * random() - 1);
      const delayMs = Math.min(maxDelayMs, Math.max(0, Math.round(exponential * factor)));
      if (now() - startedAt + delayMs > deadlineMs) {
        log(`[startup] ${label} exceeded the ${deadlineMs}ms startup budget after ${attempt} attempts (${reason})`);
        throw error;
      }
      log(`[startup] ${label} attempt ${attempt}/${attempts} failed (${reason}); retrying in ${delayMs}ms`);
      await sleep(delayMs);
    }
  }
}
