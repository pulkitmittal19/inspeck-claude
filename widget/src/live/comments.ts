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
import { append, clear, h, parentAcross, queryDeep, type IconSpec } from '../core/dom'
import { actionOf, asPerson } from '../core/router'
import { anchorOf, byCount, byWords, concealed, type Fingerprint, recounted, same } from '../core/refind'
import { nameOf as buttonName, openPathOf, POPUP, sameName, stepOf } from '../core/transient'
import { unionOf, type Box } from '../core/area'
import { cancelFrame, nextFrame } from '../core/frame'
import { cut, enter, leave, play } from '../core/anim'
import type { Chosen } from './app'
import { addressOf, linkTo, pageKey, tidyPath } from './env'
import { avatar, colorOf, letters, saveName } from './me'
import type { CommentStore, LiveComment, Me, Message } from './store'
import { ICONS, icon } from './icons'
import { OFFLINE } from './cloud'
import { cssSection } from './inspect'

export interface Comments {
  /** Pins show only while Inspeck is open. */
  setVisible(on: boolean): void
  /** Open the comment box on what was chosen. */
  compose(c: Chosen): void
  /** Something new is about to be chosen: false while unsent words hold the open box (it nudges instead). */
  release(): boolean
  /** An event inside the widget's UI; true when it was ours. */
  handle(e: Event): boolean
  /** Open a comment's thread (from a link, or the comments panel); waits for it if comments are still loading.
      `linked`: this page was loaded for it. */
  show(id: string, linked?: boolean): void
  /** Put away whatever is open, unsent words too. */
  close(): void
  /** Esc: the innermost thing open (a menu, then the card); false when nothing was. */
  escape(): boolean
  readonly all: LiveComment[]
  /** This page's key (see pageKey). */
  readonly page: string
  /** The thread showing, beside its pin or in the panel. */
  readonly thread: string | null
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

const GONE = 'That comment was deleted.'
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
  /* `css`: the CSS on top of the box opened (it starts folded). */
  /* `page` and `url`: where it was started, whatever the app does to its address meanwhile. */
  let draft: { chosen: Chosen; page: string; url: string; text: string; step: 'text' | 'name'; name: string; css: boolean } | null = null
  /** A reply written before you've given a name: it waits while the name is asked, in the reply's place. */
  let asking: { text: string; name: string } | null = null
  let thread: string | null = null
  /** The open thread's element is still to be brought into view (see followThread), and when the thread opened. */
  let toReveal = false
  let openedAt = 0
  /** The thread whose bringing-back is over (the notice waits for it, so it never says "open it" while Inspeck is
      opening it), and when the notice was last worked out. */
  let settled: string | null = null, noticeAt = 0
  /** Where the thread shows: the card beside its pin, or a slot in the comments panel. */
  let box: HTMLElement = card
  let menu: { field: HTMLTextAreaElement; items: Array<{ id: string; name: string }>; i: number } | null = null
  /** Who was tagged from the @ list in the field being written, by id. */
  let tagged = new Map<string, string>()
  let raf = 0
  /** A thread asked for before the comments arrived (a link to one): opened once it's here. */
  let want: string | null = null
  /** The comments have arrived, so one that isn't here was deleted. */
  let loaded = false
  /** The comment this page was loaded for (its link): its address isn't loaded a second time. */
  let arrivedFor: string | null = null

  /* ---------- the comments themselves ---------- */

  /* This page's, and the open thread's wherever it was left: an app that moved its addresses (`#view` to `/view`)
     still shows an old comment once it's opened (its link or the panel took you to where the app put it). */
  const here = () => all.filter(c => c.page === page || c.id === thread)
  const find = (id: string) => all.find(c => c.id === id) ?? null

  function set(list: LiveComment[]): void {
    all = list.map(c => ({ ...c, page: tidyPath(c.page) }))
    const open = here().filter(c => c.status === 'open')
    hooks.count(open.length)
    drawPins()
    if (thread) { if (find(thread)) drawMessages(); else closeCard() }
    if (want && (loaded || find(want))) { const id = want; want = null; if (find(id)) showThread(id); else say(GONE) }
    hooks.listed()
  }
  /* Until they've arrived once: a blip on the first try must not leave the page without its comments. */
  let loadTimer = 0
  const load = (wait = 2000): void => void store.list().then(list => { loaded = true; set(list) },
    () => { loadTimer = window.setTimeout(load, wait, Math.min(wait * 2, 30_000)) })
  load()
  const unwatch = store.watch(set)

