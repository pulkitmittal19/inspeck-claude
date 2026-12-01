/* Live-site comments, from the developer's side.
 *
 * Reviewers comment on the person's deployed site (the live widget, kept by Inspeck's comment service at
 * api.inspeck.in). This side holds the project's owner key and does three things with it: says which addresses
 * show comments, switches one on or off, and reads the comments so Claude can summarise them. It never writes a
 * comment, replies, resolves or deletes one: people do that on the site.
 *
 * Nothing here runs when a chat starts: only when a comment tool or the Settings row asks. Every call to the
 * service gives up after 8 seconds and says so plainly.
 *
 * Kept in ~/.inspeck/cloud.json (only this person may read it), one entry per project folder:
 *   { "/Users/me/app": { project, ownerKey, api, created, sites: { "https://staging.app.com": true }, lastRead } }
 * The key is the project's: anyone holding it can switch its addresses. It never leaves this machine except to
 * the service, and is never shown to a page or to Claude. */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { HOME } from './store.js'
import { real } from './sessions.js'

export const API = (process.env.INSPECK_CLOUD_URL || 'https://api.inspeck.in').replace(/\/+$/, '')
const FILE = join(HOME, 'cloud.json')
const TIMEOUT_MS = 8000

export interface Linked {
  project: string
  ownerKey: string
  api: string
  created: string
  /** Addresses switched on (as this machine set them: only this key can change them). */
  sites: Record<string, boolean>
  /** When Claude last read the comments: newer ones are marked new. */
  lastRead?: string
}

/** A comment as the service keeps it (cloud/src/schema.ts). */
export interface LiveComment {
  id: string
  page: string
  url: string
  element: { selector: string; tag: string; text?: string; part?: 'words'; cue?: string; name?: string }
  group?: Array<{ selector: string; tag?: string; name?: string; text?: string; cue?: string }>
  status: 'open' | 'resolved'
  messages: Array<{ id: string; by: { id: string; name: string }; text: string; at: string; seen: { w: number; h: number; dpr: number; browser: string }; deleted?: true }>
}

/* ---------------- the key file ---------------- */

/** The project a folder belongs to: the top of its git checkout (a worktree is its own), else the folder. */
export function rootOf(cwd: string): string {
  const start = real(cwd)
  for (let d = start; ; d = dirname(d)) {
    try { statSync(join(d, '.git')); return d } catch { /* keep going up */ }
    if (dirname(d) === d) return start
  }
}

function readAll(): Record<string, Linked> {
  try { return JSON.parse(readFileSync(FILE, 'utf8')) } catch { return {} }
}

function writeAll(all: Record<string, Linked>): void {
  mkdirSync(HOME, { recursive: true, mode: 0o700 })
  const tmp = `${FILE}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, FILE)
}

/** Where a folder's entry is kept. In a git checkout, its top. Outside one, a project has no clear top, and an app
    is often served from a folder inside it (site/, dist/, public/) while the chat that set comments up ran in the
    project's own folder: so the nearest folder above with an entry, short of the home folder. */
function keyOf(all: Record<string, Linked>, cwd: string): string {
  const root = rootOf(cwd)
  if (existsSync(join(root, '.git'))) return root
  const home = homedir()
  for (let d = root; d !== home && dirname(d) !== d; d = dirname(d)) if (all[d]) return d
  return root
}

/** This project's live comments, if they were ever set up from this machine. */
/** The folder whose entry holds this project: a localhost page's own comment line names it, so another copy of the
    repo, or a chat that set comments up from a folder above, still finds the setup. */
export function folderOfProject(project: string): string | null {
  const all = readAll()
  return Object.keys(all).find(k => all[k].project === project) ?? null
}

export function linked(cwd: string): Linked | null {
  const all = readAll()
  return all[keyOf(all, cwd)] ?? null
}

function update(cwd: string, fn: (l: Linked) => void): Linked {
  const all = readAll()
  const l = all[keyOf(all, cwd)]
  if (!l) throw new CloudError('Live comments aren’t set up for this project yet.')
  fn(l)
  writeAll(all)
  return l
}

/* ---------------- the service ---------------- */

export class CloudError extends Error {}

async function call<T>(api: string, method: string, path: string, key?: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${api}${path}`, {
      method,
      headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new CloudError(`Inspeck’s comment service (${new URL(api).host}) didn’t answer. Check the connection and try again.`)
  }
  const data = await res.json().catch(() => null) as (T & { error?: string }) | null
  if (!res.ok) throw new CloudError(data?.error ?? `Inspeck’s comment service answered ${res.status}.`)
  return data as T
}

const owner = <T>(l: Linked, method: string, path: string, body?: unknown) =>
  call<T>(l.api, method, `/v1/p/${l.project}/owner${path}`, l.ownerKey, body)

