import { describe, expect, it } from 'vitest';
import {
  isTransientDatabaseError,
  redactForLog,
  withStartupRetry,
} from '../apps/api/src/infra/postgres/startupRetry';

const TRANSIENT = 'Connection terminated due to connection timeout';
const noopLog = () => {};
// random() = 0.5 makes the jitter factor exactly 1, so delays are exact.
const exact = { random: () => 0.5, log: noopLog, sleep: async () => {} };

function pgError(code: string, message = 'db error'): Error {
  return Object.assign(new Error(message), { code });
}

describe('isTransientDatabaseError', () => {
  it.each(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'])('treats node code %s as transient', (code) => {
    expect(isTransientDatabaseError(pgError(code))).toBe(true);
  });

  it.each(['08006', '08001', '57P01', '57P03', '53300', '55P03', '57014'])('treats SQLSTATE %s as transient', (code) => {
    expect(isTransientDatabaseError(pgError(code))).toBe(true);
  });

  it.each([
    ['28P01', 'password authentication failed'],
    ['28000', 'role "app" does not exist'],
    ['3D000', 'database "missing" does not exist'],
    ['42P01', 'relation "v1.x" does not exist'],
    ['42601', 'syntax error'],
  ])('treats SQLSTATE %s (%s) as permanent', (code, message) => {
    expect(isTransientDatabaseError(pgError(code, message))).toBe(false);
  });

  it('recognises pg pool connect-timeout messages without a code', () => {
    expect(isTransientDatabaseError(new Error('timeout exceeded when trying to connect'))).toBe(true);
    expect(isTransientDatabaseError(new Error('Connection terminated unexpectedly'))).toBe(true);
  });

  it('treats unknown and non-error values as permanent', () => {
    expect(isTransientDatabaseError(new Error('something else'))).toBe(false);
    expect(isTransientDatabaseError('timeout')).toBe(false);
    expect(isTransientDatabaseError(null)).toBe(false);
  });
});

describe('redactForLog', () => {
  it('removes connection strings and password assignments', () => {
    const out = redactForLog('failed for postgres://app:s3cret@db.example.com/x and password=hunter2');
    expect(out).not.toContain('s3cret');
    expect(out).not.toContain('hunter2');
    expect(out).toContain('postgres://<redacted>');
  });

  it('leaves ordinary messages unchanged', () => {
    expect(redactForLog('connect ECONNREFUSED 127.0.0.1:5432')).toBe('connect ECONNREFUSED 127.0.0.1:5432');
  });
});

