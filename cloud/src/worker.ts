/* Inspeck's comment service, in front of one Durable Object per project.
 *
 *   /live.js                                   the widget (a plain file from public/; the Worker never wakes)
 *   POST /v1/projects                          make a project: { project, ownerKey } (the key is shown once)
 *
 * Reviewers' browsers, only from an address the owner switched on (checked by the browser's Origin):
 *   GET  /v1/p/:project/state                  { on } (cached a minute, so a busy site costs little)
 *   GET  /v1/p/:project/comments               every comment, all pages
 *   POST /v1/p/:project/comments               add one
 *   POST /v1/p/:project/comments/:id/replies   reply
 *   POST /v1/p/:project/comments/:id/status    resolve or reopen
 *   POST /v1/p/:project/comments/:id/remove    delete your own message
 *   GET  /v1/p/:project/live                   WebSocket: every change as it happens
 * Every browser call carries ?v=<contract>. Bodies go as text/plain JSON, so browsers send them without a
 * preflight (half the requests against the free plan's daily limit).
 *
 * The owner (the developer's Claude), with `Authorization: Bearer <ownerKey>`, never from a browser (no CORS):
 *   GET    /v1/p/:project/owner                addresses and counts
 *   PUT    /v1/p/:project/owner/origins        { origin, on }
 *   GET    /v1/p/:project/owner/comments       every comment
 *   PATCH  /v1/p/:project/owner/comments/:id   { status?, fixed? }
 *   DELETE /v1/p/:project/owner/comments/:id   one comment
 *   DELETE /v1/p/:project/owner/comments       all of them */
import { Project, type Result } from './project'
import { CONTRACT, LIMITS, OriginCall, originOf } from './schema'
import { hash, randomId } from './util'

export { Project }

export interface Env { PROJECT: DurableObjectNamespace<Project> }

const PROJECT_ID = /^p_[\w-]{22}$/
const COMMENT_ID = /^[\w-]{8,64}$/

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    try {
      if (url.pathname === '/v1/health') return json(200, { ok: true, contract: CONTRACT })
      if (url.pathname === '/v1/projects') return req.method === 'POST' ? await create(env) : refuse(405, 'Use POST.')
      const m = /^\/v1\/p\/([^/]+)(\/[^?]*)$/.exec(url.pathname)
      if (!m || !PROJECT_ID.test(m[1])) return refuse(404, 'Nothing here.')
      const stub = env.PROJECT.get(env.PROJECT.idFromName(m[1]))
      return m[2] === '/owner' || m[2].startsWith('/owner/')
        ? await owner(req, stub, m[2].slice('/owner'.length))
        : await visitor(req, url, stub, m[1], m[2])
    } catch (err) {
      console.error(err)
      return refuse(500, 'Inspeck’s comment service had a problem. Try again in a moment.')
    }
  },
} satisfies ExportedHandler<Env>

async function create(env: Env): Promise<Response> {
  const project = `p_${randomId(16)}`
  const ownerKey = `ik_${randomId(32)}`
  await env.PROJECT.get(env.PROJECT.idFromName(project)).init(await hash(ownerKey))
  return json(201, { project, ownerKey })
}

/* ---------- reviewers' browsers ---------- */

async function visitor(req: Request, url: URL, stub: DurableObjectStub<Project>, project: string, path: string): Promise<Response> {
  const origin = originOf(req.headers.get('origin'))
  if (!origin) return refuse(403, 'Comments open only on a web page.')
  const cors = { 'access-control-allow-origin': origin, vary: 'Origin' }
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-max-age': '86400' } })
  if (Number(url.searchParams.get('v')) < CONTRACT) return refuse(426, 'This page has an older Inspeck. Reload it.', cors)

  if (path === '/state' && req.method === 'GET') return state(stub, project, origin, cors)
  if (path === '/live') {
    const ws = new Request(req.url, { headers: { upgrade: req.headers.get('upgrade') ?? '', 'x-inspeck-origin': origin } })
    return stub.fetch(ws)
  }
  if (path === '/comments' && req.method === 'GET') return answer(await stub.list(origin), cors)
  if (req.method !== 'POST') return refuse(405, 'Use GET or POST.', cors)
  const body = await bodyOf(req)
  if (!body.ok) return answer(body, cors)
  if (path === '/comments') return answer(await stub.add(origin, body.value), cors, 201)
  const c = /^\/comments\/([^/]+)\/(replies|status|remove)$/.exec(path)
  if (!c || !COMMENT_ID.test(c[1])) return refuse(404, 'Nothing here.', cors)
  if (c[2] === 'replies') return answer(await stub.reply(origin, c[1], body.value), cors)
  if (c[2] === 'status') return answer(await stub.setStatus(origin, c[1], body.value), cors)
  return answer(await stub.remove(origin, c[1], body.value), cors)
}