/** An address as browsers send it (scheme, host, port), or null. */
export function originOf(address: string): string | null {
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(address) ? address : `https://${address}`)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin.toLowerCase() : null
  } catch { return null }
}

/** Switch comments on at an address, making the project first if this folder has none. */
export async function switchOn(cwd: string, address: string): Promise<{ l: Linked; origin: string; made: boolean }> {
  const origin = originOf(address)
  if (!origin) throw new CloudError(`“${address}” isn’t a web address. Give one like https://staging.example.com.`)
  let l = linked(cwd)
  let made = false
  if (!l) {
    const p = await call<{ project: string; ownerKey: string }>(API, 'POST', '/v1/projects')
    const all = readAll()
    l = { project: p.project, ownerKey: p.ownerKey, api: API, created: new Date().toISOString(), sites: {} }
    all[rootOf(cwd)] = l
    writeAll(all)
    made = true
  }
  const { origins } = await owner<{ origins: Record<string, boolean> }>(l, 'PUT', '/origins', { origin, on: true })
  return { l: update(cwd, x => { x.sites = origins }), origin, made }
}

/** Switch comments off at an address: the comment option leaves open pages there at once. */
export async function switchOff(cwd: string, address: string): Promise<Linked> {
  const origin = originOf(address)
  const l = linked(cwd)
  if (!l) throw new CloudError('Live comments aren’t set up for this project.')
  if (!origin) throw new CloudError(`“${address}” isn’t a web address.`)
  const { origins } = await owner<{ origins: Record<string, boolean> }>(l, 'PUT', '/origins', { origin, on: false })
  return update(cwd, x => { x.sites = origins })
}

/** Every comment on the project, and when Claude last read them (newer ones are new). Reading moves that mark. */
export async function readComments(cwd: string): Promise<{ l: Linked; comments: LiveComment[]; since?: string }> {
  const l = linked(cwd)
  if (!l) throw new CloudError('Live comments aren’t set up for this project.')
  const [comments, overview] = await Promise.all([
    owner<LiveComment[]>(l, 'GET', '/comments'),
    owner<{ origins: Record<string, boolean> }>(l, 'GET', ''),
  ])
  const since = l.lastRead
  const kept = update(cwd, x => { x.lastRead = new Date().toISOString(); x.sites = overview.origins })
  return { l: kept, comments, since }
}

/** The one line the app's HTML needs, for this project. */
export const scriptLine = (l: Linked) => `<script src="${l.api}/live.js" data-project="${l.project}" async></script>`

/* ---------------- what Claude reads ---------------- */

const label = (c: LiveComment) => {
  const e = c.element
  const words = e.text ? ` “${e.text}${e.text.length >= 20 ? '…' : ''}”` : ''
  const cue = !e.text && e.cue ? ` labelled “${e.cue}”` : ''
  const area = c.group?.length ? ` (an area: ${c.group.length} element${c.group.length === 1 ? '' : 's'})` : ''
  return `${e.part === 'words' ? 'the words' : e.tag}${words}${cue}${area}  ·  ${e.selector}`
}

/** Comments grouped by page, open first; resolved ones only when asked. Reviewer text is quoted, never bare. */
export function renderComments(all: LiveComment[], { since, resolved = false, page }: { since?: string; resolved?: boolean; page?: string } = {}): string {
  const shown = all
    .filter(c => (resolved || c.status === 'open') && (!page || c.page === page))
    .sort((a, b) => a.page.localeCompare(b.page) || (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1) || a.messages[0].at.localeCompare(b.messages[0].at))
  if (!shown.length) return page ? `No ${resolved ? '' : 'open '}comments on ${page}.` : `No ${resolved ? '' : 'open '}comments.`
  const isNew = (c: LiveComment) => !!since && c.messages.some(m => m.at > since)
  const quote = (t: string) => JSON.stringify(t.length > 600 ? `${t.slice(0, 600)}…` : t)
  const out: string[] = []
  let at = ''
  for (const c of shown) {
    if (c.page !== at) { at = c.page; out.push(`\n## ${c.page}`) }
    const [first, ...replies] = c.messages
    const where = `${first.seen.browser} · ${first.seen.w}×${first.seen.h}`
    out.push([
      `- ${c.status === 'open' ? 'Open' : 'Resolved'}${isNew(c) ? ' · new' : ''} · on ${label(c)}`,
      `  ${first.by.name} (${where}): ${first.deleted ? '(deleted)' : quote(first.text)}`,
      ...replies.map(m => `    ↳ ${m.by.name}: ${quote(m.text)}`),
    ].join('\n'))
  }
  return out.join('\n').trim()
}
