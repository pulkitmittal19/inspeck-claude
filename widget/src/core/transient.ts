/* Notes on things that come and go: an item in a dropdown, a submenu, a popover.
 *
 * When the note is placed we record the path that opened it — "More › Share" —
 * by walking up through each floating layer (a menu, a listbox, a popover, a
 * dialog) to the button that opens it, linked by aria-controls,
 * aria-labelledby or popovertarget. After the menu closes, the marker sits on
 * the outermost of those buttons, and Claude is told how to open it again.
 */
import { selectorFor } from './selector'

const LAYER = [
  '[role=menu]', '[role=listbox]', '[role=dialog]', '[role=alertdialog]', '[role=tooltip]', '[role=tree]', '[role=grid]',
  '[popover]', 'dialog', '[data-radix-popper-content-wrapper]', '[data-floating-ui-portal]', '[data-headlessui-portal]',
].join(',')
/** The layers that pop up from a button, as opposed to a grid or a tree that's simply part of the page. */
const POPUP = '[role=menu],[role=listbox],[role=dialog],[role=alertdialog],[role=tooltip],[popover],dialog'

/** The button that opens a layer: outside it. (A dialog is often labelled by its own title, inside it: that
    names the dialog, it doesn't open it.) */
function triggerOf(layer: Element): Element | null {
  const outside = (t: Element | null) => (t && !layer.contains(t) ? t : null)
  const id = layer.id
  if (id) {
    const esc = CSS.escape(id)
    const t = outside(document.querySelector(`[aria-controls~="${esc}"], [popovertarget="${esc}"], [commandfor="${esc}"]`))
    if (t) return t
  }
  const labelled = layer.getAttribute('aria-labelledby')
  if (labelled) {
    const t = outside(document.getElementById(labelled.split(/\s+/)[0]))
    if (t) return t
  }
  /* A portal wrapper around the real layer (Radix): ask its first child. */
  const inner = layer.querySelector(':scope > [role=menu], :scope > [role=listbox], :scope > [role=dialog]')
  const t = inner && inner !== layer ? triggerOf(inner) : null
  if (t) return t
  /* Linked to nothing (a menu named only by aria-label): the one button on the page marked as having its popup open. */
  if (!layer.matches(POPUP)) return null
  const open = Array.from(document.querySelectorAll('[aria-expanded="true"][aria-haspopup]:not([aria-haspopup="false"])')).filter(b => !layer.contains(b))
  return open.length === 1 ? open[0] : null
}

export function nameOf(el: Element): string {
  const label = el.getAttribute('aria-label')
  if (label) return label.trim()
  /* Its first line of words, passing over first lines of a few letters (avatars' initials, an icon's glyph): a
     button showing "OR LR" over "2 duplicate contacts found" is the second. */
  const lines = ((el as HTMLElement).innerText ?? el.textContent ?? '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const text = lines.find(l => l.length > 3) ?? lines.join(' ')
  return (text || el.tagName.toLowerCase()).slice(0, 40)
}

export interface OpenPath {
  /** "More › Share": the buttons that open the layers this element is inside. */
  within: string
  /** Selector of the outermost of those buttons: where the marker waits. */
  anchor: string
}

export function openPathOf(el: Element): OpenPath | null {
  const triggers: Element[] = []
  /* Each layer once: links between them can go round in a circle (a button inside the menu it opens). */
  const seen = new Set<Element>()
  /* The element itself may be the layer (a note on a whole menu): it's inside it as much as its items are. */
  for (let cur: Element | null = el.closest(LAYER); cur && !seen.has(cur) && seen.size < 12; cur = cur.parentElement?.closest(LAYER) ?? null) {
    seen.add(cur)
    const t = triggerOf(cur)
    if (!t) continue
    triggers.unshift(t)
    /* The trigger itself may sit inside another layer (a submenu's item). */
    cur = t
  }
  if (!triggers.length) return null
  return { within: triggers.map(nameOf).join(' › '), anchor: selectorFor(triggers[0]) }
}