/** On or off at this address: a tiny answer the browser keeps a minute, and this data centre keeps 30 seconds. */
async function state(stub: DurableObjectStub<Project>, project: string, origin: string, cors: Record<string, string>): Promise<Response> {
  const key = stateKey(project, origin)
  const cache = (caches as unknown as { default: Cache }).default
  const hit = await cache.match(key)
  if (hit) return hit
  const res = json(200, { on: await stub.isOn(origin) }, { ...cors, 'cache-control': 'public, max-age=60' })
  const kept = new Response(res.clone().body, res)
  kept.headers.set('cache-control', 'public, max-age=30')
  await cache.put(key, kept)
  return res
}
const stateKey = (project: string, origin: string) => `https://state.inspeck.internal/${project}?o=${encodeURIComponent(origin)}`

/* ---------- the owner ---------- */

async function owner(req: Request, stub: DurableObjectStub<Project>, path: string): Promise<Response> {
  const key = /^Bearer (ik_[\w-]{43})$/.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!key || !(await stub.isOwner(key))) return refuse(401, 'That owner key isn’t right for this project.')
  const m = req.method
  if (path === '' && m === 'GET') return json(200, await stub.overview())
  if (path === '/origins' && m === 'PUT') {
    const body = await bodyOf(req)
    if (!body.ok) return answer(body)
    const call = OriginCall.safeParse(body.value)
    const origin = call.success ? originOf(call.data.origin) : null
    if (!call.success || !origin) return refuse(400, 'Give an address like https://staging.example.com.')
    const origins = await stub.setOrigin(origin, call.data.on)
    const project = new URL(req.url).pathname.split('/')[3]
    await (caches as unknown as { default: Cache }).default.delete(stateKey(project, origin))
    return json(200, { origins })
  }
  if (path === '/comments' && m === 'GET') return json(200, await stub.everything())
  if (path === '/comments' && m === 'DELETE') return json(200, { deleted: await stub.deleteAll() })
  const c = /^\/comments\/([^/]+)$/.exec(path)
  if (c && COMMENT_ID.test(c[1])) {
    if (m === 'PATCH') { const body = await bodyOf(req); return body.ok ? answer(await stub.ownerChange(c[1], body.value)) : answer(body) }
    if (m === 'DELETE') return (await stub.ownerDelete(c[1])) ? json(200, { deleted: 1 }) : refuse(404, 'That comment is gone.')
  }
  return refuse(404, 'Nothing here.')
}

/* ---------- plumbing ---------- */

async function bodyOf(req: Request): Promise<Result<unknown>> {
  const size = Number(req.headers.get('content-length') ?? 0)
  if (size > LIMITS.body) return { ok: false, status: 413, error: 'That’s too long to send.' }
  const text = await req.text()
  if (text.length > LIMITS.body) return { ok: false, status: 413, error: 'That’s too long to send.' }
  try { return { ok: true, value: JSON.parse(text) } } catch { return { ok: false, status: 400, error: 'That didn’t look right.' } }
}

function answer<T>(r: Result<T>, headers: Record<string, string> = {}, status = 200): Response {
  return r.ok ? json(status, r.value, headers) : refuse(r.status, r.error, headers)
}

const refuse = (status: number, error: string, headers: Record<string, string> = {}) => json(status, { error }, headers)

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  })
}
