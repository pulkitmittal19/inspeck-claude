/* What a reviewer's browser may send, checked before anything is kept. Everything from a visitor is untrusted:
 * shapes and sizes are bounded here, text stays plain text (the widget only ever shows it as text), and the
 * service makes every id and time itself. The shapes mirror the widget's CommentStore agreement
 * (widget/src/live/store.ts); the live tests send real widget calls through it. */
/* zod's small build: the same checks, a tenth of the size (the full build bundles every language's messages). */
import * as z from 'zod/mini'

/** Version of the agreement with the widget (store.ts CONTRACT): older widgets are refused. */
export const CONTRACT = 1

export const LIMITS = {
  text: 4000,
  name: 60,
  mentions: 20,
  /** One element's address, as JSON. */
  element: 8000,
  members: 30,
  messages: 200,
  comments: 2000,
  /** One request body. */
  body: 64 * 1024,
}

const id = z.string().check(z.regex(/^[\w-]{8,64}$/))
/* zod numbers already refuse Infinity and NaN. */
const finite = z.number()
const short = (n: number) => z.string().check(z.maxLength(n))
const between = (min: number, max: number) => z.string().check(z.minLength(min), z.maxLength(max))
const maybe = <T extends z.core.SomeType>(t: T) => z.optional(t)

/** You, as your browser says: a random id, the secret that proves it's you, and your name. */
export const Me = z.object({ id, secret: between(32, 128), name: z.string().check(z.trim(), z.minLength(1), z.maxLength(LIMITS.name)) })
export type Me = z.infer<typeof Me>

/** Just who you are, for changes that don't show your name (resolving, deleting). */
export const Who = z.pick(Me, { id: true, secret: true })

export const Seen = z.object({ w: finite, h: finite, dpr: finite, browser: short(40) })

const fits = (n: number) => (v: unknown) => JSON.stringify(v).length <= n

/** Where on the page: the element's address (selector plus what re-finds it), bounded as a whole. */
export const ElementAddress = z.looseObject({
  selector: between(1, 2000),
  tag: short(40),
  text: maybe(short(300)),
  within: maybe(short(2000)),
  anchor: maybe(short(2000)),
  part: maybe(z.literal('words')),
  cue: maybe(short(300)),
  name: maybe(short(300)),
  step: maybe(short(300)),
  row: maybe(short(300)),
  presses: maybe(z.array(short(80)).check(z.maxLength(10))),
}).check(z.refine(fits(LIMITS.element), 'That element’s address is too long.'))

export const AreaMember = z.object({
  selector: between(1, 2000),
  tag: maybe(short(40)),
  name: maybe(short(300)),
  text: maybe(short(300)),
  cue: maybe(short(300)),
})

const words = z.string().check(z.maxLength(LIMITS.text), z.refine(s => s.trim().length > 0, 'Write something first.'))
const mentions = z.array(id).check(z.maxLength(LIMITS.mentions))

export const NewComment = z.object({
  page: z.string().check(z.minLength(1), z.maxLength(500), z.startsWith('/')),
  url: z.url().check(z.maxLength(2000)),
  element: ElementAddress,
  group: maybe(z.array(AreaMember).check(z.maxLength(LIMITS.members))),
  at: z.object({ x: finite, y: finite }),
  rect: z.object({ x: finite, y: finite, w: finite, h: finite }),
  text: words,
  mentions,
})

/* ---------- the calls ---------- */

export const AddCall = z.object({ comment: NewComment, me: Me, seen: Seen })
export const ReplyCall = z.object({ text: words, mentions, me: Me, seen: Seen })
export const StatusCall = z.object({ status: z.enum(['open', 'resolved']), me: Who })
export const RemoveCall = z.object({ messageId: id, me: Who })

/** The owner (the developer's Claude): switch an address on or off. */
export const OriginCall = z.object({ origin: short(300), on: z.boolean() })
/** The owner: resolve or reopen. */
export const OwnerChange = z.object({ status: maybe(z.enum(['open', 'resolved'])) })

/* ---------- what's kept ---------- */

export interface Person { id: string; name: string }
export interface Message {
  id: string
  by: Person
  text: string
  mentions: string[]
  at: string
  seen: z.infer<typeof Seen>
  deleted?: true
}
export interface LiveComment {
  id: string
  page: string
  url: string
  element: z.infer<typeof ElementAddress>
  group?: z.infer<typeof AreaMember>[]
  at: { x: number; y: number }
  rect: { x: number; y: number; w: number; h: number }
  status: 'open' | 'resolved'
  messages: Message[]
}

/** The first problem in plain words, for the widget's toast. */
export function problem(err: z.core.$ZodError): string {
  const first = err.issues[0]
  if (!first) return 'That didn’t look right.'
  if (first.code === 'custom' || first.message.startsWith('Write') || first.message.startsWith('That')) return first.message
  const where = first.path.join('.')
  if (where.endsWith('name') && first.path[0] === 'me') return 'Your name needs 1 to 60 characters.'
  if (where === 'text' || where === 'comment.text') return `Keep it under ${LIMITS.text} characters.`
  return `That didn’t look right (${where || 'body'}).`
}

/**
 * An address as the browser sends it in Origin: scheme, host and port only, lowercase. Anything else (paths,
 * "null" from sandboxed frames) is refused.
 */
export function originOf(raw: string | null | undefined): string | null {
  if (!raw || raw === 'null') return null
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return u.origin.toLowerCase()
  } catch { return null }
}
