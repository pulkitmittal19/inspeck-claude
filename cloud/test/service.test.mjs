/* The comment service, run on this Mac with `wrangler dev` (Cloudflare's own runtime, nothing sent anywhere), and
 * called the way a reviewer's browser and the developer's Claude call it. `npm test` in cloud/. */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 8799
export const API = `http://127.0.0.1:${PORT}`
const SITE = 'https://staging.northstar.example'
const OTHER = 'https://northstar.example'
const dir = mkdtempSync(join(tmpdir(), 'inspeck-cloud-'))
let server

before(async () => {
  server = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', dir, '--show-interactive-dev-session=false', '--log-level', 'warn'],
    { cwd: join(import.meta.dirname, '..'), env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: 'ignore' })
  for (let i = 0; i < 200; i++) {
    try { if ((await fetch(`${API}/v1/health`)).ok) return } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('wrangler dev did not start')
})
after(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }) })

/* ---------- callers ---------- */

const project = async () => (await fetch(`${API}/v1/projects`, { method: 'POST' })).json()
const owner = (p, method, path, body, key = p.ownerKey) => fetch(`${API}/v1/p/${p.project}/owner${path}`, {
  method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
})
const turnOn = (p, origin = SITE, on = true) => owner(p, 'PUT', '/origins', { origin, on })
/** A browser on `origin`: GET, or POST with a text/plain JSON body (as the widget sends, so no preflight). */
const browser = (p, method, path, body, origin = SITE) => fetch(`${API}/v1/p/${p.project}${path}?v=1`, {
  method, headers: { origin, ...(body ? { 'content-type': 'text/plain;charset=UTF-8' } : {}) }, body: body && JSON.stringify(body),
})
const person = (name, id = crypto.randomUUID()) => ({ id, name, secret: crypto.randomUUID() + crypto.randomUUID() })
const seen = { w: 1280, h: 900, dpr: 2, browser: 'Chrome 140' }
const newComment = (text = 'Headline feels long', extra = {}) => ({
  page: '/pricing', url: `${SITE}/pricing`, at: { x: 10, y: 20 }, rect: { x: 0, y: 0, w: 100, h: 40 },
  element: { selector: 'h1', tag: 'h1', text: 'Roadmaps your whole' }, text, mentions: [], ...extra,
})
const add = (p, me, text, extra, origin) => browser(p, 'POST', '/comments', { comment: newComment(text, extra), me, seen }, origin)

/* ---------- tests ---------- */

test('a new project has a 128-bit id and an owner key, and is off everywhere until the owner switches an address on', async () => {
  const p = await project()
  assert.match(p.project, /^p_[\w-]{22}$/)
  assert.match(p.ownerKey, /^ik_[\w-]{43}$/)
  let r = await browser(p, 'GET', '/state')
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { on: false })
  assert.equal(r.headers.get('access-control-allow-origin'), SITE)
  assert.equal((await browser(p, 'GET', '/comments')).status, 403)
  assert.equal((await add(p, person('Rahul'))).status, 403)

  assert.equal((await turnOn(p)).status, 200)
  r = await browser(p, 'GET', '/state')
  assert.deepEqual(await r.json(), { on: true })
  assert.match(r.headers.get('cache-control'), /max-age=60/)
  /* Only that address: the production site stays off. */
  assert.deepEqual(await (await browser(p, 'GET', '/state', null, OTHER)).json(), { on: false })
  assert.equal((await browser(p, 'GET', '/comments', null, OTHER)).status, 403)
})

test('comments, replies, resolve and delete-your-own, the way the widget calls them', async () => {
  const p = await project(); await turnOn(p)
  const rahul = person('Rahul'), priya = person('Priya')
  let r = await add(p, rahul, 'Headline feels long')
  assert.equal(r.status, 201)
  const c = await r.json()
  assert.equal(c.status, 'open')
  assert.equal(c.page, '/pricing')
  assert.deepEqual(c.messages[0].by, { id: rahul.id, name: 'Rahul' })
  assert.equal(c.messages[0].text, 'Headline feels long')
  assert.ok(!JSON.stringify(c).includes(rahul.secret), 'a secret never comes back')

  r = await browser(p, 'POST', `/comments/${c.id}/replies`, { text: '@Rahul agreed', mentions: [rahul.id], me: priya, seen })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).messages.length, 2)

  r = await browser(p, 'POST', `/comments/${c.id}/status`, { status: 'resolved', me: priya })
  assert.equal((await r.json()).status, 'resolved')

  const all = await (await browser(p, 'GET', '/comments')).json()
  assert.equal(all.length, 1)
  assert.equal(all[0].messages[1].mentions[0], rahul.id)

  /* Priya can't delete Rahul's words; Rahul can. His first message stays as "deleted" while a reply follows. */
  r = await browser(p, 'POST', `/comments/${c.id}/remove`, { messageId: c.messages[0].id, me: priya })
  assert.equal(r.status, 403)
  r = await browser(p, 'POST', `/comments/${c.id}/remove`, { messageId: c.messages[0].id, me: rahul })
  const kept = await r.json()
  assert.equal(kept.messages[0].deleted, true)
  assert.equal(kept.messages[0].text, '')
  assert.equal(kept.messages.length, 2)
})

test('someone else using your id (without your browser\'s secret) is refused', async () => {
  const p = await project(); await turnOn(p)
  const rahul = person('Rahul')
  const c = await (await add(p, rahul, 'First')).json()
  const fake = { ...rahul, secret: crypto.randomUUID() + crypto.randomUUID() }
  assert.equal((await add(p, fake, 'Pretending')).status, 403)
  assert.equal((await browser(p, 'POST', `/comments/${c.id}/remove`, { messageId: c.messages[0].id, me: fake })).status, 403)
  /* A comment with no replies, deleted by its writer, is gone. */
  const r = await browser(p, 'POST', `/comments/${c.id}/remove`, { messageId: c.messages[0].id, me: rahul })
  assert.equal(r.status, 200)
  assert.equal(await r.json(), null)
  assert.deepEqual(await (await browser(p, 'GET', '/comments')).json(), [])
})

