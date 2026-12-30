/* Alignment and grid audit, notes widget (the Claude plugin), every state. Needs the dev server on 4881.
 * Usage: node alignnotes.mjs <engine> */
import { createRequire } from 'module'
const require = createRequire('/Users/pulkitmittal/pixelsnap landing page/inspeck-v1/package.json')
const pw = require('@playwright/test')
const ENGINE = process.argv[2] ?? 'chromium'
const b = await pw[ENGINE].launch()
const p = await (await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 })).newPage()
await p.addInitScript({ path: decodeURIComponent(new URL('./audit.js', import.meta.url).pathname) })
await p.goto('http://127.0.0.1:4881/__dev/'); await p.waitForFunction(() => !!window.__INSPECK__?.app)
await p.evaluate(() => { localStorage.clear(); localStorage.setItem('inspeck:toured', '1') }); await p.reload(); await p.waitForFunction(() => !!window.__INSPECK__?.app)
const all = new Set()
async function audit(state, checks = [], wait = 500) {
  await p.waitForTimeout(wait)
  const out = await p.evaluate(checks => window.__audit(document.querySelector('inspeck-root').shadowRoot, checks), checks)
  for (const o of out) all.add(o.startsWith('grid') ? o : `${state}: ${o}`)
}
const rect = sel => p.evaluate(s => { const e = document.querySelector('inspeck-root').shadowRoot.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }, sel)
const step = async (n, fn) => { try { await fn() } catch (e) { all.add(`${n}: FAILED ${e.message.split('\n')[0]}`) } }
const HEAD = [
  ['head: name and size on one line', '.card-head .label', 'cy', '.card-head .size', 'cy'],
  ['head: chevron on the name line', '.card-head .label', 'cy', '.card-head .chev', 'cy'],
]
await step('open', async () => {
  const l = await rect('.bar .logo'); await p.mouse.click(l.x, l.y); await p.waitForTimeout(400)
  await p.evaluate(() => [...document.querySelector('inspeck-root').shadowRoot.querySelectorAll('.tour-link')].find(b => /skip/i.test(b.textContent))?.click())
  await p.mouse.move(640, 300)
  await audit('toolbar', [['bar: buttons centred in the pill', '.bar', 'cy', '.bar .btn', 'cy']], 1200)
})
await step('hover', async () => {
  await p.keyboard.press('c')
  const btn = await p.evaluate(() => { const e = document.querySelector('button.primary, button[type="submit"], .btn, button'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + Math.min(30, r.width / 2), y: r.top + Math.min(12, r.height / 2) } })
  await p.mouse.move(btn.x + 3, btn.y); await p.mouse.move(btn.x, btn.y, { steps: 3 })
  await audit('hover card', [...HEAD,
    ['rows: values in one column', '.decl:nth-child(1) .val, .decl:nth-child(1) .tok', 'left', '.decl:nth-child(2) .val, .decl:nth-child(2) .tok', 'left'],
    ['rows: properties start under the chevron (the content edge)', '.card-head .chev', 'left', '.decl .c-prop', 'left'],
  ], 700)
  await p.mouse.click(btn.x, btn.y); await p.mouse.move(5, 5)
  await audit('note open', [...HEAD,
    ['note: box as wide as the card content', '.card-head', 'left', '.note', 'left'],
    ['note: arrow 6 in from the field right', '.note', 'right', '.note .send', 'right', -6],
    ['note: arrow 6 up from the field bottom', '.note', 'bottom', '.note .send', 'bottom', -6],
    ['note: mic and arrow on one line', '.note .mic', 'cy', '.note .send', 'cy'],
    ['note: one line is 36 high', '.note', 'top', '.note', 'bottom', 36],
  ], 700)
  await p.keyboard.type('Make this primary'); await p.keyboard.press('Enter'); await p.waitForTimeout(1500)
  const m = await rect('.marker'); await p.mouse.click(m.x, m.y); await p.mouse.move(5, 5)
  await audit('note pinned', [...HEAD,
    ['pinned: number on the name line', '.card-head .label', 'cy', '.card-head .pin-n', 'cy'],
    ['pinned: copy on the name line', '.card-head .label', 'cy', '.card-head .tool', 'cy'],
    ['pinned: field 4 under the top line (the CSS folded)', '.card-head', 'bottom', '.note', 'top', 4],
    ['pinned: Delete on the name line', '.card-head .label', 'cy', '.card-head .tool.del', 'cy'],
    ['pinned: Delete right = field right', '.note', 'right', '.card-head .tool.del', 'right'],
  ], 800)
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
})
await step('settings', async () => {
  const s = await rect('[data-action="settings"]'); await p.mouse.click(s.x, s.y); await p.mouse.move(5, 5)
  await audit('settings', [
    ['settings: rows in one column', '.set-row2 .t, .set-row2 .tx', 'left', '.set-row1', 'textLeft'],
    ['settings: switch ends where the picker carets do', '.set-toggle .switch', 'right', '.pick svg', 'right'],
    ['settings: nav chevron ends where the picker carets do', '.set-nav svg', 'right', '.pick svg', 'right'],
  ], 700)
  const k = await rect('.settings [data-page="keys"]'); await p.mouse.click(k.x, k.y); await p.mouse.move(5, 5)
  await audit('shortcuts', [['shortcuts: back icon and title on one line', '.set-back-icon', 'cy', '.set-back', 'cy']], 700)
})
await b.close()
console.log([...all].join('\n') || 'clean')
