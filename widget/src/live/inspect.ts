/* The plugin's CSS, on live sites: the comment box opens with what the element is made of on top (its name and
 * size, then its CSS as written, tokens by name with what they come to), folded behind its head; the head opens it.
 * Hovering only outlines, as always. In this layer's light colours. */
import { describe } from '../css/describe'
import { renderCss, renderHead } from '../css/view'
import { h, svg } from '../core/dom'
import { ICONS } from '../icons'

const chevron = () => h('span', { class: 'chev', 'aria-hidden': 'true' }, svg(ICONS.chevron, 12, 2.5))

/** The CSS for the comment box: its head (a button that opens and folds it), then the CSS, folded unless `open`. */
export function cssSection(el: Element, words: Text | null, open: boolean): HTMLElement {
  const d = describe(el, words)
  return h('div', { class: 'css-sec', 'data-folded': open ? null : '' },
    h('button', { type: 'button', class: 'css-toggle', 'data-action': 'css-fold', 'aria-expanded': String(open), 'aria-label': 'Show or hide the CSS' },
      renderHead(d, [], undefined, chevron())),
    /* Folded, it's out of reach too (inert): not read out, not tabbed into. */
    h('div', { class: 'reveal', 'data-open': open ? '' : null, inert: open ? null : '' }, h('div', {}, renderCss(d))))
}
