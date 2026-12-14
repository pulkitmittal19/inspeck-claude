/* How the CSS card draws an element: its head (name, size) and its declarations, each value as it comes
 * out and as it's written, tokens as chips. Shared by the plugin's card and the comments on live sites. */
import { classNote, declText, type Description } from './describe'
import { highlight, middle, resolved, shortName } from './highlight'
import { present, rootFontPx, type ColorChoice, type SizeFormat } from './units'
import { splitList } from './rules'
import { h, svg } from '../core/dom'
import { ICONS } from '../icons'

/** A value longer than this that is a comma list shows its first item and a count. */
const LIST_MAX = 34
const LABEL_MAX = 34
/** A token's chip on the card: long names keep their start and end (el-table…bg-color), so the colour it holds still fits beside it. */
const CARD_TOKEN_MAX = 20

export function renderCss(d: Description, choice: { sizes: SizeFormat; colors: ColorChoice } = { sizes: 'written', colors: 'written' }): HTMLDivElement {
  const box = h('div', { class: 'css' })
  /* Sizes and colours as chosen in Settings (the plugin's; written as is elsewhere). The title, the copy and the note keep the code as written. */
  const fmt = { ...choice, rootPx: rootFontPx() }
  for (const l of d.lines) {
    /* Set by utility classes (Tailwind's): they are its tokens, as chips, then what they come to. A typed-in
       value (p-[13px]) reads as written, like any other hard-coded one. */
    const util = l.utility && !l.utility.plain && !l.unread ? l.utility : null
    if (util) {
      const chips: Node[] = []
      util.name.split(' ').forEach((n, i) => { if (i) chips.push(document.createTextNode(' ')); chips.push(h('span', { class: 'tok' }, shortName(n, CARD_TOKEN_MAX))) })
      box.appendChild(h('div', { class: 'decl', 'data-tip': declText(l), 'data-tip-code': '', 'data-tip-res': l.resolved ?? null, 'data-tip-note': classNote(l) },
        h('span', { class: 'c-prop' }, l.prop), h('span', { class: 'c-punct' }, ': '),
        h('span', { class: 'val' }, ...chips),
        /* What they come to; a gradient has none short enough (its stops are in its tip). */
        l.resolved ? resolved(present(l.resolved, l.prop, fmt)) : /var\(/.test(l.value) ? null : resolved(present(l.value, l.prop, fmt))))
      continue
    }
    const value = present(l.value, l.prop, fmt)
    /* A long list (a font stack, layered shadows, a transition per property):
       the first item, and how many more. The whole value is in the row's tip and the copy. */
    const items = value.length > LIST_MAX ? splitList(value) : [value]
    const shown = items.length > 1 ? items[0] : value
    /* The tip gives the declaration as written, in full. It's worth showing when the row hides something:
       a list cut to its first item, a token's short name, a colour this format can only come near,
       or a value cut off at the card's edge (that one is checked when the pointer arrives). */
    /* A value set by CSS Inspeck couldn't read is what renders, not what's written: the tip says so. */
    const hides = items.length > 1 || /var\(|≈/.test(shown) || !!l.unread
    /* What it comes to leads, in amber; how it was written follows, dimmer (21px  150%, 14px  0.875rem,
       1px solid #DEE2E6  var(--bs-border-width) solid #DEE2E6). A value that is one token keeps its own order:
       the token, then the colour or size it holds. */
    const res = l.resolved ? present(l.resolved, l.prop, fmt) : null
    const swap = !!res && items.length === 1 && !l.unread && !/^var\([^()]*\)$/.test(shown.trim())
    const lead = swap ? res! : shown
    const after = swap ? (res === shown ? null : h('span', { class: 'res' }, shown)) : res ? resolved(res) : null
    const note = l.unread ? 'Set by a stylesheet Inspeck can’t read: this is what renders, not how it’s written'
      : shown.includes('≈') ? '≈ the nearest colour this format can show' : null
    const row = h('div', {
      class: l.unread ? 'decl unread' : 'decl', 'data-tip': declText(l), 'data-tip-code': '', 'data-tip-res': l.resolved ?? null,
      'data-tip-note': note,
      'data-tip-if': hides ? null : 'clipped',
    },
      h('span', { class: 'c-prop' }, l.prop), h('span', { class: 'c-punct' }, ': '),
      /* The value may be cut short; the resolved value after it never is. */
      h('span', { class: 'val' }, ...valueParts(l.prop, lead)),
      items.length > 1 && !/^font-family$/.test(l.prop) ? h('span', { class: 'more' }, `+${items.length - 1}`) : null,
      after)
    box.appendChild(row)
  }
  if (!d.lines.length) box.appendChild(h('div', { class: 'decl empty' }, 'No styles of its own'))
  return box
}

/** Padding or margin with two values reads as up-and-down, then side-to-side, each behind its arrow. */
function valueParts(prop: string, value: string): Node[] {
  const two = /^(padding|margin)$/.test(prop) && !/var\(/.test(value) ? value.match(/^(\S+) (\S+)$/) : null
  if (!two) return [highlight(value, CARD_TOKEN_MAX)]
  return [
    h('span', { class: 'pv' }, svg(ICONS.padV, 12, 2.5), highlight(two[1], CARD_TOKEN_MAX)),
    h('span', { class: 'pv' }, svg(ICONS.padH, 12, 2.5), highlight(two[2], CARD_TOKEN_MAX)),
  ]
}

/** The one short name the card shows: an id or a class that names it (.btn, #signup); when the code
    names nothing, a stand-in, its role or tag, which reads a step dimmer. The outline already shows
    which element it is, so its words are left out. A CSS Modules build hash is dropped. */
export function shortLabel(label: string): { name: string; dim: boolean } {
  const text = /^Text in (.+)$/.exec(label)
  if (text) { const inner = shortLabel(text[1]); return { name: `Text in ${inner.name}`, dim: inner.dim } }
  const named = /^[a-z][\w-]*([#.])(.+)$/i.exec(label)
  if (named) return { name: named[1] + named[2].replace(/^([A-Z]\w*_\w+)__[\w-]{5}$/, '$1'), dim: false }
  const role = /^([a-z][\w-]*) “/.exec(label) ?? /^[a-z][\w-]*\[role=([\w-]+)\]$/.exec(label)
  if (role) return { name: role[1], dim: true }
  if (/^[a-z][\w-]*$/.test(label)) return { name: label, dim: true }
  return { name: label, dim: false }
}

export function renderHead(d: Pick<Description, 'label' | 'size' | 'component'>, extra: Array<Node | null> = [], num?: number, lead?: Node): HTMLDivElement {
  const { name, dim } = shortLabel(d.label)
  const shown = middle(name, LABEL_MAX)
  return h('div', { class: 'card-head' },
    num ? h('span', { class: 'pin-n' }, h('span', { class: 'ini' }, String(num))) : null,
    lead ?? null,
    /* A long name keeps its start and its end; the full one is its tip, only when it had to be shortened. */
    h('span', { class: 'label', 'data-dim': dim ? '' : null, 'data-tip': shown !== d.label ? d.label : null }, shown),
    d.size ? h('span', { class: 'size' }, svg(ICONS.frame, 12, 2.5), d.size) : null,
    ...extra)
}
