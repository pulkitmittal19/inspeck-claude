/* The one element Inspeck adds to the page, and keeping it alive and on top.
 *
 *  - An open shadow root holds every node we draw, styled by one adopted sheet.
 *  - It is a manual popover, shown at mount, so it paints in the top layer —
 *    above the app's portals, popovers and z-index wars. When something else
 *    enters the top layer, we re-show it so it stays last (and so on top).
 *  - A modal <dialog> makes everything outside it inert, including us, and the
 *    browser closes an open popover="auto" on any click outside it, including
 *    on us (it can't be stopped). While one is open the host moves inside it, so
 *    clicks on Inspeck count as inside, and moves back when it closes.
 *  - Libraries that hide "everything else" for a modal set inert/aria-hidden
 *    on our host; those are removed as soon as they appear.
 *  - If a framework re-render removes the host, it is put back.
 *  - Until the page has loaded it sits at the end of <body>, then moves to <html>. A server-rendered React 18 app
 *    (Next.js 13, 14) that finds an extra element in <html> while it attaches redraws the whole page and drops it;
 *    one at the end of <body> it accepts. In <html> afterwards, page rules like `body > *` never reach it.
 */
import { sheet } from './dom'

export interface Host {
  el: HTMLElement
  root: ShadowRoot
  ui: HTMLDivElement
  /** True when the event came from (or travelled through) Inspeck's own UI. */
  owns(e: Event): boolean
  destroy(): void
}

/** `tag`: the element's name, each widget its own (`inspeck-root`, `inspeck-live`), so two never mistake each
    other's; `css`: its stylesheet. */
export function createHost(tag: string, css: string): Host {
  const el = document.createElement(tag)
  el.setAttribute('data-inspeck', '')
  const root = el.attachShadow({ mode: 'open' })
  root.adoptedStyleSheets = [sheet(css)]
  const ui = document.createElement('div')
  ui.className = 'ix'
  root.appendChild(ui)

  const canPopover = typeof el.showPopover === 'function'
  if (canPopover) el.setAttribute('popover', 'manual')

  const raise = () => {
    if (!canPopover || !el.isConnected) return
    try {
      if (el.matches(':popover-open')) el.hidePopover()
      el.showPopover()
    } catch { /* not in a document that allows it; z-index still applies */ }
  }

  /* Open auto popovers, the last opened last. */
  const autos: Element[] = []
  const isAuto = (t: Element) => ['', 'auto', 'hint'].includes(t.getAttribute('popover')?.toLowerCase() ?? 'manual')
  if (canPopover) try { autos.push(...[...document.querySelectorAll(':popover-open')].filter(isAuto)) } catch { /* no :popover-open */ }
  let loading = document.readyState !== 'complete' && !!document.body
  const home = (): Element => {
    const dialog = document.querySelector('dialog:modal')
    for (let i = autos.length - 1; i >= 0; i--) {
      const p = autos[i]
      if (p.isConnected && p.matches(':popover-open') && (!dialog || dialog.contains(p))) return p
    }
    return dialog ?? (loading && document.body ? document.body : document.documentElement)
  }
  /* Loaded (or a page whose last image never arrives: 3 s): to <html>. */
  const loaded = () => {
    if (!loading) return
    loading = false
    clearTimeout(cap)
    place()
  }
  const cap = loading ? window.setTimeout(loaded, 3000) : 0
  if (loading) addEventListener('load', loaded, { once: true })
  const place = () => {
    const parent = home()
    if (el.parentNode !== parent) {
      const focused = root.activeElement as HTMLElement | null
      parent.appendChild(el)
      raise()
      focused?.focus({ preventScroll: true })
    }
  }

  place()
  raise()

  /* Re-show after anything else opens in the top layer. `toggle` doesn't
     bubble, but a capture listener on document still sees it. */
  const onToggle = (e: Event) => {
    const t = e.target as Element
    if (t === el) return
    if (t.hasAttribute?.('popover') && isAuto(t)) {
      const i = autos.indexOf(t)
      if (i >= 0) autos.splice(i, 1)
      if ((e as ToggleEvent).newState === 'open') autos.push(t)
    }
    if ((e as ToggleEvent).newState === 'open') queueMicrotask(() => { place(); raise() })
    else queueMicrotask(place)
  }
  document.addEventListener('toggle', onToggle, true)

  /* Dialogs opened with showModal(), the host being removed, inert being set. */
  const tree = new MutationObserver(() => {
    if (!el.isConnected || el.parentNode !== home()) place()
  })
  tree.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] })
  const self = new MutationObserver(() => {
    if (el.hasAttribute('inert')) el.removeAttribute('inert')
    if (el.hasAttribute('aria-hidden')) el.removeAttribute('aria-hidden')
  })
  self.observe(el, { attributes: true, attributeFilter: ['inert', 'aria-hidden'] })

  return {
    el, root, ui,
    owns: (e: Event) => e.composedPath().includes(el),
    destroy() {
      clearTimeout(cap)
      removeEventListener('load', loaded)
      document.removeEventListener('toggle', onToggle, true)
      tree.disconnect()
      self.disconnect()
      el.remove()
    },
  }
}
