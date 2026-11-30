/* One project: its comments, the addresses where they show, its owner key, and everyone watching it live.
 *
 * A Durable Object runs one call at a time, so each change reads, checks and writes without racing another.
 * Kept (SQLite-backed storage):
 *   cfg            { ownerHash, origins: { "https://staging.app.com": true }, created }
 *   c:<id>         one comment with its replies
 *   who:<id>       sha-256 of a reviewer's browser secret, set on their first comment (proves later edits are theirs)
 * Live: browsers hold a WebSocket each, tagged with their address; the object can sleep between changes
 * (hibernation), and ping/pong is answered without waking it. */
import { DurableObject } from 'cloudflare:workers'
import type * as z from 'zod/mini'
import { AddCall, LIMITS, type LiveComment, type Message, OwnerChange, RemoveCall, ReplyCall, StatusCall, problem, type Me } from './schema'
import { hash, newId, same } from './util'

interface Config { ownerHash: string; origins: Record<string, boolean>; created: string }

/** What a call gives back: a value, or a refusal in plain words with its HTTP status. */
export type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string }
const yes = <T>(value: T): Result<T> => ({ ok: true, value })
const no = (status: number, error: string): Result<never> => ({ ok: false, status, error })

const GONE = no(404, 'That comment is gone.')
const OFF = no(403, 'Comments are off for this address.')

export class Project extends DurableObject {
  private cfg: Config | null | undefined

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  private async config(): Promise<Config | null> {
    if (this.cfg === undefined) this.cfg = (await this.ctx.storage.get<Config>('cfg')) ?? null
    return this.cfg
  }

  /** Made once, by the Worker, right after it picks a new project id. */
  async init(ownerHash: string): Promise<boolean> {
    if (await this.config()) return false
    this.cfg = { ownerHash, origins: {}, created: new Date().toISOString() }
    await this.ctx.storage.put('cfg', this.cfg)
    return true
  }

  /** Is the comment option on at this address? (Unknown projects are simply off.) */
  async isOn(origin: string): Promise<boolean> {
    return !!(await this.config())?.origins[origin]
  }

  /* ---------- reviewers (only from an address that's on) ---------- */

  async list(origin: string): Promise<Result<LiveComment[]>> {
    if (!(await this.isOn(origin))) return OFF
    return yes(await this.all())
  }

  async add(origin: string, body: unknown): Promise<Result<LiveComment>> {
    if (!(await this.isOn(origin))) return OFF
    const call = parse(AddCall, body)
    if (!call.ok) return call
    const { comment: n, me, seen } = call.value
    if (!(await this.isThem(me))) return notThem
    const count = (await this.ctx.storage.list({ prefix: 'c:', limit: LIMITS.comments })).size
    if (count >= LIMITS.comments) return no(409, 'This site has as many comments as Inspeck keeps. Ask its team to clear resolved ones.')
    const c: LiveComment = {
      id: newId(), page: n.page, url: n.url, element: n.element, ...(n.group ? { group: n.group } : {}),
      at: n.at, rect: n.rect, status: 'open', messages: [message(n.text, n.mentions, me, seen)],
    }
    await this.save(c)
    return yes(c)
  }

  async reply(origin: string, commentId: string, body: unknown): Promise<Result<LiveComment>> {
    if (!(await this.isOn(origin))) return OFF
    const call = parse(ReplyCall, body)
    if (!call.ok) return call
    const { text, mentions, me, seen } = call.value
    if (!(await this.isThem(me))) return notThem
    const c = await this.one(commentId)
    if (!c) return GONE
    if (c.messages.length >= LIMITS.messages) return no(409, 'This thread is full. Start a new comment.')
    c.messages.push(message(text, mentions, me, seen))
    await this.save(c)
    return yes(c)
  }

  /** Resolve or reopen: anyone commenting may, as in any shared review. */
  async setStatus(origin: string, commentId: string, body: unknown): Promise<Result<LiveComment>> {
    if (!(await this.isOn(origin))) return OFF
    const call = parse(StatusCall, body)
    if (!call.ok) return call
    if (!(await this.isThem(call.value.me))) return notThem
    const c = await this.one(commentId)
    if (!c) return GONE
    c.status = call.value.status
    await this.save(c)
    return yes(c)
  }

  /** Remove one of your own messages. The first one with replies after it stays as "Comment deleted". */
  async remove(origin: string, commentId: string, body: unknown): Promise<Result<LiveComment | null>> {
    if (!(await this.isOn(origin))) return OFF
    const call = parse(RemoveCall, body)
    if (!call.ok) return call
    const { messageId, me } = call.value
    const c = await this.one(commentId)
    if (!c) return GONE
    const m = c.messages.find(x => x.id === messageId)
    if (!m) return no(404, 'That message is gone.')
    if (m.by.id !== me.id || !(await this.isThem(me, false))) return no(403, 'Only the person who wrote it can delete it.')
    if (c.messages[0] === m) {
      if (c.messages.length === 1) { await this.drop(c.id); return yes(null) }
      m.deleted = true; m.text = ''; m.mentions = []
    } else {
      c.messages = c.messages.filter(x => x !== m)
    }
    await this.save(c)
    return yes(c)
  }

