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

/**
 * The page a comment belongs to: the path, with no query, no #anchor and no trailing slash. A hash route
 * (`#/settings`) is a page of its own. So /pricing and /pricing?utm=x are one page; /pricing and /changelog never mix.
 */
export function pageKey(loc: Location = location): string {
  const path = loc.pathname.replace(/\/+$/, '') || '/'
  return /^#!?\//.test(loc.hash) ? path + loc.hash.replace(/[?].*$/, '') : path
}

/** This browser's own memory for the widget: its name, the button's place. Never throws (private windows). */
const PREFIX = 'inspeck-live:'
export const local = {
  get(key: string): string | null { try { return localStorage.getItem(PREFIX + key) } catch { return null } },
  set(key: string, value: string | null): void {
    try { value == null ? localStorage.removeItem(PREFIX + key) : localStorage.setItem(PREFIX + key, value) } catch { /* not kept */ }
  },
}
