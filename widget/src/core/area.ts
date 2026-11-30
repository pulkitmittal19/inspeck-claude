/* A dragged area: which elements are inside it, and the box around a set of elements. Pure geometry, shared by
 * every Inspeck widget so an area note and an area comment hold the same elements. */
import { pickable } from './pick'

export interface Box { left: number; top: number; right: number; bottom: number }

/** Past this many the outlines stop meaning anything; the note says "and more". */
export const MAX_MEMBERS = 30

const covers = (o: Box, r: DOMRect) => r.left >= o.left - 1 && r.right <= o.right + 1 && r.top >= o.top - 1 && r.bottom <= o.bottom + 1
const meets = (o: Box, r: DOMRect) => r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top

/** The outermost elements wholly inside the box. */
export function membersIn(box: Box, host: Element): Element[] {
  const out: Element[] = []
  const walk = (parent: Element) => {
    for (const c of Array.from(parent.children)) {
      if (out.length >= MAX_MEMBERS) return
      if (c === host || c instanceof HTMLScriptElement || c instanceof HTMLStyleElement) continue
      const r = c.getBoundingClientRect()
      /* display: contents and the like have no box of their own: look inside. */
      if (!r.width && !r.height) { walk(c); continue }
      if (covers(box, r)) {
        if (r.width < 3 || r.height < 3 || !pickable(c, host)) continue
        const cs = getComputedStyle(c)
        if (cs.visibility === 'hidden' || cs.opacity === '0') continue
        out.push(c)
      } else if (meets(box, r)) walk(c)
    }
  }
  walk(document.body)
  return out
}

/** The box around a set of elements, in viewport coordinates. */
export function unionOf(els: Element[]): Box | null {
  let b: Box | null = null
  for (const el of els) {
    const r = el.getBoundingClientRect()
    if (!r.width && !r.height) continue
    b = b ? { left: Math.min(b.left, r.left), top: Math.min(b.top, r.top), right: Math.max(b.right, r.right), bottom: Math.max(b.bottom, r.bottom) }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }
  return b
}

/** The nearest element holding every member of an area; none when only the page itself does. */
export function commonAncestor(els: Element[]): Element | null {
  if (!els.length) return null
  let a: Element | null = els[0].parentElement
  while (a && !els.every(e => a!.contains(e))) a = a.parentElement
  return a && a !== document.documentElement ? a : null
}
