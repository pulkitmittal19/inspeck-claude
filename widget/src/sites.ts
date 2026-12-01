/* Settings › Comments on your live site, in the notes widget: its own small script, loaded the first time
 * that page opens, so the widget every page loads stays its size.
 *
 * It lists the deployed addresses where reviewers can comment (as this machine set them), each with a switch.
 * Off is instant: the comment option leaves open pages there at once. On, and setting up a first address, go
 * through the Claude chat, where Claude checks the address and the person confirms it: from here, a switch
 * asks the chat. A listening chat wakes and Settings closes, the rest happens there; otherwise this gives the
 * line to send there. */
import type { Sites, SitesContext } from './settings'

const ASK = 'Set up comments on my live site'
const CSS = `
.site-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 32px; padding: 0 8px; }
.site-row span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 13px/20px var(--ix-sans); color: var(--ix-text); }
.sites-note { margin: 0; padding: 4px 8px 12px; font: 400 13px/20px var(--ix-sans); color: var(--ix-dim); }
.sites > div + .sites-note { margin-top: 6px; padding-top: 12px; border-top: 1px solid var(--ix-line); font-size: 12px; line-height: 16px; }
.sites-ask { display: flex; align-items: center; justify-content: center; width: calc(100% - 16px); margin: 0 8px 6px; height: 32px; padding: 0 12px; border-radius: 999px; background: var(--ix-accent); color: #fff; font: 500 13px/20px var(--ix-sans); }
.sites-err { margin: 0; padding: 4px 8px 6px; font: 400 12px/16px var(--ix-sans); color: var(--ix-dim); }
`

let ctx: SitesContext
let box: HTMLElement
/** What the page shows: the addresses switched on (and any switched off while it's open), and what it last said. */
let state: { set: boolean; on: string[]; off: string[]; asked?: 'copy'; error?: string; busy?: string } = { set: false, on: [], off: [] }

/** The project this page's own comment line names, if it has one: the setup is found by it from any folder. */
const project = () => document.querySelector<HTMLScriptElement>('script[data-project][src*="live.js"]')?.dataset.project ?? ''
const host = (origin: string) => origin.replace(/^https?:\/\//, '')

function draw(): void {
  const { h, svg, icons } = ctx
  const rows = [...state.on.map(o => [o, true] as const), ...state.off.map(o => [o, false] as const)].sort((a, b) => a[0].localeCompare(b[0]))
  const askLine = state.asked === 'copy'
      ? h('div', {},
        h('p', { class: 'listen-line' }, 'Send this in your Claude chat:'),
        h('div', { class: 'listen-msg' }, h('span', {}, ASK),
          h('button', { type: 'button', class: 'listen-copy', 'data-action': 'sites-copy', 'aria-label': 'Copy the message' }, svg(icons.copy, 16, 1.875))))
      : null
  box.replaceChildren(h('div', { class: 'sites' },
    ...(state.set && rows.length
      ? [
        h('div', {}, ...rows.map(([origin, on]) => h('div', { class: 'site-row' },
          h('span', { title: origin }, host(origin)),
          h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': `Comments on ${host(origin)}`, 'data-action': on ? 'sites-off' : 'sites-on', 'data-origin': origin, disabled: state.busy === origin }, h('span', { class: 'knob' }))))),
        h('p', { class: 'sites-note' }, 'Off takes the comment option away at once. Turning on, or adding an address, happens in your Claude chat.'),
      ]
      : [
        h('p', { class: 'sites-note' }, 'Let people comment on your deployed site with just their name. Claude finds the address and sets it up with you.'),
        h('button', { type: 'button', class: 'sites-ask', 'data-action': 'sites-on' }, 'Set up in Claude'),
      ]),
    ...(askLine ? [askLine] : []),
    ...(state.error ? [h('p', { class: 'sites-err' }, state.error)] : []),
  ))
}

async function load(): Promise<void> {
  try {
    const q = new URLSearchParams({ page: ctx.page, tab: ctx.tab, project: project() })
    const r = await ctx.call<{ set: boolean; sites: string[] }>('GET', `/live/sites?${q}`)
    state = { set: r.set, on: r.sites, off: [] }
  } catch (err) { state.error = (err as Error).message }
  draw()
}

async function ask(): Promise<void> {
  state.error = undefined
  try {
    const r = await ctx.call<{ listening: boolean }>('POST', '/live/ask', { page: ctx.page, tab: ctx.tab, project: project() })
    if (r.listening) return ctx.close()
    state.asked = 'copy'
  } catch (err) { state.error = (err as Error).message }
  draw()
}

async function off(origin: string): Promise<void> {
  state.busy = origin
  state.error = undefined
  draw()
  try {
    const r = await ctx.call<{ sites: string[] }>('POST', '/live/off', { page: ctx.page, origin, project: project() })
    state.on = r.sites
    if (!state.off.includes(origin)) state.off.push(origin)
  } catch (err) { state.error = (err as Error).message }
  state.busy = undefined
  draw()
}

const sites: Sites = {
  mount(into, c) {
    ctx = c
    box = into
    const root = into.getRootNode() as ShadowRoot | Document
    if (!root.querySelector?.('style[data-sites]')) {
      const style = Object.assign(document.createElement('style'), { textContent: CSS })
      style.dataset.sites = ''
      ;(root instanceof ShadowRoot ? root : document.head).append(style)
    }
    state = { set: false, on: [], off: [] }
    box.replaceChildren()
    void load()
  },
  click(action, el) {
    if (action === 'sites-on') void ask()
    else if (action === 'sites-off' && el.dataset.origin) void off(el.dataset.origin)
    else if (action === 'sites-copy') {
      void ctx.copy(ASK, box).then(ok => {
        el.replaceChildren(ctx.svg(ok ? ctx.icons.check : ctx.icons.copy, 12, 2.2))
        el.toggleAttribute('data-copied', ok)
      })
    }
  },
}

window.__INSPECK_SITES__ = sites
