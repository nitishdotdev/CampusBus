#!/bin/sh
# Idempotent local QA environment for CampusBus.
#   - PostgreSQL 16 on a TLS-enabled cluster (private CA, verified connections)
#   - Provisioned test campus and first admin via the supported bootstrap CLI
#   - Built API (production bundle, NODE_ENV=production, verified TLS) and frontend
# Secrets, certificates and data live under QA_ROOT (default /tmp/campusbus-qa), never in the repo.
# Safe to re-run after a sandbox reset.
set -eu

REPO=$(cd "$(dirname "$0")/../.." && pwd)
QA_ROOT=${QA_ROOT:-/tmp/campusbus-qa}
PG_BIN=${PG16_BIN:-/tmp/pgbin/node_modules/@embedded-postgres/linux-x64/native/bin}
PG_PORT=${QA_PG_PORT:-5440}
API_PORT=${QA_API_PORT:-4100}
WEB_PORT=${QA_WEB_PORT:-4556}
HTTPS_WEB_PORT=${QA_HTTPS_WEB_PORT:-4555}
HTTPS_API_PORT=${QA_HTTPS_API_PORT:-4101}
WEB_HOST=${QA_WEB_HOST:-qa-web.campusbus.test}
API_HOST=${QA_API_HOST:-qa-api.campusbus.test}
QA_DB=campusmove_qa
QA_PG_USER=${QA_PG_USER:-pgtest}
CAMPUS_SHORT=${QA_CAMPUS_SHORT:-QAU}

mkdir -p "$QA_ROOT" && chmod 700 "$QA_ROOT"

# Production mode rejects localhost origins, so the QA hosts use non-localhost names that resolve to loopback.
for host in "$WEB_HOST" "$API_HOST"; do
  grep -q " $host$" /etc/hosts 2>/dev/null || { [ "$(id -u)" = "0" ] && echo "127.0.0.1 $host" >> /etc/hosts; }
done

# 1. Runtime secrets (generated once, mode 600).
if [ ! -f "$QA_ROOT/runtime.env" ]; then
  umask 077
  {
    echo "ACCESS_TOKEN_SECRET=$(openssl rand -hex 32)"
    echo "REFRESH_TOKEN_SECRET=$(openssl rand -hex 32)"
    echo "BOOTSTRAP_SECRET=$(openssl rand -hex 24)"
    echo "QA_ADMIN_EMAIL=admin@qa.campusbus.test"
    echo "QA_ADMIN_NAME=\"QA Administrator\""
    echo "QA_ADMIN_PASSWORD=$(openssl rand -hex 12)Aa1!"
  } > "$QA_ROOT/runtime.env"
fi
. "$QA_ROOT/runtime.env"

# 2. TLS material for the local cluster (private CA, SAN localhost).
if [ ! -f "$QA_ROOT/tls/server.crt" ]; then
  mkdir -p "$QA_ROOT/tls"
  cd "$QA_ROOT/tls"
  openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -subj "/CN=CampusBus QA CA" -days 30 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj "/CN=localhost" 2>/dev/null
  printf "subjectAltName=DNS:localhost" > ext.cnf
  openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 30 -extfile ext.cnf 2>/dev/null
  chmod 600 server.key ca.key
  rm -f server.csr ext.cnf
  cd "$REPO"
fi

# 2b. Server certificate for the QA HTTPS hosts, issued by the same private CA (regenerated when the host names change).
QA_CERT_SIG="$WEB_HOST,$API_HOST"
if [ ! -f "$QA_ROOT/tls/qa-server.crt" ] || [ "$(cat "$QA_ROOT/tls/qa-server.sig" 2>/dev/null)" != "$QA_CERT_SIG" ]; then
  cd "$QA_ROOT/tls"
  openssl req -newkey rsa:2048 -nodes -keyout qa-server.key -out qa-server.csr -subj "/CN=$WEB_HOST" 2>/dev/null
  printf "subjectAltName=DNS:$WEB_HOST,DNS:$API_HOST,DNS:localhost" > qa-ext.cnf
  openssl x509 -req -in qa-server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out qa-server.crt -days 30 -extfile qa-ext.cnf 2>/dev/null
  chmod 600 qa-server.key && rm -f qa-server.csr qa-ext.cnf
  printf %s "$QA_CERT_SIG" > qa-server.sig
  cd "$REPO"
fi

