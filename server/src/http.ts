/* The local address pages talk to.
 *
 * Anything that reaches Claude from here reaches it as text Claude reads, so
 * who may post is the security boundary of the whole plugin. An ordinary
 * website open in another tab must not be able to leave a "comment" that asks
 * Claude to do something. Three checks keep it out:
 *
 *   - It listens on 127.0.0.1 only, so nothing off this machine can connect.
 *   - The Host header must name this machine. That stops DNS rebinding, where
 *     a public site points its own hostname at 127.0.0.1 to get in.
 *   - A browser always sends Origin on a cross-site request and a page can't
 *     fake it. Only pages on this machine (localhost, *.localhost, *.test, its
 *     own network address) are let in; anything else, staging say, must be
 *     named in INSPECK_ALLOWED_ORIGINS.
 *   - Every call but /health and the widget itself carries an x-inspeck
 *     header. A page can't add a header to a request for another site without
 *     the browser asking first, and asking is where Origin is checked: so no
 *     page reaches Inspeck with a plain <img>, link or form that skips it.
 *
 * And a page sees only its own site's notes: one local app can't read or
 * change the notes left on another.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { homedir, hostname, networkInterfaces } from 'node:os'
import { execFileSync } from 'node:child_process'
import { dirname, isAbsolute, join, normalize, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as store from './store.js'
import { HOME } from './store.js'
import { bindTab, listening, liveSessions, projectOf, real, route as routeNote } from './sessions.js'
import { newer } from './updates.js'

export { newer }
import { isThisMachine, NewComment, NOTE_MAX, originKey, pageKey, type Comment, type SourceAt } from './format.js'
import { findLines, resolveSource } from './sourcemap.js'
import { listenStream, stopListening, voiceAvailable, warmVoice } from './voice.js'
import { CloudError, folderOfProject, linked, rootOf, switchOff } from './cloud.js'
import * as requests from './requests.js'

/** Settings the widget may keep, and the values each may take. */
const SETTINGS: Record<string, string[]> = {
  sizes: ['written', 'px', 'rem'],
  colors: ['written', 'hex', 'rgb', 'oklch'],
  /* Auto-send notes to Claude (live), or keep them on the page until you send them (ask). */
  send: ['ask', 'live'],
}

/** The header every call from the widget carries (see the top of this file). */
export const CALL_HEADER = 'x-inspeck'

export const PORT = Number(process.env.INSPECK_PORT) || 4848

const EXTRA_ORIGINS = (process.env.INSPECK_ALLOWED_ORIGINS ?? '')
  .split(',').map(s => s.trim()).filter(Boolean)

export function originAllowed(origin: string | undefined): boolean {
  /* No Origin means no browser: a script or curl on this machine, which could
     read the inbox file directly anyway. */
  if (!origin) return true
  if (EXTRA_ORIGINS.includes(origin)) return true
  let u: URL
  try { u = new URL(origin) } catch { return false }
  return isThisMachine(u.hostname) || ownAddress(u.hostname)
}

