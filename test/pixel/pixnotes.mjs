/* Pixel check, notes widget (the Claude plugin): toolbar, pins, card buttons, numbers, key caps, switches.
 * Needs the inspeck-widget-dev server on 4881. Usage: node pixnotes.mjs <engine> <outdir> */
import { createRequire } from 'module'
import { mkdirSync, writeFileSync } from 'node:fs'
const require = createRequire('/Users/pulkitmittal/pixelsnap landing page/inspeck-v1/package.json')
const pw = require('@playwright/test')
const ENGINE = process.argv[2] ?? 'chromium', OUT = process.argv[3] ?? 'pix-notes'
mkdirSync(OUT, { recursive: true })
const b = await pw[ENGINE].launch()
const p = await (await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 })).newPage()
const list = [], fails = []
const R = 'document.querySelector("inspeck-root").shadowRoot'
async function shots(label, sel, shape, { hide = [] } = {}) {
  await p.waitForTimeout(500)
  const boxes = await p.evaluate(({ sel, hide }) => {
    const r = document.querySelector('inspeck-root').shadowRoot
    for (const h of hide) for (const e of r.querySelectorAll(h)) e.style.visibility = 'hidden'
    return [...r.querySelectorAll(sel)].filter(e => !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.9)
      .map(e => { const x = e.getBoundingClientRect(); return { x: x.left, y: x.top, w: x.width, h: x.height } })
      .filter(x => x.x >= 0 && x.y >= 0 && x.x + x.w <= innerWidth && x.y + x.h <= innerHeight).slice(0, 6)
  }, { sel, hide })
  for (const [i, bx] of boxes.entries()) {
    const file = `${OUT}/${label}-${i}.png`
    await p.screenshot({ path: file, clip: { x: bx.x, y: bx.y, width: bx.w, height: bx.h } })
    list.push({ file, shape, label })
  }
  await p.evaluate(hide => { const r = document.querySelector('inspeck-root').shadowRoot; for (const h of hide) for (const e of r.querySelectorAll(h)) e.style.visibility = '' }, hide)
  if (!boxes.length) fails.push(`${label}: nothing found for ${sel}`)
}
const rect = sel => p.evaluate(s => { const e = document.querySelector('inspeck-root').shadowRoot.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left } }, sel)
const step = async (n, fn) => { try { await fn() } catch (e) { fails.push(`${n}: ${e.message.split('\n')[0]}`) } }
await p.goto('http://127.0.0.1:4881/__dev/'); await p.waitForFunction(() => !!window.__INSPECK__?.app)
await p.evaluate(() => { localStorage.clear(); localStorage.setItem('inspeck:toured', '1') }); await p.reload(); await p.waitForFunction(() => !!window.__INSPECK__?.app)
await p.waitForTimeout(600)
await step('closed', () => shots('bar-logo', '.bar .logo', 'circle', { hide: ['.bar .badge', '.bar .count', '.bar [class*="count"]'] }))
await step('open', async () => {
  const l = await rect('.bar .logo'); await p.mouse.click(l.x, l.y); await p.waitForTimeout(700)
  await p.evaluate(() => [...document.querySelector('inspeck-root').shadowRoot.querySelectorAll('.tour-link')].find(b => /skip/i.test(b.textContent))?.click())
  await p.mouse.move(640, 300); await shots('bar-btn', '.bar .btn', 'circle', { hide: ['.bar .badge', '.bar .count'] })
})
await step('tip', async () => { const c = await rect('[data-action="css"]'); await p.mouse.move(c.x, c.y, { steps: 5 }); await p.waitForTimeout(900); await shots('tip-key', '.tip .kbd', 'rect') })
await step('note', async () => {
  await p.mouse.move(640, 300)
  const btn = await p.evaluate(() => { const e = [...document.querySelectorAll('button, a, h2, h3')].find(x => { const r = x.getBoundingClientRect(); return r.top > 160 && r.bottom < innerHeight - 120 && r.right < innerWidth - 80 && r.width > 40 }); const r = e.getBoundingClientRect(); return { x: r.left + Math.min(30, r.width / 2), y: r.top + Math.min(12, r.height / 2) } })
  await p.mouse.move(btn.x, btn.y, { steps: 3 }); await p.waitForTimeout(500); await p.mouse.click(btn.x, btn.y); await p.waitForTimeout(600)
  await p.mouse.move(5, 5)
  await shots('mic', '.card .mic', 'circle')
  await p.keyboard.type('Make this primary'); await shots('send', '.card .send', 'circle')
  await p.keyboard.press('Enter'); await p.waitForTimeout(1500)
  console.log('markers', JSON.stringify(await p.evaluate(() => [...document.querySelector('inspeck-root').shadowRoot.querySelectorAll('.marker')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), r.width, r.height, e.hidden, getComputedStyle(e).opacity, getComputedStyle(e).visibility] }))))
  await shots('marker', '.marker', 'circle')
  const m = await rect('.marker'); await p.mouse.click(m.x, m.y); await p.waitForTimeout(700); await p.mouse.move(5, 5)
  await shots('pin-n', '.card-head .pin-n', 'circle')
  await shots('tool', '.card .tool', 'circle')
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
})
await step('settings', async () => {
  const s = await rect('[data-action="settings"]'); await p.mouse.click(s.x, s.y); await p.waitForTimeout(600); await p.mouse.move(5, 5)
  await shots('switch', '.settings .switch', 'rect')
  const k = await rect('.settings [data-page="keys"]'); if (k) { await p.mouse.click(k.x, k.y); await p.waitForTimeout(600); await p.mouse.move(5, 5) }
  await shots('key-cap', '.settings .cap.letter', 'rect')
})
writeFileSync(`${OUT}/list.json`, JSON.stringify(list))
await b.close()
console.log('captured', list.length, fails.length ? '\n' + fails.join('\n') : '')
