import { describe, expect, it } from 'vitest';
import { withStartupRetry } from '../apps/api/src/infra/postgres/startupRetry';

const noopLog = () => {};

describe('withStartupRetry', () => {
  it('returns the value of the first successful attempt without sleeping', async () => {
    const delays: number[] = [];
    const value = await withStartupRetry('schema', async () => 'ok', {
      sleep: async (ms) => { delays.push(ms); },
      log: noopLog,
    });
    expect(value).toBe('ok');
    expect(delays).toEqual([]);
  });

  it('retries transient failures and succeeds on a later attempt', async () => {
    let calls = 0;
    const delays: number[] = [];
    const result = await withStartupRetry('schema', async () => {
      calls += 1;
      if (calls < 3) throw new Error('Connection terminated due to connection timeout');
      return 'ready';
    }, { sleep: async (ms) => { delays.push(ms); }, log: noopLog });

    expect(result).toBe('ready');
    expect(calls).toBe(3);
    expect(delays).toEqual([1_000, 2_000]);
  });

  it('rethrows the last error once every attempt is exhausted', async () => {
    let calls = 0;
    await expect(withStartupRetry('schema', async () => {
      calls += 1;
      throw new Error(`boom ${calls}`);
    }, { attempts: 4, sleep: async () => {}, log: noopLog })).rejects.toThrow('boom 4');
    expect(calls).toBe(4);
  });

  it('doubles the delay on each retry from the configured base', async () => {
    const delays: number[] = [];
    await expect(withStartupRetry('schema', async () => {
      throw new Error('down');
    }, { attempts: 5, baseDelayMs: 250, sleep: async (ms) => { delays.push(ms); }, log: noopLog }))
      .rejects.toThrow('down');
    expect(delays).toEqual([250, 500, 1_000, 2_000]);
  });

  it('makes exactly one attempt when attempts is 1', async () => {
    let calls = 0;
    await expect(withStartupRetry('schema', async () => {
      calls += 1;
      throw new Error('once');
    }, { attempts: 1, sleep: async () => { throw new Error('must not sleep'); }, log: noopLog })).rejects.toThrow('once');
    expect(calls).toBe(1);
  });

  it('logs each retry with the label, attempt number and reason', async () => {
    const messages: string[] = [];
    let calls = 0;
    await withStartupRetry('v1 schema', async () => {
      calls += 1;
      if (calls === 1) throw new Error('timeout');
      return null;
    }, { sleep: async () => {}, log: (m) => messages.push(m) });
    expect(messages).toEqual(['[startup] v1 schema attempt 1/5 failed (timeout); retrying in 1000ms']);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects invalid attempts %s before running the step', async (attempts) => {
    let calls = 0;
    await expect(withStartupRetry('schema', async () => {
      calls += 1;
      return 'x';
    }, { attempts })).rejects.toThrow(RangeError);
    expect(calls).toBe(0);
  });
});
