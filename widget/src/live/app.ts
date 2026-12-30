/* The live widget: comments on a deployed site, for people who aren't developers.
 *
 * Closed, the page is untouched: one small Inspeck button in the corner. Open (the button, or C), the pointer
 * picks what it's over exactly as the notes widget does in Claude Code (core/pick: the smallest real thing,
 * words as their own part, ↑ ↓ to the parent or child, through invisible layers and into tooltips), and a press
 * chooses it. Holding Space lets clicks reach the page. Holding Option measures, as in the plugin and Figma (../spacing). The button can be dragged anywhere, and stays put.
 *
 * This part is the shell and picking; the comment box, pins, threads and the comments panel build on `chosen`.
 */
import { createHost, type Host } from '../core/host'
import { actionOf, createRouter } from '../core/router'
import { createOutline, type Outline } from '../core/outline'
import { createMarquee, type Box, type Marquee } from '../core/marquee'
import { childToward, clickThroughAt, elementAt, paints, parentOf, pickable, snap, textAt } from '../core/pick'
import { h, isEditable, typingOnPage } from '../core/dom'
import { createSpacing, type Spacing } from '../spacing'
import { enter, leave } from '../core/anim'
import { nextFrame } from '../core/frame'
import { addressOf, areaAddressOf, openedBy } from '../core/address'
import { commonAncestor } from '../core/area'
import { CSS } from './styles'
import { ICONS, icon } from './icons'
import { local } from './env'
import { createComments, type Comments } from './comments'
import { createPanel, type Panel } from './panel'
import type { CommentStore, Me } from './store'

/** The pointer rests this long before a click-through layer (a tooltip) on top is looked for. */
const REST_MS = 90
/** Past this many elements, looking for tooltips at rest would make hovering stutter: it waits for a press. */
const BIG_PAGE = 10_000
/** A press that moves further than this is a drag: an area (the notes widget's own distance). */
const DRAG_PX = 5
const PRESS = new Set(['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'])

/** This widget's own copies in frames: none yet (frames come later), so a frame is picked as one box. */
const noFrames = () => false

/** What was chosen to comment on: one element (or the words in it), or an area. */
export type Chosen =
  | { kind: 'element'; el: Element; words: Text | null; address: ReturnType<typeof addressOf> }
  | { kind: 'area'; holder: Element; members: Element[]; box: Box; address: ReturnType<typeof areaAddressOf> }


export class LiveApp {
  host: Host
  open = false
  target: Element | null = null
  textPick: Text | null = null
  chosen: Chosen | null = null
  comments: Comments
  panel: Panel
  private outline: Outline
  private spacing: Spacing
  /** Option is held: the hovered element's spacing; from where it went down, the distance to any other. */
  private measuring = false
  private measureFrom: Element | null = null
  private marquee: Marquee
  private unroute: () => void
  private bar: HTMLDivElement
  private hint: HTMLDivElement
  /** The how-to line shows on the first open only, until the first click or the panel; this browser remembers it. */
  private hinted = local.get('hinted') === '1'
  private tip: HTMLDivElement
  private shield: HTMLDivElement
  private pointer = { x: -1, y: -1 }
  private pickFrame = 0
  private restTimer = 0
  private raw: Element | null = null
  private rest: Element | null = null
  private overlay: Element | null = null
  private stepped = false
  private through = false
  private down: PointerEvent | null = null
  private drag: { x: number; y: number; r: number; b: number; moved: boolean } | null = null
  private pos: { r: number; b: number } | null = (() => { try { return JSON.parse(local.get('pos') ?? 'null') } catch { return null } })()

