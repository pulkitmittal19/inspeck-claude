/* Where the live widget is running and what it may do there. It runs on a deployed site, so nothing here may
 * assume the Inspeck notes widget or its local server. Its names (global, element, storage) are its own, so the
 * two widgets never mistake each other's. */

declare const __INSPECK_VERSION__: string
export const VERSION = __INSPECK_VERSION__

/* Captured while the script runs; document.currentScript is null once anything async has run. */
const script = document.currentScript as HTMLScriptElement | null

/** The project these comments belong to (the line in the app's HTML carries it). */
export const PROJECT = script?.dataset.project ?? ''

/** `memory`: comments stay in this browser (our own test pages); otherwise Inspeck's comment service keeps them. */
export const STORE = script?.dataset.store ?? 'cloud'

/** Where comments are kept: the script's own origin unless the line names another. */
export const API = script?.dataset.api ?? (script?.src ? new URL(script.src).origin : '')

/** Addresses only a developer's machine or network has: the notes widget's ground, so this one stays off there
    (a local copy of the app would otherwise show both). Our own test pages say `data-dev` to run anyway. */
export function isLocal(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host === '' ||
    host.endsWith('.localhost') || host.endsWith('.test') || host.endsWith('.local') ||
    /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)
}
export const allowedHere = () => !!script?.hasAttribute('data-dev') || !isLocal(location.hostname)

/** One page however it's written: `/app`, `/app/` and `/app/index.html`. */
export const tidyPath = (path: string): string => path.replace(/\/index\.html?(?=$|#)/, '').replace(/\/+$/, '') || '/'

/**
 * The page a comment belongs to: the path, with no query, no #anchor and no trailing slash. A hash route
 * (`#/settings`) is a page of its own. So /pricing and /pricing?utm=x are one page; /pricing and /changelog never mix.
 */
export function pageKey(loc: Location = location): string {
  const path = tidyPath(loc.pathname)
  return /^#!?\//.test(loc.hash) ? path + loc.hash.replace(/[?].*$/, '') : path
}

/**
 * Where a comment was left, on the address this page is on: its path, query and #view (one HTML file can switch
 * views by `#name` or `?tab=`, all one page by pageKey), without a link-to-a-comment mark. Never another origin, so a
 * reviewer on staging stays on staging.
 */
export function addressOf(url: string): URL {
  const u = new URL(url, location.href)
  const to = new URL(`${location.origin}${u.pathname}${u.search}${u.hash}`)
  to.searchParams.delete('inspeck')
  if (/^#inspeck=/.test(to.hash)) to.hash = ''
  return to
}

/** A link that opens one comment: its address with ?inspeck=<id>, kept apart from the #view or #/route the app reads. */
export function linkTo(url: string, id: string): string {
  const u = addressOf(url)
  u.searchParams.set('inspeck', id)
  return u.href
}

/** The comment a link asked for (?inspeck=, or #inspeck= from older links), taken out of the address once read. */
export function linkedComment(): string | null {
  const q = new URLSearchParams(location.search).get('inspeck')
  if (q) { history.replaceState(history.state, '', addressOf(location.href).href) ; return q }
  const hash = /[#&]inspeck=([\w-]+)/.exec(location.hash)?.[1]
  if (hash) return hash
  /* An app that tidied its address before this ran: the one the page was loaded with still has it. */
  try { return new URL(performance.getEntriesByType('navigation')[0].name).searchParams.get('inspeck') } catch { return null }
}

/** This browser's own memory for the widget: its name, the button's place. Never throws (private windows). */
const PREFIX = 'inspeck-live:'
export const local = {
  get(key: string): string | null { try { return localStorage.getItem(PREFIX + key) } catch { return null } },
  set(key: string, value: string | null): void {
    try { value == null ? localStorage.removeItem(PREFIX + key) : localStorage.setItem(PREFIX + key, value) } catch { /* not kept */ }
  },
}