/** This Mac's names: its host name, and on a Mac its Bonjour name (System Settings › Sharing), which can differ. */
let names: Set<string> | null = null
function ownNames(): Set<string> {
  if (names) return names
  const list = [hostname()]
  if (process.platform === 'darwin') {
    try { list.push(execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8', timeout: 1000 }).trim()) } catch { /* not set */ }
  }
  names = new Set(list.flatMap(n => { const b = n.toLowerCase().replace(/\.local$/, ''); return b ? [b, `${b}.local`] : [] }))
  return names
}

/** Whether a name or IP is this Mac's own on the network (the "Network" address a dev server prints, or
    its Bonjour name): a page there is served from this machine. Another device's address is not. */
export function ownAddress(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase()
  if (ownNames().has(h)) return true
  return Object.values(networkInterfaces()).some(list => list?.some(a => a.address.toLowerCase() === h))
}

function hostAllowed(host: string | undefined): boolean {
  if (!host) return false
  const name = host.replace(/:\d+$/, '')
  return name === '127.0.0.1' || name === 'localhost' || name === '[::1]'
}

/* Never kept by the browser: going back to a page loads its requests from the cache while the page is loading, and
   Inspeck starts then (its notes would be the ones from the last visit). */
function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

const MAX_BODY = 5 * 1024 * 1024

/** An answer with its own status: too big is 413, not the usual 400. */
class HttpError extends Error { constructor(readonly status: number, message: string) { super(message) } }

function body(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      /* Too big: stop keeping it but read it to the end, so the page gets an answer it can show
         rather than a dropped connection. Far too big, and the connection goes. */
      if (size > MAX_BODY * 10) { req.destroy(); return }
      if (size <= MAX_BODY) chunks.push(c)
    })
    req.on('end', () => {
      if (size > MAX_BODY) { reject(new HttpError(413, `That’s too big for Inspeck: the limit is ${MAX_BODY / 1024 / 1024} MB.`)); return }
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) }
      catch { reject(new Error('Body is not JSON')) }
    })
    req.on('error', reject)
  })
}

/* The widget is built next to this bundle (server/dist/widget/inspeck.js) and
   read from disk on each request, so a rebuild shows up on the next reload
   without restarting Claude. The ETag makes an unchanged reload a 304. */
const HERE = dirname(fileURLToPath(import.meta.url))
const WIDGET = process.env.INSPECK_WIDGET || join(HERE, 'widget', 'inspeck.js')

function sendFile(req: IncomingMessage, res: ServerResponse, path: string, type: string): void {
  let stat
  try { stat = statSync(path) } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not built. Run npm run build.')
    return
  }
  const etag = `"${stat.size.toString(36)}-${stat.mtimeMs.toString(36)}"`
  const headers = {
    'content-type': type,
    'cache-control': 'no-cache',
    etag,
    'x-content-type-options': 'nosniff',
    /* A page on another port loads this with a plain <script src>. */
    'cross-origin-resource-policy': 'cross-origin',
  }
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers).end(); return }
  res.writeHead(200, headers).end(readFileSync(path))
}

/* A test page to develop the widget against. Only with INSPECK_DEV=1, and
   only files inside widget/dev — the name can't climb out of that folder. */
const DEV = process.env.INSPECK_DEV === '1'
const DEV_DIR = join(HERE, '..', '..', 'widget', 'dev')

function devFile(req: IncomingMessage, res: ServerResponse, name: string): void {
  const path = normalize(join(DEV_DIR, name || 'index.html'))
  if (!path.startsWith(DEV_DIR)) { send(res, 404, { error: 'Not found' }); return }
  const type = path.endsWith('.html') ? 'text/html; charset=utf-8' : path.endsWith('.css') ? 'text/css' : 'text/javascript'
  sendFile(req, res, path, type)
}

/** Whether a page at `origin` may see or change notes left on `page`: only its own site's. No Origin is a
    program on this machine, not a page (a page's every call carries Origin, see CALL_HEADER): it may. */
function ownSite(origin: string | undefined, page: string): boolean {
  if (!origin) return true
  const mine = originKey(origin)
  return !!mine && originKey(page) === mine
}

/** Whether a file is in a project Inspeck works for: an open Claude session's, this one's, or the one serving
    the page. Only those are read to place a note in the code; a page can't make Inspeck read anything else. */
function inProject(file: string, page: string): boolean {
  const inside = (f: string, dir: string) => { const r = relative(dir, f); return !!r && !r.startsWith('..') && !isAbsolute(r) }
  const f = real(file)
  const served = projectOf(page)
  return [process.cwd(), ...liveSessions().map(s => s.cwd), ...(served ? [served] : [])].some(dir => inside(f, real(dir)))
}

/** Places given as paths in the project (`pages/index.tsx`, all a page knows without a full path) are read
    there, to find their lines (see findLines); they're kept as the page wrote them. */
