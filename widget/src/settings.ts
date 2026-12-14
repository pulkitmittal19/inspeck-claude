/* Settings, from the sliders button in the pill: how the CSS card writes sizes
 * and colours, whether notes go to Claude as you place them, and the
 * shortcuts. A small panel above the pill (below it when the pill is at the
 * top); a press anywhere else or Escape puts it away.
 *
 * Shortcuts is a second page of the same panel: the panel slides over to it
 * and back, growing or shrinking to fit the page it shows. One list: the key worth learning, I, first,
 * then the quicker ways to look closer. While it's showing, a key you
 * press lights up its keycap, so the list answers "which one was that?". */
import { enter, leave } from './core/anim'
import { pageHref, pageUrl, SERVER, TAB_ID } from './env'
import { copyToClipboard, h, svg } from './core/dom'
import { ICONS } from './icons'
import { SHORTCUTS, shortcutRow } from './keys'
import { prefs, type Prefs } from './prefs'
import { actionOf } from './core/router'
import { api, call } from './api'

/** Settings › Comments on your live site: its own small script (sites.ts), loaded the first time that page opens. */
export interface Sites { mount(box: HTMLElement, ctx: SitesContext): void; click(action: string, el: HTMLElement): void }
export interface SitesContext { call: typeof call; page: string; tab: string; h: typeof h; svg: typeof svg; icons: typeof ICONS; copy: typeof copyToClipboard; close(): void }
declare global { interface Window { __INSPECK_SITES__?: Sites } }

/** What the person sends in their Claude chat so it listens for notes: Claude links this site to the chat
    and starts its watcher. The address says which app, so the notes go to that chat with others open. */
export const listenMessage = () => `Listen for my Inspeck notes on ${pageUrl().origin}`

/* "As is": each value the way the code writes it (px here, rem there), which is what the card starts with. */
const ROWS: Array<{ key: 'sizes' | 'colors'; label: string; options: Array<[string, string]> }> = [
  { key: 'sizes', label: 'Sizes', options: [['written', 'As is'], ['px', 'px'], ['rem', 'rem']] },
  { key: 'colors', label: 'Colors', options: [['written', 'As is'], ['hex', 'hex'], ['rgb', 'rgb'], ['oklch', 'oklch']] },
]

/** How long a page change takes (matches the CSS). */
const PAGE_MS = 320

export interface Settings {
  readonly open: boolean
  toggle(): void
  hide(): void
  /** A key went down or up anywhere: on the Shortcuts page, its keycap shows it. */
  key(name: string, down: boolean): void
  /** Events inside the panel. Returns true if handled. */
  handle(e: Event): boolean
  contains(e: Event): boolean
}

