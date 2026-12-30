/* How a note or a comment records the element it's on, so it can be found again and so Claude can find it in
 * the code: a selector, its tag and words, the way into a menu it sits in, and where it was on the page.
 * Shared by every Inspeck widget, so both record an element identically. What only one widget adds on top (the
 * CSS card's label and lines, a component name from a dev build) stays with that widget. */
import { selectorFor } from './selector'
import { visibleText } from './dom'
import { openPathOf, stepOf } from './transient'
import { textRect } from './pick'
import { anchorOf, cueOf, rowOf } from './refind'
import { labelOf } from './label'
import { unionOf, type Box } from './area'

export interface ElementAddress {
  selector: string
  tag: string
  text?: string
  /** For something inside a menu or popover: the buttons that open it, e.g. "More › Share". */
  within?: string
  /** Selector of the outermost of those buttons. */
  anchor?: string
  /** 'words': the pick is the words inside the element, not the whole element. */
  part?: 'words'
  /** For an element with no words: what names it (see cueOf). */
  cue?: string
  /** The step showing in what it's in, when there is one (see stepOf). */
  step?: string
  /** For a control in a row: the row's words (see rowOf). */
  row?: string
  /** Inside something with steps: the buttons pressed in it that moved it on a step, in order (live comments). */
  presses?: string[]
}

export interface PlaceOnPage {
  /** Where its marker sits, in document coordinates. */
  at: { x: number; y: number }
  /** Its box (or the words' box) when it was noted, in document coordinates. */
  rect: { x: number; y: number; w: number; h: number }
}

/** What has to be open for an element to show: the buttons that open it, and the step showing in it. */
export function openedBy(el: Element): Pick<ElementAddress, 'within' | 'anchor' | 'step'> {
  const step = stepOf(el)
  return { ...(openPathOf(el) ?? {}), ...(step ? { step } : {}) }
}

/** An element (or the words in it, when they're the pick): its address and where it is on the page. */
export function addressOf(el: Element, words: Text | null = null): { element: ElementAddress } & PlaceOnPage {
  const r = words ? textRect(words) : el.getBoundingClientRect()
  const visible = words ? (words.textContent ?? '').replace(/\s+/g, ' ').trim() : visibleText(el)
  return {
    element: {
      selector: selectorFor(el),
      tag: el.tagName.toLowerCase(),
      ...(visible ? { text: visible.slice(0, 120) } : {}),
      ...(words ? { part: 'words' as const } : visible ? {} : (c => (c ? { cue: c } : {}))(cueOf(el))),
      ...openedBy(el),
      ...(r => (r ? { row: r } : {}))(rowOf(el)),
    },
    /* Where the marker sits: the top-right corner, or the end of a line of text. */
    at: (({ x, y }) => ({ x: Math.round(x + scrollX), y: Math.round(y + scrollY) }))(anchorOf(el)),
    rect: { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) },
  }
}

/** A dragged area: what holds it, each element inside it (none for empty space), and where it is. */
export function areaAddressOf(holder: Element, members: Element[], box: Box) {
  const doc = (b: Box) => ({ x: Math.round(b.left + scrollX), y: Math.round(b.top + scrollY), w: Math.round(b.right - b.left), h: Math.round(b.bottom - b.top) })
  const area = unionOf(members) ?? box
  return {
    element: { selector: holder === document.body ? 'body' : selectorFor(holder), tag: holder.tagName.toLowerCase(), name: members.length ? `${members.length} elements` : 'Area' },
    group: members.map(m => {
      const t = visibleText(m), c = t ? undefined : cueOf(m)
      return { selector: selectorFor(m), tag: m.tagName.toLowerCase(), name: labelOf(m), ...(t ? { text: t.slice(0, 120) } : {}), ...(c ? { cue: c } : {}) }
    }),
    at: { x: Math.round(area.right + scrollX), y: Math.round(area.top + scrollY) },
    rect: doc(area),
  }
}