function inProjectFiles(page: string, list: SourceAt[], fn: (list: SourceAt[]) => SourceAt[]): SourceAt[] {
  const root = projectOf(page) ?? process.cwd()
  const full = list.map(at => {
    if (isAbsolute(at.file) || /^[a-z]+:/i.test(at.file)) return at
    const f = join(root, at.file)
    return existsSync(f) ? { ...at, file: f } : at
  })
  return fn(full).map((at, i) => (full[i] !== list[i] && at.file === full[i].file ? { ...at, file: list[i].file } : at))
}

/* What a page gets back about a comment: everything it needs to draw the badge
   and show Claude's replies, minus the file path on this machine. */
function forPage(c: Comment) {
  const { screenshot, ...rest } = c
  return { ...rest, hasScreenshot: Boolean(screenshot) }
}

async function route(req: IncomingMessage, res: ServerResponse, version: string, onNew: (c: Comment) => void): Promise<void> {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
  const parts = url.pathname.split('/').filter(Boolean)
  const origin = req.headers.origin

  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, { ok: true, name: 'inspeck', version })
  }

  if (req.method === 'GET' && url.pathname === '/inspeck.js') {
    return sendFile(req, res, WIDGET, 'text/javascript; charset=utf-8')
  }
  /* Settings › Comments on your live site: loaded by the widget the first time that page opens. */
  if (req.method === 'GET' && url.pathname === '/inspeck-sites.js') {
    return sendFile(req, res, join(dirname(WIDGET), 'inspeck-sites.js'), 'text/javascript; charset=utf-8')
  }

  if (DEV && req.method === 'GET' && parts[0] === '__dev') {
    return devFile(req, res, parts.slice(1).join('/'))
  }

  /* Everything else is a call from the widget. Without the header it's either not the widget, or one
     loaded before Inspeck was updated, which a reload fixes. */
  if (!req.headers[CALL_HEADER]) return send(res, 403, { error: 'Inspeck was updated: reload the page.' })

  /* The widget's first-run tour, seen once per machine rather than once per app. */
  if (url.pathname === '/tour' && (req.method === 'GET' || req.method === 'POST')) {
    const flag = join(HOME, 'tour-seen')
    if (req.method === 'POST') { mkdirSync(HOME, { recursive: true }); writeFileSync(flag, new Date().toISOString()) }
    return send(res, 200, { seen: existsSync(flag) })
  }

  /* The widget's settings (Settings in the pill), one set per machine. Only known keys and values are kept. */
  if (url.pathname === '/settings' && (req.method === 'GET' || req.method === 'POST')) {
    const file = join(HOME, 'settings.json')
    const read = (): Record<string, string> => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return {} } }
    if (req.method === 'POST') {
      const b = (await body(req)) as Record<string, unknown>
      const next = read()
      for (const [key, allowed] of Object.entries(SETTINGS)) {
        const v = b?.[key]
        if (typeof v === 'string' && allowed.includes(v)) next[key] = v
      }
      mkdirSync(HOME, { recursive: true })
      writeFileSync(file, JSON.stringify(next, null, 2))
      return send(res, 200, next)
    }
    return send(res, 200, read())
  }

  /* Voice for notes: whether it works here, a listening session streamed as it goes, and stopping it. */
  /* Whether a note from this page, in this tab, would reach a chat that's listening right now. */
  if (url.pathname === '/listening' && req.method === 'GET') {
    const page = url.searchParams.get('page') ?? ''
    if (!ownSite(origin, page)) return send(res, 403, { error: 'A page can only ask about its own site' })
    const to = routeNote(page, url.searchParams.get('tab') ?? undefined)
    return send(res, 200, { listening: !!to.pid && listening(to.pid) })
  }
  /* Settings › Comments on your live site: which addresses show comments (as this machine set them: nothing is
     fetched), switching one off at once, and asking the chat to set one up (turning on happens only there). */
  if (url.pathname.startsWith('/live/')) {
    const q = req.method === 'GET' ? Object.fromEntries(url.searchParams) : (await body(req)) as Record<string, unknown>
    const page = String(q?.page ?? '')
    if (!ownSite(origin, page)) return send(res, 403, { error: 'A page can only ask about its own site' })
    const to = routeNote(page, typeof q?.tab === 'string' ? q.tab : undefined)
    const own = rootOf(projectOf(page) ?? to.cwd ?? process.cwd())
    /* Not set up from this folder, but the page's own comment line names a project set up from another one. */
    const named = typeof q?.project === 'string' && /^p_[\w-]{8,64}$/.test(q.project) ? folderOfProject(q.project) : null
    const root = !linked(own) && named ? named : own
    const heard = !!to.pid && listening(to.pid)
    if (url.pathname === '/live/sites' && req.method === 'GET') {
      const l = linked(root)
      return send(res, 200, { set: !!l, sites: Object.keys(l?.sites ?? {}).filter(o => l!.sites[o]), listening: heard })
    }
    if (url.pathname === '/live/off' && req.method === 'POST') {
      try {
        const l = await switchOff(root, String(q?.origin ?? ''))
        return send(res, 200, { sites: Object.keys(l.sites).filter(o => l.sites[o]) })
      } catch (err) {
        if (err instanceof CloudError) return send(res, 502, { error: err.message })
        throw err
      }
    }
    if (url.pathname === '/live/ask' && req.method === 'POST') {
      requests.ask(page, to.cwd ? to : { ...to, cwd: root })
      return send(res, 200, { listening: heard })
    }
    return send(res, 404, { error: 'Not found' })
  }
  if (url.pathname === '/voice' && req.method === 'GET') return send(res, 200, voiceAvailable())
  if (url.pathname === '/voice/listen' && req.method === 'POST') return listenStream(req, res)
  if (url.pathname === '/voice/stop' && req.method === 'POST') return send(res, 200, { stopping: stopListening() })
  if (url.pathname === '/voice/warm' && req.method === 'POST') return send(res, 200, { warm: warmVoice() })

  /* A stylesheet the page can't read itself (another server's, sent without CORS: most CDNs). The browser
     keeps its rules from the page's code, so the widget would show the wrong rule; the plugin isn't a web
     page and can fetch it. Only http(s), only what really is CSS, at most 5 MB, kept a few minutes. */
  if (url.pathname === '/css' && req.method === 'GET') {
    const target = url.searchParams.get('url') ?? ''
    if (!/^https?:\/\//i.test(target)) return send(res, 400, { error: 'Send ?url= with an http(s) stylesheet address' })
    try { return send(res, 200, { css: await stylesheet(target) }) } catch (err) { return send(res, 502, { error: (err as Error).message }) }
  }

  /* A Claude session hands its pane's widget a code; from then on that tab's notes go to it. */
  if (req.method === 'POST' && url.pathname === '/bind') {
    const b = (await body(req)) as { tabId?: unknown; token?: unknown }
    if (typeof b.tabId !== 'string' || typeof b.token !== 'string' || b.tabId.length > 64) return send(res, 400, { error: 'Send { tabId, token }' })
    const s = bindTab(b.tabId, b.token)
    return s ? send(res, 200, { ok: true, project: s.cwd }) : send(res, 404, { error: 'That code belongs to no open Claude session' })
  }

  if (parts[0] !== 'comments') return send(res, 404, { error: 'Not found' })
  const id = parts[1]
  /* One note by its id: only from a page on its own site. */
  if (id && id !== 'send') {
    const c = store.get(id)
    if (!c) return send(res, 404, { error: 'No such comment' })
    if (!ownSite(origin, c.page)) return send(res, 403, { error: 'That note is on another site' })
  }

  /* Send the notes held on a page (the pill's Send), or on a whole site (Auto-send notes to Claude turned on). */
  if (id === 'send' && req.method === 'POST') {
    const b = (await body(req)) as { page?: unknown; site?: unknown }
    const siteOf = originKey
    let which: ((c: Comment) => boolean) | null = null
    const here = projectOf(String(b.page ?? b.site))
    if (typeof b.page === 'string') { const key = pageKey(b.page); which = c => pageKey(c.page) === key && store.sameApp(c, here) }
    else if (typeof b.site === 'string' && siteOf(b.site)) { const o = siteOf(b.site); which = c => siteOf(c.page) === o && store.sameApp(c, here) }
    if (!which) return send(res, 400, { error: 'Send { page } or { site }' })
    if (!ownSite(origin, String(b.page ?? b.site))) return send(res, 403, { error: 'A page can only send its own site\'s notes' })
    const sent = store.release(which)
    for (const c of sent) onNew(c)
    return send(res, 200, { sent: sent.length })
  }

  if (!id && req.method === 'GET') {
    const page = url.searchParams.get('page')
    const list = (page ? store.forPage(page, projectOf(page)) : store.open()).filter(c => ownSite(origin, c.page))
    return send(res, 200, { comments: list.map(forPage) })
  }

  if (!id && req.method === 'POST') {
    const parsed = NewComment.safeParse(await body(req))
    if (!parsed.success) {
      return send(res, 400, { error: 'Comment is not in the Inspeck format', issues: parsed.error.issues })
    }
    /* Places in compiled server code (a server component's JSX) become places in the source. */
    const note = parsed.data
    if (!ownSite(origin, note.page)) return send(res, 403, { error: 'A page can only leave notes on its own site' })
    const may = (file: string) => inProject(file, note.page)
    const clue = { text: note.element.text, tag: note.element.tag, selector: note.element.selector }
    if (note.source) note.source = inProjectFiles(note.page, note.source.map(at => resolveSource(at, may)), list => findLines(list, clue, may))
    for (const m of note.group ?? []) if (m.source) m.source = resolveSource(m.source, may)
    const created = store.add(note, routeNote(note.page, note.tabId), projectOf(note.page))
    onNew(created)
    return send(res, 201, { comment: forPage(created) })
  }

  if (id && req.method === 'PATCH') {
    const b = (await body(req)) as { note?: unknown }
    if (typeof b.note !== 'string') return send(res, 400, { error: 'Send { note: string }' })
    if (b.note.length > NOTE_MAX) return send(res, 400, { error: `A note holds up to ${NOTE_MAX.toLocaleString('en')} characters` })
    if (!b.note.trim()) return send(res, 400, { error: 'A note needs some words (delete it instead)' })
    const c = store.editNote(id, b.note)
    if (c === 'read') return send(res, 409, { error: 'Claude has already read this note, so this change wouldn’t reach it. Add it as a new note.' })
    return c ? send(res, 200, { comment: forPage(c) }) : send(res, 404, { error: 'No such comment' })
  }

  /* The person answering Claude on the badge. */
  if (id && parts[2] === 'replies' && req.method === 'POST') {
    const b = (await body(req)) as { text?: unknown }
    if (typeof b.text !== 'string' || !b.text.trim()) return send(res, 400, { error: 'Send { text: string }' })
    if (b.text.length > NOTE_MAX) return send(res, 400, { error: `A reply holds up to ${NOTE_MAX.toLocaleString('en')} characters` })
    const c = store.say(id, 'you', b.text.trim())
    return c ? send(res, 201, { comment: forPage(c) }) : send(res, 404, { error: 'No such comment' })
  }

  if (id && req.method === 'DELETE') {
    return store.remove(id) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'No such comment' })
  }

  return send(res, 405, { error: 'Method not allowed' })
}