export function createSettings(ui: HTMLElement, onToggle: (open: boolean) => void): Settings {
  const el = h('div', { class: 'settings', role: 'dialog', 'aria-label': 'Inspeck settings', hidden: true })
  ui.appendChild(el)
  let open = false

  /* ---------- the main page ----------
     Built once; a change only moves the selection, so hover and focus stay put.
     The two features lead, each with one line on who it reaches: notes go to your Claude chat, comments
     are for your team on the live site. Then a line, then how the card writes values, then the keys. */
  const main = h('div', { class: 'set-view' })
  /* Off: notes wait on the page until you ask Claude for them in the chat. On: each goes as you place it. */
  const live = h('button', { type: 'button', class: 'switch', role: 'switch', 'data-action': 'live', 'aria-labelledby': 'ix-set-live' }, h('span', { class: 'knob' }))
  /* Auto-send sends each note to the chat, but Claude only picks one up by itself while the chat is
     listening, and only the chat can start that. So turning Auto-send on, this asks whether a chat is
     listening for this tab (in Claude's own browser it usually is): if so, it just says so; if not, it gives
     the line to send there once. It shows just then, as the switch goes on; opening Settings again, it's gone. */
  let justTurnedOn = false
  /* Whether a chat is listening: unknown (null) until the answer comes. */
  let heard: boolean | null = null
  const copyBtn = h('button', { type: 'button', class: 'listen-copy', 'data-action': 'copy-listen', 'aria-label': 'Copy the message' }, svg(ICONS.copy, 16, 1.875))
  const listenOk = h('p', { class: 'listen-line listen-ok' }, svg(ICONS.check, 12, 2.5), 'Going to your Claude chat')
  const listenAsk = h('div', {},
    h('p', { class: 'listen-line' }, 'Now send this in your Claude chat, once per chat, so Claude picks notes up as they come:'),
    h('div', { class: 'listen-msg' }, h('span', {}, listenMessage()), copyBtn))
  const listenHint = h('div', { class: 'listen-wrap' }, h('div', { class: 'listen' }, listenOk, listenAsk))
  const chevron = () => h('span', { class: 'set-end' }, svg(ICONS.chevron, 12, 2.5))
  const two = (id: string, title: string, sub: string) => h('span', { class: 'tx' }, h('span', { class: 't', id }, title), h('span', { class: 's' }, sub))
  /* Sizes and Colors: the value, quietly, and a small menu under it. */
  const pickers = ROWS.map(row => {
    const shown = h('span', {})
    const btn = h('button', { type: 'button', class: 'pick', 'data-action': 'pick', 'data-key': row.key, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-labelledby': `ix-set-${row.key}` }, shown, svg(ICONS.caret, 12, 2.5))
    const menu = h('div', { class: 'set-menu', role: 'menu', hidden: true },
      ...row.options.map(([value, text]) => h('button', {
        type: 'button', class: 'seg-opt', role: 'menuitemradio', 'data-action': 'pref', 'data-key': row.key, 'data-value': value,
      }, text, svg(ICONS.check, 12, 2.5))))
    const rowEl = h('div', { class: 'set-row1' }, h('span', { id: `ix-set-${row.key}` }, row.label), btn, menu)
    return { key: row.key, options: row.options, shown, btn, menu, rowEl }
  })
  const closeMenus = (except?: HTMLElement) => {
    for (const p of pickers) if (p.menu !== except) { p.menu.hidden = true; p.btn.setAttribute('aria-expanded', 'false') }
    el.toggleAttribute('data-menu', pickers.some(p => !p.menu.hidden))
  }
  main.append(
    h('div', { class: 'set-row2 set-toggle' }, two('ix-set-live', 'Auto-send notes', 'Straight to your Claude chat'), live),
    listenHint,
    h('button', { type: 'button', class: 'set-row2 set-nav', 'data-action': 'set-page', 'data-page': 'sites' }, two('ix-set-sites', 'Live site comments', 'Your team, on the live site'), chevron()),
    h('div', { class: 'set-line', role: 'separator' }),
    ...pickers.map(p => p.rowEl),
    h('button', { type: 'button', class: 'set-row1 set-nav', 'data-action': 'set-page', 'data-page': 'keys' }, h('span', {}, 'Keyboard shortcuts'), chevron()),
  )

  /* ---------- the Shortcuts page ---------- */
  const keys = h('div', { class: 'set-view', 'data-off': '', 'aria-hidden': 'true', inert: true },
    h('button', { type: 'button', class: 'set-back', 'data-action': 'set-page', 'data-page': 'main', 'aria-label': 'Back to settings' },
      h('span', { class: 'set-back-icon' }, svg(ICONS.chevron, 12, 2.5)), 'Keyboard shortcuts'),
    h('div', { class: 'sc-list' }, ...SHORTCUTS.map(shortcutRow)),
  )
  const sitesBox = h('div', {})
  const sites = h('div', { class: 'set-view', 'data-off': '', 'aria-hidden': 'true', inert: true },
    h('button', { type: 'button', class: 'set-back', 'data-action': 'set-page', 'data-page': 'main', 'aria-label': 'Back to settings' },
      h('span', { class: 'set-back-icon' }, svg(ICONS.chevron, 12, 2.5)), 'Live site comments'),
    sitesBox)
  el.append(main, keys, sites)
  const views = { main, keys, sites }
  type Page = keyof typeof views
  const mountSites = () => window.__INSPECK_SITES__?.mount(sitesBox, { call, page: pageHref(), tab: TAB_ID, h, svg, icons: ICONS, copy: copyToClipboard, close: () => set(false) })

  let page: Page = 'main'
  let settle = 0
  let settled = () => {}
  /** Slide to a page: the old one slides away and fades as the new one slides in over it. */
  const show = (to: Page, animate = true) => {
    if (to === page) return
    /* A change still under way finishes at once, so a quick back-and-forth never leaves a page stranded. */
    clearTimeout(settle)
    settled()
    const leaving = views[page]
    const coming = views[to]
    const dir = to === 'main' ? 'back' : 'forward'
    page = to
    if (to === 'keys') paint()
    if (to === 'sites') {
      if (window.__INSPECK_SITES__) mountSites()
      else document.head.append(Object.assign(document.createElement('script'), { src: `${SERVER}/inspeck-sites.js`, onload: mountSites }))
    }
    /* Off: not shown, read or reached, and taking no room. */
    const off = (v: HTMLElement, o: boolean) => { v.toggleAttribute('data-off', o); v.toggleAttribute('inert', o); v.setAttribute('aria-hidden', String(o)) }
    /* The panel goes from the height it has to the new page's, while the pages cross. */
    const from = el.offsetHeight
    off(coming, false)
    if (!animate) { off(leaving, true); return }
    const pad = parseFloat(getComputedStyle(el).paddingTop) + parseFloat(getComputedStyle(el).paddingBottom)
    el.style.height = `${from}px`
    void el.offsetHeight
    el.style.height = `${coming.offsetHeight + pad}px`
    leaving.dataset.out = dir
    coming.dataset.in = dir
    settled = () => {
      settled = () => {}
      off(leaving, true)
      delete leaving.dataset.out
      delete coming.dataset.in
      /* Settled: back to fitting its page, so a line that opens on it (Auto-send's) has room. */
      el.style.height = ''
    }
    settle = window.setTimeout(settled, PAGE_MS)
  }

  const sync = () => {
    const now = prefs.get()
    for (const b of Array.from(el.querySelectorAll<HTMLElement>('.seg-opt'))) {
      b.setAttribute('aria-checked', String(now[b.dataset.key as 'sizes' | 'colors'] === b.dataset.value))
    }
    for (const p of pickers) p.shown.textContent = p.options.find(([v]) => v === now[p.key])?.[1] ?? p.options[0][1]
    live.setAttribute('aria-checked', String(now.send === 'live'))
    if (now.send !== 'live') justTurnedOn = false
    listenOk.hidden = heard !== true
    listenAsk.hidden = heard !== false
    listenHint.toggleAttribute('data-open', justTurnedOn && heard !== null)
  }
  /* Copied: the button turns into a tick for a moment. The page's clipboard, or, where that's not
     allowed (some embedded browsers), a selection copied the old way. */
  let copiedTimer = 0
  const copyListen = async () => {
    const ok = await copyToClipboard(listenMessage(), el)
    copyBtn.replaceChildren(svg(ok ? ICONS.check : ICONS.copy, 16, 1.875))
    copyBtn.toggleAttribute('data-copied', ok)
    copyBtn.setAttribute('aria-label', ok ? 'Copied' : 'Couldn’t copy: select the message and copy it')
    clearTimeout(copiedTimer)
    copiedTimer = window.setTimeout(() => {
      copyBtn.replaceChildren(svg(ICONS.copy, 16, 1.875))
      copyBtn.removeAttribute('data-copied')
      copyBtn.setAttribute('aria-label', 'Copy the message')
    }, 1600)
  }
  sync()
  prefs.onChange(sync)


  const set = (o: boolean) => {
    if (o === open) return
    open = o
    if (o) { sync(); enter(el) } else leave(el, 120, () => { show('main', false); closeMenus(); lit.clear(); paint(); justTurnedOn = false; sync() })
    onToggle(o)
  }

  /* The keys held down right now, by name: their keycaps on the Shortcuts page show pressed. */
  const lit = new Set<string>()
  const paint = () => {
    for (const c of Array.from(keys.querySelectorAll<HTMLElement>('.cap'))) c.toggleAttribute('data-down', lit.has(c.dataset.k ?? ''))
  }

  return {
    get open() { return open },
    toggle() { set(!open) },
    hide() { set(false) },
    key(name, down) {
      if (down === lit.has(name)) return
      if (down) lit.add(name); else lit.delete(name)
      if (open && page === 'keys') paint()
    },
    contains: e => e.composedPath().includes(el),
    handle(e) {
      if (!open || !e.composedPath().includes(el)) return false
      /* The page keeps the keyboard: F, C and Option still work with the panel open. */
      /* The message to send can be selected and copied by hand. */
      if (e.type === 'mousedown') { if (!(e.composedPath()[0] as Element).closest?.('.listen-msg > span')) e.preventDefault(); return true }
      if (e.type === 'click') {
        const a = actionOf(e)
        /* A picker opens its menu (one at a time); a choice, or a press anywhere else in the panel, closes it. */
        if (a?.action === 'pick') {
          const p = pickers.find(x => x.btn === a.el)
          if (p) { const opening = p.menu.hidden; closeMenus(); p.menu.hidden = !opening; p.btn.setAttribute('aria-expanded', String(opening)); el.toggleAttribute('data-menu', !!opening) }
          return true
        }
        closeMenus()
        if (a?.action === 'pref' && a.el.dataset.key && a.el.dataset.value) prefs.set({ [a.el.dataset.key]: a.el.dataset.value } as Partial<Prefs>)
        if (a?.action === 'live') {
          const on = prefs.get().send !== 'live'
          justTurnedOn = on
          heard = null
          prefs.set({ send: on ? 'live' : 'ask' })
          if (on) void api.listening().then(v => v, () => false).then(v => { heard = v; sync() })
        }
        if (a?.action === 'set-page') show((a.el.dataset.page ?? 'main') in views ? a.el.dataset.page as Page : 'main')
        else if (a?.action === 'copy-listen') void copyListen()
        else if (a && page === 'sites') window.__INSPECK_SITES__?.click(a.action, a.el)
      }
      return true
    },
  }
}
