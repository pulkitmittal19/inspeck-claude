/* Comments kept by Inspeck's comment service (cloud/), shared with everyone on the site as they're written.
 *
 * The same CommentStore the widget already uses, over the network: plain fetches for each change, one WebSocket
 * for everyone else's changes. Bodies go as text/plain JSON so the browser sends them without a preflight, and
 * every call says which version of the agreement it speaks. Failures come back as the service's own plain words
 * (the widget shows them in its toast). */
import { CONTRACT, type CommentStore, type LiveComment, type Me, seenHere } from './store'

export interface CloudStore extends CommentStore {
  /** Is the comment option on at this address? Asked once, before anything shows. */
  isOn(): Promise<boolean>
  /** Called once if the owner switches this address off while the page is open. */
  onOff: (() => void) | null
}

export const OFFLINE = 'Couldn’t reach Inspeck’s comments. Check your connection and try again.'
const who = (me: Me) => ({ id: me.id, secret: me.secret, name: me.name })

export function cloudStore(api: string, project: string): CloudStore {
  const base = `${api.replace(/\/+$/, '')}/v1/p/${encodeURIComponent(project)}`
  let all: LiveComment[] = []
  let listener: ((all: LiveComment[]) => void) | null = null

  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let res: Response
    try {
      res = await fetch(`${base}${path}?v=${CONTRACT}`, {
        method, credentials: 'omit', signal: AbortSignal.timeout(10_000),
        ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'text/plain;charset=UTF-8' } }),
      })
    } catch { throw new Error(OFFLINE) }
    const data = await res.json().catch(() => null) as (T & { error?: string }) | null
    /* With its status, so a reply to a comment deleted meanwhile (404) can say so. */
    if (!res.ok) throw Object.assign(new Error(data?.error ?? OFFLINE), { status: res.status })
    return data as T
  }

  /** Take a changed comment into the list everyone shares (null with its id: it's gone). */
  function take(c: LiveComment | null, id?: string): void {
    const gone = c?.id ?? id
    all = all.filter(x => x.id !== gone)
    if (c) all.push(c)
    listener?.(all)
  }

  const store: CloudStore = {
    onOff: null,
    async isOn() { return (await call<{ on: boolean }>('GET', '/state')).on },
    async list() { all = await call<LiveComment[]>('GET', '/comments'); return all },
    async add(n, me) { const c = await call<LiveComment>('POST', '/comments', { comment: n, me: who(me), seen: seenHere() }); take(c); return c },
    async reply(id, text, mentions, me) {
      const c = await call<LiveComment>('POST', `/comments/${id}/replies`, { text, mentions, me: who(me), seen: seenHere() }); take(c); return c
    },
    async setStatus(id, status, me) { const c = await call<LiveComment>('POST', `/comments/${id}/status`, { status, me: who(me) }); take(c); return c },
    async remove(id, messageId, me) {
      const c = await call<LiveComment | null>('POST', `/comments/${id}/remove`, { messageId, me: who(me) }); take(c, id); return c
    },
    watch(onChange) {
      listener = onChange
      return live()
    },
  }

  /** Everyone else's changes, as they happen; back with the latest list after any drop, waiting longer each time. */
  function live(): () => void {
    let socket: WebSocket | null = null
    let wait = 1000
    let retry = 0, ping = 0
    let stopped = false, again = false
    const open = () => {
      if (stopped) return
      socket = new WebSocket(`${base.replace(/^http/, 'ws')}/live?v=${CONTRACT}`)
      socket.onopen = () => {
        wait = 1000
        /* Back after a drop: take anything missed while away (the first list is the widget's own). */
        if (again) void store.list().then(list => listener?.(list), () => {})
        again = true
        ping = window.setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send('ping'), 50_000)
      }
      socket.onmessage = e => {
        if (e.data === 'pong') return
        let msg: { type: string; comment?: LiveComment; id?: string }
        try { msg = JSON.parse(e.data) } catch { return }
        if (msg.type === 'comment' && msg.comment) take(msg.comment)
        else if (msg.type === 'gone' && msg.id) take(null, msg.id)
        else if (msg.type === 'reset') { all = []; listener?.(all) }
        else if (msg.type === 'off') { stop(); store.onOff?.() }
      }
      socket.onclose = e => {
        clearInterval(ping)
        if (stopped) return
        if (e.code === 4003) { stop(); store.onOff?.(); return }
        retry = window.setTimeout(open, wait)
        wait = Math.min(wait * 2, 30_000)
      }
    }
    const stop = () => {
      stopped = true
      clearTimeout(retry); clearInterval(ping)
      if (socket && socket.readyState <= WebSocket.OPEN) socket.close(1000)
      socket = null
    }
    open()
    return stop
  }

  return store
}
