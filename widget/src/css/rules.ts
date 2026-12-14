/* An index of every style rule on the page, so we can ask "which rules apply
 * to this element?" without testing thousands of selectors.
 *
 * getComputedStyle tells you a value but not how it was written: it has
 * already replaced var(--radius-200) with 8px. To show the CSS the way the
 * code writes it, we read the authored declarations from the stylesheets
 * (the CSSOM keeps var() text) and work out which one wins.
 *
 * Rules are bucketed by the rightmost part of their selector (an id, a class,
 * a tag, or *), the same trick browsers use, so a lookup only tests the few
 * dozen rules that could possibly match.
 */

export interface Branch { text: string; spec: number }

export interface RuleEntry {
  style: CSSStyleDeclaration
  branches: Branch[]
  /** Source order across the whole page. Later wins at equal specificity. */
  order: number
  /** Cascade layer rank: higher wins for normal declarations. Unlayered is highest. */
  layer: number
  /** @media / @supports conditions that must hold for the rule to apply. */
  conds: Array<CSSMediaRule | CSSSupportsRule>
  /** The cascade layer it's in, by name (`utilities`), or null when unlayered. */
  layerName: string | null
  /** The stylesheet it's in: whether that is Tailwind's (see tailwindSheet). */
  sheet: { tw: boolean }
  /** Whether it's a utility class (see utilityOf); worked out the first time it's asked. */
  util?: boolean
}

const UNLAYERED = 1e6

/* ---------------- selector parsing ---------------- */

/** Split at top-level commas: `a, :is(b, c)` → [`a`, `:is(b, c)`]. */
export function splitList(sel: string): string[] {
  const out: string[] = []
  let depth = 0, start = 0, quote = ''
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i]
    if (quote) { if (ch === quote && sel[i - 1] !== '\\') quote = ''; continue }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '\\') i++
    else if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (ch === ',' && depth === 0) { out.push(sel.slice(start, i).trim()); start = i + 1 }
  }
  out.push(sel.slice(start).trim())
  return out.filter(Boolean)
}

/** How many characters an escape takes from a backslash at i: a hex escape with the space that may end it
    (Tailwind's `.\\32 xl\\:p-4` is the class `2xl:p-4`), or the one character after it. */
function escapeLength(sel: string, i: number): number {
  const hex = /^[0-9a-fA-F]{1,6}[ \t\n]?/.exec(sel.slice(i + 1))
  return 1 + (hex ? hex[0].length : 1)
}

/** The last compound selector: `.card > .btn:hover` → `.btn:hover`. Read forwards, so escapes are whole. */
export function rightmost(sel: string): string {
  let depth = 0, start = 0
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i]
    if (ch === '\\') { i += escapeLength(sel, i) - 1; continue }
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) start = i + 1
  }
  return sel.slice(start).trim()
}

const unescape = (s: string) => s.replace(/\\([0-9a-fA-F]{1,6}\s?|.)/g, (_, c: string) =>
  /^[0-9a-fA-F]/.test(c) && c.trim().length > 1 ? String.fromCodePoint(parseInt(c, 16)) : c)

/**
 * Where a selector lives in the index: id, then a class, then the tag, else *. Read a character at a
 * time, so an escaped character is part of a name: Tailwind's `.bg-\[\#e0f2fe\]` is the class
 * `bg-[#e0f2fe]`, not a class `bg-` and an id `e0f2fe]`. Names inside [attributes] and :pseudo(…)
 * arguments don't count.
 */
export function bucketOf(sel: string): string {
  const c = rightmost(sel)
  let id = '', cls = ''
  let depth = 0
  for (let i = 0; i < c.length; i++) {
    const ch = c[i]
    if (ch === '\\') { i += escapeLength(c, i) - 1; continue }
    if (ch === '(' || ch === '[') { depth++; continue }
    if (ch === ')' || ch === ']') { depth--; continue }
    if (depth || (ch !== '#' && ch !== '.')) continue
    let j = i + 1
    while (j < c.length && (c[j] === '\\' || /[\w\-\u00A0-\uFFFF]/.test(c[j]))) j += c[j] === '\\' ? escapeLength(c, j) : 1
    const name = unescape(c.slice(i + 1, j))
    if (ch === '#' && !id) id = name
    if (ch === '.' && !cls) cls = name
    i = j - 1
  }
  if (id) return `#${id}`
  if (cls) return `.${cls}`
  const tag = /^([a-zA-Z][\w-]*)/.exec(c)
  if (tag) return tag[1].toLowerCase()
  return '*'
}

