/* Comments on this page: the comment box, pins, threads, replies, @-tags.
 *
 * - Pins show only while Inspeck is open, each on its element (found again by core/refind, the notes widget's
 *   rules). A pin shows only while its element is on screen: a view the page has hidden (one HTML file with
 *   many views) or an element that's gone shows none, and the panel lists those apart. Never on something else.
 * - The comment box asks only for the comment; the first time, Post moves on to one question, your name.
 * - A box holding unsent words never vanishes on a click elsewhere: it shakes, says so, and keeps them.
 * - Comments from other people come in as they're written (the store tells us).
 *
 * The router stops every event inside the widget at the window, so nothing here listens on its own elements:
 * the app hands each event to `handle`. */
import { append, clear, h, parentAcross, queryDeep } from '../core/dom'
import { actionOf } from '../core/router'
import { anchorOf, byWords, same } from '../core/refind'
import { nameOf as buttonName } from '../core/transient'
import { unionOf } from '../core/area'
import { cancelFrame, nextFrame } from '../core/frame'
import { cut, enter, leave, play } from '../core/anim'
import type { Chosen } from './app'
import { addressOf, linkTo, pageKey } from './env'
import { avatar, colorOf, letters, saveName } from './me'
import type { CommentStore, LiveComment, Me, Message } from './store'
import { ICONS, icon } from './icons'
import { OFFLINE } from './cloud'

export interface Comments {
  /** Pins show only while Inspeck is open. */
  setVisible(on: boolean): void
  /** Open the comment box on what was chosen. */
  compose(c: Chosen): void
  /** Something new is about to be chosen: false while unsent words hold the open box (it nudges instead). */
  release(): boolean
  /** An event inside the widget's UI; true when it was ours. */
  handle(e: Event): boolean
  /** Open a comment's thread (from a link, or the comments panel); waits for it if comments are still loading. */
  show(id: string): void
  /** Put away whatever is open, unsent words too. */
  close(): void
  /** Esc: the innermost thing open (a menu, then the card); false when nothing was. */
  escape(): boolean
  readonly all: LiveComment[]
  /** This page's key (see pageKey). */
  readonly page: string
  /** The thread showing, beside its pin or in the panel. */
  readonly thread: string | null
  /** Show a thread inside `slot` (the comments panel) instead of beside its pin; false when unsent words held it back. */
  showIn(id: string, slot: HTMLElement): boolean
  /** A message's words with its @-tags marked, for the panel's previews. */
  rich(m: Message, c: LiveComment): Array<string | HTMLElement>
  /** Its element is on screen now (this page's comments only), so it has a pin. */
  onScreen(id: string): boolean
  /** Resolve (with Undo) or reopen from the list. */
  quickStatus(id: string, status: 'open' | 'resolved'): void
  /** A comment box or a thread is showing. */
  readonly open: boolean
  destroy(): void
}

export interface CommentHooks {
  /** The comment box closed (posted or put away): back to picking. */
  done(): void
  /** Open comments on this page: for the button's count. */
  count(n: number): void
  /** A card opened or closed (the hint steps aside while one is open). */
  changed(): void
  /** The comments changed (someone else wrote, or you did): the panel redraws. */
  listed(): void
  /** A thread shown in the panel closed (resolved, deleted, put away): the panel goes back to its list. */
  back(): void
}

