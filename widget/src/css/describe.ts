/* The five or six declarations that matter for an element, written the way
 * the code writes them, each with the real value beside it when the code
 * uses a token or a calculation.
 *
 *   padding: var(--spacing-200) var(--spacing-400);   8px 16px
 *   border-radius: var(--radius-200);                  8px
 *   background: #17171C;
 */
import { splitList, unreadableCss } from './rules'
import { labelOf } from '../core/label'
/* Named here too, as it always was: the CSS card's callers and tests reach it through describe. */
export { labelOf }
import { logicalPart, ownWinner, parts, sideOf, winner, type Utility, type Written } from './cascade'

export type Kind = 'control' | 'text' | 'image' | 'box'

export interface Line {
  prop: string
  value: string
  /** The resolved value, shown dimmed, when it differs from what's written. */
  resolved?: string
  /** Set by a stylesheet Inspeck couldn't read: `value` is what renders, not what's written. */
  unread?: boolean
  /** The utility classes that set it (`py-1.5 px-3`), when every part of it comes from one. The card shows them
      as its token; `value` stays the CSS as written, for Copy and for checking. */
  utility?: Utility
}

export interface Description {
  kind: Kind
  /** e.g. `button.btn-primary` */
  label: string
  /** The React component that rendered it, when the app is a dev build. */
  component?: string
  size: string
  lines: Line[]
}

const MAX_LINES = 6

const CONTROL = 'button, a[href], input, select, textarea, summary, [role=button], [role=link], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=tab], [role=checkbox], [role=radio], [role=switch], [role=combobox]'
const TEXTY = /^(H[1-6]|P|LABEL|LI|SPAN|STRONG|EM|B|I|SMALL|CODE|BLOCKQUOTE|FIGCAPTION|TD|TH|DT|DD|LEGEND|CAPTION)$/

export function kindOf(el: Element): Kind {
  if (/^(IMG|SVG|VIDEO|CANVAS|PICTURE)$/i.test(el.tagName)) return 'image'
  if (el.matches(CONTROL)) return 'control'
  const ownText = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent!.trim())
  if (TEXTY.test(el.tagName) || (ownText && el.childElementCount === 0)) return 'text'
  return 'box'
}

/* ---------------- formatting computed values ---------------- */

const round = (n: number) => String(Math.round(n * 100) / 100)

export function px(v: string): string {
  return v.replace(/(-?\d*\.\d+|-?\d+)px/g, (_, n: string) => `${round(parseFloat(n))}px`)
}

/** rgb()/rgba() → #rrggbb (or #rrggbbaa); anything else (oklch, color-mix) as the browser wrote it. */
export function hex(v: string): string {
  return v.replace(/rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d*\.?\d+%?))?\s*\)/g,
    (_, r: string, g: string, b: string, a?: string) => {
      const h2 = (n: number) => Math.round(n).toString(16).padStart(2, '0')
      let out = `#${h2(+r)}${h2(+g)}${h2(+b)}`.toUpperCase()
      if (a != null) {
        const alpha = a.endsWith('%') ? parseFloat(a) / 100 : parseFloat(a)
        if (alpha < 1) out += h2(alpha * 255).toUpperCase()
      }
      return out.replace(/^#([0-9A-F])\1([0-9A-F])\2([0-9A-F])\3$/, '#$1$2$3')
    })
}

/* ---------------- oklch / oklab → hex, so a Tailwind 4 colour reads like a colour ---------------- */

const num = (v: string, pct = 1) => (v === 'none' ? 0 : v.endsWith('%') ? (parseFloat(v) / 100) * pct : parseFloat(v))

function oklabToHex(L: number, a: number, b: number, alpha: number): string {
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
  const ch = (c: number) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
    return Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')
  }
  let out = `#${lin.map(ch).join('')}`.toUpperCase()
  if (alpha < 1) out += Math.round(alpha * 255).toString(16).padStart(2, '0').toUpperCase()
  return out.replace(/^#([0-9A-F])\1([0-9A-F])\2([0-9A-F])\3$/, '#$1$2$3')
}

