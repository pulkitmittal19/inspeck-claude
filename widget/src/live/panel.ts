/* The comments panel, Figma-style: one list for this page (or every page), filtered from one menu, each row with
 * who and when (and, across pages, where), the comment, and how many replies. A row opens its thread inside the panel, with
 * ↑ ↓ to the next one. Your name lives behind your avatar in the header. The panel moves by its header and
 * stays where you leave it. Like the rest of the widget, it never listens on its own elements: the app hands it
 * each event (`handle`). */
import { append, clear, h } from '../core/dom'
import { actionOf } from '../core/router'
import { enter, leave } from '../core/anim'
import { replies, type Comments } from './comments'
import { addressOf, linkTo, local } from './env'
import { avatar, saveName } from './me'
import type { LiveComment, Me } from './store'
import { ICONS, icon } from './icons'

export interface Panel {
  readonly open: boolean
  toggle(on?: boolean): void
  /** The comments changed: redraw what's showing. */
  refresh(): void
  /** The thread in the panel closed: back to the list. */
  back(): void
  /** ↑ ↓ between threads while one is open in the panel; false when none is. */
  step(dir: -1 | 1): boolean
  /** Esc: a menu, then the panel; false when nothing was open. */
  escape(): boolean
  handle(e: Event): boolean
}