/* ---------- stylesheets the page can't read ---------- */

const CSS_MAX = 5 * 1024 * 1024
/** All the stylesheets kept at once, together. */
const CSS_KEPT_MAX = 40 * 1024 * 1024
const CSS_KEEP_MS = 5 * 60_000
const fetchedCss = new Map<string, { at: number; size: number; text: Promise<string> }>()

/** Whether an address is this machine or the network's own plumbing (link-local, where cloud machines keep
    their secrets): never fetched for a page. A stylesheet on this machine the page can read itself. */
export function internalAddress(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.\d+\.\d+$/i.exec(ip)
  if (v4) { const [a, b] = [Number(v4[1]), Number(v4[2])]; return a === 127 || a === 0 || (a === 169 && b === 254) }
  const h = ip.toLowerCase()
  return h === '::1' || h === '::' || /^fe[89ab]/.test(h)
}

/** Only for Inspeck's own tests, which serve their "CDN" on this machine. */
const LOCAL_CSS = process.env.INSPECK_TEST_LOCAL_CSS === '1'

/** Fetch a stylesheet, following redirects one at a time so each address is checked before it's asked. */
async function fetchCss(href: string): Promise<Response> {
  let at = href
  for (let hops = 0; hops < 5; hops++) {
    const u = new URL(at)
    if (!/^https?:$/.test(u.protocol)) throw new Error('Only http(s) stylesheets')
    const host = u.hostname.replace(/^\[|\]$/g, '')
    const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map(a => a.address)
    if (!ips.length || (ips.some(internalAddress) && !LOCAL_CSS)) throw new Error('That address is on this machine or its network')
    const r = await fetch(at, { signal: AbortSignal.timeout(8000), redirect: 'manual', headers: { accept: 'text/css,*/*;q=0.1' } })
    const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null
    if (!next) return r
    at = new URL(next, at).href
  }
  throw new Error('Too many redirects')
}

