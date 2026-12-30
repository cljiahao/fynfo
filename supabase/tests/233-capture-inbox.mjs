// Spec 233: fresh synthetic PostgreSQL only, no existing-DB fallback.
// Requires an existing postgres:17-alpine image.
// Run: node supabase/tests/233-capture-inbox.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const name = `fynfo233-synthetic-pg-${randomUUID().slice(0, 8)}`;

function docker(args, input = '') {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { timeout: 60000 });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve(out.trim()) : reject(new Error(err.trim()))
    );
    child.stdin.end(input);
  });
}

const sql = (query) =>
  docker(
    ['exec', '-i', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres'].concat([
      ...['-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'],
    ]),
    query
  );
const file = (relative) => readFile(new URL(relative, import.meta.url), 'utf8');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rejects = (query, pattern) => assert.rejects(sql(query), pattern);

const bootstrap = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
-- Mirrors Supabase, so the migration has to revoke what new objects are granted.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
`;
const laterColumns = `
ALTER TABLE public.users_profile ADD COLUMN vault_check_v2 text, ADD COLUMN vault_version integer;
ALTER TABLE public.expense_records ADD COLUMN kind text, ADD COLUMN capture text;
`;

const PUBLIC_KEY = `${'A'.repeat(43)}=`;
const hex = (n) => n.toString(16).padStart(64, '0');

async function newUser({ keypair = true } = {}) {
  const id = randomUUID();
  await sql(`INSERT INTO auth.users VALUES ('${id}');
    INSERT INTO public.users_profile(id, email, vault_check_v2)
      VALUES ('${id}', '${id}@fynfo.test', 'canary');`);
  if (keypair) {
    assert.equal(await createKeypair(id), 'created');
  }
  return id;
}
const createKeypair = (user, canary = 'canary') =>
  sql(
    `SELECT public.capture_create_keypair('${user}', '${PUBLIC_KEY}', 'wrapped', '${canary}')`
  );
const createKey = (user, hash, canary = 'canary') =>
  sql(
    `SELECT status || '|' || coalesce(key_id::text, '') FROM public.capture_create_key('${user}', '${hash}', '${canary}')`
  );
const newKey = async (user) => {
  const [status, id] = (await createKey(user, hex(nextHash++))).split('|');
  assert.equal(status, 'created');
  return id;
};
let nextHash = 1;
const ingest = (key, tag = hex(nextHash++)) =>
  sql(`SELECT public.capture_ingest('${key}', '${tag}', 'sealed')`);
const count = async (table, user) =>
  Number(
    await sql(
      `SELECT count(*) FROM public.expense_capture_${table} WHERE user_id = '${user}'`
    )
  );
const fileRow = (user, row, expense, allowHeld = false) =>
  sql(`SELECT public.capture_file('${user}', '${row}', ${allowHeld}, '${expense}',
    '2026-12-23T00:00:00Z', 'other', 'i', '', 'a', 'c')`);

/** Queues every call behind the per-user lock first, so they really are concurrent. */
async function contended(user, calls) {
  const holder = sql(`BEGIN;
    SELECT pg_advisory_xact_lock(hashtextextended('${user}', 233));
    SELECT pg_sleep(3);
    COMMIT;`);
  await sleep(700);
  const running = calls.map((call) => call());
  await sleep(1200);
  const waiting = await sql(
    `SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`
  );
  assert.equal(Number(waiting), calls.length, 'calls queued on the lock');
  await holder;
  return Promise.all(running);
}

const tests = {
  async 'no role with a user session can write or execute'() {
    const user = await newUser();
    await newKey(user);
    for (const table of ['keypairs', 'keys', 'inbox']) {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        const writes = await sql(
          `SELECT has_table_privilege('${role}', 'public.expense_capture_${table}', 'INSERT, UPDATE, DELETE, TRUNCATE')
             OR has_any_column_privilege('${role}', 'public.expense_capture_${table}', 'INSERT, UPDATE')`
        );
        assert.equal(writes, 'f', `${role} writes ${table}`);
      }
    }
    const rpcs = [
      'capture_authenticate',
      'capture_ingest',
      'capture_create_keypair',
      'capture_create_key',
      'capture_revoke_key',
      'capture_discard',
      'capture_discard_by_key',
      'capture_hold',
      'capture_file',
      'capture_reset_keypair',
    ];
    const internal = ['capture_canary_matches', 'capture_purge_on_vault_reset'];
    const grants = await sql(`SELECT proname || ' '
        || has_function_privilege('service_role', oid, 'EXECUTE') || ' '
        || has_function_privilege('anon', oid, 'EXECUTE') || ' '
        || has_function_privilege('authenticated', oid, 'EXECUTE') || ' '
        || (prosecdef AND proconfig IS NOT DISTINCT FROM ARRAY['search_path=""'])
      FROM pg_proc
      WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'capture\\_%'`);
    assert.deepEqual(
      grants.split('\n').sort(),
      [
        ...rpcs.map((rpc) => `${rpc} true false false true`),
        ...internal.map((fn) => `${fn} false false false true`),
      ].sort()
    );

    // Another user's rows exist in all three tables, so "own rows only" can fail.
    const other = await newUser();
    assert.equal(await ingest(await newKey(other)), 'stored');
    assert.equal(await ingest(await newKey(user)), 'stored');
    const asUser = (query) => `SET ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${user}', false); ${query}`;
    for (const table of ['keypairs', 'keys', 'inbox']) {
      const seen = await sql(
        asUser(`SELECT DISTINCT user_id FROM public.expense_capture_${table};`)
      );
      // The first line is set_config's own output.
      assert.deepEqual(seen.split('\n').slice(1), [user], table);
      assert.equal(await count(table, other), 1, table);
    }
    await rejects(
      asUser(`SELECT key_hash FROM public.expense_capture_keys;`),
      /permission denied/
    );
    await rejects(
      asUser(`SELECT public.capture_revoke_key('${user}', '${user}');`),
      /permission denied/
    );
  },

  async 'two active keys at most, also under concurrent calls'() {
    const user = await newUser();
    const results = await contended(
      user,
      Array.from({ length: 8 }, (_, i) => () => createKey(user, hex(900 + i)))
    );
    const statuses = results.map((r) => r.split('|')[0]).sort();
    assert.deepEqual(statuses, [
      ...Array(2).fill('created'),
      ...Array(6).fill('limit'),
    ]);
    const [, first] = results.find((r) => r.startsWith('created')).split('|');
    const revoke = `SELECT public.capture_revoke_key('${user}', '${first}')`;
    assert.equal(await sql(revoke), 't');
    assert.equal(await sql(revoke), 'f');
    await newKey(user);
    assert.equal(await ingest(first), 'revoked');
  },

  async 'authenticate hides revoked keys and ingest stamps last use'() {
    const user = await newUser();
    const hash = hex(5000);
    const [, key] = (await createKey(user, hash)).split('|');
    const auth = `SELECT key_id || '|' || public_key FROM public.capture_authenticate('${hash}')`;
    assert.equal(await sql(auth), `${key}|${PUBLIC_KEY}`);
    assert.equal(await ingest(key), 'stored');
    assert.equal(
      await sql(
        `SELECT last_used_at IS NOT NULL FROM public.expense_capture_keys WHERE id = '${key}'`
      ),
      't'
    );
    await sql(`SELECT public.capture_revoke_key('${user}', '${key}')`);
    assert.equal(await sql(auth), '');
  },

  async 'inbox cap holds under concurrent ingest, and old rows are pruned'() {
    const user = await newUser();
    const key = await newKey(user);
    await sql(`INSERT INTO public.expense_capture_inbox(user_id, key_id, sealed, dedupe_tag)
      SELECT '${user}', '${key}', 'sealed', lpad(to_hex(n), 64, '0')
      FROM generate_series(10000, 10998) AS n`);
    const results = await contended(
      user,
      Array.from({ length: 8 }, () => () => ingest(key))
    );
    assert.deepEqual(results.sort(), [...Array(7).fill('full'), 'stored']);
    assert.equal(await count('inbox', user), 1000);

    await sql(`UPDATE public.expense_capture_inbox SET received_at = now() - interval '366 days'
      WHERE user_id = '${user}';
      UPDATE public.expense_capture_inbox SET received_at = now() - interval '364 days'
      WHERE user_id = '${user}' AND dedupe_tag = lpad(to_hex(10000), 64, '0')`);
    assert.equal(await ingest(key), 'stored');
    // The 364-day row and the new one.
    assert.equal(await count('inbox', user), 2);
  },

  async 'a matching tag is stored held; discard, hold and file'() {
    const user = await newUser();
    const stranger = await newUser();
    const key = await newKey(user);
    await ingest(key, hex(1));
    await ingest(key, hex(1));
    await ingest(key, hex(2));
    const rows = (
      await sql(`SELECT id || '|' || coalesce(held_reason, '') FROM public.expense_capture_inbox
        WHERE user_id = '${user}' ORDER BY received_at`)
    ).split('\n');
    const [first, second, third] = rows.map((row) => row.split('|'));
    assert.deepEqual(
      [first[1], second[1], third[1]],
      ['', 'possible-duplicate', '']
    );

    assert.equal(await fileRow(stranger, first[0], 'e1'), 'gone');
    assert.equal(await fileRow(user, second[0], 'e1'), 'held');
    assert.equal(await fileRow(user, first[0], 'e1'), 'filed');
    assert.equal(await fileRow(user, first[0], 'e1'), 'gone');
    assert.equal(await fileRow(user, third[0], 'e1'), 'duplicate');
    assert.equal(await fileRow(user, third[0], 'e2'), 'held');
    assert.equal(await fileRow(user, third[0], 'e2', true), 'filed');
    assert.equal(
      await sql(
        `SELECT count(*) || '|' || min(split_type) FROM public.expense_records WHERE user_id = '${user}'`
      ),
      '2|self'
    );

    assert.equal(
      await sql(
        `SELECT public.capture_hold('${user}', '${second[0]}', 'needs-amount')`
      ),
      't'
    );
    await rejects(
      `SELECT public.capture_hold('${user}', '${second[0]}', 'nonsense')`,
      /violates check constraint/
    );
    const discard = (who) =>
      sql(`SELECT public.capture_discard('${who}', '${second[0]}')`);
    assert.equal(await discard(stranger), 'f');
    assert.equal(await discard(user), 't');

    await ingest(key);
    await ingest(key);
    assert.equal(
      await sql(
        `SELECT public.capture_discard_by_key('${stranger}', '${key}')`
      ),
      '0'
    );
    assert.equal(
      await sql(`SELECT public.capture_discard_by_key('${user}', '${key}')`),
      '2'
    );
  },

  async 'a failed expense insert leaves the inbox row'() {
    const user = await newUser();
    await ingest(await newKey(user));
    const row = await sql(
      `SELECT id FROM public.expense_capture_inbox WHERE user_id = '${user}'`
    );
    await rejects(
      `SELECT public.capture_file('${user}', '${row}', false, 'x', NULL,
        'other', 'i', '', 'a', 'c')`,
      /null value/
    );
    assert.equal(await count('inbox', user), 1);
  },

  async 'a canary that no longer matches creates nothing'() {
    const user = await newUser({ keypair: false });
    assert.equal(await createKeypair(user, 'old'), 'stale');
    assert.equal(await count('keypairs', user), 0);
    assert.equal(await createKey(user, hex(7000)), 'no-keypair|');
    assert.equal(await createKeypair(user), 'created');
    assert.equal(await createKeypair(user), 'exists');
    assert.equal(await createKey(user, hex(7001), 'old'), 'stale|');
    assert.equal(await count('keys', user), 0);
  },

  async 'keypair reset only for the checked public key'() {
    const user = await newUser();
    const key = await newKey(user);
    await ingest(key);
    const reset = (publicKey) =>
      sql(`SELECT public.capture_reset_keypair('${user}', '${publicKey}')`);
    assert.equal(await reset(`${'B'.repeat(43)}=`), 'f');
    assert.equal(await count('inbox', user), 1);
    assert.equal(await reset(PUBLIC_KEY), 't');
    assert.equal(await count('inbox', user), 0);
    assert.equal(await count('keypairs', user), 0);
    assert.equal(await ingest(key), 'revoked');
    assert.equal(await count('keys', user), 1);
  },

  async 'vault reset removes keys, inbox and keypair, also mid-create'() {
    const user = await newUser();
    await ingest(await newKey(user));
    const bystander = await newUser();
    await ingest(await newKey(bystander));
    const resetVault = `UPDATE public.users_profile SET vault_check_v2 = NULL WHERE id = '${user}'`;
    // As the owner's own session, which is how the reset route writes it.
    await sql(`SET ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${user}', false); ${resetVault}`);
    for (const table of ['keys', 'inbox', 'keypairs']) {
      assert.equal(await count(table, user), 0, table);
      assert.equal(await count(table, bystander), 1, table);
    }

    await sql(
      `UPDATE public.users_profile SET vault_check_v2 = 'canary' WHERE id = '${user}'`
    );
    const creating = sql(`BEGIN;
      SELECT public.capture_create_keypair('${user}', '${PUBLIC_KEY}', 'w', 'canary');
      SELECT pg_sleep(2);
      COMMIT;`);
    await sleep(700);
    await sql(resetVault);
    await creating;
    assert.equal(await count('keypairs', user), 0);
  },

  async 'account deletion cascades'() {
    const user = await newUser();
    await ingest(await newKey(user));
    await sql(`DELETE FROM auth.users WHERE id = '${user}'`);
    for (const table of ['keys', 'inbox', 'keypairs']) {
      assert.equal(await count(table, user), 0, table);
    }
  },
};

let started = false;
try {
  await docker([
    ...['run', '-d', '--pull=never', '--name', name],
    ...['--network', 'none', '--tmpfs', '/var/lib/postgresql/data:rw'],
    ...['-e', 'POSTGRES_PASSWORD=synthetic-only-fixture'],
    'postgres:17-alpine',
  ]);
  started = true;
  // TCP is closed while the image's init server runs, so this waits for the real one.
  for (let attempt = 0; ; attempt++) {
    try {
      await sql('SELECT 1');
      break;
    } catch (error) {
      if (attempt === 120) throw error;
      await sleep(250);
    }
  }
  await sql(bootstrap);
  await sql(await file('../migrations/20260411150000_init.sql'));
  await sql(laterColumns);
  await sql(
    await file('../migrations/20261223000223_expense_capture_inbox.sql')
  );
  await sql(
    await file('../migrations/20261231000226_capture_inbox_limits.sql')
  );
  for (const [title, run] of Object.entries(tests)) {
    await run();
    process.stdout.write(`ok - ${title}\n`);
  }
} finally {
  if (started) await docker(['rm', '-f', '-v', name]);
}