export const replies = (n: number) => `${n} ${n === 1 ? 'reply' : 'replies'}`
const AGO = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m`
  const hrs = Math.round(m / 60)
  return hrs < 24 ? `${hrs}h` : `${Math.round(hrs / 24)}d`
}

export function createComments(ui: HTMLElement, store: CommentStore, me: Me, hooks: CommentHooks): Comments {
  const pins = h('div', { class: 'pins' })
  const card = h('div', { class: 'card', hidden: true, role: 'dialog' })
  const mention = h('div', { class: 'menu mentions', hidden: true, role: 'listbox', 'aria-label': 'People' })
  const more = h('div', { class: 'menu compact', hidden: true, role: 'menu' })
  const toast = h('div', { class: 'toast', hidden: true, role: 'status' })
  /** A pin's first line, on hover. */
  const peek = h('div', { class: 'peek', hidden: true, 'aria-hidden': 'true' })
  ui.append(pins, peek, card, mention, more, toast)

  let all: LiveComment[] = []
  let page = pageKey()
  let visible = false
  let draft: { chosen: Chosen; text: string; step: 'text' | 'name'; name: string } | null = null
  /** A reply written before you've given a name: it waits while the name is asked, in the reply's place. */
  let asking: { text: string; name: string } | null = null
  let thread: string | null = null
  /** The open thread's element is still to be brought into view (see followThread), and when the thread opened. */
  let toReveal = false
  let openedAt = 0
  /** Where the thread shows: the card beside its pin, or a slot in the comments panel. */
  let box: HTMLElement = card
  let menu: { field: HTMLTextAreaElement; items: Array<{ id: string; name: string }>; i: number } | null = null
  /** Who was tagged from the @ list in the field being written, by id. */
  let tagged = new Map<string, string>()
  let raf = 0
  /** A thread asked for before the comments arrived (a link to one): opened once it's here. */
  let want: string | null = null

  /* ---------- the comments themselves ---------- */

  const here = () => all.filter(c => c.page === page)
  const find = (id: string) => all.find(c => c.id === id) ?? null

  function set(list: LiveComment[]): void {
    all = list
    const open = here().filter(c => c.status === 'open')
    hooks.count(open.length)
    drawPins()
    if (thread) { if (find(thread)) drawMessages(); else closeCard() }
    if (want && find(want)) { const id = want; want = null; showThread(id) }
    hooks.listed()
  }
  void store.list().then(set)
  const unwatch = store.watch(set)

  /* The page changed without a reload (an app's own navigation): its own comments. */
  const pageCheck = window.setInterval(() => { const now = pageKey(); if (now !== page) { page = now; closeCard(); set(all) } }, 500)

  /* ---------- finding each comment's element ---------- */

  const els = new Map<string, WeakRef<Element>>()
  const searched = new Map<string, number>()
  function elementOf(c: LiveComment): Element | null {
    const cached = els.get(c.id)?.deref()
    if (cached?.isConnected && same(c.element, cached)) return cached
    let el = queryDeep(c.element.selector)
    if (el && !same(c.element, el)) el = null
    if (!el) {
      const now = performance.now()
      if (now - (searched.get(c.id) ?? 0) >= 300) { searched.set(c.id, now); el = byWords(c.element) }
    }
    if (el) els.set(c.id, new WeakRef(el))
    return el
  }

  /** Where a comment's pin goes now (viewport), whether its element is drawn here, and the element the pin is on. */
  function placeOf(c: LiveComment): { x: number; y: number; found: boolean; el?: Element } {
    if (c.group) {
      const members = c.group.map(m => { const e = queryDeep(m.selector); return e && same(m, e) ? e : null }).filter((e): e is Element => !!e)
      const box = unionOf(members)
      if (box) return { x: box.right, y: box.top, found: true, el: members[0] }
    } else {
      const el = elementOf(c)
      if (el) {
        const a = anchorOf(el)
        if (a.visible) return { x: a.x, y: a.y, found: true, el }
      }
      /* In a menu that's closed now (most take it off the page): on the button that opens it, if that's the same
         button (its name as recorded), drawn here. */
      const opener = c.element.anchor ? queryDeep(c.element.anchor) : null
      const o = opener && anchorOf(opener)
      if (o?.visible && buttonName(opener!) === c.element.within?.split(' › ')[0]) return { x: o.x, y: o.y, found: true, el: opener! }
    }
    return { x: c.at.x - scrollX, y: c.at.y - scrollY, found: false }
  }

  /** The boxes that cut off what's inside them, around an element (a table's own scroll area, a card with overflow
      hidden), nearest first. Kept per element: they don't change as the page scrolls. */
  const clipsOf = (() => {
    let kept = new WeakMap<Element, Element[]>()
    /* A new width can change which boxes scroll (a phone layout): look again. */
    addEventListener('resize', () => { kept = new WeakMap() })
    return (el: Element): Element[] => {
      let list = kept.get(el)
      if (!list) {
        list = []
        for (let a = parentAcross(el); a && a !== document.body && a !== document.documentElement; a = parentAcross(a)) {
          const s = getComputedStyle(a)
          if (s.overflowX !== 'visible' || s.overflowY !== 'visible') list.push(a)
          /* Fixed on the screen: nothing around it cuts it off. */
          if (s.position === 'fixed') break
        }
        kept.set(el, list)
      }
      return list
    }
  })()

  /** The spot can be seen: inside every box that cuts off its element (2px of give for an element flush with one). */
  function inSight(el: Element, x: number, y: number): boolean {
    for (const a of clipsOf(el)) {
      const r = a.getBoundingClientRect()
      if (x < r.left - 2 || x > r.right + 2 || y < r.top - 2 || y > r.bottom + 2) return false
    }
    return true
  }

  /* ---------- pins ---------- */

  function drawPins(): void {
    clear(pins)
    cut(peek)
    if (!visible) { stop(); return }
    for (const c of here()) {
      if (c.status !== 'open') continue
      const first = c.messages[0]
      const n = c.messages.length
      pins.append(h('button', {
        class: 'pin', 'data-action': 'pin', 'data-id': c.id, hidden: true, 'aria-label': `Comment by ${first.by.name}${n > 1 ? `, ${replies(n - 1)}` : ''}`,
        style: `background:${colorOf(first.by.id)}`,
      }, letters(first.by.name)))
    }
    start()
  }

  /* Pins and the open card follow their element every frame while shown (scrolling, layout shifts, menus). */
  let onScreenNow = ''
  function frame(): void {
    raf = 0
    let seen = ''
    for (const p of Array.from(pins.children) as HTMLElement[]) {
      const c = find(p.dataset.id!)
      if (!c) continue
      const at = placeOf(c)
      /* Centred on the spot: the element's top-right corner. Not on screen (another view, or gone): no pin. Scrolled
         out of its own scroll area (a table's), none either, rather than one over whatever is there. */
      p.style.translate = `${Math.round(at.x - 12)}px ${Math.round(at.y - 12)}px`
      p.hidden = !at.found || !inSight(at.el!, at.x, at.y)
      if (at.found) seen += c.id + ' '
      p.classList.toggle('on', thread === c.id)
    }
    /* The page switched views: the panel's order follows. */
    if (seen !== onScreenNow) { onScreenNow = seen; hooks.listed() }
    if (thread) followThread()
    if (!card.hidden && box === card) placeCard()
    if (visible) raf = nextFrame(frame)
  }

  /** The open thread's element: brought into view the first time it's drawn (after a link, a switch of view, or
      a page that draws it late), and while it isn't drawn here, the thread says what it's on. */
  function followThread(): void {
    const c = find(thread!)
    if (!c) return
    const at = placeOf(c)
    if (at.found && toReveal) {
      toReveal = false
      const seen = at.x >= 0 && at.x <= innerWidth && at.y >= 0 && at.y <= innerHeight && inSight(at.el!, at.x, at.y)
      if (!seen) at.el!.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
    /* Not straight away: switching to its view, or a page drawing late, takes a moment. */
    const where = box.querySelector<HTMLElement>('.where')
    const hide = at.found || performance.now() - openedAt < 700
    if (where && where.hidden !== hide) where.hidden = hide
  }
  const start = () => { if (!raf && visible) raf = nextFrame(frame) }
  const stop = () => { if (raf) cancelFrame(raf); raf = 0 }

  /** The card sits beside its pin (or the chosen element), flipped and held inside the window. */
  function placeCard(): void {
    /* The spot (the pin's centre, the top-right corner), and the left and bottom of what it's on. */
    let x: number, y: number, bottom: number, start: number
    if (draft) {
      const c = draft.chosen
      const r = c.kind === 'element' ? c.el.getBoundingClientRect() : (unionOf(c.members) ?? c.box)
      x = r.right; y = r.top; bottom = r.bottom; start = r.left
    } else {
      const c = thread ? find(thread) : null
      if (!c) return
      const at = placeOf(c); x = at.x; y = at.y
      const r = at.found && !c.group ? at.el?.getBoundingClientRect() : null
      bottom = r ? Math.max(y + 12, r.bottom) : y + 12
      start = r ? r.left : x
    }
    const w = card.offsetWidth, hh = card.offsetHeight
    /* 8px clear of the pin (24 wide, centred on the spot), its top in line with the pin's; or flipped to the left. */
    let left = x + 20, top = y - 12
    if (left + w > innerWidth - 8) left = x - w - 20
    /* No room on either side, or the left side would cover what it's on (a wide element, a phone): under it, or above
       it when there's no room below. */
    if (left < 8 || (left < x && left + w > start + 8)) {
      left = Math.min(Math.max(8, x - w + 12), innerWidth - w - 8)
      top = bottom + 8 + hh <= innerHeight - 8 ? bottom + 8 : y - 20 - hh
    }
    top = Math.min(Math.max(8, top), innerHeight - hh - 8)
    /* Never over the Inspeck button: up, clear of it. */
    const tb = ui.querySelector('.tb')?.getBoundingClientRect()
    if (tb && left < tb.right && left + w > tb.left && top + hh > tb.top - 8 && top < tb.bottom) top = Math.max(8, tb.top - 8 - hh)
    card.style.translate = `${Math.round(left)}px ${Math.round(top)}px`
  }

  /* ---------- the comment box ---------- */

  function compose(c: Chosen): void {
    closeCard()
    draft = { chosen: c, text: '', step: 'text', name: '' }
    card.hidden = false
    drawDraft()
    open()
  }

  function drawDraft(): void {
    if (!draft) return
    clear(card)
    card.className = 'card composer'
    card.removeAttribute('data-unsent')
    if (draft.step === 'name') {
      card.classList.add('step2')
      card.append(...nameStep(draft.text, draft.name))
      focus('[data-field="name"]')
      return
    }
    const field = h('textarea', { 'data-field': 'text', rows: '1', placeholder: 'Add a comment', 'aria-label': 'Comment' })
    field.value = draft.text
    card.append(
      h('label', { class: 'well' }, field),
      h('div', { class: 'foot' }, h('span', { class: 'end' },
        h('button', { class: 'send', 'data-action': 'post', 'aria-label': 'Post (Enter)', disabled: !draft.text.trim() }, icon(ICONS.send)))),
    )
    grow(field)
    focus('[data-field="text"]')
  }

  /** The name, asked once: the question, how you'll be tagged, the field, your words waiting, Back and Post. */
  function nameStep(text: string, name: string): HTMLElement[] {
    return [
      h('label', { class: 's2-q', for: 'lx-name' }, 'What’s your name?'),
      h('p', { class: 's2-hint' }, ...nameHint(name)),
      h('label', { class: 'well' }, h('input', { id: 'lx-name', 'data-field': 'name', autocomplete: 'name', spellcheck: 'false', value: name })),
      h('div', { class: 's2-quote' }, `“${text.trim()}”`),
      h('div', { class: 'foot' },
        h('button', { class: 'pill gh', 'data-action': 'name-back' }, 'Back'),
        h('button', { class: 'pill pk', 'data-action': 'name-post', disabled: !name.trim() }, 'Post')),
    ]
  }
  function nameHint(name: string): Array<string | HTMLElement> {
    const first = name.trim().split(/\s+/)[0]
    return ['So your team knows who wrote it.', ...(first ? [' People tag you as ', h('span', { class: 'mention' }, `@${first}`), '.'] : [])]
  }
  /** The name is given: the comment or the reply that was waiting goes. */
  function named(): void {
    const name = draft?.name ?? asking?.name ?? ''
    if (!name.trim()) return
    saveName(me, name)
    if (draft) { void post(); return }
    if (asking) { replyBack(); void reply() }
  }
  /** Back from the name to the reply, its words still in it. */
  function replyBack(): void {
    const c = thread ? find(thread) : null
    const ask = box.querySelector('.reply.ask')
    if (!c || !ask) { asking = null; return }
    const text = asking?.text ?? ''
    asking = null
    const area = replyArea()
    ask.replaceWith(area)
    const f = area.querySelector<HTMLTextAreaElement>('textarea')!
    f.value = text
    grow(f); updateSend(f)
    f.focus(); f.setSelectionRange(f.value.length, f.value.length)
  }
  /** The reply row: your avatar (an empty one until you've a name), the field, and the arrow once you write. */
  function replyArea(): HTMLElement {
    const reply = h('textarea', { 'data-field': 'reply', rows: '1', placeholder: 'Reply', 'aria-label': 'Reply' })
    return h('div', { class: 'reply' },
      me.name ? avatar(me.id, me.name) : h('span', { class: 'av anon', 'aria-hidden': 'true' }, icon(ICONS.user)),
      h('div', { class: 'reply-col' }, h('label', { class: 'well' }, reply),
        /* The arrow shows while you're writing a reply, as in the comment box. */
        h('div', { class: 'reveal' }, h('div', {}, h('div', { class: 'foot' }, h('span', { class: 'end' },
          h('button', { class: 'send', 'data-action': 'reply', 'aria-label': 'Send reply (Enter)', disabled: true }, icon(ICONS.send))))))))
  }

  /** One line under a field: why it didn't send, or that it's still unsent. Replaces the one before. */
  function line(at: HTMLElement, text: string, kind: 'failed' | 'unsent'): HTMLElement {
    at.querySelector('.line')?.remove()
    const el = h('div', { class: `line ${kind}`, role: kind === 'failed' ? 'alert' : 'status' }, text)
    ;(at.querySelector('.reply-col .well') ?? at.querySelector('.well'))!.after(el)
    return el
  }
  const failed = (what: string, err: unknown) => {
    const msg = (err as Error).message
    return `Couldn’t ${what}. ${msg === OFFLINE ? 'Check your connection, then try again.' : msg}`
  }

  /** Posting: the words can't change and the arrow waits, until it's done or it failed. */
  function busy(at: HTMLElement, field: HTMLTextAreaElement | null, on: boolean, send: HTMLButtonElement | null): void {
    at.toggleAttribute('data-busy', on)
    if (field) field.readOnly = on
    if (!send) return
    send.disabled = on || !field?.value.trim()
    send.replaceChildren(on ? h('span', { class: 'spin', 'aria-hidden': 'true' }) : icon(ICONS.send))
  }

  async function post(): Promise<void> {
    if (!draft || !draft.text.trim() || card.hasAttribute('data-busy')) return
    if (!me.name) { draft.step = 'name'; drawDraft(); return }
    const c = draft.chosen
    const text = draft.text.trim()
    const mentions = mentionedIn(text)
    const where = c.kind === 'element'
      ? { element: c.address.element, at: c.address.at, rect: c.address.rect }
      : { element: c.address.element, group: c.address.group, at: c.address.at, rect: c.address.rect }
    /* From the name step, the words come back into the box while they post. */
    if (draft.step === 'name') { draft.step = 'text'; drawDraft() }
    const field = card.querySelector<HTMLTextAreaElement>('[data-field="text"]')
    const send = card.querySelector<HTMLButtonElement>('[data-action="post"]')
    field?.blur()
    busy(card, field, true, send)
    try {
      const made = await store.add({ page, url: addressOf(location.href).href, ...where, text, mentions }, me)
      busy(card, field, false, send)
      draft = null
      tagged = new Map()
      all = [...all.filter(x => x.id !== made.id), made]
      hooks.done()
      set(all)
      showThread(made.id)
    } catch (err) {
      busy(card, field, false, send)
      if (field) { field.focus(); field.setSelectionRange(field.value.length, field.value.length) }
      line(card, failed('post', err), 'failed')
    }
  }

  /* ---------- threads ---------- */

  function showThread(id: string, slot: HTMLElement | null = null): void {
    const c = find(id)
    if (!c) return
    if (slot && !card.hidden) { leave(card, 0); card.hidden = true }
    draft = null
    thread = id
    box = slot ?? card
    clear(box)
    box.className = slot ? 'slot thread' : 'card thread'
    box.removeAttribute('data-unsent')
    asking = null
    append(box, [h('p', { class: 'where', hidden: true }, whereOf(c)), h('div', { class: 'msgs' }), c.status === 'open' ? replyArea() : null])
    toReveal = true
    openedAt = performance.now()
    drawMessages()
    if (slot) { hooks.changed(); start() } else { open(); play(card, 'data-pop', 180) }
  }

  /** What a comment is on, for when it can't be shown here: the menu it's inside, or its words. */
  function whereOf(c: LiveComment): string {
    const e = c.element
    const words = (t: string) => `“${t.length > 48 ? `${t.slice(0, 48).trimEnd()}…` : t}”`
    const on = e.within ? `inside ${words(e.within)}` : c.group ? `on ${c.group.length} elements` : e.text ? `on ${words(e.text)}` : e.cue ? `on ${words(e.cue)}` : ''
    return on ? `Not on screen right now · ${on}` : 'Not on screen right now'
  }

  function drawMessages(): void {
    const c = thread ? find(thread) : null
    const list = box.querySelector('.msgs')
    if (!c || !list) return
    clear(list)
    c.messages.forEach((m, i) => list.append(messageRow(c, m, i === 0)))
    if (c.fixed) list.append(h('div', { class: 'fixed-note' }, icon(ICONS.check, 12), 'The site’s team fixed this. It’s live after their next deploy.'))
  }

  function messageRow(c: LiveComment, m: Message, first: boolean): HTMLElement {
    const done = c.status === 'resolved'
    return h('div', { class: 'msg' }, avatar(m.by.id, m.by.name),
      h('div', { class: 'body' },
        h('div', { class: 'who' }, h('b', {}, m.by.name),
          h('span', { class: 'when', title: `${m.seen.browser} · ${m.seen.w} × ${m.seen.h} · ${m.seen.dpr}x` }, AGO(m.at)),
          first ? h('span', { class: 'acts' },
            h('button', { class: done ? 'ib resolve done' : 'ib resolve', 'data-action': 'resolve', 'aria-pressed': String(done), 'aria-label': done ? 'Reopen' : 'Resolve', 'data-tip': done ? 'Reopen' : 'Resolve' },
              icon(done ? ICONS.checked : ICONS.circleCheck)),
            h('button', { class: 'ib', 'data-action': 'more', 'aria-label': 'More', 'data-tip': 'More' }, icon(ICONS.more))) : null),
        m.deleted ? h('p', { class: 'gone' }, 'Comment deleted') : h('p', {}, ...richText(m, c))))
  }

  /** The words, with each @-tag for someone tagged shown as a tag. */
  function richText(m: Message, c: LiveComment): Array<string | HTMLElement> {
    const names = new Set(m.mentions.map(id => nameOf(id, c)).filter(Boolean) as string[])
    if (!names.size) return [m.text]
    const re = new RegExp(`@(${[...names].map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g')
    const out: Array<string | HTMLElement> = []
    let last = 0
    for (const hit of m.text.matchAll(re)) {
      out.push(m.text.slice(last, hit.index), h('span', { class: 'mention' }, hit[0]))
      last = hit.index! + hit[0].length
    }
    out.push(m.text.slice(last))
    return out
  }
  const nameOf = (id: string, c?: LiveComment) => people().find(p => p.id === id)?.name ?? c?.messages.find(x => x.by.id === id)?.by.name

  async function reply(): Promise<void> {
    const c = thread ? find(thread) : null
    const field = box.querySelector<HTMLTextAreaElement>('[data-field="reply"]')
    if (!c || !field?.value.trim() || box.hasAttribute('data-busy')) return
    /* No name yet: it's asked in the reply's place, and the reply goes once it's given. */
    if (!me.name) {
      asking = { text: field.value, name: '' }
      const ask = h('div', { class: 'reply ask step2' }, ...nameStep(field.value, ''))
      box.querySelector('.reply')!.replaceWith(ask)
      ask.querySelector<HTMLInputElement>('input')!.focus()
      return
    }
    const text = field.value.trim()
    const send = box.querySelector<HTMLButtonElement>('[data-action="reply"]')
    box.querySelector('.line')?.remove()
    busy(box, field, true, send)
    try {
      const next = await store.reply(c.id, text, mentionedIn(text), me)
      busy(box, field, false, send)
      tagged = new Map()
      all = all.map(x => (x.id === next.id ? next : x))
      field.value = ''
      grow(field)
      updateSend(field)
      drawMessages()
      const list = box.querySelector('.msgs')!
      const added = list.lastElementChild as HTMLElement | null
      if (added) { play(added, 'data-new', 420); list.scrollTop = list.scrollHeight }
      set(all)
    } catch (err) {
      busy(box, field, false, send)
      line(box, failed('send', err), 'failed')
    }
  }

  async function resolve(): Promise<void> {
    const c = thread ? find(thread) : null
    if (!c) return
    if (c.status === 'resolved') {
      await change(store.setStatus(c.id, 'open', me))
      /* Open again: the reply box comes back. */
      if (thread === c.id) showThread(c.id, box === card ? null : box)
      say('Reopened')
      return
    }
    const btn = box.querySelector<HTMLElement>('.resolve')
    if (btn) { btn.classList.add('done'); btn.replaceChildren(icon(ICONS.checked)); play(btn, 'data-tick', 260) }
    await new Promise(r => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300))
    await change(store.setStatus(c.id, 'resolved', me))
    closeCard()
    say('Resolved', async () => { await change(store.setStatus(c.id, 'open', me)) })
  }
  async function change(p: Promise<LiveComment | null>): Promise<void> {
    try { const next = await p; if (next) all = all.map(x => (x.id === next.id ? next : x)); set(all) } catch (err) { say((err as Error).message) }
  }

  /* ---------- the ⋯ menu: copy a link to the comment, delete your own ---------- */

  function showMore(from: HTMLElement): void {
    const c = thread ? find(thread) : null
    if (!c) return
    const mine = c.messages[0].by.id === me.id && !c.messages[0].deleted
    clear(more)
    append(more, [h('button', { class: 'opt', 'data-action': 'copy', role: 'menuitem' }, icon(ICONS.link), 'Copy link'),
      mine ? h('button', { class: 'opt', 'data-action': 'delete', role: 'menuitem' }, icon(ICONS.trash), 'Delete') : null])
    more.hidden = false
    const r = from.getBoundingClientRect()
    more.style.translate = `${Math.round(Math.max(8, r.right - more.offsetWidth))}px ${Math.round(r.bottom + 4)}px`
  }

  async function copyLink(): Promise<void> {
    more.hidden = true
    /* Its own address, #view included: the link opens where it was left, not only this page. */
    const c = thread ? find(thread) : null
    if (!c) return
    const url = linkTo(c.url, c.id)
    try { await navigator.clipboard.writeText(url); say('Link copied') } catch { say(url) }
  }

  async function remove(): Promise<void> {
    more.hidden = true
    const c = thread ? find(thread) : null
    if (!c) return
    try {
      const next = await store.remove(c.id, c.messages[0].id, me)
      all = next ? all.map(x => (x.id === next.id ? next : x)) : all.filter(x => x.id !== c.id)
      if (!next) closeCard()
      set(all)
      say('Deleted')
    } catch (err) { say((err as Error).message) }
  }

  /* ---------- @-tags: everyone who has commented on this site ---------- */

  function people(): Array<{ id: string; name: string }> {
    const seen = new Map<string, { id: string; name: string; at: string }>()
    for (const c of all) for (const m of c.messages) {
      if (m.by.id === me.id || m.deleted) continue
      const prev = seen.get(m.by.id)
      if (!prev || prev.at < m.at) seen.set(m.by.id, { id: m.by.id, name: m.by.name, at: m.at })
    }
    return [...seen.values()].sort((a, b) => (a.at < b.at ? 1 : -1))
  }

  /** The ids tagged in these words: those chosen from the list whose tag is still written. */
  const mentionedIn = (text: string) => [...tagged].filter(([, name]) => text.includes(`@${name}`)).map(([id]) => id)

  function mentionFor(field: HTMLTextAreaElement): void {
    const typed = field.value.slice(0, field.selectionStart ?? 0).match(/(^|\s)@([^\s@]*)$/)
    const items = typed ? people().filter(p => p.name.toLowerCase().startsWith(typed[2].toLowerCase())) : []
    if (!items.length) { closeMention(); return }
    menu = { field, items, i: 0 }
    drawMention()
  }

  function drawMention(): void {
    if (!menu) return
    clear(mention)
    menu.items.forEach((p, i) => mention.append(h('button', { class: i === menu!.i ? 'opt hi' : 'opt', role: 'option', 'aria-selected': String(i === menu!.i), 'data-action': 'pick', 'data-i': String(i) }, avatar(p.id, p.name), p.name)))
    mention.hidden = false
    /* Under the field, lined up with its left edge; above it when there's no room below. */
    const at = (menu.field.closest('.well') ?? menu.field).getBoundingClientRect()
    const below = at.bottom + 4 + mention.offsetHeight < innerHeight - 8
    mention.style.translate = `${Math.round(Math.max(8, Math.min(at.left, innerWidth - mention.offsetWidth - 8)))}px ${Math.round(below ? at.bottom + 4 : at.top - mention.offsetHeight - 4)}px`
  }

  function pickMention(i: number): void {
    if (!menu) return
    const p = menu.items[i], field = menu.field
    const at = field.selectionStart ?? field.value.length
    const before = field.value.slice(0, at).replace(/@([^\s@]*)$/, `@${p.name} `)
    field.value = before + field.value.slice(at)
    field.setSelectionRange(before.length, before.length)
    tagged.set(p.id, p.name)
    closeMention()
    edited(field)
    field.focus()
  }
  const closeMention = () => { menu = null; mention.hidden = true }

  /* ---------- fields ---------- */

  function edited(field: HTMLTextAreaElement | HTMLInputElement): void {
    /* Writing again answers the nudge. */
    const at = field.closest<HTMLElement>('.card, .slot')
    if (at?.hasAttribute('data-unsent')) { at.removeAttribute('data-unsent'); at.querySelector('.line.unsent')?.remove() }
    if (field.dataset.field === 'text' && draft) draft.text = field.value
    if (field.dataset.field === 'name') {
      if (draft) draft.name = field.value
      if (asking) asking.name = field.value
      const step = field.closest('.step2')
      ;(step?.querySelector('[data-action="name-post"]') as HTMLButtonElement | null)?.toggleAttribute('disabled', !field.value.trim())
      step?.querySelector('.s2-hint')?.replaceChildren(...nameHint(field.value))
      return
    }
    grow(field as HTMLTextAreaElement)
    updateSend(field as HTMLTextAreaElement)
    mentionFor(field as HTMLTextAreaElement)
  }
  function updateSend(field: HTMLTextAreaElement): void {
    const at = field.closest('.card, .slot')
    const send = at?.querySelector<HTMLButtonElement>(field.dataset.field === 'reply' ? '[data-action="reply"]' : '[data-action="post"]')
    if (send) send.disabled = !field.value.trim()
    /* A reply being written keeps its arrow showing, focused or not. */
    if (field.dataset.field === 'reply') at?.querySelector('.reveal')?.toggleAttribute('data-open', !!field.value.trim())
  }
  function grow(field: HTMLTextAreaElement): void {
    field.style.height = 'auto'
    field.style.height = `${Math.min(field.scrollHeight, 140)}px`
  }
  /* At once, so the first letters typed after a click land in the box; again next frame if the box wasn't ready. */
  function focus(sel: string): void {
    const put = () => {
      const f = card.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel)
      if (f && (card.getRootNode() as ShadowRoot).activeElement !== f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length) }
    }
    put()
    nextFrame(put)
  }

  /* ---------- open, close, nudge ---------- */

  function open(): void {
    card.hidden = false
    enter(card)
    placeCard()
    start()
    hooks.changed()
  }
  function closeCard(): void {
    const was = !!draft
    const inPanel = box !== card && !!thread
    draft = null
    asking = null
    thread = null
    toReveal = false
    tagged = new Map()
    closeMention()
    more.hidden = true
    const focused = (card.getRootNode() as ShadowRoot).activeElement as HTMLElement | null
    if (focused && (card.contains(focused) || box.contains(focused))) focused.blur()
    if (inPanel) { box = card; hooks.back() }
    if (!card.hidden) leave(card, 120, hooks.changed)
    if (was) hooks.done()
  }

  /** Unsent words in the open box: it stays, shakes once, and says how to drop them. */
  function unsent(): boolean {
    if (draft) return !!draft.text.trim()
    if (asking) return !!asking.text.trim()
    return !!box.querySelector<HTMLTextAreaElement>('[data-field="reply"]')?.value.trim()
  }
  function nudge(): void {
    const at = draft ? card : box
    play(at, 'data-shake', 380)
    at.setAttribute('data-unsent', '')
    /* The name step is the words' last stop: the line goes under the comment box, back on it. */
    if (draft?.step === 'name') { draft.step = 'text'; drawDraft(); at.setAttribute('data-unsent', '') }
    line(at, 'Post it, or press Esc to drop it.', 'unsent')
    const f = at.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-field="name"], [data-field="text"], [data-field="reply"]')
    if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length) }
  }

  /** A pin's first line, under it (above it near the bottom of the window); never for the thread already open. */
  function showPeek(pin: HTMLElement | null): void {
    const c = pin ? find(pin.dataset.id!) : null
    if (!pin || !c || thread === c.id) { leave(peek, 90); return }
    const first = c.messages[0], n = c.messages.length - 1
    peek.replaceChildren(h('b', {}, first.by.name), n ? h('span', {}, ` · ${replies(n)}`) : '',
      first.deleted ? h('p', { class: 'gone' }, 'Comment deleted') : h('p', {}, ...richText(first, c)))
    enter(peek)
    const r = pin.getBoundingClientRect(), w = peek.offsetWidth, hh = peek.offsetHeight
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8)
    const top = r.bottom + 8 + hh < innerHeight - 8 ? r.bottom + 8 : r.top - hh - 8
    peek.style.translate = `${Math.round(left)}px ${Math.round(top)}px`
  }

  let toastTimer = 0
  let undo: (() => void) | null = null
  function say(text: string, onUndo?: () => void): void {
    undo = onUndo ?? null
    clear(toast)
    toast.append(text, ...(onUndo ? [h('button', { class: 'pill', 'data-action': 'undo' }, 'Undo')] : []))
    toast.hidden = false
    enter(toast)
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => leave(toast, 140), 3800)
  }

  /* ---------- events (handed over by the app) ---------- */

  function handle(e: Event): boolean {
    const path = e.composedPath()
    const inOurs = [card, pins, mention, more, toast, box].some(n => path.includes(n))
    if (e.type === 'pointerdown') {
      if (!path.includes(mention)) closeMention()
      if (!path.includes(more) && !(actionOf(e)?.action === 'more')) more.hidden = true
    }
    if (!inOurs) return false
    if (e.type === 'pointerover' || e.type === 'pointerout' || e.type === 'pointerdown') {
      const pin = e.type === 'pointerover' ? path.find((n): n is HTMLElement => n instanceof HTMLElement && n.classList.contains('pin')) : undefined
      showPeek(pin ?? null)
    }
    const field = path[0] instanceof HTMLTextAreaElement || path[0] instanceof HTMLInputElement ? path[0] : null
    if (e.type === 'input' && field) edited(field)
    if (e.type === 'keydown' && field) key(e as KeyboardEvent, field)
    if (e.type === 'click') {
      const hit = actionOf(e)
      switch (hit?.action) {
        case 'pin': { const id = hit.el.dataset.id!; if (thread === id) closeCard(); else if (release()) showThread(id); break }
        case 'post': void post(); break
        case 'name-back': if (draft) { draft.step = 'text'; drawDraft() } else replyBack(); break
        case 'name-post': named(); break
        case 'pick': pickMention(Number(hit.el.dataset.i)); break
        case 'reply': void reply(); break
        case 'resolve': void resolve(); break
        case 'more': more.hidden ? showMore(hit.el) : (more.hidden = true); break
        case 'copy': void copyLink(); break
        case 'delete': void remove(); break
        case 'undo': { const u = undo; undo = null; leave(toast, 140); u?.(); break }
      }
    }
    return true
  }

  function key(e: KeyboardEvent, field: HTMLTextAreaElement | HTMLInputElement): void {
    if (menu && field === menu.field) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); menu.i = (menu.i + (e.key === 'ArrowDown' ? 1 : -1) + menu.items.length) % menu.items.length; drawMention(); return }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(menu.i); return }
      if (e.key === 'Escape') { e.preventDefault(); closeMention(); return }
    }
    if (field.dataset.field === 'name') {
      if (e.key === 'Enter') { e.preventDefault(); named() }
      if (e.key === 'Escape') { e.preventDefault(); if (draft) { draft.step = 'text'; drawDraft() } else replyBack() }
      return
    }
    /* Enter sends, Shift+Enter starts a new line (not while an input method is still composing). */
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void (field.dataset.field === 'reply' ? reply() : post()) }
    if (e.key === 'Escape') { e.preventDefault(); if (!more.hidden) more.hidden = true; else closeCard() }
  }

  function release(): boolean {
    if (card.hidden && !draft && !(box !== card && thread)) return true
    if (unsent()) { nudge(); return false }
    closeCard()
    return true
  }

  return {
    setVisible(on) {
      visible = on
      if (!on) closeCard()
      drawPins()
    },
    compose,
    release,
    handle,
    show(id) { if (!find(id)) { want = id; return } if (release()) showThread(id) },
    close: closeCard,
    escape() {
      if (menu) { closeMention(); return true }
      if (!more.hidden) { more.hidden = true; return true }
      if (!card.hidden || draft || (box !== card && thread)) { closeCard(); return true }
      return false
    },
    get all() { return all },
    get open() { return !card.hidden || !!draft },
    get page() { return page },
    get thread() { return thread },
    showIn(id, slot) {
      /* From one thread to the next inside the panel: the panel stays on threads (unsent words still nudge). */
      if (box === slot && thread) { if (unsent()) { nudge(); return false } showThread(id, slot); return true }
      if (!release()) return false
      showThread(id, slot)
      return true
    },
    rich: (m, c) => richText(m, c),
    onScreen(id) { const c = find(id); return !!c && c.page === page && placeOf(c).found },
    quickStatus(id, status) {
      if (!find(id)) return
      void change(store.setStatus(id, status, me)).then(() => status === 'resolved'
        ? say('Resolved', async () => { await change(store.setStatus(id, 'open', me)) })
        : say('Reopened'))
    },
    destroy() { stop(); unwatch(); clearInterval(pageCheck); clearTimeout(toastTimer) },
  }
}
