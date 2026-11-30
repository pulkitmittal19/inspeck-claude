/* Comments and where they're kept.
 *
 * `CommentStore` is the agreement between the live widget and Inspeck's comment service: what a comment is, and
 * the few things the widget asks of the service. The service (cloud/, next step) answers the same calls over the
 * network; until then, and in tests, `memoryStore` keeps comments in this browser and shares them between its tabs
 * (as the service shares them between people), so the whole reviewer experience can be tried before anything is
 * live. The widget only ever talks to a `CommentStore`, so swapping one for the other changes nothing else. */
import type { ElementAddress, PlaceOnPage } from '../core/address'

/** Version of this agreement; the service refuses calls from a widget that speaks an older one. */
export const CONTRACT = 1

/** Someone commenting: a random id made in their browser (the real identity) and the name they typed. */
export interface Person { id: string; name: string }

export interface Message {
  id: string
  by: Person
  text: string
  /** Ids of the people tagged with @, chosen from the list (not read back from the words). */
  mentions: string[]
  at: string
  /** The browser and screen it was written on, for whoever fixes it (shown on the time). */
  seen: { w: number; h: number; dpr: number; browser: string }
  /** The author removed it while replies followed: kept as "Comment deleted" so the replies keep their sense. */
  deleted?: true
}

export interface AreaMember { selector: string; tag?: string; name?: string; text?: string; cue?: string }

export interface LiveComment {
  id: string
  /** The page it's on (see pageKey): /pricing, /changelog, /#/settings. */
  page: string
  /** The full address it was written at, for context. */
  url: string
  /** What it's on: one element, or an area (`group`, with `element` the element holding it). */
  element: ElementAddress & { name?: string }
  group?: AreaMember[]
  at: PlaceOnPage['at']
  rect: PlaceOnPage['rect']
  status: 'open' | 'resolved'
  /** Marked fixed by the site's developer (through Claude): live after their next deploy. */
  fixed?: { at: string }
  /** The comment first, then its replies. */
  messages: Message[]
}

export interface NewComment {
  page: string
  url: string
  element: LiveComment['element']
  group?: AreaMember[]
  at: LiveComment['at']
  rect: LiveComment['rect']
  text: string
  mentions: string[]
}

export interface CommentStore {
  /** Every comment on the project, all pages (the widget filters by page). */
  list(): Promise<LiveComment[]>
  add(c: NewComment, me: Me): Promise<LiveComment>
  reply(id: string, text: string, mentions: string[], me: Me): Promise<LiveComment>
  setStatus(id: string, status: LiveComment['status'], me: Me): Promise<LiveComment>
  /** Remove one of your own messages (the first one too: the thread stays if others replied). */
  remove(id: string, messageId: string, me: Me): Promise<LiveComment | null>
  /** Someone else changed something: called with the new list. Returns a function that stops listening. */
  watch(onChange: (all: LiveComment[]) => void): () => void
}

/** You, in this browser: your id, the secret that proves a message is yours, and your name once given. */
export interface Me extends Person { secret: string }

export const seenHere = (): Message['seen'] => ({
  w: innerWidth, h: innerHeight, dpr: Math.round(devicePixelRatio * 100) / 100,
  browser: (/(Firefox|Edg|Chrome|Safari)\/(\d+)/.exec(navigator.userAgent) ?? []).slice(1, 3).join(' ').replace('Edg', 'Edge') || 'Browser',
})

/** A random id. randomUUID exists only on https pages; a staging site on plain http gets the same from getRandomValues. */
export const newId = (): string => crypto.randomUUID?.() ??
  [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')

/* ---------- the stand-in: this browser, shared between its tabs ---------- */

interface Saved { comments: LiveComment[]; secrets: Record<string, string> }

/** Comments kept in this browser under `key`, shared live between its tabs. */
export function memoryStore(key: string): CommentStore {
  const storageKey = `inspeck-live:store:${key}`
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(storageKey) : null
  let memory: Saved = { comments: [], secrets: {} }
  const load = (): Saved => { try { return JSON.parse(localStorage.getItem(storageKey) ?? 'null') ?? memory } catch { return memory } }
  const save = (s: Saved) => { memory = s; try { localStorage.setItem(storageKey, JSON.stringify(s)) } catch { /* memory only */ }; channel?.postMessage('changed') }
  const change = (id: string, fn: (c: LiveComment, s: Saved) => LiveComment | null): LiveComment | null => {
    const s = load()
    const i = s.comments.findIndex(c => c.id === id)
    if (i < 0) throw new Error('That comment is gone.')
    const next = fn(structuredClone(s.comments[i]), s)
    if (next) s.comments[i] = next; else s.comments.splice(i, 1)
    save(s)
    return next
  }
  const message = (text: string, mentions: string[], me: Me): Message =>
    ({ id: newId(), by: { id: me.id, name: me.name }, text, mentions, at: new Date().toISOString(), seen: seenHere() })

  return {
    async list() { return load().comments },
    async add(n, me) {
      const s = load()
      s.secrets[me.id] = me.secret
      const c: LiveComment = { id: newId(), page: n.page, url: n.url, element: n.element, ...(n.group ? { group: n.group } : {}), at: n.at, rect: n.rect, status: 'open', messages: [message(n.text, n.mentions, me)] }
      s.comments.push(c)
      save(s)
      return c
    },
    async reply(id, text, mentions, me) {
      return change(id, c => { c.messages.push(message(text, mentions, me)); return c })!
    },
    async setStatus(id, status) {
      return change(id, c => { c.status = status; return c })!
    },
    async remove(id, messageId, me) {
      return change(id, (c, s) => {
        const m = c.messages.find(x => x.id === messageId)
        if (!m || m.by.id !== me.id || s.secrets[me.id] !== me.secret) throw new Error('Only the person who wrote it can delete it.')
        if (c.messages[0] === m) {
          if (c.messages.length === 1) return null
          m.deleted = true; m.text = ''; m.mentions = []
          return c
        }
        c.messages = c.messages.filter(x => x !== m)
        return c
      })
    },
    watch(onChange) {
      const fire = () => onChange(load().comments)
      const onStorage = (e: StorageEvent) => { if (e.key === storageKey) fire() }
      channel?.addEventListener('message', fire)
      addEventListener('storage', onStorage)
      return () => { channel?.removeEventListener('message', fire); removeEventListener('storage', onStorage) }
    },
  }
}