  constructor(store: CommentStore, me: Me) {
    this.host = createHost('inspeck-live', CSS)
    const ui = this.host.ui
    ui.className = 'lx'
    this.outline = createOutline(ui)
    this.spacing = createSpacing(ui)
    this.marquee = createMarquee(ui, this.host.el, () => {})
    this.shield = h('div', { class: 'shield', hidden: true })
    this.bar = h('div', { class: 'tb', role: 'toolbar', 'aria-label': 'Inspeck comments' },
      h('button', { class: 'logo', 'data-action': 'open', 'data-tip': 'Comment', 'data-key': 'C', 'aria-label': 'Open Inspeck to comment (C)' }, icon(ICONS.logo, 20, 2)),
      h('div', { class: 'row' },
        h('button', { class: 'inbox', 'data-action': 'inbox', 'data-tip': 'All comments', 'aria-label': 'All comments', tabindex: -1, style: '--i:0' }, icon(ICONS.inbox)),
        h('span', { class: 'sep', 'aria-hidden': 'true' }),
        h('button', { 'data-action': 'close', 'data-tip': 'Close', 'data-key': 'Esc', 'aria-label': 'Close Inspeck', tabindex: -1, style: '--i:1' }, icon(ICONS.close)),
      ),
      h('span', { class: 'count', hidden: true }),
    )
    this.hint = h('div', { class: 'hint', hidden: true }, ...this.hintWords(false))
    this.tip = h('div', { class: 'tip', role: 'tooltip' })
    ui.append(this.shield, this.bar, this.hint, this.tip)
    this.comments = createComments(ui, store, me, {
      done: () => this.unchoose(), count: n => this.setCount(n), changed: () => { this.showHint(); this.panel?.refresh() },
      listed: () => this.panel?.refresh(), back: () => this.panel?.refresh(),
    })
    this.panel = createPanel(ui, this.comments, me, on => {
      this.bar.querySelector('.inbox')?.classList.toggle('on', on)
      this.showHint()
    })
    this.unroute = createRouter(this.host, { ui: e => this.onUi(e), page: e => this.onPage(e) })
    addEventListener('resize', this.place)
    this.place()
  }

  /* ---------- open and closed ---------- */

  setOpen(on: boolean): void {
    if (on === this.open) return
    /* Unsent words hold Inspeck open: the box nudges instead. */
    if (!on && !this.comments.release()) return
    this.open = on
    if (!on) this.panel.toggle(false)
    this.comments.setVisible(on)
    this.bar.toggleAttribute('data-open', on)
    for (const b of this.bar.querySelectorAll<HTMLButtonElement>('.row button')) b.tabIndex = on ? 0 : -1
    ;(this.bar.querySelector('.logo') as HTMLButtonElement).tabIndex = on ? -1 : 0
    if (on) { this.showHint(); if (this.pointer.x >= 0) this.schedulePick() }
    else {
      this.setThrough(false)
      this.setMeasuring(false)
      this.chosen = null
      this.marquee.hide()
      this.setTarget(null)
      leave(this.hint)
      if (local.get('hinted') === '1') this.hinted = true
    }
  }

  /** The open count: comments on this page, on the mark when closed and on All comments when open. */
  setCount(n: number): void {
    const c = this.bar.querySelector('.count') as HTMLElement
    c.textContent = n ? String(n) : ''
    c.hidden = !n
  }

  /** The first-run line: how to comment, or how to get back to commenting while Space lets clicks through. */
  private hintWords(through: boolean): Array<string | HTMLElement> {
    const dot = () => h('i', { 'aria-hidden': 'true' }, '·')
    return through
      ? ['Using the page', dot(), 'let go of', h('kbd', {}, 'Space'), 'to inspect or comment']
      : ['Click to inspect or comment', dot(), 'hold', h('kbd', {}, 'Space'), 'to use the page']
  }

  private showHint(): void {
    /* The line is a first-run lesson: once you've clicked something or opened the panel, it's learned, for good. */
    if (this.chosen || this.comments?.open || this.panel?.open) this.hinted = true
    if (this.hinted || !this.open) { leave(this.hint); return }
    enter(this.hint)
    local.set('hinted', '1')
    nextFrame(this.placeHint)
  }

  /* ---------- the button's place: anywhere, dragged, kept by its distance from the bottom-right corner ---------- */

  private place = (): void => {
    if (this.pos) {
      this.bar.style.right = `${Math.min(Math.max(8, this.pos.r), innerWidth - this.bar.offsetWidth - 8)}px`
      this.bar.style.bottom = `${Math.min(Math.max(8, this.pos.b), innerHeight - this.bar.offsetHeight - 8)}px`
    }
    this.placeHint()
  }

  /** The hint ends at the button's right edge, kept 8px inside the window either way (on a narrow screen it wraps,
      see .hint), above the button unless near the top. */
  private placeHint = (): void => {
    /* Measured from the left edge, where it has the whole width: its size, not one squeezed by where it last was. */
    this.hint.style.left = '0px'
    const t = this.bar.getBoundingClientRect(), w = this.hint.offsetWidth, hh = this.hint.offsetHeight
    this.hint.style.left = `${Math.max(8, Math.min(t.right - w, innerWidth - w - 8))}px`
    this.hint.style.top = t.top > hh + 16 ? `${t.top - hh - 8}px` : `${t.bottom + 8}px`
  }

  private dragFrom(p: PointerEvent): void {
    const t = this.bar.getBoundingClientRect()
    this.drag = { x: p.clientX, y: p.clientY, r: innerWidth - t.right, b: innerHeight - t.bottom, moved: false }
  }