  /* The page changed without a reload (an app's own navigation): its own comments. */
  const pageCheck = window.setInterval(() => {
    const now = pageKey()
    if (now === page) return
    page = now
    /* Words being written stay, and so does a thread just opened (an app that moves its address as it loads). */
    if (!unsent() && !(thread && performance.now() - openedAt < 5000)) closeCard()
    set(all)
  }, 500)

  /* ---------- finding each comment's element ---------- */

  const els = new Map<string, WeakRef<Element>>()
  const searched = new Map<string, number>()
  const elementOf = (c: LiveComment) => findAgain(c.id, c.element)
  /** One saved element (a comment's own, or one in its area) on the page now. */
  function findAgain(key: string, fp: Fingerprint & { selector: string }): Element | null {
    const cached = els.get(key)?.deref()
    if (cached?.isConnected && (same(fp, cached) || recounted(fp, cached))) return cached
    const at = queryDeep(fp.selector)
    let el = at && same(fp, at) ? at : null
    if (!el) {
      const now = performance.now()
      if (now - (searched.get(key) ?? 0) >= 300) { searched.set(key, now); el = byWords(fp) ?? byCount(fp, at) }
    }
    if (el) els.set(key, new WeakRef(el))
    return el
  }

  /** The same thing in another tab or popup (a Save on every tab): what it's in was opened by another button, and the
      button it was left behind is here too. Worked out a few times a second. */
  const elsewhere = new Map<string, { el: Element; at: number; yes: boolean }>()
  function inAnother(c: LiveComment, el: Element): boolean {
    const names = (c.element.within ?? '').split(' › ').filter(Boolean)
    if (!names.length) return false
    const now = performance.now(), kept = elsewhere.get(c.id)
    if (kept?.el === el && now - kept.at < 300) return kept.yes
    const i = (openPathOf(el)?.within ?? '').split(' › ').filter(Boolean).findIndex((n, i) => !sameName(n, names[i]))
    const yes = i >= 0 && !!names[i] && !!buttonFor(names[i], i === 0 ? c.element.anchor : undefined)
    elsewhere.set(c.id, { el, at: now, yes })
    return yes
  }

  /** Where a comment's pin goes now (viewport), whether it's drawn here, and the element the pin is on: its own, or
      (`opener`) the button that opens what it's inside, while that's closed. */
  function placeOf(c: LiveComment): { x: number; y: number; found: boolean; el?: Element; opener?: true } {
    const showing = (el: Element) => !behindModal(el) && (!c.element.step || sameName(stepOf(el), c.element.step)) && !inAnother(c, el)
    if (c.group?.length) {
      const members = c.group.map((m, i) => findAgain(`${c.id} ${i}`, m)).filter((e): e is Element => !!e && !concealed(e))
      const box = unionOf(members)
      if (box && showing(members[0])) return { x: box.right, y: box.top, found: true, el: members[0] }
    } else {
      const el = elementOf(c)
      if (el && showing(el)) {
        const a = anchorOf(el)
        /* An area over nothing: where it was drawn, while what's under it shows. */
        if (a.visible) return c.group ? { x: c.at.x - scrollX, y: c.at.y - scrollY, found: true, el } : { x: a.x, y: a.y, found: true, el }
      }
    }
    /* Inside something that's closed now (a menu, a modal, a tab not chosen): on the button that opens it, if
       that's the same button (its name as recorded), drawn here and not behind a modal. */
    const opener = c.element.anchor ? queryDeep(c.element.anchor) : null
    const o = opener && !behindModal(opener) ? anchorOf(opener) : null
    if (o?.visible && sameName(buttonName(opener!), c.element.within?.split(' › ')[0])) return { x: o.x, y: o.y, found: true, el: opener!, opener: true }
    return { x: c.at.x - scrollX, y: c.at.y - scrollY, found: false }
  }

