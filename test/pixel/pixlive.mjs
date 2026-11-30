/* Pixel check, comments widget: every avatar, pin, count and icon button, cropped at 2x for ink.py.
 * Usage: LIVE=<live.js> node pixlive.mjs <engine> <outdir> */
import { createRequire } from 'module'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const require = createRequire('/Users/pulkitmittal/pixelsnap landing page/inspeck-v1/package.json')
const pw = require('@playwright/test')
const ENGINE = process.argv[2] ?? 'chromium', OUT = process.argv[3] ?? 'pix-live'
mkdirSync(OUT, { recursive: true })
const cloud = '/Users/pulkitmittal/pixelsnap landing page/inspeck-v1/cloud'
const SITE = 'https://northstar.example', KEY = 'inspeck-live:store:dev'
const msg = (id, by, text, mins) => ({ id, by, text, mentions: [], at: new Date(Date.now() - mins * 60e3).toISOString(), seen: { w: 1, h: 1, dpr: 1, browser: 'x' } })
const P = { id: 'p-priya', name: 'Priya' }, S = { id: 'p-sam', name: 'Sam' }, M = { id: 'p-mf', name: 'Maximiliana Featherstonehaugh' }
const base = x => ({ page: '/dev/northstar.html', url: `${SITE}/dev/northstar.html`, at: { x: 1, y: 1 }, rect: { x: 0, y: 0, w: 1, h: 1 }, status: 'open', ...x })
const seed = [
  base({ id: 'c1', element: { selector: 'a.btn.primary', tag: 'a', text: 'Start your 14-day Pro trial today' }, messages: [msg('a', P, 'The button text gets cut off on my phone.', 120), msg('b', S, 'Same on iPad.', 50)] }),
  base({ id: 'c2', element: { selector: 'h1', tag: 'h1', text: 'Roadmaps your whole team can follow' }, messages: [msg('c', M, 'Headline feels long', 300)] }),
  base({ id: 'c3', status: 'resolved', element: { selector: 'h1', tag: 'h1', text: 'Roadmaps your whole team can follow' }, messages: [msg('d', S, 'Typo fixed', 900)] }),
]
const browser = await pw[ENGINE].launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
const page = await ctx.newPage()
await page.route(`${SITE}/**`, r => { const p = new URL(r.request().url()).pathname; return p === '/public/live.js' ? r.fulfill({ body: readFileSync(process.env.LIVE || join(cloud, 'public/live.js')), contentType: 'text/javascript' }) : r.fulfill({ body: readFileSync(join(cloud, 'dev/northstar.html'), 'utf8'), contentType: 'text/html' }) })
await page.addInitScript(({ KEY, seed }) => { localStorage.setItem(KEY, JSON.stringify({ comments: seed, secrets: {} })); localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's'.repeat(40), name: 'Rahul' })); localStorage.setItem('inspeck-live:hinted', '1') }, { KEY, seed })
await page.goto(`${SITE}/dev/northstar.html`); await page.waitForFunction(() => !!window.__INSPECK_LIVE__?.app)
const L = page.locator('inspeck-live')
const list = []
async function shots(label, sel, shape) {
  await page.waitForTimeout(450)
  const boxes = await page.evaluate(sel => [...document.querySelector('inspeck-live').shadowRoot.querySelectorAll(sel)]
    .filter(e => !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
    .slice(0, 6).map(e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }), sel)
  for (const [i, b] of boxes.entries()) {
    const file = `${OUT}/${label}-${i}.png`
    await page.screenshot({ path: file, clip: { x: b.x, y: b.y, width: b.w, height: b.h } })
    list.push({ file, shape, label, w: b.w, h: b.h })
  }
}
const away = () => page.mouse.move(640, 790)
const hideCount = on => page.evaluate(on => { document.querySelector('inspeck-live').shadowRoot.querySelector('.count').style.visibility = on ? 'hidden' : '' }, on)
await hideCount(true); await shots('closed-logo', '.tb .logo', 'circle'); await hideCount(false)
await shots('closed-count', '.count', 'rect')
await page.keyboard.press('c'); await away()
await hideCount(true); await shots('bar-button', '.tb .row button', 'circle'); await hideCount(false)
await shots('open-count', '.count', 'rect')
await shots('pin', '.pin', 'circle')
await L.locator('.tb .logo').evaluate(() => 0)
await L.locator('.pin').first().click(); await away()
await shots('thread-avatar', '.card .msg .av', 'circle')
await shots('thread-iconbtn', '.card .ib', 'circle')
await shots('reply-avatar', '.card .reply .av', 'circle')
await L.locator('[data-field="reply"]').click(); await page.keyboard.type('Hi @P'); await away()
await shots('send', '.card .send', 'circle')
await shots('mention-avatar', '.mentions .av', 'circle')
await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
await L.locator('[data-action="inbox"]').click(); await away()
await shots('panel-iconbtn', '.p-head .ib', 'circle')
await shots('panel-me', '.me-btn .av', 'circle')
await shots('panel-count', '.p-count', 'rect')
await shots('row-avatar', '.p-row .av', 'circle')
await L.locator('[data-action="p-filter"]').click(); await L.locator('[data-action="p-resolved"]').click(); await page.keyboard.press('Escape'); await away()
await shots('resolved-check', '.avck', 'circle')
await L.locator('.p-row').first().click(); await away()
await shots('nav-iconbtn', '.p-nav .ib', 'circle')
await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
await L.locator('.tb .row button').first().hover()
await shots('tip-key', '.tip kbd', 'rect')
writeFileSync(`${OUT}/list.json`, JSON.stringify(list))
await browser.close()
console.log('ok', list.length)