  private dragMove(p: PointerEvent): void {
    const d = this.drag!
    const dx = p.clientX - d.x, dy = p.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) { d.moved = true; this.bar.classList.add('dragging'); this.tip.removeAttribute('data-show') }
    this.pos = { r: d.r - dx, b: d.b - dy }
    this.place()
  }

  /** Ends a drag; true when it moved (so the release isn't a click on the button). */
  private dragEnd(): boolean {
    const moved = !!this.drag?.moved
    this.drag = null
    if (moved) { this.bar.classList.remove('dragging'); local.set('pos', JSON.stringify(this.pos)) }
    return moved
  }

  /* ---------- picking: the notes widget's rules (core/pick), the same element every time ---------- */

  private schedulePick(): void {
    if (this.pickFrame || this.chosen || this.marquee.dragging) return
    this.pickFrame = nextFrame(() => {
      this.pickFrame = 0
      if (!this.open || this.chosen || this.through) return
      const { x, y } = this.pointer
      const o = this.overlay
      const onOverlay = !!o && o.isConnected && paints(o) && (r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)(o.getBoundingClientRect())
      if (!onOverlay) this.overlay = null
      const raw = onOverlay ? o : elementAt(x, y, this.host.el, noFrames)
      clearTimeout(this.restTimer)
      if (!onOverlay) this.restTimer = window.setTimeout(() => this.lookThrough(), REST_MS)
      /* ↑/↓ choices hold until the pointer moves onto a different element. */
      if (this.stepped && raw === this.raw) return
      if (raw && raw === this.rest) return
      this.rest = null
      this.raw = raw
      this.stepped = false
      this.pickAt(raw, x, y)
    })
  }

  private pickAt(raw: Element | null, x: number, y: number): void {
    const el = raw ? snap(raw) : null
    this.setTarget(el, el ? textAt(el, x, y) : null)
  }

  private lookThrough(): void {
    if (!this.open || this.chosen || this.marquee.dragging || this.stepped || this.through) return
    if (document.getElementsByTagName('*').length > BIG_PAGE) return
    const found = clickThroughAt(this.pointer.x, this.pointer.y, this.host.el)
    if (!found || found === this.raw) return
    this.overlay = found
    this.raw = found
    this.rest = null
    this.setTarget(found)
  }

  setTarget(el: Element | null, words: Text | null = null): void {
    if (this.chosen) return
    if (!pickable(el, this.host.el)) el = null
    this.target = el
    this.textPick = el ? words : null
    this.cover(el)
    if (el) this.outline.show(el, this.textPick)
    else this.outline.hide()
    if (this.measuring && el) this.measure(el)
  }

  /* ---------- Option: spacing, as the plugin measures it ---------- */

  private setMeasuring(on: boolean): void {
    if (on === this.measuring) return
    this.measuring = on
    this.measureFrom = on ? this.target : null
    if (on && this.target) this.measure(this.target)
    else this.spacing.hide()
  }

  /** The element Option went down on shows its own spacing; any other, its distance from it. */
  private measure(el: Element): void {
    if (this.measureFrom && !this.measureFrom.isConnected) this.measureFrom = null
    this.measureFrom ??= el
    if (el === this.measureFrom) this.spacing.draw(el)
    else this.spacing.distance(this.measureFrom, el)
  }

  /** A frame from another site takes every move and click: while it's the pick, a shield lies over it. */
  private cover(el: Element | null): void {
    const over = el instanceof HTMLIFrameElement && !this.chosen
    this.shield.hidden = !over
    if (!over) return
    const r = el.getBoundingClientRect()
    Object.assign(this.shield.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
  }

  private step(dir: 'up' | 'down'): void {
    if (!this.target || this.chosen) return
    if (dir === 'up' && this.textPick) { this.stepped = true; this.setTarget(this.target); return }
    const next = dir === 'up' ? parentOf(this.target) : childToward(this.target, this.pointer.x, this.pointer.y)
    if (next && pickable(next, this.host.el)) { this.stepped = true; this.setTarget(next) }
  }

  private setThrough(on: boolean): void {
    if (on === this.through) return
    this.through = on
    this.host.ui.querySelector('.outline')?.toggleAttribute('data-through', on)
    this.hint.replaceChildren(...this.hintWords(on))
    /* New words, new width: kept ending at the button and inside the window. */
    if (!this.hint.hidden) this.placeHint()
  }

  /* ---------- choosing ---------- */

  /** A press on the page: choose what's picked there (fresh, at the press point). */
  private pressAt(p: PointerEvent): void {
    this.pointer = { x: p.clientX, y: p.clientY }
    const raw = clickThroughAt(p.clientX, p.clientY, this.host.el) ?? elementAt(p.clientX, p.clientY, this.host.el, noFrames)
    this.rest = null
    if (!this.stepped || raw !== this.raw) { this.raw = raw; this.stepped = false; this.pickAt(raw, p.clientX, p.clientY) }
    if (!this.target) return
    this.setMeasuring(false)
    this.chosen = { kind: 'element', el: this.target, words: this.textPick, address: addressOf(this.target, this.textPick) }
    this.showHint()
    this.comments.compose(this.chosen)
  }

  /** Put down what was chosen: back to picking where the pointer is. */
  unchoose(): void {
    if (!this.chosen) return
    this.chosen = null
    this.marquee.hide()
    this.outline.hide()
    this.target = null
    this.rest = elementAt(this.pointer.x, this.pointer.y, this.host.el, noFrames)
    this.showHint()
    if (this.open) this.schedulePick()
  }

  /* ---------- events ---------- */

  private onUi(e: Event): void {
    /* Tips first: any button in the widget with a data-tip shows one, wherever it is. */
    if (e.type === 'pointerover' || e.type === 'pointerout') this.showTip(e)
    /* A key the comment card didn't take itself (focus on a pin, Resolve, ⋯) still reaches Esc and the shortcuts. */
    if (this.comments.handle(e)) { if (e.type === 'keydown' && !e.defaultPrevented) this.onKey(e as KeyboardEvent); return }
    if (this.panel.handle(e)) { if (e.type === 'keydown') this.onKey(e as KeyboardEvent); return }
    if (e.type === 'pointerdown' && (e as PointerEvent).button === 0 && (e.composedPath() as Element[]).includes(this.bar)) this.dragFrom(e as PointerEvent)
    if (e.type === 'pointermove' && this.drag) { this.dragMove(e as PointerEvent); return }
    if (e.type === 'pointerup' && this.drag) { if (this.dragEnd()) { this.dragged = true; return } }
    if (e.type === 'pointerover' && this.open && !this.chosen) this.setTarget(null)
    if (e.type === 'click') {
      if (this.dragged) { this.dragged = false; return }
      const a = actionOf(e)?.action
      if (a === 'open') this.setOpen(true)
      if (a === 'close') this.setOpen(false)
      if (a === 'inbox') this.panel.toggle()
    }
    if (e.type === 'keydown') this.onKey(e as KeyboardEvent)
    if (e.type === 'keyup' && (e as KeyboardEvent).code === 'Space' && this.through) { this.setThrough(false); this.schedulePick() }
    if (e.type === 'keyup' && (e as KeyboardEvent).key === 'Alt') this.setMeasuring(false)
  }
  private dragged = false
  private blocked = false

  private showTip(e: Event): void {
    const b = (e.type === 'pointerover' ? (e.composedPath() as Element[]).find(n => n instanceof HTMLElement && n.dataset.tip) : null) as HTMLElement | null
    this.hint.toggleAttribute('data-under', !!b && !this.drag)
    if (!b || this.drag) { this.tip.removeAttribute('data-show'); return }
    this.tip.replaceChildren(b.dataset.tip!, ...(b.dataset.key ? [h('kbd', {}, b.dataset.key)] : []))
    this.tip.setAttribute('data-show', '')
    const r = b.getBoundingClientRect(), w = this.tip.offsetWidth
    this.tip.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))}px`
    this.tip.style.top = `${r.top - 32 < 8 ? r.bottom + 8 : r.top - 32}px`
  }

  private onPage(e: Event): 'swallow' | 'stop' | void {
    /* A drag of the button carries on over the page. */
    if (this.drag) {
      if (e.type === 'pointermove') { this.dragMove(e as PointerEvent); return 'swallow' }
      if (e.type === 'pointerup') { if (this.dragEnd()) this.dragged = true; return 'swallow' }
    }
    if (e.type === 'keydown') return this.onKey(e as KeyboardEvent)
    /* The panel being dragged by its header carries on over the page; a press on the page puts its menu away. */
    if ((e.type === 'pointermove' || e.type === 'pointerup' || e.type === 'pointerdown') && this.panel.handle(e)) return 'swallow'
    if (e.type === 'keyup' && (e as KeyboardEvent).code === 'Space' && this.through) { this.setThrough(false); this.schedulePick(); return }
    /* Measured: the release is Inspeck's (on Windows, Alt alone would open the browser's menu). */
    if (e.type === 'keyup' && (e as KeyboardEvent).key === 'Alt' && this.measuring) { this.setMeasuring(false); return 'swallow' }
    if (e.type === 'blur' && e.target === window) { if (this.through) this.setThrough(false); this.setMeasuring(false) }
    if (e.type === 'pointermove') {
      const p = e as PointerEvent
      this.pointer = { x: p.clientX, y: p.clientY }
      if (!this.open) return
      /* The pointer says whether Option is down, even when the page doesn't have the keyboard or a key-up was missed. */
      if (p.altKey !== this.measuring && (!p.altKey || !this.chosen)) this.setMeasuring(p.altKey)
      if (this.areaMove(p)) return 'swallow'
      this.schedulePick()
      return
    }
    if (!this.open) return
    if (e.type === 'mouseout' && !(e as MouseEvent).relatedTarget && !this.chosen) { this.setTarget(null); return }
    if (PRESS.has(e.type)) {
      if (this.through) return
      if (e.type === 'pointerdown' && (e as PointerEvent).button === 0) {
        this.comments.handle(e)
        /* An open box with unsent words keeps them: it nudges, and this press chooses nothing. */
        this.blocked = !this.comments.release()
        if (!this.blocked) this.down = e as PointerEvent
      }
      if (e.type === 'pointerup' && !this.blocked) this.pointerUp()
      return 'swallow'
    }
  }

  /** A press that moves becomes an area; returns true while one is being drawn. */
  private areaMove(p: PointerEvent): boolean {
    if (this.down && !this.marquee.dragging && (p.buttons & 1) && !this.chosen &&
      Math.hypot(p.clientX - this.down.clientX, p.clientY - this.down.clientY) > DRAG_PX) {
      this.setTarget(null)
      this.marquee.start(this.down.clientX, this.down.clientY)
    }
    if (!this.marquee.dragging) return false
    if (!(p.buttons & 1)) { this.pointerUp(); return true }
    this.marquee.move(p.clientX, p.clientY)
    return true
  }

  private pointerUp(): void {
    const d = this.down
    this.down = null
    if (this.marquee.dragging) {
      this.setMeasuring(false)
      const { box, members } = this.marquee.end()
      if (members.length === 1) {
        this.marquee.hide()
        this.setTarget(members[0])
        this.chosen = { kind: 'element', el: members[0], words: null, address: addressOf(members[0]) }
      } else {
        /* Drawn over nothing: what's under its middle holds it, so its pin goes and comes back with that view. */
        const holder = commonAncestor(members) ?? (members.length ? null : elementAt((box.left + box.right) / 2, (box.top + box.bottom) / 2, this.host.el, noFrames)) ?? document.body
        const address = areaAddressOf(holder, members, box)
        /* Inside a modal or a tab: what opens it, as for a single element. */
        Object.assign(address.element, openedBy(holder))
        this.marquee.hold(members, members.length ? null : { left: box.left + scrollX, top: box.top + scrollY, right: box.right + scrollX, bottom: box.bottom + scrollY })
        this.chosen = { kind: 'area', holder, members, box, address }
      }
      this.showHint()
      this.comments.compose(this.chosen)
      return
    }
    if (d && !this.chosen) this.pressAt(d)
  }

  private onKey(e: KeyboardEvent): 'swallow' | 'stop' | void {
    /* Option types nothing on its own, so it measures even with the page's own field focused; not in Inspeck's
       own (your name), nor with a comment box open. As in Figma. */
    if (e.key === 'Alt') {
      const own = e.composedPath().includes(this.host.el) && isEditable(e.composedPath()[0] as Element)
      if (this.open && !this.chosen && !own) this.setMeasuring(true)
      return
    }
    const typing = typingOnPage(e)
    if (typing) return
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey
    if ((e.key === 'c' || e.key === 'C') && plain && !e.repeat && !this.chosen) { this.setOpen(!this.open); return 'swallow' }
    if (!this.open) return
    if (e.key === 'Escape') { if (!this.comments.escape() && !this.panel.escape()) this.setOpen(false); return 'swallow' }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && this.panel.step(e.key === 'ArrowUp' ? -1 : 1)) return 'swallow'
    if (e.code === 'Space' && !this.chosen) { if (!this.through) { this.setThrough(true); this.outline.hide() } ; return 'swallow' }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { this.step(e.key === 'ArrowUp' ? 'up' : 'down'); return 'swallow' }
  }

  destroy(): void {
    this.comments.destroy()
    removeEventListener('resize', this.place)
    clearTimeout(this.restTimer)
    this.unroute()
    this.host.destroy()
  }
}