  /** A dialog that hides the page behind it without saying aria-modal (Radix and shadcn, older MUI): the page, with
      things to press in it, is marked hidden and the dialog is outside it. A cookie notice hides nothing. */
  function pageHidden(): Element | null {
    const dialogs = Array.from(document.querySelectorAll('[role=dialog], [role=alertdialog]')).filter(d => d.getClientRects().length)
    if (!dialogs.length) return null
    const hidden = Array.from(document.querySelectorAll('[data-aria-hidden="true"], body > [aria-hidden="true"], body > [inert]'))
      .filter(n => n.getClientRects().length && n.querySelector('a, button, input'))
    return dialogs.reverse().find(d => hidden.some(n => !n.contains(d) && !d.contains(n))) ?? null
  }

  /** The open modal, if any (a native one, one marked aria-modal, or one that hides the page), looked up at most once a frame. */
  const modalNow = (() => {
    let at = -1, kept: Element | null = null
    return (): Element | null => {
      const now = performance.now()
      if (now - at > 12) {
        at = now
        kept = document.querySelector('dialog:modal') ??
          Array.from(document.querySelectorAll('[aria-modal="true"]')).reverse().find(m => m.getClientRects().length) ?? pageHidden()
      }
      return kept
    }
  })()
  /** Under an open modal, so out of sight: not in it, and not in a menu or popover drawn above it. */
  const behindModal = (el: Element): boolean => {
    const m = modalNow()
    return !!m && !m.contains(el) && !el.closest('[role=menu], [role=listbox], [role=tooltip], [popover], [data-radix-popper-content-wrapper]')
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
    const spots: Array<{ x: number; y: number }> = []
    for (const p of Array.from(pins.children) as HTMLElement[]) {
      const c = find(p.dataset.id!)
      if (!c) continue
      const at = placeOf(c)
      const shown = at.found && inSight(at.el!, at.x, at.y)
      /* Two on one spot (two comments on one element, or waiting on one button): side by side, each one clickable. */
      let x = at.x
      if (shown) { while (spots.some(s => Math.abs(s.x - x) < 6 && Math.abs(s.y - at.y) < 6)) x -= 26; spots.push({ x, y: at.y }) }
      /* Centred on the spot: the element's top-right corner. Not on screen (another view, or gone): no pin. Scrolled
         out of its own scroll area (a table's), none either, rather than one over whatever is there. */
      p.style.translate = `${Math.round(x - 12)}px ${Math.round(at.y - 12)}px`
      p.hidden = !shown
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
    const now = performance.now()
    const hide = at.found || settled !== c.id || now - openedAt < 700
    /* Worked out again a few times a second while it shows (a popup opened or closed by hand, the window resized),
       redrawn only when the words change. */
    if (where && !hide && (where.hidden || now - noticeAt > 300)) {
      noticeAt = now
      const [i, title, then] = noticeOf(c)
      if (where.dataset.said !== title + then) { where.dataset.said = title + then; where.replaceChildren(icon(i), h('p', {}, h('b', {}, title), then)) }
    }
    if (where && where.hidden !== hide) where.hidden = hide
  }
  const start = () => { if (!raf && visible) raf = nextFrame(frame) }
  const stop = () => { if (raf) cancelFrame(raf); raf = 0 }

  /**
   * The card beside its pin: the first of these that fits in the window without covering its pin, what it's on, the
   * Inspeck button or the comments panel: right of the pin, left of it, under what it's on, above it. When none
   * does (a small window), the first that at least leaves the pin and the button clear; then right of the pin.
   */
  function placeCard(): void {
    /* The spot (the pin's centre, the top-right corner), and the box of what it's on. */
    let x: number, y: number, on: DOMRect | Box | null
    if (draft) {
      const c = draft.chosen
      on = c.kind === 'element' ? c.el.getBoundingClientRect() : (unionOf(c.members) ?? c.box)
      /* The page took it away while you write: the box stays where it is. */
      if (c.kind === 'element' && !c.el.isConnected) return
      x = on.right; y = on.top
    } else {
      const c = thread ? find(thread) : null
      if (!c) return
      const at = placeOf(c); x = at.x; y = at.y
      on = at.found && !c.group ? at.el?.getBoundingClientRect() ?? null : null
    }
    const bottom = on ? Math.max(y + 12, on.bottom) : y + 12
    const w = card.offsetWidth, hh = card.offsetHeight
    type Rect = { left: number; top: number; right: number; bottom: number }
    const pin: Rect = { left: x - 12, top: y - 12, right: x + 12, bottom: y + 12 }
    const tb = ui.querySelector('.tb')?.getBoundingClientRect()
    const pn = ui.querySelector<HTMLElement>('.panel:not([hidden])')?.getBoundingClientRect()
    const must = [pin, tb].filter((r): r is Rect => !!r)
    const all = [...must, on, pn].filter((r): r is Rect => !!r)
    const inWindow = (l: number, t: number) => l >= 8 && t >= 8 && l + w <= innerWidth - 8 && t + hh <= innerHeight - 8
    const clear = (l: number, t: number, of: Rect[]) => !of.some(b => l < b.right + 8 && l + w > b.left - 8 && t < b.bottom + 8 && t + hh > b.top - 8)
    const level = Math.min(Math.max(8, y - 12), innerHeight - hh - 8)
    const under = Math.min(Math.max(8, x - w + 12), innerWidth - w - 8)
    const spots: Array<[number, number]> = [[x + 20, level], [x - w - 20, level], [under, bottom + 8], [under, y - 20 - hh]]
    const [left, top] = spots.find(([l, t]) => inWindow(l, t) && clear(l, t, all)) ??
      spots.find(([l, t]) => inWindow(l, t) && clear(l, t, must)) ??
      [Math.min(Math.max(8, x + 20), innerWidth - w - 8), level]
    card.style.translate = `${Math.round(left)}px ${Math.round(top)}px`
  }


  /* ---------- the comment box ---------- */

  function compose(c: Chosen): void {
    closeCard()
    draft = { chosen: c, page, url: addressOf(location.href).href, text: '', step: 'text', name: '', css: false }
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
      card.append(...nameStep(draft.name))
      focus('[data-field="name"]')
      return
    }
    const field = h('textarea', { 'data-field': 'text', rows: '1', placeholder: 'Add a comment', 'aria-label': 'Comment' })
    field.value = draft.text
    /* On one element: its CSS first, folded behind its head, as in the plugin. */
    const c = draft.chosen
    if (c.kind === 'element') card.append(cssSection(c.el, c.words, draft.css))
    card.append(
      /* The send arrow sits inside the field, at its end. */
      h('label', { class: 'well say' }, field,
        h('button', { class: 'send', 'data-action': 'post', 'aria-label': 'Post (Enter)', disabled: !draft.text.trim() }, icon(ICONS.send, 12))),
    )
    grow(field)
    focus('[data-field="text"]')
  }