export function oklchHex(v: string): string {
  return v
    .replace(/oklch\(\s*([\d.%a-z]+)\s+([\d.%a-z]+)\s+([\d.%a-z]+)\s*(?:\/\s*([\d.%a-z]+))?\s*\)/g, (_, l: string, c: string, hh: string, a?: string) => {
      const C = num(c, 0.4), H = (num(hh) * Math.PI) / 180
      return oklabToHex(num(l), C * Math.cos(H), C * Math.sin(H), a ? num(a) : 1)
    })
    .replace(/oklab\(\s*([\d.%a-z-]+)\s+([\d.%a-z-]+)\s+([\d.%a-z-]+)\s*(?:\/\s*([\d.%a-z]+))?\s*\)/g, (_, l: string, a2: string, b2: string, a?: string) =>
      oklabToHex(num(l), num(a2, 0.4), num(b2, 0.4), a ? num(a) : 1))
}

/* `calc(infinity * 1px)` (Tailwind's rounded-full) reads back as a float in the millions or beyond; say what was meant. */
const infinite = (v: string) => v.replace(/\b\d(?:\.\d+)?e\+(?:[6-9]|[1-9]\d)px\b/g, 'calc(infinity * 1px)')
const clean = (v: string) => infinite(oklchHex(hex(px(v)))).trim()
const writtenUsesLogic = (v: string) => /var\(|calc\(|env\(|clamp\(|min\(|max\(|\d(r?em|vh|vw|%)|color-mix|currentcolor|inherit/i.test(v)

/** `var(--tw-font-weight, var(--font-weight-medium))` → `var(--font-weight-medium)`: Tailwind's plumbing, not the token. */
export function unplumb(v: string): string {
  let out = v.trim()
  for (let i = 0; i < 4; i++) {
    const m = /^var\(--tw-[\w-]+\s*,\s*([\s\S]*)\)$/.exec(out)
    if (!m) break
    out = m[1].trim()
  }
  return out
}

function line(prop: string, written: string, computed: string): Line {
  /* The CSSOM hands back #17171C as rgb(23, 23, 28); write it the way people do. */
  const value = infinite(hex(unplumb(written.replace(/\s*!important$/, ''))))
  const resolved = clean(computed)
  /* A line height as a bare ratio (1.42857) is hard to read: the height it comes to beside it. */
  const ratio = prop === 'line-height' && /^[\d.]+$/.test(value) && /px$/.test(resolved)
  return (writtenUsesLogic(value) || ratio) && resolved && resolved !== value ? { prop, value, resolved } : { prop, value }
}

/**
 * The classes behind a line made of parts (four sides, a border's width and colour), in order, when each part is
 * set by one; a part nobody set, or a default for all elements (preflight's 0, a border's style), doesn't count.
 * Any other part (a hand-written rule, an inline style) and the line has none: it reads as written, as before.
 */
function classes(ws: Array<Written | null | undefined>, quiet: (i: number) => boolean = () => false): Utility | undefined {
  const names: string[] = []
  let where: Utility['where'] | null = null, plain = false
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]
    if (!w) continue
    if (!w.utility) { if (w.base && quiet(i)) continue; return }
    if (where !== null && where !== (w.utility.where ?? undefined)) return
    where = w.utility.where ?? undefined
    plain ||= !!w.utility.plain
    for (const n of w.utility.name.split(' ')) if (!names.includes(n)) names.push(n)
  }
  if (!names.length) return
  return { name: names.join(' '), ...(where ? { where } : {}), ...(plain ? { plain } : {}) }
}

const withClasses = (l: Line, u: Utility | undefined): Line => u ? { ...l, utility: u } : l

/** A line as CSS, its classes after it as a comment: what Copy gives, and the card's tip. Still pastes as CSS. */
export const declText = (l: Line): string => `${l.prop}: ${l.value};${l.utility ? ` /* ${l.utility.name} */` : ''}`

/** A line's classes for a note: `space-y-6 (on the parent)`. */
export const classText = (u: Utility): string => u.name + (u.where === 'parent' ? ' (on the parent)' : u.where === 'above' ? ' (inherited)' : '')

/** Where a line's classes are, when not on the element itself. */
export const classNote = (l: Line): string | null =>
  l.utility?.where === 'parent' ? `${l.utility.name.includes(' ') ? 'These classes are' : 'This class is'} on the parent element`
    : l.utility?.where === 'above' ? 'Inherited from an element above' : null
const zero = (v: string) => /^0(px)?( 0(px)?)*$/.test(v.trim())

/** What a line's property compares by: the computed shorthand, or the colour for a background. */
const shownProp = (prop: string) => (prop === 'background' ? 'background-color' : prop)

/** Whether a line's written value, put on an element beside this one, renders as this one does. */
function rendersAs(el: Element, cs: CSSStyleDeclaration, l: Line): boolean {
  const parent = el.parentElement
  if (!parent) return true
  const probe = document.createElement('div')
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;'
  probe.style.fontSize = cs.fontSize
  parent.appendChild(probe)
  try {
    probe.style.setProperty(l.prop, l.value.replace(/^≈/, ''))
    const prop = shownProp(l.prop)
    return getComputedStyle(probe).getPropertyValue(prop) === cs.getPropertyValue(prop)
  } finally {
    probe.remove()
  }
}

/** The line as the element renders it, marked as set by CSS Inspeck couldn't read. */
function rendered(cs: CSSStyleDeclaration, l: Line): Line {
  return { prop: l.prop, value: clean(cs.getPropertyValue(shownProp(l.prop))), unread: true }
}

/* ---------------- box shorthands: padding, margin, radius ---------------- */

type Side = 'top' | 'right' | 'bottom' | 'left'
const SIDES: Side[] = ['top', 'right', 'bottom', 'left']

/** 4 values → the shortest shorthand that says the same thing. */
export function compress(v: string[]): string {
  const [t, r, b, l] = v
  if (t === r && r === b && b === l) return t
  if (t === b && r === l) return `${t} ${r}`
  if (r === l) return `${t} ${r} ${b}`
  return v.join(' ')
}

function pieceOf(el: Element, w: Written | null, base: string, side: Side, computed: string): string {
  if (!w) return computed
  const p = w.property
  if (p === `${base}-${side}`) return w.value
  if (p === base) return sideOf(w.value, side, el) ?? computed
  if (p === `${base}-inline` || p === `${base}-block`) {
    const inline = p.endsWith('inline')
    if (inline !== (side === 'left' || side === 'right')) return computed
    return logicalPart(w.value, side === 'right' || side === 'bottom', el) ?? computed
  }
  if (p.startsWith(`${base}-inline-`) || p.startsWith(`${base}-block-`)) return w.value
  return computed
}

function boxLine(el: Element, cs: CSSStyleDeclaration, base: 'padding' | 'margin'): Line | null {
  const computed = SIDES.map(s => px(cs.getPropertyValue(`${base}-${s}`)))
  if (computed.every(v => v === '0px')) return null
  const winners = SIDES.map(s => ownWinner(el, `${base}-${s}`))
  /* All four from one shorthand: show it exactly as written. */
  const w0 = winners[0]
  const u = classes(winners, i => zero(computed[i]))
  if (w0 && w0.property === base && winners.every(w => w && w.property === base && w.value === w0.value)) {
    return withClasses(line(base, w0.value, compress(computed)), u)
  }
  const written = compress(SIDES.map((s, i) => pieceOf(el, winners[i], base, s, computed[i])))
  return withClasses(line(base, written, compress(computed)), u)
}

function radiusLine(el: Element, cs: CSSStyleDeclaration): Line | null {
  const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
  const computed = corners.map(c => px(cs.getPropertyValue(`border-${c}-radius`)).split(' ')[0])
  if (computed.every(v => v === '0px')) return null
  const winners = corners.map(c => ownWinner(el, `border-${c}-radius`))
  const w0 = winners[0]
  const u = classes(winners, i => zero(computed[i]))
  if (w0 && w0.property === 'border-radius' && winners.every(w => w && w.property === 'border-radius' && w.value === w0.value)) {
    return withClasses(line('border-radius', w0.value, compress(computed)), u)
  }
  const written = corners.map((_, i) => {
    const w = winners[i]
    if (!w) return computed[i]
    if (w.property === 'border-radius') return sideOf(w.value, (['top', 'right', 'bottom', 'left'] as Side[])[i], el) ?? computed[i]
    return w.value
  })
  return withClasses(line('border-radius', compress(written), compress(computed)), u)
}

/* ---------------- single properties ---------------- */

/** One longhand's piece of a `font` shorthand: `600 13px/20px var(--font-body)`. */
export function fontPart(value: string, longhand: string): string | null {
  const p = parts(value.replace(/\s*\/\s*/g, '/'))
  /* A single var() is the whole shorthand; its parts can't be told apart. */
  if (p.length < 2) return null
  /* The size is the first length-like part (`13px`, `13px/20px`, `var(--text-sm)/1.5`); weight and style come before it, family after. */
  const sizeAt = p.findIndex(x => /^(-?[\d.]+(px|r?em|%|pt|vw|vh)|(var|calc|clamp|min|max)\(.*\))(\/.+)?$/.test(x))
  if (sizeAt < 0) return null
  const [size, lh] = p[sizeAt].split('/')
  switch (longhand) {
    case 'font-size': return size || null
    case 'line-height': return lh ?? null
    case 'font-weight': return p.slice(0, sizeAt).find(x => /^([1-9]00|bold|bolder|lighter|normal)$/.test(x)) ?? null
    case 'font-family': return p.slice(sizeAt + 1).join(' ') || null
  }
  return null
}

/* Type details nobody wrote (the browser's 400, normal) are noise; size and colour always matter. */
const QUIET_WHEN_DEFAULT = new Set(['font-weight', 'line-height', 'letter-spacing', 'font-family', 'object-fit'])

function simple(el: Element, cs: CSSStyleDeclaration, longhand: string, opts: { skip?: (v: string) => boolean; inherited?: boolean } = {}): Line | null {
  const computed = cs.getPropertyValue(longhand)
  if (!computed || opts.skip?.(computed)) return null
  const w = opts.inherited ? winner(el, longhand) : ownWinner(el, longhand)
  if (!w && QUIET_WHEN_DEFAULT.has(longhand)) return null
  if (!w) return { prop: longhand, value: clean(computed) }
  /* Inherited in a size relative to where it's written (0.75em, 120%): that's the size there, not here. */
  if (w.inheritedFrom && /\d(em|ex|ch|lh|%)(?![a-z])/.test(w.value)) return { prop: longhand, value: clean(computed) }
  /* The `font` shorthand won: show just this longhand's part of it. */
  if (w.property === 'font') {
    const part = fontPart(w.value, longhand)
    return part ? withClasses(line(longhand, part, computed), w.utility) : { prop: longhand, value: clean(computed) }
  }
  return withClasses(line(w.property, w.value, computed), w.utility)
}

const transparent = (v: string) => /^(transparent|rgba\(0, 0, 0, 0\))$/.test(v.trim())

function backgroundLine(el: Element, cs: CSSStyleDeclaration): Line | null {
  const img = cs.backgroundImage
  if (transparent(cs.backgroundColor) && (!img || img === 'none')) return null
  const w = ownWinner(el, 'background-color')
  /* Gradients or images on top: they are what you see, so they lead, then the
     colour under them. The card shows the first layer and how many more. */
  if (img && img !== 'none') {
    const iw = ownWinner(el, 'background-image')
    const written = iw?.value ?? clean(img)
    /* A layer that is only a colour reads back as an empty image (`initial`, `none`): drop those. */
    const layers = splitList(written).filter(l => !/^(initial|none)$/.test(l))
    const under = transparent(cs.backgroundColor) ? null : (w?.value ?? clean(cs.backgroundColor))
    /* No resolved value after it: written out, a gradient is as long as the value itself. */
    const l: Line = { prop: 'background', value: hex(unplumb([...layers, ...(under ? [under] : [])].join(', '))) }
    return iw ? withClasses(l, classes([iw, under ? w : null])) : l
  }
  if (!w) return { prop: 'background', value: clean(cs.backgroundColor) }
  /* Designers say "background"; the colour longhand and the shorthand read the same here. */
  return withClasses(line('background', w.value, cs.backgroundColor), w.utility)
}

const BORDER_STYLE = /^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/
const WIDE_KEYWORD = /^(inherit|initial|unset|revert|revert-layer)$/i
/** A border shorthand's width (the first length or var()), and its colour (what's left after width and style). */
const widthIn = (v: string) => parts(v).find(p => /^(-?[\d.]+[a-z%]*|thin|medium|thick|(calc|var|min|max|clamp)\()/.test(p)) ?? null
const colorIn = (v: string) => { const w = widthIn(v); return parts(v).filter(p => p !== w && !BORDER_STYLE.test(p)).pop() ?? null }

/** The border, side by side: one `border` line when all four match, else a line for each side that has one (a
    row's bottom border, a tab's underline). Each from what sets its width and its colour, as written. */
function borderLines(el: Element, cs: CSSStyleDeclaration): Line[] {
  const SIDE_NAMES = ['top', 'right', 'bottom', 'left'] as const
  const on = SIDE_NAMES.filter(s => cs.getPropertyValue(`border-${s}-style`) !== 'none' && parseFloat(cs.getPropertyValue(`border-${s}-width`)) > 0)
  if (!on.length) return []
  const look = (s: string) => ['width', 'style', 'color'].map(k => cs.getPropertyValue(`border-${s}-${k}`)).join('|')
  if (on.length === 4 && on.every(s => look(s) === look('top'))) return [borderSide(el, cs, 'top', 'border')]
  return on.map(s => borderSide(el, cs, s, `border-${s}`))
}

function borderSide(el: Element, cs: CSSStyleDeclaration, side: Side, label: string): Line {
  const width = cs.getPropertyValue(`border-${side}-width`), style = cs.getPropertyValue(`border-${side}-style`), color = cs.getPropertyValue(`border-${side}-color`)
  const computed = `${px(width)} ${style} ${color}`
  const ww = ownWinner(el, `border-${side}-width`), cw = ownWinner(el, `border-${side}-color`)
  /* `border` sets the width; its colour may be the default every element gets (preflight's). */
  const u = classes([ww, cw], i => i === 1)
  /* One shorthand sets it all: as written. */
  if (ww && cw && ww.property === cw.property && ww.value === cw.value && /^border(-(top|right|bottom|left))?$/.test(ww.property) && !parts(ww.value).some(p => WIDE_KEYWORD.test(p))) {
    return withClasses(line(label, ww.value, computed), u)
  }
  /* Width and colour from different places (a later border-color over a shorthand's): each as written. */
  const w = !ww ? null : ww.property === `border-${side}-width` ? ww.value : ww.property === 'border-width' ? sideOf(ww.value, side, el) : widthIn(ww.value)
  const c = !cw ? null : cw.property === `border-${side}-color` ? cw.value : cw.property === 'border-color' ? sideOf(cw.value, side, el) : colorIn(cw.value)
  const keep = (v: string | null) => !!v && !WIDE_KEYWORD.test(v)
  return withClasses(line(label, `${keep(w) ? w : px(width)} ${style} ${keep(c) ? c : clean(color)}`, computed), u)
}

function gapLine(el: Element, cs: CSSStyleDeclaration): Line | null {
  if (cs.rowGap === 'normal' && cs.columnGap === 'normal') return null
  if (parseFloat(cs.rowGap) === 0 && parseFloat(cs.columnGap) === 0) return null
  const w = ownWinner(el, 'column-gap')
  const computed = cs.rowGap === cs.columnGap ? cs.rowGap : `${cs.rowGap} ${cs.columnGap}`
  /* Its classes are both gaps' (gap-x-2 gap-y-4); a row gap alone (gap-y-4) has its own. */
  const u = classes([ownWinner(el, 'row-gap'), w], i => parseFloat(i ? cs.columnGap : cs.rowGap) === 0)
  if (!w) return withClasses({ prop: 'gap', value: px(computed) }, u)
  /* The line reads the column gap as written. */
  return withClasses(line(w.property === 'gap' ? 'gap' : 'column-gap', w.value, computed), u)
}

function displayLine(cs: CSSStyleDeclaration): Line | null {
  const d = cs.display
  if (!/flex|grid/.test(d)) return null
  const dir = d.includes('flex') && cs.flexDirection.startsWith('column') ? ` · ${cs.flexDirection}` : ''
  return { prop: 'display', value: `${d}${dir}` }
}

/* ---------------- labels ---------------- */

/** The component that rendered an element, in React, Vue, Svelte or Angular (dev builds keep names). */
export function componentOf(el: Element): string | undefined {
  return reactComponentOf(el) ?? otherComponentOf(el)
}

const fileStem = (file?: string) => file ? file.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '') : undefined

function otherComponentOf(el: Element): string | undefined {
  type VueInstance = { type?: { name?: string; __name?: string; __file?: string } }
  const any = el as unknown as {
    __vueParentComponent?: VueInstance
    __vue__?: { $options?: { name?: string; __file?: string } }
    __svelte_meta?: { loc?: { file?: string } }
  }
  /* Vue 3, then Vue 2: the component this element sits in. */
  const v3 = any.__vueParentComponent?.type
  if (v3) return v3.name || v3.__name || fileStem(v3.__file)
  for (let n: Element | null = el; n; n = n.parentElement) {
    const v2 = (n as unknown as typeof any).__vue__?.$options
    if (v2) return v2.name || fileStem(v2.__file)
  }
  /* Svelte: the file the markup is written in is the component. */
  const svelte = fileStem(any.__svelte_meta?.loc?.file)
  if (svelte) return svelte
  /* Angular, in development: its debugging API names the owning component. */
  const ng = (window as unknown as { ng?: { getOwningComponent?(e: Element): object | null; getComponent?(e: Element): object | null } }).ng
  const owner = ng?.getComponent?.(el) ?? ng?.getOwningComponent?.(el)
  return owner ? owner.constructor.name.replace(/^_+/, '') : undefined
}

function reactComponentOf(el: Element): string | undefined {
  const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'))
  if (!key) return
  type Fiber = { type?: unknown; return?: Fiber | null; _debugOwner?: (Fiber & { name?: string; env?: string }) | null }
  const real = (n?: string) => !!n && /^[A-Z]/.test(n) && !/^(Fragment|Suspense|StrictMode|Provider|Consumer)$/.test(n)
  let f = (el as unknown as Record<string, Fiber>)[key] as Fiber | null | undefined
  /* Who rendered it, in development: the component whose JSX it is. A server
     component isn't a fiber, but React keeps its name (`env` says where it ran). */
  const owner = f?._debugOwner
  if (owner) {
    const t = owner.type as { displayName?: string; name?: string } | undefined
    const name = owner.env ? owner.name : (t?.displayName || t?.name)
    if (real(name)) return name
  }
  for (let hops = 0; f && hops < 30; hops++, f = f.return) {
    const t = f.type as { displayName?: string; name?: string; render?: { displayName?: string; name?: string } } | string | undefined
    if (!t || typeof t === 'string') continue
    const name = t.displayName || t.name || t.render?.displayName || t.render?.name
    if (name && /^[A-Z]/.test(name) && !/^(Fragment|Suspense|StrictMode|Provider|Consumer)$/.test(name)) return name
  }
}

/* ---------------- the description ---------------- */

/** Where some words are on screen, without the spaces around them. */
function textBox(n: Text): DOMRect {
  const t = n.textContent ?? ''
  const range = document.createRange()
  range.setStart(n, t.length - t.trimStart().length)
  range.setEnd(n, t.trimEnd().length)
  return range.getBoundingClientRect()
}

/** The element's CSS, or with `words` (some text inside it, see textAt), the type those words are set in. */
export function describe(el: Element, words?: Text | null): Description {
  const cs = getComputedStyle(el)
  const kind = words ? 'text' : kindOf(el)
  const r = words ? textBox(words) : el.getBoundingClientRect()
  const lines: Array<Line | null> = []
  const font = (withLineHeight = true) => [
    simple(el, cs, 'font-size', { inherited: true }),
    withLineHeight ? simple(el, cs, 'line-height', { inherited: true, skip: v => v === 'normal' }) : null,
    simple(el, cs, 'font-weight', { inherited: true }),
  ]
  const color = () => simple(el, cs, 'color', { inherited: true })

  if (words) {
    lines.push(...font(), color(), simple(el, cs, 'letter-spacing', { inherited: true, skip: v => v === 'normal' || v === '0px' }),
      simple(el, cs, 'text-transform', { inherited: true, skip: v => v === 'none' }))
  } else switch (kind) {
    /* Each kind leads with what a designer checks first. A control: its fill and its text, then its box. */
    case 'control':
      lines.push(backgroundLine(el, cs), color(), ...font(false), boxLine(el, cs, 'padding'), radiusLine(el, cs), ...borderLines(el, cs))
      break
    case 'text':
      /* Type first; then the box, for text that is also a pill or a chip. */
      lines.push(...font(), color(), simple(el, cs, 'letter-spacing', { inherited: true, skip: v => v === 'normal' || v === '0px' }),
        boxLine(el, cs, 'padding'), backgroundLine(el, cs), radiusLine(el, cs), ...borderLines(el, cs), boxLine(el, cs, 'margin'))
      break
    case 'image':
      lines.push(radiusLine(el, cs), simple(el, cs, 'object-fit', { skip: v => v === 'fill' }),
        el instanceof SVGElement ? simple(el, cs, 'color', { inherited: true }) : null, boxLine(el, cs, 'margin'))
      break
    default:
      /* A container: how it looks (fill, corners, edge), then its spacing, then how it lays out its children. */
      lines.push(backgroundLine(el, cs), radiusLine(el, cs), ...borderLines(el, cs), boxLine(el, cs, 'padding'), gapLine(el, cs), displayLine(cs))
  }

  /* Merge two lines of one shorthand (`font: …` won for size and weight). */
  let out: Line[] = []
  for (const l of lines) {
    if (!l) continue
    if (out.some(o => o.prop === l.prop && o.value === l.value)) continue
    out.push(l)
  }
  /* Some of the page's CSS is out of reach (a CDN's that couldn't be fetched either): a line whose written
     value doesn't render the way the element does was decided by a rule we can't see. Show what renders. */
  const root = el.getRootNode()
  if ((root instanceof Document || root instanceof ShadowRoot) && unreadableCss(root)) out = out.map(l => rendersAs(el, cs, l) ? l : rendered(cs, l))
  return {
    kind,
    label: words ? `Text in ${labelOf(el)}` : labelOf(el),
    component: componentOf(el),
    size: `${Math.round(r.width)} × ${Math.round(r.height)}`,
    lines: out.slice(0, MAX_LINES),
  }
}
