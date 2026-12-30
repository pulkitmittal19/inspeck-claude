import type { SourceAt } from './source'
/* Talking to the Inspeck server that served this script. */
import { pageHref, SERVER, TAB_ID, VERSION } from './env'
import { nativeFetch } from './native'

/** `class`: the utility classes that set it (Tailwind's), and where they are when not on the element. */
export interface CssLine { property: string; value: string; resolved?: string; class?: string }

export interface NoteIn {
  note: string
  page: string
  /** Wait on the page until the person sends it, rather than go to Claude now. */
  held?: boolean
  element: { selector: string; tag: string; text?: string; trail?: string[]; name?: string; within?: string; anchor?: string; part?: 'words'; cue?: string }
  at: { x: number; y: number }
  rect: { x: number; y: number; w: number; h: number }
  css: CssLine[]
  /** A note on a dragged area: the elements inside it, none for empty space. */
  group?: GroupMember[]
  /** Where it's written in the code, nearest first. */
  source?: SourceAt[]
}

export interface GroupMember { selector: string; tag?: string; name?: string; text?: string; cue?: string; source?: SourceAt }

export interface Note {
  id: string
  n: number
  note: string
  page: string
  status: 'new' | 'seen' | 'resolved' | 'dismissed'
  element: NoteIn['element']
  at?: { x: number; y: number }
  rect?: NoteIn['rect']
  group?: GroupMember[]
  createdAt: string
  /** Waiting on the page to be sent. */
  held?: boolean
}

export class ApiError extends Error {}

/* A page open since before Inspeck updated runs the old widget against a newer server: said once. An older
   server (a newer one has gone, and an older chat's answers again) isn't a reason to change anything. */
let outdated: ((version: string) => void) | null = null
export const onServerUpdated = (fn: (version: string) => void) => { outdated = fn }
const newer = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
const checkVersion = (res: Response) => {
  const theirs = res.headers.get('x-inspeck-version')
  if (theirs && newer(theirs, VERSION) && outdated) { outdated(theirs); outdated = null }
}

/* What the person sees whenever Inspeck doesn't answer. */
export const CANT_REACH = 'Can’t reach Inspeck. Open a Claude chat, then try again: your note stays here.'
/* Past the slowest real answer (a stylesheet fetched for the page, 8 s at most). An Inspeck that's frozen, rather
   than gone, accepts a call and never answers: without a limit a note would say nothing and stay "sending" for good. */
const CALL_LIMIT_MS = 15_000

export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await nativeFetch(`${SERVER}${path}`, {
      method,
      credentials: 'omit',
      /* Always fresh: on Back, a page's requests come from the cache while it loads, and Inspeck starts then. */
      cache: 'no-store',
      headers: { 'x-inspeck': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout?.(CALL_LIMIT_MS),
    })
  } catch {
    throw new ApiError(CANT_REACH)
  }
  checkVersion(res)
  const data = await res.json().catch(() => null) as ({ error?: string } & T) | null
  /* Inspeck always answers in JSON and says what's wrong. Anything else came from something in between (a dev
     server passing the call on, with Inspeck away), which for the person is the same as no answer. */
  if (!data || !res.ok) throw new ApiError(data?.error ?? (res.status >= 500 || res.ok ? CANT_REACH : `Inspeck answered ${res.status}`))
  return data
}

export const api = {
  async add(n: NoteIn): Promise<Note> {
    const r = await call<{ comment: Note }>('POST', '/comments', { ...n, tabId: TAB_ID, client: { name: 'widget', version: VERSION } })
    return r.comment
  },
  async list(page: string): Promise<Note[]> {
    const r = await call<{ comments: Note[] }>('GET', `/comments?page=${encodeURIComponent(page)}`)
    return r.comments
  },
  async edit(id: string, note: string): Promise<Note> {
    return (await call<{ comment: Note }>('PATCH', `/comments/${id}`, { note })).comment
  },
  /** Claude, from its own browser pane: send this tab's notes to my session. */
  async bind(token: string): Promise<{ project: string }> {
    return call<{ project: string }>('POST', '/bind', { tabId: TAB_ID, token })
  },
  async remove(id: string): Promise<void> {
    await call('DELETE', `/comments/${id}`)
  },
  /** Send the notes waiting on a page, or on a whole site. Returns how many went. */
  async sendHeld(where: { page: string } | { site: string }): Promise<number> {
    return (await call<{ sent: number }>('POST', '/comments/send', where)).sent
  },
  /** Whether the first-run tour has been seen on this machine, in any app. */
  async tourSeen(): Promise<boolean> {
    return (await call<{ seen: boolean }>('GET', '/tour')).seen
  },
  async markTourSeen(): Promise<void> {
    await call('POST', '/tour', {})
  },
  /** Whether this machine can turn speech into text for notes (a Mac on macOS 26+). */
  async voice(): Promise<{ available: boolean; reason?: string }> {
    return call('GET', '/voice')
  },
  /** Have a listener ready for the next press of the mic (the mic itself stays closed). */
  async warmVoice(): Promise<void> {
    await call('POST', '/voice/warm', {})
  },
  /** Finish listening: the last words settle, then the session sends done. */
  async stopVoice(): Promise<void> {
    await call('POST', '/voice/stop', {})
  },
  /** A stylesheet the page can't read itself (another server's, without CORS), fetched by the plugin. */
  async css(href: string): Promise<string> {
    return (await call<{ css: string }>('GET', `/css?url=${encodeURIComponent(href)}`)).css
  },
  /** Settings kept by the plugin, so they follow you to every app and browser. */
  async settings(): Promise<Record<string, unknown>> {
    return call<Record<string, unknown>>('GET', '/settings')
  },
  /** Whether a note from this tab would reach a Claude chat that's listening right now. */
  async listening(): Promise<boolean> {
    const q = new URLSearchParams({ page: pageHref(), tab: TAB_ID })
    return (await call<{ listening: boolean }>('GET', `/listening?${q}`)).listening
  },
  async saveSettings(settings: Record<string, unknown>): Promise<void> {
    await call('POST', '/settings', settings)
  },
}