/* ---------------- utility classes (Tailwind's) ----------------
 *
 * Tailwind compiles each class to a rule of its own: `.bg-blue-500 { background-color: … }`. In Tailwind 3 the value
 * is written there in full (#004CE6, 0.75rem), so the class is the only place its token's name survives. The card
 * shows it, as it shows a var(). */

/** A selector's compounds, with the combinator before each: `.a > .b:hover` → [['', '.a'], ['>', '.b:hover']]. */
function compounds(sel: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  let depth = 0, start = 0, comb = ''
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i]
    if (ch === '\\') { i += escapeLength(sel, i) - 1; continue }
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) {
      const part = sel.slice(start, i).trim()
      if (part) { out.push([comb, part]); comb = '' }
      if (ch !== ' ') comb = ch
      start = i + 1
    }
  }
  const last = sel.slice(start).trim()
  if (last) out.push([comb, last])
  return out
}

/** The classes a compound names itself (not inside :not() or [attributes]); one leading :is(…), which is how
    nesting is resolved (see resolveNesting), counts as part of it. */
function classesIn(c: string): string[] {
  const lead = /^:is\(/.test(c) ? closeOf(c, 3) : -1
  const own = lead > 0 ? c.slice(4, lead) + c.slice(lead + 1) : c
  if (lead > 0 && splitList(c.slice(4, lead)).length > 1) return []
  const out: string[] = []
  let depth = 0
  for (let i = 0; i < own.length; i++) {
    const ch = own[i]
    if (ch === '\\') { i += escapeLength(own, i) - 1; continue }
    if (ch === '(' || ch === '[') { depth++; continue }
    if (ch === ')' || ch === ']') { depth--; continue }
    if (depth || ch !== '.') continue
    let j = i + 1
    while (j < own.length && (own[j] === '\\' || /[\w\- -￿]/.test(own[j]))) j += own[j] === '\\' ? escapeLength(own, j) : 1
    out.push(unescape(own.slice(i + 1, j)))
    i = j - 1
  }
  return out
}

/** Where the bracket opened at `open` closes. */
function closeOf(s: string, open: number): number {
  let depth = 0
  for (let i = open; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue }
    if (s[i] === '(') depth++
    else if (s[i] === ')' && --depth === 0) return i
  }
  return -1
}