const AGO = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m`
  const hrs = Math.round(m / 60)
  return hrs < 24 ? `${hrs}h` : `${Math.round(hrs / 24)}d`
}
/** A page as people say it: /pricing → Pricing, / → Home. */
const pageName = (page: string) => {
  const last = page.replace(/#.*$/, '').split('/').filter(Boolean).pop()?.replace(/\.html?$/, '') ?? ''
  return last ? last.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase()) : 'Home'
}

export function createPanel(ui: HTMLElement, comments: Comments, me: Me, onToggle: (open: boolean) => void): Panel {
  const count = h('span', { class: 'p-count' })
  const filterBtn = h('button', { class: 'ib', 'data-action': 'p-filter', 'aria-haspopup': 'menu', 'aria-label': 'Filter comments', 'data-tip': 'Filter' }, icon(ICONS.filter))
  const meBtn = h('button', { class: 'me-btn', 'data-action': 'p-me', 'aria-label': 'Your name', 'data-tip': 'Your name' })
  const head = h('div', { class: 'p-head', 'data-drag': '' }, h('h3', {}, 'Comments'), count, h('span', { class: 'spacer' }),
    h('span', { class: 'tools' }, filterBtn, meBtn, h('button', { class: 'ib', 'data-action': 'p-close', 'aria-label': 'Close comments', 'data-tip': 'Close' }, icon(ICONS.close))))
  const list = h('div', { class: 'p-list' })
  const nav = h('div', { class: 'p-nav', hidden: true })
  const slot = h('div', { class: 'slot' })
  const view = h('div', { class: 'p-thread', hidden: true }, nav, slot)
  const home = h('div', { class: 'p-home' }, head, list)
  const panel = h('aside', { class: 'panel', hidden: true, 'aria-label': 'Comments' }, home, view)
  const menu = h('div', { class: 'menu p-menu', hidden: true })
  ui.append(panel, menu)

  let isOpen = false
  let scope: 'page' | 'all' = 'page'
  let showResolved = false
  let showing: string | null = null
  let pos: { r: number; t: number } | null = (() => { try { return JSON.parse(local.get('panel') ?? 'null') } catch { return null } })()
  let drag: { x: number; y: number; r: number; t: number } | null = null

  /** The comments the filters let through: open first, newest first; with every page, this page's first. */
  function shown(): LiveComment[] {
    const here = comments.page
    return comments.all
      .filter(c => (showResolved || c.status === 'open') && (scope === 'all' || c.page === here))
      .sort((a, b) => (a.status === 'resolved' ? 1 : 0) - (b.status === 'resolved' ? 1 : 0) ||
        (scope === 'all' ? (b.page === here ? 1 : 0) - (a.page === here ? 1 : 0) : 0) ||
        (away(a) ? 1 : 0) - (away(b) ? 1 : 0) ||
        Date.parse(b.messages[0].at) - Date.parse(a.messages[0].at))
  }
  /** On this page, open, but its element isn't on screen now (another view of the page, or gone). */
  const away = (c: LiveComment) => c.status === 'open' && c.page === comments.page && !comments.onScreen(c.id)
  const mentionsMe = (c: LiveComment) => c.messages.some(m => m.mentions.includes(me.id))

  /* ---------- drawing ---------- */

  function draw(): void {
    if (!isOpen) return
    const items = shown()
    const open = items.filter(c => c.status === 'open').length
    count.textContent = open ? String(open) : ''
    filterBtn.classList.toggle('on-dot', scope === 'all' || showResolved)
    clear(meBtn)
    meBtn.append(me.name ? avatar(me.id, me.name) : h('span', { class: 'av anon' }, icon(ICONS.user)))
    if (showing) return
    clear(list)
    if (!items.length) {
      list.append(h('div', { class: 'empty' }, scope === 'all' ? 'No open comments on any page.' : `No open comments on ${pageName(comments.page)}.`))
      return
    }
    const firstAway = items.find(away)
    for (const c of items) {
      if (c === firstAway) list.append(h('div', { class: 'p-sub' }, 'Not on screen right now'))
      list.append(row(c))
    }
  }

  /** One calm row: name and time (and, across pages, the page at the far end), the comment, then how many replies.
   *  Hovering puts Resolve (or Reopen) where the page was. Resolved rows recede: a check on the avatar, grey words. */
  function row(c: LiveComment): HTMLElement {
    const first = c.messages[0], n = c.messages.length - 1
    const done = c.status === 'resolved'
    return h('div', { class: done ? 'p-row done' : 'p-row', role: 'button', tabindex: '0', 'data-action': 'p-open', 'data-id': c.id },
      done ? h('span', { class: 'avr' }, avatar(first.by.id, first.by.name), h('span', { class: 'avck' }, icon(ICONS.check, 12, 3))) : avatar(first.by.id, first.by.name),
      h('div', { class: 'row-body' },
        h('div', { class: 'top' }, h('b', {}, first.by.name), h('span', { class: 't' }, AGO(first.at)),
          !done && mentionsMe(c) ? h('i', { class: 'unread', 'aria-label': 'Tags you' }) : null,
          scope === 'all' ? h('span', { class: 'pg' }, icon(ICONS.link, 12), h('span', {}, pageName(c.page))) : null,
          done
            ? h('button', { class: 'qa pill gh', 'data-action': 'p-reopen', 'data-id': c.id }, 'Reopen')
            : h('button', { class: 'qa ib', 'data-action': 'p-resolve', 'data-id': c.id, 'aria-label': 'Resolve', 'data-tip': 'Resolve' }, icon(ICONS.circleCheck))),
        first.deleted ? h('p', { class: 'gone' }, 'Comment deleted') : h('p', {}, ...comments.rich(first, c)),
        done ? h('div', { class: 'meta' }, c.fixed ? 'Fixed by the site’s team' : 'Resolved')
          : n > 0 ? h('div', { class: 'reps' }, icon(ICONS.reply, 12), replies(n)) : null))
  }

  /* ---------- a thread inside the panel ---------- */

  function openThread(id: string): void {
    const c = comments.all.find(x => x.id === id)
    if (!c) return
    if (away(c) || c.page !== comments.page) { if (goTo(c)) return }
    if (!comments.showIn(id, slot)) return
    const from = showing ? null : home
    showing = id
    drawNav()
    if (from) slide(from, view, 'forward')
  }

  /**
   * To where a comment was left, when it isn't on screen here: another page, or this page in another view. A view
   * kept after `#` is switched to in place (Back returns); some apps read their address only when the page loads,
   * so if it isn't on screen a second later, that address loads. Anything else loads straight away, and the link's
   * ?inspeck= opens the thread there. True when the page is going. Never another site. (Bringing it into view, once
   * it's drawn, is the thread's own: see followThread in comments.)
   */
  function goTo(c: LiveComment): boolean {
    const to = addressOf(c.url), now = addressOf(location.href)
    const path = (p: string) => p.replace(/\/+$/, '') || '/'
    if (path(to.pathname) !== path(now.pathname) || to.search !== now.search || c.page !== comments.page) {
      location.href = linkTo(c.url, c.id)
      return true
    }
    if (to.hash !== now.hash) {
      location.hash = to.hash
      /* A second, and at least 30 frames: on a busy machine the app takes longer to draw, and so does this wait. */
      const since = performance.now()
      let frames = 0
      const check = () => {
        /* Moved on (another thread, the list, closed), or it's here: nothing more to do. Words being written in
           its reply box stay: a load would lose them. */
        if (showing !== c.id || comments.onScreen(c.id) || slot.querySelector('textarea')?.value.trim()) return
        if (++frames < 30 || performance.now() - since < 1000) requestAnimationFrame(check)
        else location.href = linkTo(c.url, c.id)
      }
      requestAnimationFrame(check)
    }
    return false
  }

  function drawNav(): void {
    const items = shown(), i = items.findIndex(c => c.id === showing)
    clear(nav)
    append(nav, [
      h('button', { class: 'p-back', 'data-action': 'p-back' }, icon(ICONS.back, 12), 'All comments'),
      items.length > 1 && i >= 0 ? h('span', { class: 'p-pos' }, `${i + 1} of ${items.length}`) : h('span', { class: 'spacer' }),
      items.length > 1 ? h('button', { class: 'ib', 'data-action': 'p-prev', 'aria-label': 'Previous comment (↑)', 'data-tip': 'Previous', 'data-key': '↑' }, icon(ICONS.up)) : null,
      items.length > 1 ? h('button', { class: 'ib', 'data-action': 'p-next', 'aria-label': 'Next comment (↓)', 'data-tip': 'Next', 'data-key': '↓' }, icon(ICONS.down)) : null,
    ])
    nav.hidden = false
  }

  function backToList(): void {
    /* Once: closing the thread already brings the panel back here. */
    if (!showing) return
    showing = null
    draw()
    slide(view, home, 'back')
  }

  /* Between the list and a thread: the old page slides out and fades, the new one slides in a beat later from the
     side it's going to, and the panel's height eases from one to the other. Like the notes widget's settings pages. */
  let settle: (() => void) | null = null
  function slide(from: HTMLElement, to: HTMLElement, dir: 'forward' | 'back'): void {
    settle?.()
    if (panel.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) { from.hidden = true; to.hidden = false; return }
    const before = panel.offsetHeight
    /* The old page stays where it is, out of the flow, while it goes. */
    from.style.cssText = `position:absolute;left:${from.offsetLeft}px;top:${from.offsetTop}px;width:${from.offsetWidth}px;height:${from.offsetHeight}px`
    from.dataset.out = dir
    to.hidden = false
    to.dataset.in = dir
    panel.classList.add('paging')
    /* The height eases on a set height, cleared after. */
    const after = panel.offsetHeight
    panel.style.height = `${before}px`
    void panel.offsetHeight
    panel.style.height = `${after}px`
    const done = () => {
      clearTimeout(timer)
      panel.style.height = ''
      from.hidden = true
      from.style.cssText = ''
      delete from.dataset.out
      delete to.dataset.in
      panel.classList.remove('paging')
      settle = null
    }
    const timer = setTimeout(done, 380)
    settle = done
  }

  function step(dir: -1 | 1): boolean {
    if (!showing) return false
    const items = shown()
    if (items.length < 2) return true
    const i = items.findIndex(c => c.id === showing)
    const next = items[(i + dir + items.length) % items.length]
    if (away(next) || next.page !== comments.page) { if (goTo(next)) return true }
    if (!comments.showIn(next.id, slot)) return true
    showing = next.id
    drawNav()
    return true
  }

  /* ---------- menus: filters, and your name ---------- */

  function showFilter(): void {
    const tick = (on: boolean) => h('span', { class: 'tick' }, on ? icon(ICONS.check, 12) : null)
    clear(menu)
    menu.className = 'menu p-menu filter'
    menu.append(
      h('div', { class: 'lab' }, 'Show comments on'),
      h('button', { class: 'opt', 'data-action': 'p-scope', 'data-scope': 'page', role: 'menuitemradio', 'aria-checked': String(scope === 'page') }, tick(scope === 'page'), 'This page'),
      h('button', { class: 'opt', 'data-action': 'p-scope', 'data-scope': 'all', role: 'menuitemradio', 'aria-checked': String(scope === 'all') }, tick(scope === 'all'), 'All pages'),
      h('div', { class: 'sep' }),
      h('button', { class: 'opt', 'data-action': 'p-resolved', role: 'menuitemcheckbox', 'aria-checked': String(showResolved) }, tick(showResolved), 'Show resolved'),
    )
    placeMenu(filterBtn)
  }

  function showMe(): void {
    clear(menu)
    menu.className = 'menu p-menu me'
    /* The same form with or without a name: given here first, it isn't asked when you comment. */
    const field = h('input', { id: 'lx-rename', 'data-field': 'rename', value: me.name, placeholder: 'Your name', autocomplete: 'name', 'aria-label': 'Your name', spellcheck: 'false' })
    menu.append(
      h('label', { class: 'me-title', for: 'lx-rename' }, 'Your name'),
      h('label', { class: 'well' }, field),
      h('p', { class: 'me-tag', hidden: !me.name }, 'People tag you as ', h('span', { class: 'mention' }, `@${me.name.split(/\s+/)[0]}`)),
      h('div', { class: 'me-foot' }, h('button', { class: 'pill gh', 'data-action': 'p-me-cancel' }, 'Cancel'), h('button', { class: 'pill pk', 'data-action': 'p-me-save', disabled: true }, 'Save')),
    )
    placeMenu(meBtn)
    const f = menu.querySelector<HTMLInputElement>('input')
    if (f) { f.focus(); f.select() }
  }

  function placeMenu(from: HTMLElement): void {
    menu.hidden = false
    const r = from.getBoundingClientRect()
    menu.style.translate = `${Math.round(Math.max(8, r.right - menu.offsetWidth))}px ${Math.round(r.bottom + 4)}px`
  }

  function renamed(field: HTMLInputElement): void {
    const v = field.value.trim()
    ;(menu.querySelector('[data-action="p-me-save"]') as HTMLButtonElement).disabled = !v || v === me.name
    const tag = menu.querySelector<HTMLElement>('.me-tag')!
    tag.hidden = !v
    tag.querySelector('.mention')!.textContent = `@${v.split(/\s+/)[0] ?? ''}`
  }
  function saveRename(): void {
    const v = (menu.querySelector('[data-field="rename"]') as HTMLInputElement | null)?.value.trim()
    menu.hidden = true
    if (!v || v === me.name) return
    saveName(me, v)
    draw()
  }

  /* ---------- placing and moving the panel ---------- */

  function place(): void {
    if (!pos) return
    panel.style.right = `${Math.min(Math.max(8, pos.r), innerWidth - panel.offsetWidth - 8)}px`
    panel.style.top = `${Math.min(Math.max(8, pos.t), innerHeight - panel.offsetHeight - 8)}px`
  }
  addEventListener('resize', place)

  /* ---------- events ---------- */

  function handle(e: Event): boolean {
    const path = e.composedPath()
    const inPanel = path.includes(panel), inMenu = path.includes(menu)
    if (e.type === 'pointerdown' && !inMenu && !(actionOf(e)?.action ?? '').match(/^p-(filter|me)$/)) menu.hidden = true
    if (drag) {
      if (e.type === 'pointermove') { const p = e as PointerEvent; pos = { r: drag.r - (p.clientX - drag.x), t: drag.t + (p.clientY - drag.y) }; place(); return true }
      if (e.type === 'pointerup') { drag = null; panel.classList.remove('dragging'); local.set('panel', JSON.stringify(pos)); return true }
    }
    if (!inPanel && !inMenu) return false
    /* Moved by its header, or by the way-back line while a thread shows. */
    if (e.type === 'pointerdown' && (path.includes(head) || path.includes(nav)) && !(path[0] as Element).closest?.('button') && (e as PointerEvent).button === 0) {
      const p = e as PointerEvent, b = panel.getBoundingClientRect()
      drag = { x: p.clientX, y: p.clientY, r: innerWidth - b.right, t: b.top }
      panel.classList.add('dragging')
      e.preventDefault()
    }
    if (e.type === 'input' && (path[0] as HTMLElement).dataset?.field === 'rename') renamed(path[0] as HTMLInputElement)
    if (e.type === 'keydown') {
      const k = e as KeyboardEvent, t = path[0] as HTMLElement
      if (t.dataset?.field === 'rename') { if (k.key === 'Enter') { k.preventDefault(); saveRename() } if (k.key === 'Escape') { k.preventDefault(); menu.hidden = true } }
      else if ((k.key === 'Enter' || k.key === ' ') && t.classList?.contains('p-row')) { k.preventDefault(); openThread(t.dataset.id!) }
    }
    if (e.type === 'click') {
      const hit = actionOf(e)
      switch (hit?.action) {
        case 'p-open': openThread(hit.el.dataset.id!); break
        case 'p-resolve': comments.quickStatus(hit.el.dataset.id!, 'resolved'); break
        case 'p-reopen': comments.quickStatus(hit.el.dataset.id!, 'open'); break
        case 'p-back': comments.close(); backToList(); break
        case 'p-prev': step(-1); break
        case 'p-next': step(1); break
        case 'p-close': toggle(false); break
        case 'p-filter': menu.hidden || !menu.classList.contains('filter') ? showFilter() : (menu.hidden = true); break
        case 'p-me': menu.hidden || !menu.classList.contains('me') ? showMe() : (menu.hidden = true); break
        case 'p-scope': scope = hit.el.dataset.scope as 'page' | 'all'; draw(); showFilter(); break
        case 'p-resolved': showResolved = !showResolved; draw(); showFilter(); break
        case 'p-me-cancel': menu.hidden = true; break
        case 'p-me-save': saveRename(); break
      }
    }
    return true
  }

  function toggle(on = !isOpen): void {
    if (on === isOpen) return
    if (!on && showing) comments.close()
    isOpen = on
    showing = null
    settle?.()
    view.hidden = true
    home.hidden = false
    menu.hidden = true
    if (on) { panel.hidden = false; enter(panel); draw(); place() } else leave(panel, 140)
    onToggle(on)
  }

  return {
    get open() { return isOpen },
    toggle,
    refresh() { if (showing) { if (!comments.all.some(c => c.id === showing)) backToList(); else drawNav() } else draw() },
    back() { if (showing) backToList() },
    step,
    escape() {
      if (!menu.hidden) { menu.hidden = true; return true }
      if (isOpen) { toggle(false); return true }
      return false
    },
    handle,
  }
}
