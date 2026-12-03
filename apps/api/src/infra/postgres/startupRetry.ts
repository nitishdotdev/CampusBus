/**
 * Retries an idempotent startup step (for example applyV1Schema) on transient
 * failures. Serverless PostgreSQL can take longer than the pool connect timeout
 * to wake, and a single failed attempt otherwise exits the process and forces a
 * platform restart loop. Delays double each attempt, starting at baseDelayMs.
 */
export interface StartupRetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

export async function withStartupRetry<T>(
  label: string,
  step: () => Promise<T>,
  options: StartupRetryOptions = {},
): Promise<T> {
  const attempts = options.attempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 1_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const log = options.log ?? ((message: string) => console.warn(message));

  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new RangeError('attempts must be a positive integer');
  }

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await step();
    } catch (error) {
      if (attempt >= attempts) throw error;
      const delayMs = baseDelayMs * 2 ** (attempt - 1);
      const reason = error instanceof Error ? error.message : String(error);
      log(`[startup] ${label} attempt ${attempt}/${attempts} failed (${reason}); retrying in ${delayMs}ms`);
      await sleep(delayMs);
    }
  }
}