  /** The name, asked once: the question, how you'll be tagged, the field, Back and Post. */
  function nameStep(name: string): HTMLElement[] {
    return [
      h('label', { class: 's2-q', for: 'lx-name' }, 'What’s your name?'),
      h('p', { class: 's2-hint' }, ...nameHint(name)),
      h('label', { class: 'well' }, h('input', { id: 'lx-name', 'data-field': 'name', autocomplete: 'name', spellcheck: 'false', value: name })),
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
  /** The reply row: your avatar (an empty one until you've a name), and the field with its arrow, as in the comment box. */
  function replyArea(): HTMLElement {
    const reply = h('textarea', { 'data-field': 'reply', rows: '1', placeholder: 'Reply', 'aria-label': 'Reply' })
    return h('div', { class: 'reply' },
      me.name ? avatar(me.id, me.name) : h('span', { class: 'av anon', 'aria-hidden': 'true' }, icon(ICONS.user)),
      h('div', { class: 'reply-col' }, h('label', { class: 'well say' }, reply,
        h('button', { class: 'send', 'data-action': 'reply', 'aria-label': 'Send reply (Enter)', disabled: true }, icon(ICONS.send, 12)))))
  }

  /** One line under a field: why it didn't send, or that it's still unsent. Replaces the one before. */
  function line(at: HTMLElement, text: string, kind: 'failed' | 'unsent'): HTMLElement {
    at.querySelector('.line')?.remove()
    const el = h('div', { class: `line ${kind}`, role: kind === 'failed' ? 'alert' : 'status' }, text)
    ;(at.querySelector('.reply-col .well') ?? at.querySelector('.well'))!.after(el)
    return el
  }
  /** Why a comment or reply didn't go, one shape for both: "Not sent", then what to do. The service's own words
      for anything else (a full thread, an old page): they already say what to do. */
  const failed = (err: unknown, reply = false) => {
    const e = err as Error & { status?: number }
    const why = e.message === OFFLINE ? 'Check your connection, then press Enter.'
      : reply && e.status === 404 ? 'This comment was deleted.' : e.message
    return `Not sent · ${why}`
  }

  /** Posting: the words can't change and the arrow waits, until it's done or it failed. */
  function busy(at: HTMLElement, field: HTMLTextAreaElement | null, on: boolean, send: HTMLButtonElement | null): void {
    at.toggleAttribute('data-busy', on)
    if (field) field.readOnly = on
    if (!send) return
    send.disabled = on || !field?.value.trim()
    send.replaceChildren(on ? h('span', { class: 'spin', 'aria-hidden': 'true' }) : icon(ICONS.send, 12))
  }

  async function post(): Promise<void> {
    if (!draft || !draft.text.trim() || card.hasAttribute('data-busy')) return
    if (!me.name) { draft.step = 'name'; drawDraft(); return }
    const c = draft.chosen
    const text = draft.text.trim()
    const mentions = mentionedIn(text)
    /* Inside something with steps: the presses that got to this one, so opening the comment gets there too. */
    const presses = pressedIn.get((c.kind === 'element' ? c.el : c.holder).closest(POPUP) as Element)?.presses
    const { page: on, url } = draft
    const where = { ...c.address, element: { ...c.address.element, ...(presses?.length ? { presses } : {}) } }
    /* From the name step, the words come back into the box while they post. */
    if (draft.step === 'name') { draft.step = 'text'; drawDraft() }
    const field = card.querySelector<HTMLTextAreaElement>('[data-field="text"]')
    const send = card.querySelector<HTMLButtonElement>('[data-action="post"]')
    field?.blur()
    busy(card, field, true, send)
    try {
      const made = await store.add({ page: on, url, ...where, text, mentions }, me)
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
      line(card, failed(err), 'failed')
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
    append(box, [h('div', { class: 'where', role: 'status', hidden: true }), h('div', { class: 'msgs' }), c.status === 'open' ? replyArea() : null])
    toReveal = true
    openedAt = performance.now()
    drawMessages()
    if (c.page !== page) drawPins()
    if (slot) { hooks.changed(); start() } else { open(); play(card, 'data-pop', 180) }
    settled = null
    void restore(c).finally(() => { settled = c.id })
  }

  /* ---------- the way to a step: what was pressed in what's open ---------- */

  /** For each thing open on top (a modal, a sheet), the buttons pressed in it that moved it on a step ("Continue",
      "Back"), in order. Saved with a comment left there, and pressed again, in order, when it's opened. A button that
      didn't change the step (Save, Send) is never noted, so never pressed for anyone. */
  const pressedIn = new WeakMap<Element, { from: string | undefined; presses: string[] }>()
  const onPagePress = (e: MouseEvent): void => {
    const button = (e.target as Element | null)?.closest?.('button, [role=button], a, [role=tab], [role=menuitem], input[type=button], input[type=submit]')
    const layer = button?.closest(POPUP)
    if (!button || !layer) return
    const before = stepOf(layer), name = buttonName(button)
    /* After the app has redrawn for it. */
    nextFrame(() => nextFrame(() => {
      if (!layer.isConnected || sameName(stepOf(layer), before)) return
      /* Back at the step it started on (opened again, or stepped back to the start): the way starts over. */
      const kept = pressedIn.get(layer)
      const way = kept && !sameName(before, kept.from) ? kept : { from: before, presses: [] }
      pressedIn.set(layer, { from: way.from, presses: [...way.presses, name].slice(-10) })
    }))
  }
  document.addEventListener('click', onPagePress, true)

  /** A button with this name in what's open on top now (the topmost, when more than one has it). */
  function pressable(name: string): Element | null {
    const layers = Array.from(document.querySelectorAll(POPUP)).filter(l => l.getClientRects().length && !behindModal(l))
    for (const l of layers.reverse()) {
      const b = Array.from(l.querySelectorAll('button, [role=button], a, [role=tab], [role=menuitem], input[type=button], input[type=submit]'))
        .find(x => x.getClientRects().length && sameName(buttonName(x), name))
      if (b) return b
    }
    return null
  }

  /* ---------- bringing a comment's place back ---------- */

  /** The thread whose place is being brought back; another thread opening, or closing it, stops that. */
  let restoring: string | null = null

  /** Until `ready()` or the app has had a second and 30 frames (a busy machine draws slower, and this waits longer). */
  const until = (ready: () => boolean, id: string): Promise<boolean> => new Promise(done => {
    const since = performance.now()
    let frames = 0
    const check = () => {
      if (restoring !== id) return done(false)
      if (ready()) return done(true)
      if (++frames < 30 || performance.now() - since < 1000) nextFrame(check)
      else done(false)
    }
    nextFrame(check)
  })

  /** Shown, not hidden, and not already open (a second press would close it). */
  const closedButton = (b: Element) => b.getClientRects().length > 0 && !behindModal(b) &&
    b.getAttribute('aria-expanded') !== 'true' && b.getAttribute('aria-selected') !== 'true'
  const openButton = (b: Element) => b.getAttribute('aria-expanded') === 'true' || b.getAttribute('aria-selected') === 'true'

  /** A press, as a person makes it: press, release, click (many menus open on the press, others on the click). */
  function press(el: Element): void {
    const r = el.getBoundingClientRect()
    const at = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 }
    const pointer = { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true }
    asPerson(() => {
      el.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }))
      el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }))
      el.dispatchEvent(new PointerEvent('pointerup', pointer))
      el.dispatchEvent(new MouseEvent('mouseup', at))
      el.dispatchEvent(new MouseEvent('click', at))
    })
  }

  /** The button named `name` that opens the next thing: the recorded one first, else one shown with that name. */
  function buttonFor(name: string, recorded: string | undefined): Element | null {
    const mine = recorded ? queryDeep(recorded) : null
    if (mine && sameName(buttonName(mine), name)) return mine
    const all = Array.from(document.querySelectorAll('[aria-controls], [aria-haspopup], [role=tab], [role=menuitem], summary'))
      .filter(b => b.getClientRects().length && !behindModal(b) && sameName(buttonName(b), name))
    return all.length === 1 ? all[0] : null
  }

  /** Whether a comment is in this modal: its element is in it, or what it's inside starts with what opened the modal
      (another of its steps or tabs, drawn only when chosen). */
  function inModal(c: LiveComment, m: Element): boolean {
    const el = elementOf(c)
    if (el && m.contains(el)) return true
    const mine = (openPathOf(m)?.within ?? '').split(' › ').filter(Boolean)
    const its = (c.element.within ?? '').split(' › ')
    return mine.length > 0 && mine.every((n, i) => sameName(n, its[i]))
  }

  /** Closes a modal the way a person would: Esc, else its own Close (or Cancel) button. True once it's gone. */
  async function closeModal(m: Element, id: string): Promise<boolean> {
    const gone = () => !m.isConnected || !m.getClientRects().length || modalNow() !== m
    if (m instanceof HTMLDialogElement) m.requestClose ? m.requestClose() : m.close()
    else asPerson(() => {
      for (const type of ['keydown', 'keyup']) m.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, composed: true }))
    })
    if (await until(gone, id)) return true
    const close = Array.from(m.querySelectorAll('button, [role=button]'))
      .find(b => b.getClientRects().length && /^(close|cancel|dismiss|×|✕)(?![a-z])/i.test(buttonName(b).trim()))
    if (!close || restoring !== id) return false
    press(close)
    return until(gone, id)
  }

  /**
   * When a thread opens and its element isn't here: any modal open that it isn't in, closed first; then its `#view` (switched in place; an app that reads its address
   * only when the page loads gets it loaded), then what it's inside, outermost first: each recorded button pressed
   * once, the way a person would. Never a button that's already open, never Next or Submit (only buttons recorded as
   * opening what it's in), never while a reply is being written, one try each. What can't be brought back, the
   * thread's grey line names.
   */
  async function restore(c: LiveComment): Promise<void> {
    restoring = c.id
    const id = c.id
    /* Its own element, not the button its pin waits on. */
    const shown = () => { const at = placeOf(c); return at.found && !at.opener }
    if (shown()) return
    /* Out of a modal it isn't in (at most a few stacked), unless words are being written there. */
    for (let m = modalNow(), n = 0; m && n < 3 && !inModal(c, m); m = modalNow(), n++) {
      if (unsent() || !(await closeModal(m, id))) return
      if (shown()) return
    }
    const names = (c.element.within ?? '').split(' › ').filter(Boolean)
    /* Its element, or (when it's inside something closed) the first button to press. */
    const ready = () => shown() || (names.length > 0 && !!buttonFor(names[0], c.element.anchor))
    const to = addressOf(c.url), now = addressOf(location.href)
    if (c.page === page && to.pathname === now.pathname && to.search === now.search && to.hash !== now.hash) {
      location.hash = to.hash
      if (!(await until(ready, id))) {
        /* The app didn't redraw for its address: load it (its link opens the thread there), unless words are being
           written, this thread was left, or this page was loaded for it already (an app that drops its #view as it
           loads would load again and again). */
        if (restoring === id && !unsent() && arrivedFor !== id) location.href = linkTo(c.url, c.id)
        return
      }
    }
    /* A page just loaded draws its buttons a moment after Inspeck starts: wait for the first one (or the element). */
    if (names.length && !(await until(() => shown() || !!buttonFor(names[0], c.element.anchor), id))) return
    const presses = c.element.presses ?? []
    for (let i = 0; i < names.length; i++) {
      if (restoring !== id || shown() || unsent()) return
      const b = buttonFor(names[i], i === 0 ? c.element.anchor : undefined)
      if (!b) return
      if (openButton(b)) continue
      if (!closedButton(b)) return
      press(b)
      /* Wait for what that opened: the next button to press, or the element. */
      const next = names[i + 1]
      if (!(await until(() => shown() || (next ? !!buttonFor(next, undefined) : !!presses[0] && !!pressable(presses[0])), id))) return
    }
    /* Then its step: the presses that got there, in order (only ones that changed the step when they were made). */
    for (const name of presses) {
      if (restoring !== id || shown() || unsent()) return
      const b = pressable(name)
      if (!b) return
      const layer = b.closest(POPUP), before = layer ? stepOf(layer) : undefined
      press(b)
      if (!(await until(() => shown() || !layer?.isConnected || !sameName(stepOf(layer), before), id))) return
    }
  }

  /** When what a comment is on can't be shown here: why, in plain words, and what the reader can do. Decided when
      it shows (after Inspeck has tried to bring it back), so a popup it opened counts as open. In order: left on
      another screen size, inside a popup (open now: another step of it; closed: open it), else not found. */
  function noticeOf(c: LiveComment): [IconSpec, string, string] {
    const e = c.element, w = c.messages[0]?.seen?.w ?? innerWidth
    const words = (t: string) => `“${t.length > 48 ? `${t.slice(0, 48).trimEnd()}…` : t}”`
    if (w < 600 && innerWidth >= 768) return [ICONS.phone, 'This comment was left on a phone', 'Make your window narrower to see it.']
    if (w >= 768 && innerWidth < 600) return [ICONS.computer, 'This comment was left on a bigger screen', 'Open this page on a computer to see it.']
    const names = (e.within ?? '').split(' › ').filter(Boolean)
    /* Its step, unless it only repeats what it's inside (a modal whose heading is its button's name). */
    const step = e.step && !names.some(n => sameName(n, e.step)) ? words(e.step) : ''
    /* Open: the modal it's in, or (a menu, a tab) the last button on its way shows as open. */
    const m = modalNow(), last = names.length ? buttonFor(names[names.length - 1], names.length === 1 ? e.anchor : undefined) : null
    const opened = (!!m && inModal(c, m)) || (!!last && openButton(last))
    if (names.length && step && opened) return [ICONS.popup, 'This comment is on another step of this popup', `Go to ${step} and you’ll see it there.`]
    if (names.length && !opened) {
      const open = names.map(words).join(', then ')
      return [ICONS.popup, 'This comment is inside a popup', step ? `Open ${open}, then go to ${step}.` : `Open ${open} and you’ll see it there.`]
    }
    const what = c.group ? (!c.group.length ? 'The spot it was on' : c.group.length === 1 ? 'The element it was on' : `The ${c.group.length} elements it was on`) : e.text ? words(e.text) : e.cue ? words(e.cue) : 'It'
    return [ICONS.notFound, 'Can’t find what this comment is on', `${what} may have changed or been removed. Reply, or resolve it if it’s fixed.`]
  }

  function drawMessages(): void {
    const c = thread ? find(thread) : null
    const list = box.querySelector('.msgs')
    if (!c || !list) return
    clear(list)
    c.messages.forEach((m, i) => list.append(messageRow(c, m, i === 0)))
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
      const ask = h('div', { class: 'reply ask step2' }, ...nameStep(''))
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
      line(box, failed(err, true), 'failed')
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
  }
  function grow(field: HTMLTextAreaElement): void {
    field.style.height = 'auto'
    field.style.height = `${Math.min(field.scrollHeight, 140)}px`
  }
  /* At once, so the first letters typed after a click land in the box; again next frame if the box wasn't ready. */
  /** Focus the box's field now, and again next frame (an app's focus trap may pull it back in between). Closing
      the box cancels the second, so an Esc straight away leaves focus with the page. */
  let refocus = 0
  function focus(sel: string): void {
    const put = () => {
      const f = card.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel)
      if (f && (card.getRootNode() as ShadowRoot).activeElement !== f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length) }
    }
    put()
    cancelFrame(refocus)
    refocus = nextFrame(put)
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
    /* An old comment shown here only while open (its app moved its address): its pin goes with it. */
    const elsewhere = thread ? find(thread)?.page !== page : false
    draft = null
    asking = null
    thread = null
    restoring = null
    cancelFrame(refocus)
    toReveal = false
    if (elsewhere) drawPins()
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
    line(at, 'Not sent yet · Enter to send, Esc to discard.', 'unsent')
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
        case 'css-fold': {
          if (!draft) break
          draft.css = !draft.css
          const sec = hit.el.closest('.css-sec')
          sec?.toggleAttribute('data-folded', !draft.css)
          const body = sec?.querySelector('.reveal')
          body?.toggleAttribute('data-open', draft.css)
          body?.toggleAttribute('inert', !draft.css)
          hit.el.setAttribute('aria-expanded', String(draft.css))
          /* Back to the words: opening the CSS is a glance, not a move away from the comment. */
          focus('[data-field="text"]')
          break
        }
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
    show(id, linked) {
      if (linked) arrivedFor = id
      if (!find(id)) { if (loaded) say(GONE); else want = id; return }
      if (release()) showThread(id)
    },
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

    rich: (m, c) => richText(m, c),
    onScreen(id) { const c = find(id); return !!c && (c.page === page || c.id === thread) && placeOf(c).found },
    quickStatus(id, status) {
      if (!find(id)) return
      void change(store.setStatus(id, status, me)).then(() => status === 'resolved'
        ? say('Resolved', async () => { await change(store.setStatus(id, 'open', me)) })
        : say('Reopened'))
    },
    destroy() { stop(); unwatch(); clearInterval(pageCheck); clearTimeout(loadTimer); clearTimeout(toastTimer); document.removeEventListener('click', onPagePress, true) },
  }
}