/** A branch wrapped whole in :where()/:is() (Tailwind 4's space-y-*), unwrapped. */
function unwrap(sel: string): string {
  const m = /^:(where|is)\(/.exec(sel)
  if (!m || closeOf(sel, m[0].length - 1) !== sel.length - 1) return sel
  const inner = sel.slice(m[0].length, -1)
  return splitList(inner).length === 1 ? unwrap(inner.trim()) : sel
}

/** A rule for elements rather than classes (Tailwind's preflight: `*`, `button`): a default, not a choice. */
export function isBase(sel: string): boolean {
  const c = rightmost(unwrap(sel))
  return !classesIn(c).length && !/#/.test(c.replace(/\\./g, '').replace(/\([^)]*\)|\[[^\]]*\]/g, ''))
}

/** A class with a value typed in rather than taken from the theme: `bg-[#004ce6]`, `p-[13px]`, `bg-(--brand)`.
    The utility is the part after the variants (`md:`, `data-[state=open]:`), before an opacity (`/50`). */
export function isArbitrary(name: string): boolean {
  let depth = 0, from = 0
  for (let i = 0; i < name.length; i++) {
    const ch = name[i]
    if (ch === '[' || ch === '(') depth++
    else if (ch === ']' || ch === ')') depth--
    else if (ch === ':' && !depth) from = i + 1
  }
  const util = name.slice(from)
  let cut = util.length
  depth = 0
  for (let i = 0; i < util.length; i++) {
    const ch = util[i]
    if (ch === '[' || ch === '(') depth++
    else if (ch === ']' || ch === ')') depth--
    else if (ch === '/' && !depth) { cut = i; break }
  }
  return /[[(]/.test(util.slice(0, cut))
}

/* What a property is about, so a class that sets several kinds of thing (a component: .btn, .card) can be told
   from one that sets one (a utility: px-3 sets two paddings, text-sm a size and its line height). */
const FAMILIES: Array<[string, RegExp]> = [['radius', /radius/], ['border', /^(border|outline)/], ['padding', /^padding/], ['margin', /^margin/],
  ['background', /^background/], ['color', /^(color|fill|stroke)$/], ['type', /^(font|line-height|letter-spacing|text-|white-space|word-|hyphens|tab-size)/],
  ['size', /^(width|height|min-|max-|inline-size|block-size|aspect-ratio)/], ['place', /^(top|right|bottom|left|inset|position|z-index|float|clear)/],
  ['layout', /^(display|flex|grid|order|gap|row-gap|column-gap|justify|align|place-|overflow|visibility|box-sizing|vertical-align|table-layout|columns)/]]
const familyOf = (p: string) => { const q = p.replace(/^-(webkit|moz|ms|o)-/, ''); return FAMILIES.find(([, re]) => re.test(q))?.[0] ?? q }

/* Build-tool class names that only look like utilities: CSS Modules (Button_primary__x7f2a, _a1b2c), CSS-in-JS. */
const HASHED = /^(css|sc|jsx|svelte|emotion)-|__[\w-]{5}$|^_[\w-]+$/

function utilityRule(entry: RuleEntry): boolean {
  if (entry.util != null) return entry.util
  let util = false
  if (entry.layerName != null) {
    /* Tailwind 4 (and anything else that says so) keeps its layers: a rule in `utilities` is one. */
    util = /(^|\.)utilities$/.test(entry.layerName)
  } else if (entry.sheet.tw) {
    const kinds = new Set<string>()
    for (let i = 0; i < entry.style.length; i++) {
      const p = entry.style[i]
      if (!p.startsWith('--') && p !== 'content') kinds.add(familyOf(p))
    }
    /* One kind of thing; or none, only Tailwind's variables (from-blue-500, bg-opacity-50). */
    util = kinds.size <= 1
  }
  entry.util = util
  return util
}

/**
 * The utility class a rule sets the element with: the one class its last compound names (variants and context
 * before it, `.dark`, `.group:hover`, `#app`, don't count), when the element has it. A rule that styles children
 * from their parent (`.space-y-6 > :not([hidden]) ~ :not([hidden])`, `.*:p-2 > *`) gives the parent's class.
 */
export function utilityOf(entry: RuleEntry, sel: string, el: Element): { name: string; where?: 'parent' } | null {
  if (!sel || !utilityRule(entry)) return null
  const parts = compounds(unwrap(sel))
  if (!parts.length) return null
  const own = classesIn(parts[parts.length - 1][1])
  const ok = (name: string) => entry.layerName != null || !HASHED.test(name)
  if (own.length === 1) return el.classList.contains(own[0]) && ok(own[0]) ? { name: own[0] } : null
  if (own.length) return null
  for (let i = parts.length - 2; i >= 0; i--) {
    if (parts[i + 1][0] !== '>') continue
    const cls = classesIn(parts[i][1])
    const parent = el.parentElement
    return cls.length === 1 && parent?.classList.contains(cls[0]) && ok(cls[0]) ? { name: cls[0], where: 'parent' } : null
  }
  return null
}

/** Specificity packed into one number: ids × 10⁶ + classes × 10³ + types. */
export function specificity(sel: string): number {
  let a = 0, b = 0, c = 0
  let s = sel
  /* :where() counts for nothing; :is/:not/:has count as their heaviest argument. */
  s = s.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '')
  s = s.replace(/:(is|not|has|matches)\(((?:[^()]|\([^()]*\))*)\)/g, (_, _n, args: string) => {
    const best = Math.max(0, ...splitList(args).map(specificity))
    a += Math.floor(best / 1e6); b += Math.floor((best % 1e6) / 1e3); c += best % 1e3
    return ''
  })
  s = s.replace(/\\./g, 'x').replace(/"[^"]*"|'[^']*'/g, '')
  a += (s.match(/#[\w-]+/g) ?? []).length
  b += (s.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+(\([^)]*\))?/g) ?? []).length
  c += (s.replace(/:[\w-]+(\([^)]*\))?/g, '').match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length
  c += (s.match(/::[\w-]+/g) ?? []).length
  return a * 1e6 + b * 1e3 + c
}

/* ---------------- the index ---------------- */

export interface RuleIndex {
  buckets: Map<string, RuleEntry[]>
  /** A cheap fingerprint of the page's CSS; when it changes, rebuild. */
  signature: string
}

function sheetsOf(root: Document | ShadowRoot): CSSStyleSheet[] {
  return [...Array.from(root.styleSheets), ...(root.adoptedStyleSheets ?? [])]
}

function rulesOf(sheet: CSSStyleSheet): CSSRuleList | null {
  try { return sheet.cssRules } catch { return null }   /* cross-origin: unreadable */
}

/* ---------------- stylesheets the page can't read ----------------
 *
 * A stylesheet from another server, sent without CORS (most CDNs), keeps its rules from the page's code.
 * Left out, the card shows a rule it can read in place of the one that wins. So the plugin fetches it
 * (it isn't a web page, so no such limit), and its rules take the same place in the page's order. */

const borrowed = new Map<string, CSSStyleSheet | 'asking' | 'failed'>()
let borrowedVersion = 0
let fetchSheet: ((href: string) => Promise<string>) | null = null

/** How to fetch a stylesheet the page can't read (the plugin's /css). */
export function borrowSheetsWith(fetcher: (href: string) => Promise<string>): void { fetchSheet = fetcher }

/** The rules of a sheet the page can't read, once fetched; until then null, and the fetch is on its way. */
function borrowedRules(sheet: CSSStyleSheet): CSSRuleList | null {
  const href = sheet.href
  if (!href || !fetchSheet) return null
  const got = borrowed.get(href)
  if (got instanceof CSSStyleSheet) return got.cssRules
  if (!got) {
    borrowed.set(href, 'asking')
    fetchSheet(href).then(text => {
      const copy = new CSSStyleSheet({ baseURL: href } as CSSStyleSheetInit)
      copy.replaceSync(text)
      borrowed.set(href, copy)
    }).catch(() => { borrowed.set(href, 'failed') }).finally(() => { borrowedVersion++ })
  }
  return null
}

/** A sheet's rules, borrowed if the page can't read them itself. */
function readableRules(sheet: CSSStyleSheet): CSSRuleList | null {
  return rulesOf(sheet) ?? borrowedRules(sheet)
}

/** Whether some of the page's CSS is out of reach still (not fetched, or couldn't be). */
export function unreadableCss(root: Document | ShadowRoot): boolean {
  return sheetsOf(root).some(s => !readableRules(s))
}

export function signatureOf(root: Document | ShadowRoot): string {
  let n = 0, parts = 0
  for (const s of sheetsOf(root)) {
    parts++
    n += rulesOf(s)?.length ?? 0
  }
  return `${parts}:${n}:${borrowedVersion}`
}

export function buildIndex(root: Document | ShadowRoot, skip?: CSSStyleSheet): RuleIndex {
  const buckets = new Map<string, RuleEntry[]>()
  const layerRank = new Map<string, number>()
  let order = 0

  const rankOf = (name: string) => {
    if (!layerRank.has(name)) layerRank.set(name, layerRank.size)
    return layerRank.get(name)!
  }

  let sheet = { tw: false }
  const add = (style: CSSStyleDeclaration, selector: string, layerName: string | null, conds: RuleEntry['conds']) => {
    /* Tailwind 3 compiles its layers away; its stylesheet is told by the --tw- variables its rules set first. */
    if (!sheet.tw && style.length && style[0].startsWith('--tw-')) sheet.tw = true
    const branches = splitList(selector)
      .filter(b => !b.includes('::'))           /* pseudo-elements aren't the element */
      .map(text => ({ text, spec: specificity(text) }))
    if (!branches.length) return
    const layer = layerName == null ? UNLAYERED : rankOf(layerName)
    const entry: RuleEntry = { style, branches, order: order++, layer, conds, layerName, sheet }
    const keys = new Set(branches.map(b => bucketOf(b.text)))
    for (const k of keys) {
      const list = buckets.get(k)
      if (list) list.push(entry)
      else buckets.set(k, [entry])
    }
  }

  const walk = (list: CSSRuleList, layer: string | null, conds: RuleEntry['conds'], parentSel: string | null) => {
    for (const rule of Array.from(list)) {
      if (rule instanceof CSSStyleRule) {
        const sel = parentSel ? resolveNesting(rule.selectorText, parentSel) : rule.selectorText
        add(rule.style, sel, layer, conds)
        if (rule.cssRules?.length) walk(rule.cssRules, layer, conds, sel)
      } else if (parentSel && typeof CSSNestedDeclarations !== 'undefined' && rule instanceof CSSNestedDeclarations) {
        /* Declarations written straight inside a nested @supports or @media (Tailwind 4 writes every colour with
           an opacity, bg-blue-500/50, this way): Chrome and Safari keep them as their own object, for the rule
           around them. Firefox gives a rule for `&`, read above. */
        add(rule.style, parentSel, layer, conds)
      } else if (rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule) {
        walk(rule.cssRules, layer, [...conds, rule], parentSel)
      } else if (typeof CSSLayerBlockRule !== 'undefined' && rule instanceof CSSLayerBlockRule) {
        const name = layer ? `${layer}.${rule.name || `anon${order}`}` : (rule.name || `anon${order}`)
        rankOf(name)
        walk(rule.cssRules, name, conds, parentSel)
      } else if (typeof CSSLayerStatementRule !== 'undefined' && rule instanceof CSSLayerStatementRule) {
        for (const n of rule.nameList) rankOf(layer ? `${layer}.${n}` : n)
      } else if (rule instanceof CSSImportRule) {
        const inner = rule.styleSheet && readableRules(rule.styleSheet)
        const name = (rule as CSSImportRule & { layerName?: string | null }).layerName
        if (inner) walk(inner, name != null ? (layer ? `${layer}.${name}` : name || `anon${order}`) : layer, conds, parentSel)
      } else if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) {
        /* @container, @scope, @document… — approximate: treat as applying. */
        walk((rule as CSSGroupingRule).cssRules, layer, conds, parentSel)
      }
    }
  }

  for (const s of sheetsOf(root)) {
    if (s === skip) continue
    const list = readableRules(s)
    sheet = { tw: false }
    if (list) walk(list, null, [], null)
  }
  return { buckets, signature: signatureOf(root) }
}

/** `&:hover` inside `.btn` → `:is(.btn):hover`; a bare `span` inside `.btn` → `:is(.btn) span`. */
function resolveNesting(sel: string, parent: string): string {
  return splitList(sel).map(b => b.includes('&') ? b.replace(/&/g, `:is(${parent})`) : `:is(${parent}) ${b}`).join(', ')
}

export function conditionsHold(conds: RuleEntry['conds']): boolean {
  for (const c of conds) {
    if (c instanceof CSSMediaRule) {
      if (!window.matchMedia(c.media.mediaText).matches) return false
    } else if (!CSS.supports(c.conditionText)) return false
  }
  return true
}

/** Rules that apply to the element right now, each with the specificity of its matching branch. */
export function matchingRules(index: RuleIndex, el: Element): Array<{ entry: RuleEntry; spec: number; sel: string }> {
  const keys = ['*', el.tagName.toLowerCase()]
  if (el.id) keys.push(`#${el.id}`)
  for (const c of Array.from(el.classList)) keys.push(`.${c}`)
  const seen = new Set<RuleEntry>()
  const out: Array<{ entry: RuleEntry; spec: number; sel: string }> = []
  for (const k of keys) {
    for (const entry of index.buckets.get(k) ?? []) {
      if (seen.has(entry)) continue
      seen.add(entry)
      let best = -1, sel = ''
      for (const b of entry.branches) {
        if (b.spec <= best) continue
        try { if (el.matches(b.text)) { best = b.spec; sel = b.text } } catch { /* selector this browser can't evaluate */ }
      }
      if (best >= 0 && conditionsHold(entry.conds)) out.push({ entry, spec: best, sel })
    }
  }
  return out
}

export { UNLAYERED }
