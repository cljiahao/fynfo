// Fresh synthetic PostgreSQL only, no existing-DB fallback.
// Requires an existing postgres:17-alpine image.
// Run: node supabase/tests/239-vault-check-write-lock.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';

const name = `fynfo239-synthetic-pg-${randomUUID().slice(0, 8)}`;

function start(args, timeout) {
  const child = spawn('docker', args, { timeout });
  const done = new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve(out.trim()) : reject(new Error(err.trim()))
    );
  });
  return { stdin: child.stdin, done };
}

function docker(args, input = '') {
  const { stdin, done } = start(args, 60_000);
  stdin.end(input);
  return done;
}

const psql = () => [
  ...['exec', '-i', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres'],
  ...['-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'],
];
const sql = (query) => docker(psql(), query);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rejects = (query, pattern) => assert.rejects(sql(query), pattern);

const migrations = new URL('../migrations/', import.meta.url);
const RPCS = '20261225000224_vault_check_rpcs.sql';
const LOCK = '20261225000225_vault_check_write_lock.sql';
const migration = (file) => readFile(new URL(file, migrations), 'utf8');

const bootstrap = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(
  id uuid PRIMARY KEY, email text, created_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT current_user::text $$;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid(), auth.role() TO anon, authenticated, service_role;
-- Mirrors Supabase, so the migrations have to revoke what objects are granted.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
`;

const as = (role, user, query) =>
  sql(`SET ROLE ${role};
    SELECT set_config('request.jwt.claim.sub', '${user}', false) \\g /dev/null
    ${query}`);
const column = (user, expression) =>
  sql(`SELECT ${expression} FROM public.users_profile WHERE id = '${user}'`);
const check = (user) => column(user, `coalesce(vault_check_v2, 'null')`);

async function newAuthUser() {
  const id = randomUUID();
  await sql(`INSERT INTO auth.users(id) VALUES ('${id}')`);
  return id;
}
async function newUser(vaultCheck = 'canary') {
  const id = await newAuthUser();
  await sql(`INSERT INTO public.users_profile(id, email, name, vault_check_v2, vault_version)
    VALUES ('${id}', '${id}@fynfo.test', 'kept', '${vaultCheck}', 2)`);
  return id;
}
const initialize = (user, vaultCheck) =>
  as(
    'service_role',
    '',
    `SELECT public.vault_initialize('${user}', '${user}@fynfo.test', ${vaultCheck});`
  );
const reset = (user) =>
  as('service_role', '', `SELECT public.vault_reset('${user}');`);

// A deadline, not a fixed number of polls: each poll is its own docker exec, and on a busy
// host one can take seconds.
async function waitFor(query) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if ((await sql(query)) === 't') return;
    await sleep(100);
  }
  throw new Error(`never observed: ${query}`);
}

// Holds the first initializer's transaction open until the second is blocked behind it. The
// COMMIT is sent only then, so a slow host cannot let the first finish before the two overlap.
async function race(user) {
  const call = (value) =>
    `SELECT public.vault_initialize('${user}', '${user}@fynfo.test', '${value}')`;
  const first = start(psql(), 300_000);
  first.done.catch(() => {});
  first.stdin.write(`SET application_name = 'first';
    BEGIN; ${call('winner')};\n`);
  await waitFor(`SELECT count(*) = 1 FROM pg_stat_activity
    WHERE application_name = 'first' AND state = 'idle in transaction'
      AND query LIKE '%vault_initialize%'`);
  const second = sql(`SET application_name = 'second'; ${call('loser')};`);
  const unblocked = second.then((value) => {
    throw new Error(`second did not wait for the first, got ${value}`);
  });
  await Promise.race([
    waitFor(`SELECT count(*) = 1 FROM pg_stat_activity
      WHERE application_name = 'second' AND wait_event_type = 'Lock'`),
    unblocked,
  ]);
  first.stdin.end('COMMIT;\n');
  assert.deepEqual(await Promise.all([first.done, second]), [
    'winner',
    'winner',
  ]);
  assert.equal(await check(user), 'winner');
}

const beforeLock = {
  async 'a session can write the vault check directly (the gap)'() {
    const user = await newUser();
    await as(
      'authenticated',
      user,
      `UPDATE public.users_profile SET vault_check_v2 = 'attacker' WHERE id = '${user}';`
    );
    assert.equal(await check(user), 'attacker');
    const fresh = await newAuthUser();
    await as(
      'authenticated',
      fresh,
      `INSERT INTO public.users_profile(id, email, vault_check_v2)
        VALUES ('${fresh}', '${fresh}@fynfo.test', 'attacker');`
    );
    assert.equal(await check(fresh), 'attacker');
  },

  async 'the lock rolls back whole when a grant survives its REVOKE'() {
    for (const privilege of ['UPDATE', 'INSERT']) {
      await sql(`CREATE ROLE other_grantor NOLOGIN;
        GRANT ${privilege} ON public.users_profile TO other_grantor WITH GRANT OPTION;
        SET ROLE other_grantor;
        GRANT ${privilege} (vault_check_v2) ON public.users_profile TO authenticated;`);
      await rejects(
        await migration(LOCK),
        new RegExp(`authenticated can still ${privilege}`)
      );
      // Table grants that the script revoked before raising are still there.
      assert.equal(
        await sql(`SELECT bool_and(has_column_privilege(r, 'public.users_profile', 'name', p))
          FROM unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['INSERT','UPDATE']) p`),
        't'
      );
      await sql(`SET ROLE other_grantor;
        REVOKE ${privilege} (vault_check_v2) ON public.users_profile FROM authenticated;
        RESET ROLE;
        REVOKE ${privilege} ON public.users_profile FROM other_grantor;
        DROP ROLE other_grantor;`);
    }
  },
};

const afterLock = {
  async 'a session cannot update or insert the vault check'() {
    const user = await newUser();
    const writes = [
      `UPDATE public.users_profile SET vault_check_v2 = NULL WHERE id = '${user}'`,
      `UPDATE public.users_profile SET vault_check_v2 = 'attacker' WHERE id = '${user}'`,
      `UPDATE public.users_profile SET birth_year = 1990, vault_check_v2 = NULL
        WHERE id = '${user}'`,
      `INSERT INTO public.users_profile(id, email) VALUES ('${user}', 'x@fynfo.test')
        ON CONFLICT (id) DO UPDATE SET vault_check_v2 = NULL`,
    ];
    for (const write of writes) {
      await rejects(
        `SET ROLE authenticated;
          SELECT set_config('request.jwt.claim.sub', '${user}', false);
          ${write};`,
        /permission denied for table users_profile/
      );
    }
    assert.equal(await check(user), 'canary');
    const fresh = await newAuthUser();
    for (const value of [`'attacker'`, 'NULL']) {
      await rejects(
        `SET ROLE authenticated;
          SELECT set_config('request.jwt.claim.sub', '${fresh}', false);
          INSERT INTO public.users_profile(id, email, vault_check_v2)
            VALUES ('${fresh}', 'y@fynfo.test', ${value});`,
        /permission denied for table users_profile/
      );
    }
    await rejects(
      `SET ROLE anon;
        UPDATE public.users_profile SET vault_check_v2 = NULL;`,
      /permission denied for table users_profile/
    );
  },

  async 'only the four profile columns stay writable by a session'() {
    assert.equal(
      await sql(`SELECT string_agg(r || ':' || p || ':' || a.attname, ',' ORDER BY r, p, a.attname)
        FROM unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['INSERT','UPDATE']) p,
          pg_attribute a
        WHERE a.attrelid = 'public.users_profile'::regclass AND a.attnum > 0
          AND NOT a.attisdropped
          AND has_column_privilege(r, 'public.users_profile', a.attname, p)`),
      ['birth_year', 'is_nsman', 'residency_status', 'updated_at']
        .map((column) => `authenticated:UPDATE:${column}`)
        .join(',')
    );
  },

  async 'profile save and restore still work'() {
    const user = await newUser();
    await as(
      'authenticated',
      user,
      `UPDATE public.users_profile SET birth_year = 1990, is_nsman = true,
        residency_status = 'pr', updated_at = now() WHERE id = '${user}';`
    );
    const profile = `birth_year || '|' || is_nsman || '|' || residency_status`;
    assert.equal(await column(user, profile), '1990|true|pr');

    const payload = JSON.stringify({
      snapshots: [],
      expenses: [],
      salary: [],
      tax_reliefs: [],
      trades: [],
      dividends: [],
      scenarios: [],
      profile: {
        birth_year: 1985,
        is_nsman: false,
        residency_status: 'resident',
      },
      planner: null,
      merchant_rulebook: null,
    });
    await as(
      'authenticated',
      user,
      `SELECT public.restore_personal_data('${payload}'::jsonb);`
    );
    assert.equal(await column(user, profile), '1985|false|resident');
    assert.equal(await check(user), 'canary');
  },

  async 'session roles cannot execute the vault functions'() {
    const user = await newUser();
    for (const role of ['anon', 'authenticated']) {
      for (const call of [
        `public.vault_initialize('${user}', 'a@fynfo.test', 'attacker')`,
        `public.vault_reset('${user}')`,
      ]) {
        await rejects(
          `SET ROLE ${role}; SELECT ${call};`,
          /permission denied for function/
        );
      }
    }
    assert.equal(await check(user), 'canary');
  },

  async 'initialize creates a missing profile and never overwrites a check'() {
    const user = await newAuthUser();
    assert.equal(await initialize(user, `'first'`), 'first');
    assert.equal(await column(user, 'vault_version'), '2');
    assert.equal(await column(user, 'email'), `${user}@fynfo.test`);
    assert.equal(await initialize(user, `'second'`), 'first');

    const existing = await newAuthUser();
    await sql(`INSERT INTO public.users_profile(id, email, name)
      VALUES ('${existing}', 'preserved@fynfo.test', 'kept')`);
    assert.equal(await initialize(existing, `'first'`), 'first');
    assert.equal(
      await column(existing, `email || '|' || name || '|' || vault_version`),
      'preserved@fynfo.test|kept|2'
    );

    for (const value of ['NULL', `''`]) {
      await assert.rejects(
        initialize(await newAuthUser(), value),
        /vault check required/
      );
    }
  },

  async 'concurrent initializers on a missing row leave one winner'() {
    await race(await newAuthUser());
  },

  async 'concurrent initializers on an existing row leave one winner'() {
    const user = await newAuthUser();
    await sql(`INSERT INTO public.users_profile(id, email)
      VALUES ('${user}', '${user}@fynfo.test')`);
    await race(user);
  },

  async 'reset clears the check and fires the capture purge'() {
    const user = await newUser();
    const publicKey = `${'A'.repeat(43)}=`;
    await sql(`SELECT public.capture_create_keypair('${user}', '${publicKey}', 'wrapped', 'canary');
      SELECT public.capture_create_key('${user}', '${'0'.repeat(64)}', 'canary');
      SELECT public.capture_ingest(id, '${'1'.repeat(64)}', 'sealed')
        FROM public.expense_capture_keys WHERE user_id = '${user}';`);
    const counts = () =>
      sql(`SELECT concat_ws(',',
        (SELECT count(*) FROM public.expense_capture_keypairs WHERE user_id = '${user}'),
        (SELECT count(*) FROM public.expense_capture_keys WHERE user_id = '${user}'),
        (SELECT count(*) FROM public.expense_capture_inbox WHERE user_id = '${user}'))`);
    assert.equal(await counts(), '1,1,1');

    await reset(user);
    assert.equal(await check(user), 'null');
    assert.equal(await column(user, 'vault_version'), '1');
    assert.equal(await counts(), '0,0,0');

    await reset(randomUUID());
    assert.equal(await initialize(user, `'again'`), 'again');
  },

  async 'the lock can be run again'() {
    await sql(await migration(LOCK));
  },
};

async function run(tests) {
  for (const [title, test] of Object.entries(tests)) {
    await test();
    process.stdout.write(`ok - ${title}\n`);
  }
}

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
  const history = (await readdir(migrations))
    .filter((file) => file.endsWith('.sql') && file < RPCS)
    .sort();
  for (const file of history) await sql(await migration(file));
  await sql(await migration(RPCS));
  await run(beforeLock);
  await sql(await migration(LOCK));
  await run(afterLock);
} finally {
  if (started) await docker(['rm', '-f', '-v', name]);
}
