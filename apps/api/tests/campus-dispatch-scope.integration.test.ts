import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, PG_TEST_URL, type Harness } from './harness';

describe.skipIf(!PG_TEST_URL)('campus dispatch phone is disclosed only to its own campus members', () => {
  let h: Harness;
  const PHONE_A = '+91-11-5550-0001';
  const PHONE_B = '+91-11-5550-0002';

  beforeAll(async () => {
    h = await createHarness();
    await h.pool.query('UPDATE v1.campuses SET dispatch_phone = $1 WHERE id = $2', [PHONE_A, h.seed.campusA]);
    await h.pool.query('UPDATE v1.campuses SET dispatch_phone = $1 WHERE id = $2', [PHONE_B, h.seed.campusB]);
  });
  afterAll(async () => { await h.close(); });

  const tokenFor = (userId: string, campusId: string) => h.token({ id: userId, campusId, role: 'ADMIN' });

  it('omits dispatchPhone from the anonymous campus list on every campus', async () => {
    const res = await request(h.app).get('/api/v1/campuses');
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(2);
    for (const campus of res.body) {
      expect(campus).not.toHaveProperty('dispatchPhone');
    }
    expect(JSON.stringify(res.body)).not.toContain(PHONE_A);
    expect(JSON.stringify(res.body)).not.toContain(PHONE_B);
  });

  it('returns only the caller\'s own dispatch phone from /campuses/current', async () => {
    const a = await request(h.app).get('/api/v1/campuses/current').set('Authorization', `Bearer ${tokenFor(h.seed.adminA, h.seed.campusA)}`);
    expect(a.status).toBe(200);
    expect(a.body.id).toBe(h.seed.campusA);
    expect(a.body.dispatchPhone).toBe(PHONE_A);
    expect(JSON.stringify(a.body)).not.toContain(PHONE_B);

    const b = await request(h.app).get('/api/v1/campuses/current').set('Authorization', `Bearer ${tokenFor(h.seed.adminB, h.seed.campusB)}`);
    expect(b.status).toBe(200);
    expect(b.body.id).toBe(h.seed.campusB);
    expect(b.body.dispatchPhone).toBe(PHONE_B);
    expect(JSON.stringify(b.body)).not.toContain(PHONE_A);
  });

  it('refuses /campuses/current without a valid session', async () => {
    const none = await request(h.app).get('/api/v1/campuses/current');
    expect(none.status).toBe(401);
    const bogus = await request(h.app).get('/api/v1/campuses/current').set('Authorization', 'Bearer not-a-token');
    expect(bogus.status).toBe(401);
    expect(JSON.stringify(bogus.body)).not.toContain(PHONE_A);
  });
});
