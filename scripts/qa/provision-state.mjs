// Prints JSON describing whether the QA campus and an admin already exist. Read-only.
// Env: DATABASE_URL, DATABASE_CA_CERT_FILE, QA_CAMPUS_SHORT
import { readFileSync } from 'node:fs';
import pg from 'pg';

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { ca: readFileSync(process.env.DATABASE_CA_CERT_FILE, 'utf8'), rejectUnauthorized: true },
});
await client.connect();
try {
  const state = { campusId: '', admins: 0 };
  const exists = (await client.query("SELECT to_regclass('v1.campuses') IS NOT NULL AS ok")).rows[0].ok;
  if (exists) {
    const campus = (await client.query('SELECT id FROM v1.campuses WHERE short_code = $1', [process.env.QA_CAMPUS_SHORT])).rows[0];
    if (campus) {
      state.campusId = campus.id;
      state.admins = (await client.query("SELECT count(*)::int AS n FROM v1.users WHERE campus_id = $1 AND role = 'ADMIN'", [campus.id])).rows[0].n;
    }
  }
  console.log(JSON.stringify(state));
} finally {
  await client.end();
}