describe('withStartupRetry', () => {
  it('abandons an attempt that stalls past the deadline and returns within the budget', async () => {
    const started = Date.now();
    await expect(withStartupRetry('schema', () => new Promise<never>(() => {}), {
      ...exact,
      deadlineMs: 150,
    })).rejects.toMatchObject({ code: 'STARTUP_DEADLINE' });
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('returns the first successful result without sleeping', async () => {
    const delays: number[] = [];
    await expect(withStartupRetry('schema', async () => 'ok', {
      ...exact, sleep: async (ms) => { delays.push(ms); },
    })).resolves.toBe('ok');
    expect(delays).toEqual([]);
  });

  it('retries transient failures and succeeds on a later attempt', async () => {
    let calls = 0;
    const delays: number[] = [];
    const result = await withStartupRetry('schema', async () => {
      calls += 1;
      if (calls < 3) throw new Error(TRANSIENT);
      return 'ready';
    }, { ...exact, sleep: async (ms) => { delays.push(ms); } });
    expect(result).toBe('ready');
    expect(calls).toBe(3);
    expect(delays).toEqual([1_000, 2_000]);
  });

  it('rethrows the last transient error once attempts are exhausted', async () => {
    let calls = 0;
    await expect(withStartupRetry('schema', async () => {
      calls += 1;
      throw new Error(`${TRANSIENT} ${calls}`);
    }, { ...exact, attempts: 4 })).rejects.toThrow(`${TRANSIENT} 4`);
    expect(calls).toBe(4);
  });

  it('fails a permanent error on the first attempt with no sleep', async () => {
    let calls = 0;
    const delays: number[] = [];
    await expect(withStartupRetry('schema', async () => {
      calls += 1;
      throw pgError('28P01', 'password authentication failed');
    }, { ...exact, sleep: async (ms) => { delays.push(ms); } })).rejects.toThrow('password authentication failed');
    expect(calls).toBe(1);
    expect(delays).toEqual([]);
  });

  it('doubles the delay from the configured base and caps it at maxDelayMs', async () => {
    const delays: number[] = [];
    await expect(withStartupRetry('schema', async () => {
      throw new Error(TRANSIENT);
    }, { ...exact, attempts: 6, baseDelayMs: 250, maxDelayMs: 1_000, sleep: async (ms) => { delays.push(ms); } }))
      .rejects.toThrow(TRANSIENT);
    expect(delays).toEqual([250, 500, 1_000, 1_000, 1_000]);
  });

  it('stops before sleeping past the total deadline', async () => {
    let calls = 0;
    let clock = 0;
    const delays: number[] = [];
    await expect(withStartupRetry('schema', async () => {
      calls += 1;
      throw new Error(TRANSIENT);
    }, {
      ...exact,
      attempts: 10,
      baseDelayMs: 1_000,
      deadlineMs: 2_500,
      now: () => clock,
      sleep: async (ms) => { delays.push(ms); clock += ms; },
    })).rejects.toThrow(TRANSIENT);
    // 1000 fits (1000 <= 2500). After 1000 elapsed, 2000 would reach 3000 > 2500, so it stops.
    expect(delays).toEqual([1_000]);
    expect(calls).toBe(2);
  });

  it('applies jitter within the configured bounds', async () => {
    const delays: number[] = [];
    await expect(withStartupRetry('schema', async () => {
      throw new Error(TRANSIENT);
    }, { attempts: 2, baseDelayMs: 1_000, jitter: 0.5, random: () => 0, log: noopLog, sleep: async (ms) => { delays.push(ms); } }))
      .rejects.toThrow(TRANSIENT);
    // random()=0 gives the lower bound: 1000 * (1 - 0.5) = 500.
    expect(delays).toEqual([500]);
  });

  it('makes exactly one attempt when attempts is 1', async () => {
    let calls = 0;
    await expect(withStartupRetry('schema', async () => {
      calls += 1;
      throw new Error(TRANSIENT);
    }, { ...exact, attempts: 1 })).rejects.toThrow(TRANSIENT);
    expect(calls).toBe(1);
  });

  it('logs retries and permanent failures with the reason redacted', async () => {
    const messages: string[] = [];
    let calls = 0;
    await withStartupRetry('v1 schema', async () => {
      calls += 1;
      if (calls === 1) throw new Error(`${TRANSIENT} postgres://u:pw@h/db`);
      return null;
    }, { ...exact, log: (m) => messages.push(m) });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('[startup] v1 schema attempt 1/5 failed');
    expect(messages[0]).toContain('retrying in 1000ms');
    expect(messages[0]).not.toContain('pw@h');

    messages.length = 0;
    await expect(withStartupRetry('v1 schema', async () => {
      throw pgError('28P01', 'password authentication failed for postgres://u:pw@h/db');
    }, { ...exact, log: (m) => messages.push(m) })).rejects.toThrow();
    expect(messages[0]).toContain('permanent error');
    expect(messages[0]).not.toContain('pw@h');
  });

  it.each([
    ['attempts', { attempts: 0 }],
    ['attempts', { attempts: 1.5 }],
    ['baseDelayMs', { baseDelayMs: 0 }],
    ['baseDelayMs', { baseDelayMs: -5 }],
    ['maxDelayMs', { maxDelayMs: Number.NaN }],
    ['deadlineMs', { deadlineMs: 0 }],
    ['jitter', { jitter: 1.5 }],
    ['jitter', { jitter: -0.1 }],
  ])('rejects invalid %s before running the step', async (_name, options) => {
    let calls = 0;
    await expect(withStartupRetry('schema', async () => {
      calls += 1;
      return 'x';
    }, options)).rejects.toThrow(RangeError);
    expect(calls).toBe(0);
  });
});
