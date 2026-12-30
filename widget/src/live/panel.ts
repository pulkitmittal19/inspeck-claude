/* The comments panel, Figma-style: one list for this page (or every page), filtered from one menu, each row with
 * who and when (and, across pages, where), the comment, and how many replies. A row opens its thread inside the panel, with
 * ↑ ↓ to the next one. Your name lives behind your avatar in the header. It always opens at the top right, so it's
 * never taken for one comment's thread (those open beside their pin); its header moves it while it's open. Like the rest of the widget, it never listens on its own elements: the app hands it
 * each event (`handle`). */
import { clear, h } from '../core/dom'
import { actionOf } from '../core/router'
import { enter, leave } from '../core/anim'
import { replies, type Comments } from './comments'
import { addressOf, linkTo, tidyPath } from './env'
import { avatar, saveName } from './me'
import type { LiveComment, Me } from './store'
import { ICONS, icon } from './icons'

export interface Panel {
  readonly open: boolean
  toggle(on?: boolean): void
  /** The comments changed, or a thread opened or closed: redraw the list (the open thread's row is selected). */
  refresh(): void
  /** ↑ ↓ between threads while one listed here is open; false when none is. */
  step(dir: -1 | 1): boolean
  /** Esc: a menu, then the panel; false when nothing was open. */
  escape(): boolean
  handle(e: Event): boolean
}