/** A stylesheet's text, fetched by the plugin. Remembered a few minutes, so a page's every reload doesn't fetch again. */
function stylesheet(href: string): Promise<string> {
  const now = Date.now()
  const kept = fetchedCss.get(href)
  if (kept && now - kept.at < CSS_KEEP_MS) return kept.text
  const entry = { at: now, size: 0, text: Promise.resolve('') }
  entry.text = (async () => {
    const r = await fetchCss(href)
    if (!r.ok) throw new Error(`The stylesheet answered ${r.status}`)
    const type = r.headers.get('content-type') ?? ''
    if (!/css/i.test(type) && !/\.css(\?|#|$)/i.test(new URL(href).pathname)) throw new Error('That address isn\'t a stylesheet')
    if (Number(r.headers.get('content-length') ?? 0) > CSS_MAX) throw new Error('The stylesheet is too big')
    const body = await r.text()
    if (body.length > CSS_MAX) throw new Error('The stylesheet is too big')
    entry.size = body.length
    /* Oldest out first, until everything kept fits. */
    let total = 0
    for (const e of fetchedCss.values()) total += e.size
    for (const [k, e] of fetchedCss) { if (total <= CSS_KEPT_MAX) break; if (e !== entry) { fetchedCss.delete(k); total -= e.size } }
    return body
  })()
  fetchedCss.set(href, entry)
  entry.text.catch(() => fetchedCss.delete(href))
  return entry.text
}

/** How often a session sharing the port tries for it again. */
const RETRY_MS = 5000
/** How soon a newer Inspeck tries again once the older one let go: before another one waiting can take it. */
const QUICK_MS = 20

/* A newer Inspeck taking the port over says so here first, with its process and version. One waiting in the
   background that's older leaves the port to it, even in the instant between the old one going and the new one
   arriving. (Inspecks from before 0.20.2 don't read this: the newer one asks them again, and wins it back.) */
const CLAIM = () => join(HOME, 'port-claim.json')
const alive = (pid: unknown) => { try { process.kill(Number(pid), 0); return true } catch { return false } }
function claimedByNewer(version: string): boolean {
  try {
    const c = JSON.parse(readFileSync(CLAIM(), 'utf8')) as { pid?: number; version?: string }
    return c.pid !== process.pid && newer(String(c.version), version) && alive(c.pid)
  } catch { return false }
}
function claim(version: string): void {
  try { mkdirSync(HOME, { recursive: true }); writeFileSync(CLAIM(), JSON.stringify({ pid: process.pid, version })) } catch { /* only a courtesy */ }
}

/** A secret only this person's Inspecks can read (it's in their own ~/.inspeck): asking for the port takes it,
    so no other program can make Inspeck let go. Made the first time it's needed. */
export function handoverKey(): string {
  const file = join(HOME, 'handover-key')
  try { const k = readFileSync(file, 'utf8').trim(); if (k) return k } catch { /* not made yet */ }
  mkdirSync(HOME, { recursive: true })
  const k = randomBytes(24).toString('base64url')
  try { writeFileSync(file, k, { flag: 'wx', mode: 0o600 }) } catch { /* another Inspeck made it first */ return readFileSync(file, 'utf8').trim() }
  return k
}

const sameKey = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** What's on the port: an Inspeck (and its version), something else, or nothing that answers. */
async function onPort(): Promise<{ inspeck: true; version: string } | { inspeck: false } | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(1500) })
    const h = await r.json().catch(() => ({})) as { name?: string; version?: string }
    return h.name === 'inspeck' && h.version ? { inspeck: true, version: h.version } : { inspeck: false }
  } catch {
    return null
  }
}

