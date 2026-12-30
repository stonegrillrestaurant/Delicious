import { PGlite } from '@electric-sql/pglite'
import { JSDOM } from 'jsdom'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const read = (p) => fs.readFileSync(p, 'utf8')
const db = new PGlite()
const run = (q) => db.exec(q)
await run(`create role anon;create role authenticated;create role service_role;create schema auth;grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create table auth.users(id uuid primary key default gen_random_uuid(),email text,raw_app_meta_data jsonb,raw_user_meta_data jsonb,invited_at timestamptz);
create publication supabase_realtime;`)
await run(read('supabase/migrations/001_init.sql'))
await assert.rejects(
  run("insert into auth.users(email) values('a')"),
  /invitation/,
)
await run(`begin;insert into auth.users(email) values('b');update auth.users set invited_at=now();commit;
insert into auth.users(id,raw_app_meta_data) values(auth.uid(),'{"provider":"google"}');set role anon;`)
for (const q of [
  'select * from messages',
  "insert into messages(body) values('a')",
])
  await assert.rejects(run(q), /permission/)
await run(
  "set role authenticated;insert into messages(user_id,body) values(auth.uid(),'ok') returning *;select id,display_name,avatar_url from profiles",
)
await assert.rejects(
  run("insert into messages(user_id,body) values(gen_random_uuid(),'fake')"),
  /row-level/,
)
await assert.rejects(run('select email from profiles'), /permission/)
console.log('SQL checks passed')
const { window: w } = new JSDOM(read('index.html'), {
  runScripts: 'outside-only',
  url: 'https://example.org',
})
let event
const rows = []
const mock = {
  rpc: async () => ({ data: true }),
  auth: {
    onAuthStateChange: (f) => f('INITIAL_SESSION', { user: { id: 'me' } }),
  },
  channel: () => mock,
  on: (a, b, f) => {
    event = f
    return mock
  },
  subscribe: (f) => f('SUBSCRIBED'),
  from: () => mock,
  select: () => mock,
  order: () => mock,
  range: () => ({ data: rows }),
  in: () => ({ data: [] }),
  insert: (r) => {
    rows.push({ ...r, id: 'two' })
    return mock
  },
  single: () => ({ data: rows.at(-1) }),
}
Object.assign(w, {
  supabase: { createClient: () => mock },
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
})
w.HTMLElement.prototype.scrollIntoView = () => {}
w.eval(read('app.js'))
const wait = () => new Promise((r) => setTimeout(r, 25))
await wait()
await event({ new: { id: 'one', parent_id: null, body: '<b>hi</b>' } })
const find = (s) => w.document.querySelector(s)
find('.bubble button').click()
find('#compose input').value = 'reply'
find('#compose .primary').click()
await wait()
assert.equal(rows[0].parent_id, 'one')
assert(find('.thread .mine'))
find('.bubble button:last-child').click()
assert(!find('.thread'))
assert(!find('.bubble b'))
console.log('DOM checks passed')