  /* ---------- the owner (the developer's Claude, with the owner key) ---------- */

  async isOwner(key: string): Promise<boolean> {
    const cfg = await this.config()
    return !!cfg && same(cfg.ownerHash, await hash(key))
  }

  async overview(): Promise<{ origins: Record<string, boolean>; comments: number; open: number; created: string }> {
    const cfg = (await this.config())!
    const all = await this.all()
    return { origins: cfg.origins, comments: all.length, open: all.filter(c => c.status === 'open').length, created: cfg.created }
  }

  async setOrigin(origin: string, on: boolean): Promise<Record<string, boolean>> {
    const cfg = (await this.config())!
    if (on) cfg.origins[origin] = true
    else delete cfg.origins[origin]
    await this.ctx.storage.put('cfg', cfg)
    /* Switched off: everyone watching from there is told at once (the close itself can take a while to land). */
    if (!on) for (const ws of this.ctx.getWebSockets(origin)) { try { ws.send('{"type":"off"}'); ws.close(4003, 'Comments are off for this address.') } catch { /* gone */ } }
    return cfg.origins
  }

  async everything(): Promise<LiveComment[]> { return this.all() }

  async ownerChange(commentId: string, body: unknown): Promise<Result<LiveComment>> {
    const call = parse(OwnerChange, body)
    if (!call.ok) return call
    const c = await this.one(commentId)
    if (!c) return GONE
    if (call.value.status) c.status = call.value.status
    if (call.value.fixed === true) c.fixed = { at: new Date().toISOString() }
    if (call.value.fixed === false) delete c.fixed
    await this.save(c)
    return yes(c)
  }

  async ownerDelete(commentId: string): Promise<boolean> {
    if (!(await this.one(commentId))) return false
    await this.drop(commentId)
    return true
  }

  async deleteAll(): Promise<number> {
    const keys = [...(await this.ctx.storage.list({ prefix: 'c:' })).keys()]
    for (let i = 0; i < keys.length; i += 128) await this.ctx.storage.delete(keys.slice(i, i + 128))
    this.broadcast({ type: 'reset' })
    return keys.length
  }

  /* ---------- live ---------- */

  /** A browser asking to watch (the Worker checked its address is on and passes it here). */
  async fetch(req: Request): Promise<Response> {
    const origin = req.headers.get('x-inspeck-origin') ?? ''
    if (req.headers.get('upgrade') !== 'websocket' || !(await this.isOn(origin))) return new Response(null, { status: 403 })
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1], [origin])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  async webSocketMessage(): Promise<void> { /* browsers only listen; ping is answered without waking */ }
  async webSocketClose(ws: WebSocket, code: number): Promise<void> { try { ws.close(code === 1005 ? 1000 : code) } catch { /* already closed */ } }

  private broadcast(msg: { type: 'comment'; comment: LiveComment } | { type: 'gone'; id: string } | { type: 'reset' }): void {
    const text = JSON.stringify(msg)
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(text) } catch { /* closing */ } }
  }

  /* ---------- keeping ---------- */

  private async all(): Promise<LiveComment[]> {
    return [...(await this.ctx.storage.list<LiveComment>({ prefix: 'c:' })).values()]
  }
  private one(id: string): Promise<LiveComment | undefined> { return this.ctx.storage.get<LiveComment>(`c:${id}`) }
  private async save(c: LiveComment): Promise<void> {
    await this.ctx.storage.put(`c:${c.id}`, c)
    this.broadcast({ type: 'comment', comment: c })
  }
  private async drop(id: string): Promise<void> {
    await this.ctx.storage.delete(`c:${id}`)
    this.broadcast({ type: 'gone', id })
  }

  /** The browser secret matches the one this id first came with (kept from its first comment, when `remember`). */
  private async isThem(me: Pick<Me, 'id' | 'secret'>, remember = true): Promise<boolean> {
    const key = `who:${me.id}`
    const h = await hash(me.secret)
    const known = await this.ctx.storage.get<string>(key)
    if (known) return same(known, h)
    if (remember) await this.ctx.storage.put(key, h)
    return remember
  }
}

const notThem = no(403, 'This browser’s Inspeck id doesn’t match. Reload the page and try again.')

function parse<T>(schema: z.ZodMiniType<T>, body: unknown): Result<T> {
  const r = schema.safeParse(body)
  return r.success ? yes(r.data) : no(400, problem(r.error))
}

function message(text: string, mentions: string[], me: Me, seen: Message['seen']): Message {
  return { id: newId(), by: { id: me.id, name: me.name.trim() }, text, mentions: [...new Set(mentions)], at: new Date().toISOString(), seen }
}