/** Ask the Inspeck on the port to step aside, if it's an older one. True when it agreed. */
async function handover(mine: string, there: string): Promise<boolean> {
  if (!newer(mine, there)) return false
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/handover`, { method: 'POST', headers: { 'x-inspeck-version': mine, 'x-inspeck-key': handoverKey() }, signal: AbortSignal.timeout(1500) })
    return r.ok
  } catch {
    return false
  }
}

/** A note that couldn't be saved because of the notes folder itself (no permission, a full or read-only
    disk), said plainly: the person can fix that, and a raw system error with a path tells them nothing. */
function unsaved(err: Error): string | null {
  const code = (err as NodeJS.ErrnoException).code ?? ''
  if (!['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'EDQUOT'].includes(code)) return null
  const where = HOME.replace(homedir(), '~')
  return code === 'ENOSPC' || code === 'EDQUOT'
    ? `Inspeck can’t save notes: the disk is full. Free some space, then try again: your note stays here.`
    : `Inspeck can’t save notes: it isn’t allowed to write to ${where}. Check that folder’s permissions, then try again: your note stays here.`
}

/** Whether this process answers pages, or why not. Set by listen(); `bind` reads it. */
export const portState: { owner: 'me' | 'inspeck' | 'other' | 'unknown' } = { owner: 'unknown' }

/**
 * Start listening. Resolves true when this process owns the port, false when
 * another Inspeck already does — in which case both share the inbox file and
 * nothing is lost; this one just doesn't answer pages. It keeps trying, so if
 * the other session closes, this one takes the port over. And if the one on the
 * port is an older Inspeck (an update arrived while a chat was open), it's asked
 * to step aside, so pages get the newest widget without closing any chat.
 */
export function listen(version: string, log: (msg: string) => void, onNew: (c: Comment) => void = () => {}, { standby = true }: { standby?: boolean } = {}): Promise<boolean> {
  let attempt = () => {}
  const server = createServer((req, res) => {
    /* It handed over the port, but a browser can still hold a connection here (Chromium keeps a spare), and a page's
       polls would keep it open for good, so the page would never meet the newer Inspeck. This answer is its last. */
    if (!server.listening) res.setHeader('connection', 'close')
    const origin = req.headers.origin
    if (!hostAllowed(req.headers.host) || !originAllowed(origin)) {
      return send(res, 403, { error: 'Inspeck only accepts notes from pages on this computer' })
    }
    /* A newer Inspeck has started (an update came while this session was open) and asks for the port:
       this one steps aside and shares its inbox, so pages get the newest widget without anyone closing
       a chat. Only another Inspeck asks this, never a page (a browser always says where it's from). */
    if (req.method === 'POST' && req.url === '/handover') {
      const theirs = String(req.headers['x-inspeck-version'] ?? '')
      const key = String(req.headers['x-inspeck-key'] ?? '')
      if (origin || !newer(theirs, version) || !sameKey(key, handoverKey())) return send(res, 409, { error: 'Only a newer Inspeck can take over' })
      log(`Inspeck ${theirs} has started: handing it the port and sharing its inbox.`)
      res.on('finish', () => {
        /* Only answering pages (serve), it has nothing left to do. */
        if (!standby) process.exit(0)
        portState.owner = 'inspeck'
        server.close()
        server.closeIdleConnections()
        /* If that one goes away, take the port back. */
        setTimeout(attempt, RETRY_MS).unref()
      })
      return send(res, 200, { stepping: true })
    }
    /* Which Inspeck answers: a page still running an older widget (open since before an update) can say so. */
    res.setHeader('x-inspeck-version', version)
    if (origin) {
      res.setHeader('access-control-allow-origin', origin)
      res.setHeader('access-control-expose-headers', 'x-inspeck-version')
      res.setHeader('vary', 'Origin')
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS')
      res.setHeader('access-control-allow-headers', `content-type, ${CALL_HEADER}`)
      /* Chrome asks before a public page (say, staging) may call a local
         address. Only reached for origins already allowed above. */
      if (req.headers['access-control-request-private-network']) {
        res.setHeader('access-control-allow-private-network', 'true')
      }
      res.writeHead(204).end()
      return
    }
    route(req, res, version, onNew).catch((err: Error) => send(res, err instanceof HttpError ? err.status : unsaved(err) ? 507 : 400, { error: unsaved(err) ?? err.message }))
  })

  return new Promise(resolve => {
    let warned = ''
    /* Until when to keep trying every few milliseconds: just after an older one agreed to let go. */
    let quickUntil = 0
    const again = () => setTimeout(attempt, Date.now() < quickUntil ? QUICK_MS : RETRY_MS).unref()
    attempt = () => {
      /* A newer Inspeck is taking the port over: it's its, even if it's free this instant. */
      if (claimedByNewer(version)) {
        resolve(false)
        if (standby) again()
        return
      }
      const onError = (err: NodeJS.ErrnoException) => {
        /* This try is over: left attached, one would pile up with every retry for as long as a chat waits. */
        server.off('listening', onListening)
        if (err.code !== 'EADDRINUSE') { log(`Could not listen on ${PORT}: ${err.message}`); portState.owner = 'other'; resolve(false); return }
        void onPort().then(async there => {
          const owner = there?.inspeck ? 'inspeck' : there ? 'other' : 'unknown'
          portState.owner = owner
          if (warned !== owner) {
            warned = owner
            log(owner === 'other'
              ? `Port ${PORT} is used by another program, not Inspeck. Pages can't reach Inspeck until it's free; or set INSPECK_PORT to another port.`
              : `Port ${PORT} is taken by another Claude session's Inspeck. Sharing its inbox.`)
          }
          if (standby) resolve(false)
          /* As new an Inspeck answers pages already: a chat's shares it; one only answering pages has no reason to stay. */
          if (there?.inspeck && !newer(version, there.version)) {
            if (!standby) { resolve(false); return }
            again()
            return
          }
          /* An older Inspeck on the port is asked to hand it over, once this one has said it's taking over; then
             it tries again at once, and every few milliseconds for a moment, so the port is never free for long. */
          if (there?.inspeck) {
            claim(version)
            if (await handover(version, there.version)) quickUntil = Date.now() + 2000
          }
          /* Nobody answering (one going, another arriving) or another program: try again; only answering pages,
             it doesn't give up while an older one, or nothing, is in its way. */
          again()
        })
      }
      const onListening = () => {
        server.off('error', onError)
        portState.owner = 'me'
        log(`Listening for comments on http://127.0.0.1:${PORT}`)
        resolve(true)
      }
      server.once('error', onError)
      server.listen(PORT, '127.0.0.1', onListening)
    }
    attempt()
  })
}
