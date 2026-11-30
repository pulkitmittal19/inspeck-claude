/* What to call an element in a few words, the way a person reading the page would: its id, a class that names
 * something, or its role and words. Shared by every Inspeck widget, so a note and a comment name things alike. */
import { visibleText } from './dom'
import { isGeneratedId } from './selector'

/* Classes that don't name anything: utilities (Tailwind and friends, or anything
   with : [ ] / !) and generated ones (css-1x9fq, sc-bdVaJa, _a3Fx9). */
const UTILITY = /[:[\]/!.]|^(css|sc|jsx|svelte|emotion)-|^_|^[a-z]+-(?=[a-zA-Z0-9]*[0-9A-Z])[a-zA-Z0-9]{5,}$/
const TAILWIND = /^-?(p[xytrbse]?|m[xytrbse]?|w|h|size|min-[wh]|max-[wh]|text|bg|from|via|to|border|rounded|gap|space|items|justify|self|place|font|leading|tracking|shadow|ring|opacity|z|top|left|right|bottom|start|end|inset|overflow|cursor|select|transition|duration|delay|ease|animate|outline|fill|stroke|col|row|order|basis|object|aspect|line-clamp|whitespace|break|decoration|list|align|content|origin|scale|rotate|translate|skew|pointer-events|resize|scroll|snap|touch|will|divide|grow|shrink|flex|grid|inline|truncate|relative|absolute|fixed|sticky|static|block|hidden|contents|isolate|underline|uppercase|lowercase|capitalize|italic|sr-only|antialiased|group|peer|visible|invisible|container|tabular-nums|transform|filter|blur|backdrop|mix-blend|appearance|accent|caret|placeholder|divide)(-|$)/

export function labelOf(el: Element): string {
  const tag = el.tagName.toLowerCase()
  if (el.id && !isGeneratedId(el.id)) return `${tag}#${el.id}`
  const cls = Array.from(el.classList).find(c => !UTILITY.test(c) && !TAILWIND.test(c) && c.length <= 28)
  if (cls) return `${tag}.${cls}`
  /* No class worth showing: a role and its words say more, e.g. menuitem “Copy link”. */
  const role = el.getAttribute('role')
  if (role) {
    const words = visibleText(el, true)
    return words ? `${role} “${words.length > 24 ? words.slice(0, 23) + '…' : words}”` : `${tag}[role=${role}]`
  }
  return tag
}
