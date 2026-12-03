import net from 'node:net';
import pg from 'pg';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from '../src/http/app';
import { applyV1Schema, campusProvisioningReadiness, databaseReadiness } from '../src/infra/postgres/pool';
import { withStartupRetry, isTransientDatabaseError } from '../src/infra/postgres/startupRetry';
import { PG_TEST_URL } from './harness';

const noopLog = () => {};
const servers: net.Server[] = [];
const pools: pg.Pool[] = [];

afterAll(async () => {
  await Promise.all(pools.map((p) => p.end().catch(() => undefined)));
  await Promise.all(servers.map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});

function upstream(): { host: string; port: number; user: string; password?: string; database: string } {
  const url = new URL(PG_TEST_URL as string);
  return {
    host: url.hostname,
    port: Number(url.port || 5432),
    user: decodeURIComponent(url.username || 'postgres'),
    password: url.password ? decodeURIComponent(url.password) : undefined,
    database: url.pathname.replace(/^\//, '') || 'postgres',
  };
}

/** Reserve a free loopback port, then release it so a forwarder can bind later. */
async function reservePort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', () => resolve()));
  const { port } = probe.address() as net.AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

/** A TCP forwarder to the real database. Returns a function that starts it on the reserved port. */
function forwarderOn(port: number): { start: () => Promise<void> } {
  const target = upstream();
  return {
    start: () => new Promise<void>((resolve, reject) => {
      const server = net.createServer((client) => {
        const remote = net.connect(target.port, target.host);
        client.pipe(remote);
        remote.pipe(client);
        client.on('error', () => client.destroy());
        remote.on('error', () => remote.destroy());
        client.on('close', () => remote.destroy());
        remote.on('close', () => client.destroy());
      });
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => { servers.push(server); resolve(); });
    }),
  };
}

function poolTo(port: number, user = upstream().user): pg.Pool {
  const target = upstream();
  const pool = new pg.Pool({
    host: '127.0.0.1',
    port,
    user,
    password: target.password,
    database: target.database,
    max: 2,
    connectionTimeoutMillis: 200,
  });
  pools.push(pool);
  return pool;
}

describe.skipIf(!PG_TEST_URL)('API startup recovery against PostgreSQL', () => {
  it('recovers when the database becomes reachable during the retry window', async () => {
    const port = await reservePort();
    const forwarder = forwarderOn(port);
    const pool = poolTo(port);
    const started = Date.now();
    let attempts = 0;

    // The database is unreachable for roughly the first 400 ms, then comes up.
    setTimeout(() => { void forwarder.start(); }, 400);

    await withStartupRetry('v1 schema', async () => {
      attempts += 1;
      await applyV1Schema(pool);
    }, { attempts: 10, baseDelayMs: 100, maxDelayMs: 300, deadlineMs: 10_000, log: noopLog });

    expect(attempts).toBeGreaterThan(1);
    expect(Date.now() - started).toBeLessThan(10_000);
    const { rows } = await pool.query<{ exists: boolean }>("SELECT to_regclass('v1.campuses') IS NOT NULL AS exists");
    expect(rows[0].exists).toBe(true);
  });

  it('stays bounded when the database remains unavailable', async () => {
    const port = await reservePort(); // nothing listens here
    const pool = poolTo(port);
    let attempts = 0;
    const started = Date.now();

    const failure = await withStartupRetry('v1 schema', async () => {
      attempts += 1;
      await applyV1Schema(pool);
    }, { attempts: 3, baseDelayMs: 50, maxDelayMs: 100, deadlineMs: 5_000, jitter: 0, log: noopLog })
      .then(() => null, (error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(isTransientDatabaseError(failure)).toBe(true);
    expect(attempts).toBe(3);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('fails invalid credentials immediately without retrying', async () => {
    const port = await reservePort();
    await forwarderOn(port).start();
    const pool = poolTo(port, 'role_that_does_not_exist_zz');
    let attempts = 0;

    const failure = await withStartupRetry('v1 schema', async () => {
      attempts += 1;
      await applyV1Schema(pool);
    }, { attempts: 5, baseDelayMs: 50, log: noopLog }).then(() => null, (error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(isTransientDatabaseError(failure)).toBe(false);
    expect(attempts).toBe(1);
  });

  it('fails a permanent schema error on the first attempt', async () => {
    const pool = new pg.Pool({ connectionString: PG_TEST_URL, max: 2 });
    pools.push(pool);
    let attempts = 0;

    const failure = await withStartupRetry('bad statement', async () => {
      attempts += 1;
      await pool.query('SELECT * FROM v1_table_that_does_not_exist_zz');
    }, { attempts: 5, baseDelayMs: 50, log: noopLog }).then(() => null, (error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(attempts).toBe(1);
  });

  it('bounds the schema step when another migrator holds the lock', async () => {
    const holder = new pg.Client({ connectionString: PG_TEST_URL });
    await holder.connect();
    const pool = new pg.Pool({ connectionString: PG_TEST_URL, max: 2 });
    pools.push(pool);
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT pg_advisory_xact_lock(476201, 1)');
      const started = Date.now();
      const failure = await applyV1Schema(pool).then(() => null, (error: unknown) => error);
      const elapsed = Date.now() - started;
      expect(failure).toBeInstanceOf(Error);
      expect((failure as { code?: string }).code).toBe('55P03');
      expect(isTransientDatabaseError(failure)).toBe(true);
      expect(elapsed).toBeGreaterThanOrEqual(4_500);
      expect(elapsed).toBeLessThan(12_000);
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      await holder.end();
    }
  }, 20_000);

  it('keeps the schema step idempotent so a retry after partial work is safe', async () => {
    const pool = new pg.Pool({ connectionString: PG_TEST_URL, max: 2 });
    pools.push(pool);
    await applyV1Schema(pool);
    await applyV1Schema(pool);
    const { rows } = await pool.query<{ exists: boolean }>("SELECT to_regclass('v1.trip_stops') IS NOT NULL AS exists");
    expect(rows[0].exists).toBe(true);
  });

  it('reports healthy and ready-or-unprovisioned, never unavailable, after recovery', async () => {
    const pool = new pg.Pool({ connectionString: PG_TEST_URL, max: 2 });
    pools.push(pool);
    await applyV1Schema(pool);

    const app = createApp({
      checkReadiness: databaseReadiness(pool),
      checkCampusProvisioning: campusProvisioningReadiness(pool),
      verifyToken: () => null,
    } as unknown as AppDeps);

    const health = await request(app).get('/healthz');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });

    // Readiness depends on provisioned data. The shared test database may or may not have a campus,
    // so accept only the two defined outcomes. A database failure would report "unavailable".
    const ready = await request(app).get('/readyz');
    if (ready.status === 200) {
      expect(ready.body).toEqual({ status: 'ready', campuses: 'provisioned' });
    } else {
      expect(ready.status).toBe(503);
      expect(ready.body).toEqual({ status: 'not_ready', reason: 'NO_CAMPUS_PROVISIONED' });
    }
  });
});