# 3. PostgreSQL user and cluster. Postgres refuses to run as root, so use an unprivileged user.
run_as_pg() { if [ "$(id -u)" = "0" ]; then runuser -u "$QA_PG_USER" -- "$@"; else "$@"; fi; }
if [ "$(id -u)" = "0" ] && ! id "$QA_PG_USER" >/dev/null 2>&1; then useradd -m "$QA_PG_USER"; fi
PGDATA_DIR="$QA_ROOT/pg16"
if [ ! -f "$PGDATA_DIR/PG_VERSION" ]; then
  mkdir -p "$PGDATA_DIR"
  [ "$(id -u)" = "0" ] && chown "$QA_PG_USER" "$PGDATA_DIR" "$QA_ROOT" "$QA_ROOT/tls"
  run_as_pg "$PG_BIN/initdb" -D "$PGDATA_DIR" -U postgres --auth=trust -E UTF8 >/dev/null
fi
[ "$(id -u)" = "0" ] && chown -R "$QA_PG_USER" "$QA_ROOT/tls" && chmod 600 "$QA_ROOT/tls/server.key" && chown "$QA_PG_USER" "$QA_ROOT/tls/server.key"
# Start PostgreSQL safely. Never remove a lock that belongs to a live process.
PG_MAJOR_EXPECTED=${QA_PG_MAJOR:-16}
pg_major=$("$PG_BIN/postgres" --version 2>/dev/null | sed -E 's/.* ([0-9]+)\..*/\1/')
if [ "$pg_major" != "$PG_MAJOR_EXPECTED" ]; then
  echo "QA: PostgreSQL major version is '$pg_major' at $PG_BIN, expected $PG_MAJOR_EXPECTED. Set PG16_BIN to a $PG_MAJOR_EXPECTED.x install." >&2
  exit 1
fi

port_open() { node -e "require('net').connect($1,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"; }

# Remove postmaster.pid and socket locks only when their recorded owner is gone and the port is free.
clear_stale_locks() {
  dir=$1; port=$2
  if [ -f "$dir/postmaster.pid" ]; then
    owner=$(head -n1 "$dir/postmaster.pid" 2>/dev/null || true)
    if [ -n "$owner" ] && kill -0 "$owner" 2>/dev/null; then
      cmd=$(ps -o args= -p "$owner" 2>/dev/null || true)
      case "$cmd" in
        *"$dir"*) echo "QA: postgres pid $owner already serves $dir. Reusing it."; return 0 ;;
        *) echo "QA: pid $owner is alive but is not a server for $dir ($cmd). Refusing to touch the lock." >&2; exit 1 ;;
      esac
    fi
    if port_open "$port"; then
      echo "QA: port $port answers but its owner is not the recorded pid. Refusing to remove locks." >&2; exit 1
    fi
    echo "QA: removing stale postmaster.pid (owner $owner is gone, port $port is free)."
    rm -f "$dir/postmaster.pid"
  fi
  if [ -e "/tmp/.s.PGSQL.$port.lock" ] && ! port_open "$port"; then
    echo "QA: removing stale socket lock for port $port."
    rm -f "/tmp/.s.PGSQL.$port.lock" "/tmp/.s.PGSQL.$port"
  fi
}

if ! run_as_pg "$PG_BIN/pg_ctl" -D "$PGDATA_DIR" status >/dev/null 2>&1; then
  clear_stale_locks "$PGDATA_DIR" "$PG_PORT"
  if ! run_as_pg "$PG_BIN/pg_ctl" -D "$PGDATA_DIR" -l "$QA_ROOT/pg16.log" -w \
      -o "-p $PG_PORT -k /tmp -c ssl=on -c ssl_cert_file=$QA_ROOT/tls/server.crt -c ssl_key_file=$QA_ROOT/tls/server.key" start >"$QA_ROOT/pg16.start.out" 2>&1; then
    echo "QA: PostgreSQL failed to start. Last log lines:" >&2
    tail -n 12 "$QA_ROOT/pg16.log" >&2 2>/dev/null || true
    exit 1
  fi
fi
# Readiness: the port must accept connections before any provisioning runs.
i=0; until port_open "$PG_PORT"; do i=$((i+1)); [ "$i" -gt 30 ] && { echo "QA: PostgreSQL did not accept connections on $PG_PORT within 30 s." >&2; exit 1; }; sleep 1; done

