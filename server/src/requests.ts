/* Asks from the page for the chat: today one, "set up comments on my live site" (the switch in Settings).
 * Kept apart from notes (inbox.json), so an older Inspeck never takes one for a note. The chat's watcher and
 * pending pick them up for the chat the page belongs to; one nobody picks up within a day is dropped.
 * Turning comments on always happens in the chat, where Claude checks the address and the person confirms it. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { HOME } from './store.js'
import type { Route } from './sessions.js'

export interface Ask { id: string; kind: 'comments-on'; page: string; to: Route; at: string }

const FILE = join(HOME, 'requests.json')
const KEEP_MS = 24 * 3600 * 1000

function readAll(): Ask[] {
  try {
    const all = JSON.parse(readFileSync(FILE, 'utf8')) as Ask[]
    return Array.isArray(all) ? all.filter(a => Date.now() - Date.parse(a.at) < KEEP_MS) : []
  } catch { return [] }
}

function writeAll(all: Ask[]): void {
  mkdirSync(HOME, { recursive: true, mode: 0o700 })
  const tmp = `${FILE}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(all, null, 2))
  renameSync(tmp, FILE)
}

/** The person asked, from a page: one ask per page and kind (asking twice doesn't ask twice). */
export function ask(page: string, to: Route): Ask {
  const all = readAll().filter(a => !(a.kind === 'comments-on' && a.page === page))
  const a: Ask = { id: randomUUID(), kind: 'comments-on', page, to, at: new Date().toISOString() }
  writeAll([...all, a])
  return a
}

/** Take the asks meant for this chat: they leave the file, so only one chat answers each. */
export function take(mine: (to: Route) => boolean): Ask[] {
  let all: Ask[]
  try { all = readAll() } catch { return [] }
  const taken = all.filter(a => mine(a.to))
  if (taken.length) writeAll(all.filter(a => !taken.includes(a)))
  return taken
}

/** What Claude reads for an ask. */
export function describe(a: Ask): string {
  return `The person clicked Set up in Claude under “Comments on your live site” in Inspeck’s settings (on ${a.page}). That click is their request to set it up: call comment_site with action status, then follow the inspeck skill’s Live comments section, which asks them one question here. Nothing is switched on until they answer it.`
}
