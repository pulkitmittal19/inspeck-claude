/* Finding a commented element again: after a reload, a re-render, a list reusing its rows, a route change.
 * The saved fingerprint is the element's tag and the start of its words, so a marker never jumps onto the wrong
 * thing. Shared by every Inspeck widget, so a note and a comment come back to the same element. */
import { visibleText } from './dom'

/** What a note or comment remembers about its element to know it again: its tag and the start of its words; for
    words picked inside a bigger element, `part: 'words'`; for an element with no words (an icon, an image, a
    field), `cue`, what names it instead. */
export interface Fingerprint { tag?: string; text?: string; part?: 'words'; cue?: string; row?: string }

const ROW = 'tr, [role=row], li'
/** A row's pieces of words (cells, lines), as shown. */
const piecesOf = (row: Element) => ((row as HTMLElement).innerText ?? row.textContent ?? '').split(/[\t\n]+/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean)

/** For a control with few words of its own, inside a row ("Edit", "⋯" in every row): the row's first piece of real
    words that isn't the control's (a name, not a time or a number), so after a sort it's still this row's. */
export function rowOf(el: Element): string | undefined {
  if (visibleText(el).length > 24) return undefined
  const row = el.parentElement?.closest(ROW)
  if (!row) return undefined
  const own = visibleText(el)
  return piecesOf(row).find(p => p !== own && /\p{L}{3,}/u.test(p))?.slice(0, 40)
}

/** What names an element that shows no words: its accessible label, alt text, title, placeholder, name, the icon
    it draws (an SVG <use>), or its image file; an icon with none of its own takes the label of the control it's in
    (the ⋯ in a "More" button is "More"). */
export function cueOf(el: Element): string | undefined {
  const at = (n: string) => el.getAttribute(n)?.trim()
  const use = el.querySelector('use')
  const c = at('aria-label') || at('alt') || at('title') || at('placeholder') || at('name') ||
    use?.getAttribute('href') || use?.getAttribute('xlink:href') || at('src')?.split(/[?#]/)[0].split('/').pop() ||
    el.parentElement?.closest('button, a, [role=button], [role=link], [role=menuitem], [role=tab]')?.getAttribute('aria-label')?.trim()
  return c ? c.slice(0, 120) : undefined
}

const WORD = /[\p{L}\p{N}]/u

/**
 * Still taking up space, but not showing: `visibility: hidden` or `opacity: 0`
 * on it or just above it. Usually a control that appears when you hover its
 * row (a Manage button, a row's ⋯ menu).
 */
export function concealed(el: Element): boolean {
  let n: Element | null = el
  for (let i = 0; n && i < 4; i++, n = n.parentElement) {
    const cs = getComputedStyle(n)
    if (cs.opacity === '0' || (i === 0 && cs.visibility === 'hidden')) return true
  }
  return false
}

/** Where a marker sits: the element's top-right corner, or for a line of text
    in a wide block (a heading across the page), the end of the text itself. */
export function anchorOf(el: Element): { x: number; y: number; visible: boolean } {
  const r = el.getBoundingClientRect()
  const visible = (r.width > 0 || r.height > 0) && !concealed(el)
  if (el.childElementCount <= 2 && (el.textContent ?? '').trim()) {
    const range = document.createRange()
    range.selectNodeContents(el)
    const ink = range.getBoundingClientRect()
    if (ink.width > 0 && ink.width < r.width - 24) return { x: ink.right + 4, y: Math.max(r.top, ink.top - 2), visible }
  }
  return { x: r.right, y: r.top, visible }
}

/** Whether an element is still the one a note is on: its tag, and its words starting the same, as whole words:
    "Pro plan" is still "Pro plan (most popular)" after an edit, but a row "Order #30" is never "Order #3". */
export function same(fp: Fingerprint, el: Element): boolean {
  if (fp.tag && el.tagName.toLowerCase() !== fp.tag) return false
  if (fp.row) {
    const row = el.parentElement?.closest(ROW)
    const start = fp.row.slice(0, 20)
    if (!row || !piecesOf(row).some(p => p.startsWith(start))) return false
  }
  if (!fp.text) return !fp.cue || cueOf(el) === fp.cue
  const now = visibleText(el)
  /* Words picked inside a bigger element (a label beside an icon): still there, anywhere in it, as whole words. */
  if (fp.part === 'words') {
    for (let i = now.indexOf(fp.text); i >= 0; i = now.indexOf(fp.text, i + 1)) {
      if (!WORD.test(now.charAt(i - 1)) && !WORD.test(now.charAt(i + fp.text.length))) return true
    }
    return false
  }
  const start = fp.text.slice(0, 20)
  if (!now.startsWith(start)) return false
  /* Cut short here, not by the element: the words carried on. */
  if (fp.text.length > start.length) return true
  const next = now.charAt(start.length)
  return !next || /[\s\p{P}]/u.test(next)
}

/** The words with every number set aside. */
const wordsOnly = (s: string) => s.toLowerCase().replace(/[^\p{L}\s]+/gu, ' ').replace(/\s+/g, ' ').trim()
/** The same label with another count in it: "All (12)" is now "All (13)", "3 new" is "5 new", a tab's "Inbox 4" is
    "Inbox 5". Only numbers that read as counts, never ones that name a thing ("Order #3", "Invoice 1042"). */
export function recounted(fp: Fingerprint, el: Element): boolean {
  const was = fp.text
  if (!was || was.length > 60 || fp.part || fp.tag !== el.tagName.toLowerCase() || !(/^\W*\d|[([]\d/.test(was) || el.matches('button, [role=tab]')) || /#\s?\d/.test(was)) return false
  const now = visibleText(el)
  return /\d/.test(was) && /\d/.test(now) && wordsOnly(was) !== '' && wordsOnly(was) === wordsOnly(now) && same({ ...fp, text: now }, el)
}
/** Where the selector still leads, when its label only has another count and it's the only one with that label. */
export function byCount(fp: Fingerprint, at: Element | null): Element | null {
  if (!at || !recounted(fp, at)) return null
  return Array.from(document.getElementsByTagName(at.tagName)).some(e => e !== at && !e.contains(at) && !at.contains(e) && recounted(fp, e)) ? null : at
}

/** The one element with the same tag and words (or, with no words, the same cue), if there's exactly one. A row starting with a cell's words holds
    that cell: the innermost is the one the words are. A container around half the page isn't a thing someone
    noted by its words. */
export function byWords(fp: Fingerprint): Element | null {
  if (!fp.tag || (!fp.text && !fp.cue)) return null
  const hits: Element[] = []
  for (const e of Array.from(document.getElementsByTagName(fp.tag))) {
    const t = e.textContent
    if (fp.text ? !t || t.length > 1000 : t?.trim()) continue
    if (!same(fp, e)) continue
    hits.push(e)
  }
  const innermost = hits.filter(e => !hits.some(o => o !== e && e.contains(o)))
  return innermost.length === 1 ? innermost[0] : null
}