# 4. Verify database availability and create the QA database (never the production database).
DB_URL="postgres://postgres@localhost:$PG_PORT/postgres"
(cd "$REPO" && node -e "
const { Client } = require('pg');
(async () => {
  const c = new Client({ connectionString: process.argv[1] });
  await c.connect();
  const r = await c.query('SELECT 1 FROM pg_database WHERE datname = \$1', ['$QA_DB']);
  if (r.rowCount === 0) await c.query('CREATE DATABASE $QA_DB');
  await c.end();
  console.log('database ready: $QA_DB');
})().catch((e) => { console.error('database check failed:', e.message); process.exit(1); });
" "$DB_URL")

QA_URL="postgres://postgres@localhost:$PG_PORT/$QA_DB"
export NODE_ENV=production DATABASE_URL="$QA_URL" DATABASE_SSL_MODE=verify DATABASE_CA_CERT_FILE="$QA_ROOT/tls/ca.crt"

# 5. Provision the test campus and first admin, idempotently.
#    No campus: the supported CLI creates both.
#    Campus without an admin: scripts/bootstrap-admin.ts adds the admin.
#    Both paths refuse to overwrite existing records.
export ACCESS_TOKEN_SECRET REFRESH_TOKEN_SECRET QA_CAMPUS_SHORT=""
STATE=$(cd "$REPO" && node scripts/qa/provision-state.mjs)
CAMPUS_ID=$(printf %s "$STATE" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).campusId")
ADMIN_COUNT=$(printf %s "$STATE" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).admins")
if [ -z "$CAMPUS_ID" ]; then
  (cd "$REPO" && ADMIN_PASSWORD="$QA_ADMIN_PASSWORD" BOOTSTRAP_ADMIN_PASSWORD="$QA_ADMIN_PASSWORD" \
    npm run -s api:bootstrap -- --name="CampusBus QA University" --short-code="$CAMPUS_SHORT" \
    --lat=28.6139 --lng=77.2090 --admin-email="$QA_ADMIN_EMAIL" --admin-name="$QA_ADMIN_NAME")
  echo "campus and admin provisioned"
elif [ "$ADMIN_COUNT" = "0" ]; then
  (cd "$REPO" && ADMIN_PASSWORD="$QA_ADMIN_PASSWORD" npx tsx scripts/bootstrap-admin.ts \
    --campus-id "$CAMPUS_ID" --email "$QA_ADMIN_EMAIL" --name "$QA_ADMIN_NAME")
  echo "admin added to existing campus"
else
  echo "campus $CAMPUS_SHORT already provisioned with $ADMIN_COUNT admin(s)"
fi

# 6. Build the API bundle and frontend (production builds, placeholder origin replaced at serve time).
(cd "$REPO" && npm run -s api:build >/dev/null && VITE_API_V1_URL="https://$API_HOST:$HTTPS_API_PORT" npm run -s build >/dev/null)

# 7. Start API and static frontend, idempotently, with PID files.
restart() {
  name=$1; shift
  if [ -f "$QA_ROOT/$name.pid" ] && kill -0 "$(cat "$QA_ROOT/$name.pid")" 2>/dev/null; then kill "$(cat "$QA_ROOT/$name.pid")" 2>/dev/null; sleep 1; fi
  nohup "$@" > "$QA_ROOT/$name.log" 2>&1 &
  echo $! > "$QA_ROOT/$name.pid"
}
restart api env PORT="$API_PORT" CORS_ORIGIN="https://$WEB_HOST:$HTTPS_WEB_PORT" \
  ACCESS_TOKEN_SECRET="$ACCESS_TOKEN_SECRET" REFRESH_TOKEN_SECRET="$REFRESH_TOKEN_SECRET" \
  BOOTSTRAP_SECRET="$BOOTSTRAP_SECRET" node "$REPO/dist-api/api.cjs"
restart web node "$REPO/scripts/qa/static-server.mjs" "$REPO/dist" "$WEB_PORT"
restart api-tls node "$REPO/scripts/qa/https-proxy.mjs" "$HTTPS_API_PORT" "$API_PORT" "$QA_ROOT/tls"
restart web-tls node "$REPO/scripts/qa/https-proxy.mjs" "$HTTPS_WEB_PORT" "$WEB_PORT" "$QA_ROOT/tls"

sleep 3
curl -fsS --cacert "$QA_ROOT/tls/ca.crt" "https://$API_HOST:$HTTPS_API_PORT/healthz" >/dev/null && echo "api healthy: https://$API_HOST:$HTTPS_API_PORT"
curl -fsS --cacert "$QA_ROOT/tls/ca.crt" -o /dev/null "https://$WEB_HOST:$HTTPS_WEB_PORT/" && echo "web serving: https://$WEB_HOST:$HTTPS_WEB_PORT"
echo "QA environment ready: https://$WEB_HOST:$HTTPS_WEB_PORT  (api https://$API_HOST:$HTTPS_API_PORT)"