/** Set when a row loads another page: the panel opens again there (index.ts). */
export const PANEL_AFTER_LOAD = 'inspeck-live:panel-after-load'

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
  /* Always the list, as in Figma: a row opens its thread beside its pin on the page, and stays selected here. */
  const panel = h('aside', { class: 'panel', hidden: true, 'aria-label': 'Comments' }, head, list)
  const menu = h('div', { class: 'menu p-menu', hidden: true })
  ui.append(panel, menu)

  let isOpen = false
  /* Every page by default: one list of the site's comments, this page's first. */
  let scope: 'page' | 'all' = 'all'
  let showResolved = false
  /* Where it was dragged to, while it's open. */
  let pos: { r: number; t: number } | null = null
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
  /* Open but not on screen here: in another view of this page, or on another page (so they sit under one line). */
  const away = (c: LiveComment) => c.status === 'open' && !comments.onScreen(c.id)
  const mentionsMe = (c: LiveComment) => c.messages.some(m => m.mentions.includes(me.id))

  /* ---------- drawing ---------- */

  function draw(): void {
    if (!isOpen) return
    const items = shown()
    const open = items.filter(c => c.status === 'open').length
    count.textContent = open ? String(open) : ''
    filterBtn.classList.toggle('on-dot', scope === 'page' || showResolved)
    clear(meBtn)
    meBtn.append(me.name ? avatar(me.id, me.name) : h('span', { class: 'av anon' }, icon(ICONS.user)))
    clear(list)
    if (!items.length) {
      list.append(h('div', { class: 'empty' }, icon(ICONS.inbox, 20), scope === 'all' ? 'No open comments on any page.' : `No open comments on ${pageName(comments.page)}.`))
      return
    }
    /* This screen's first (see shown), as one list: no heading between them. */
    for (const c of items) list.append(row(c))
  }

  /** One calm row: name and time (and, across pages, the page at the far end), the comment, then how many replies.
   *  Hovering puts Resolve (or Reopen) where the page was. Resolved rows recede: a check on the avatar, grey words. */
  function row(c: LiveComment): HTMLElement {
    const first = c.messages[0], n = c.messages.length - 1
    const done = c.status === 'resolved'
    const on = comments.thread === c.id
    return h('div', { class: `p-row${done ? ' done' : ''}${on ? ' on' : ''}`, role: 'button', tabindex: '0', 'aria-current': on ? 'true' : null, 'data-action': 'p-open', 'data-id': c.id },
      done ? h('span', { class: 'avr' }, avatar(first.by.id, first.by.name), h('span', { class: 'avck' }, icon(ICONS.check, 12, 3))) : avatar(first.by.id, first.by.name),
      h('div', { class: 'row-body' },
        h('div', { class: 'top' }, h('b', {}, first.by.name), h('span', { class: 't' }, AGO(first.at)),
          !done && mentionsMe(c) ? h('i', { class: 'unread', 'aria-label': 'Tags you' }) : null,
          scope === 'all' ? h('span', { class: 'pg' }, icon(ICONS.link, 12), h('span', {}, pageName(c.page))) : null,
          done
            ? h('button', { class: 'qa pill gh', 'data-action': 'p-reopen', 'data-id': c.id }, 'Reopen')
            : h('button', { class: 'qa ib', 'data-action': 'p-resolve', 'data-id': c.id, 'aria-label': 'Resolve', 'data-tip': 'Resolve' }, icon(ICONS.circleCheck))),
        first.deleted ? h('p', { class: 'gone' }, 'Comment deleted') : h('p', {}, ...comments.rich(first, c)),
        done ? h('div', { class: 'meta' }, 'Resolved')
          : n > 0 ? h('div', { class: 'reps' }, icon(ICONS.reply, 12), replies(n)) : null))
  }

  /* ---------- a thread inside the panel ---------- */

  /** Opens a comment where it was left: its page loads if it's another (the panel opens again there), and its
      thread opens beside its pin; its row stays selected here. */
  function openThread(id: string): void {
    const c = comments.all.find(x => x.id === id)
    if (!c) return
    if (away(c) || c.page !== comments.page) { if (goTo(c)) return }
    comments.show(id)
    draw()
  }

  /**
   * To where a comment was left, when that's another page or another `?query`: that address loads, and the link's
   * ?inspeck= opens the thread there. True when the page is going. Never another site. A `#view` of this page, and
   * what's open on top of it, the thread brings back itself once it opens (restore in comments); bringing it into
   * view is the thread's too (followThread).
   */
  function goTo(c: LiveComment): boolean {
    const to = addressOf(c.url), now = addressOf(location.href)
    if (tidyPath(to.pathname) !== tidyPath(now.pathname) || to.search !== now.search || c.page !== comments.page) {
      /* The panel opens again on the page it's going to, with this comment selected. */
      try { sessionStorage.setItem(PANEL_AFTER_LOAD, '1') } catch { /* not kept */ }
      location.href = linkTo(c.url, c.id)
      return true
    }
    return false
  }

  /** ↑ ↓ with a thread open: the comment before or after it in the list opens. */
  function step(dir: -1 | 1): boolean {
    const now = comments.thread
    const items = shown()
    const i = items.findIndex(c => c.id === now)
    if (i < 0) return false
    if (items.length > 1) openThread(items[(i + dir + items.length) % items.length].id)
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
    if (!pos) {
      /* The top right corner; under the Inspeck button when that was dragged up there. */
      panel.style.right = panel.style.top = ''
      const tb = ui.querySelector('.tb')!.getBoundingClientRect()
      if (tb.top < 60 && tb.right > innerWidth - panel.offsetWidth - 20) panel.style.top = `${Math.round(tb.bottom + 8)}px`
      return
    }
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
      if (e.type === 'pointerup') { drag = null; panel.classList.remove('dragging'); return true }
    }
    if (!inPanel && !inMenu) return false
    /* Moved by its header. */
    if (e.type === 'pointerdown' && path.includes(head) && !(path[0] as Element).closest?.('button') && (e as PointerEvent).button === 0) {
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
    isOpen = on
    menu.hidden = true
    if (on) { pos = null; panel.hidden = false; enter(panel); draw(); place() } else leave(panel, 140)
    onToggle(on)
  }

  return {
    get open() { return isOpen },
    toggle,
    refresh: draw,
    step,
    escape() {
      if (!menu.hidden) { menu.hidden = true; return true }
      if (isOpen) { toggle(false); return true }
      return false
    },
    handle,
  }
}