test('what a browser sends is checked: words, sizes, shapes; and old widgets are asked to reload', async () => {
  const p = await project(); await turnOn(p)
  const me = person('Rahul')
  const refused = async (res, status, words) => { assert.equal(res.status, status); assert.match((await res.json()).error, words) }
  await refused(await add(p, me, '   '), 400, /Write something/)
  await refused(await add(p, me, 'x'.repeat(4001)), 400, /4000/)
  await refused(await add(p, { ...me, name: '' }), 400, /name/)
  await refused(await add(p, me, 'ok', { page: 'pricing' }), 400, /didn’t look right/)
  await refused(await add(p, me, 'ok', { element: { selector: 'h1', tag: 'h1', text: 'x'.repeat(301) } }), 400, /didn’t look right/)
  await refused(await browser(p, 'POST', '/comments', 'not json at all'), 400, /didn’t look right|.+/)
  await refused(await fetch(`${API}/v1/p/${p.project}/comments`, { headers: { origin: SITE } }), 426, /Reload/)
  await refused(await fetch(`${API}/v1/p/${p.project}/comments?v=1`), 403, /web page/)
  /* A page that isn't text: sent as words, shown as words. */
  const c = await (await add(p, me, '<img src=x onerror=alert(1)>')).json()
  assert.equal(c.messages[0].text, '<img src=x onerror=alert(1)>')
})

test('the owner key, and only it, switches addresses, resolves, and deletes', async () => {
  const p = await project(), q = await project()
  assert.equal((await owner(p, 'GET', '')).status, 200)
  assert.equal((await owner(p, 'GET', '', null, q.ownerKey)).status, 401, 'another project\'s key')
  assert.equal((await owner(p, 'GET', '', null, 'ik_' + 'a'.repeat(43))).status, 401)
  assert.equal((await owner(p, 'PUT', '/origins', { origin: 'not an address', on: true })).status, 400)
  await turnOn(p, `${SITE}/some/path`)
  assert.deepEqual((await (await owner(p, 'GET', '')).json()).origins, { [SITE]: true }, 'kept as the address alone')

  const me = person('Rahul')
  const c1 = await (await add(p, me, 'One')).json()
  await add(p, me, 'Two')
  let r = await owner(p, 'PATCH', `/comments/${c1.id}`, { status: 'resolved' })
  const done = await r.json()
  assert.equal(done.status, 'resolved')
  /* The old "fixed" mark is no longer kept: sent anyway, it changes nothing. */
  assert.equal((await (await owner(p, 'PATCH', `/comments/${c1.id}`, { fixed: true })).json()).fixed, undefined)
  assert.equal((await owner(p, 'GET', '/comments')).status, 200)
  assert.equal((await (await owner(p, 'GET', '')).json()).open, 1)
  assert.equal((await owner(p, 'DELETE', `/comments/${c1.id}`)).status, 200)
  assert.equal((await owner(p, 'DELETE', `/comments/${c1.id}`)).status, 404)
  assert.deepEqual(await (await owner(p, 'DELETE', '/comments')).json(), { deleted: 1 })
  assert.deepEqual(await (await owner(p, 'GET', '/comments')).json(), [])
  /* No browser can use the owner routes: they answer no CORS. */
  assert.equal((await owner(p, 'GET', '')).headers.get('access-control-allow-origin'), null)

  /* Off again: the address loses its comments at once (state isn't served from a stale copy). */
  await turnOn(p, SITE, false)
  assert.deepEqual(await (await browser(p, 'GET', '/state')).json(), { on: false })
  assert.equal((await browser(p, 'GET', '/comments')).status, 403)
})

test('everyone watching sees each change live; switching the address off closes them', async () => {
  const p = await project(); await turnOn(p)
  const ws = new WebSocket(`${API.replace('http', 'ws')}/v1/p/${p.project}/live?v=1`, { headers: { origin: SITE } })
  const got = []
  ws.addEventListener('message', e => got.push(JSON.parse(e.data)))
  await new Promise((ok, no) => { ws.addEventListener('open', ok); ws.addEventListener('error', no) })

  const me = person('Rahul')
  const c = await (await add(p, me, 'Live one')).json()
  await browser(p, 'POST', `/comments/${c.id}/remove`, { messageId: c.messages[0].id, me })
  for (let i = 0; i < 50 && got.length < 2; i++) await new Promise(r => setTimeout(r, 50))
  assert.deepEqual(got.map(m => m.type), ['comment', 'gone'])
  assert.equal(got[0].comment.id, c.id)
  assert.equal(got[1].id, c.id)

  await turnOn(p, SITE, false)
  for (let i = 0; i < 50 && got.length < 3; i++) await new Promise(r => setTimeout(r, 50))
  assert.equal(got[2]?.type, 'off')
  ws.close()

  /* A browser on an address that's off can't watch. */
  const off = new WebSocket(`${API.replace('http', 'ws')}/v1/p/${p.project}/live?v=1`, { headers: { origin: OTHER } })
  const outcome = await new Promise(ok => { off.addEventListener('open', () => ok('open')); off.addEventListener('error', () => ok('refused')) })
  assert.equal(outcome, 'refused')
})

test('live.js is a plain file from the service', async () => {
  const r = await fetch(`${API}/live.js`)
  assert.equal(r.status, 200)
  assert.match(r.headers.get('content-type'), /javascript/)
  assert.match(await r.text(), /__INSPECK_LIVE__/)
})
