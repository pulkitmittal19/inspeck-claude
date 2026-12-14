/* Comments widget walkthrough beyond the specs: phone + touch, long names and words, many pins, reduced motion,
 * empty states. Every step checks: overlays inside the window, names/labels not clipped, no console errors.
 * Usage: node walk.mjs <chromium|firefox|webkit> <outdir> */
import { createRequire } from 'module'
import { readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const require = createRequire('/Users/pulkitmittal/pixelsnap landing page/inspeck-v1/package.json')
const pw = require('@playwright/test')
const ENGINE = process.argv[2] ?? 'chromium', OUT = process.argv[3] ?? 'walk'
mkdirSync(OUT, { recursive: true })
const cloud = '/Users/pulkitmittal/pixelsnap landing page/inspeck-v1/cloud'
const SITE = 'https://northstar.example'
const KEY = 'inspeck-live:store:dev'
const problems = []
let shotN = 0

const msg = (id, by, text, mins, mentions = []) => ({ id, by, text, mentions, at: new Date(Date.now() - mins * 60e3).toISOString(), seen: { w: 1440, h: 900, dpr: 2, browser: 'Chrome 131' } })
const longName = { id: 'p-long', name: 'Maximiliana Featherstonehaugh-Smythe' }
const priya = { id: 'p-priya', name: 'Priya' }, sam = { id: 'p-sam', name: 'Sam' }
const LONG = 'This headline wraps onto three lines on a 13 inch laptop and the second line ends with a single orphaned word, which looks unbalanced next to the pricing cards. Could we shorten it or tighten the letter spacing? See https://northstar.example/very/long/path/that/never/breaks/because/it/has/no/spaces/at/all/whatsoever'
const base = x => ({ page: '/dev/northstar.html', url: `${SITE}/dev/northstar.html`, at: { x: 600, y: 400 }, rect: { x: 400, y: 380, w: 200, h: 40 }, status: 'open', ...x })
const seeds = {
  normal: [
    base({ id: 'c-1', element: { selector: 'a.btn.primary', tag: 'a', text: 'Start your 14-day Pro trial today' }, messages: [msg('m1', priya, 'The button text gets cut off on my phone.', 120), msg('m2', sam, 'Same on iPad.', 50)] }),
    base({ id: 'c-2', element: { selector: 'h1', tag: 'h1', text: 'Roadmaps your whole team can follow' }, messages: [msg('m3', longName, LONG, 300)] }),
    base({ id: 'c-3', page: '/dev/changelog-with-a-really-long-page-name-for-testing.html', url: `${SITE}/dev/changelog.html`, element: { selector: '#log-1', tag: 'div', text: 'Roadmap sharing, rebuilt' }, messages: [msg('m4', longName, 'Add a screenshot here?', 100)] }),
    base({ id: 'c-4', status: 'resolved', element: { selector: 'h1', tag: 'h1', text: 'Roadmaps your whole team can follow' }, messages: [msg('m5', sam, 'Typo fixed', 900)] }),
  ],
}

async function newPage(browser, { mobile = false, reduced = false, seed = seeds.normal, named = true } = {}) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 375, height: 740 } : { width: 1280, height: 800 },
    deviceScaleFactor: 2, hasTouch: mobile, isMobile: mobile && ENGINE !== 'firefox', reducedMotion: reduced ? 'reduce' : 'no-preference',
  })
  const page = await ctx.newPage()
  page.on('console', m => { if (m.type() === 'error') problems.push(`console error: ${m.text()}`) })
  page.on('pageerror', e => problems.push(`page error: ${e.message}`))
  await page.route(`${SITE}/**`, route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/public/live.js') return route.fulfill({ body: readFileSync(process.env.LIVE || join(cloud, 'public', 'live.js')), contentType: 'text/javascript' })
    /* A real site carries a viewport line; the test page doesn't, so a phone would lay it out 980 wide. */
    const html = readFileSync(join(cloud, 'dev', path.includes('changelog') ? 'changelog.html' : 'northstar.html'), 'utf8')
    if (path.startsWith('/dev/')) return route.fulfill({ body: mobile ? html.replace('<head>', '<head><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{overflow-x:hidden}</style>') : html, contentType: 'text/html' })
    return route.fulfill({ status: 404, body: '' })
  })
  await page.addInitScript(({ KEY, seed, named }) => {
    if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify({ comments: seed, secrets: {} }))
    if (named && !localStorage.getItem('inspeck-live:me')) localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's'.repeat(40), name: 'Rahul' }))
    localStorage.setItem('inspeck-live:hinted', '1')
  }, { KEY, seed, named })
  await page.goto(`${SITE}/dev/northstar.html`)
  await page.waitForFunction(() => !!window.__INSPECK_LIVE__?.app)
  return page
}

/** Overlays inside the window; names, labels and buttons not cut off. */
async function check(page, label) {
  await page.waitForTimeout(350)
  const found = await page.evaluate(() => {
    const root = document.querySelector('inspeck-live').shadowRoot
    const out = []
    const W = innerWidth, H = innerHeight
    for (const sel of ['.card', '.panel', '.peek', '.menu', '.toast', '.tb', '.tip[data-show]', '.hint']) {
      for (const e of root.querySelectorAll(sel)) {
        if (e.hidden || !e.getClientRects().length || getComputedStyle(e).opacity === '0') continue
        const r = e.getBoundingClientRect()
        if (r.left < 4 || r.top < 4 || r.right > W - 4 || r.bottom > H - 4) out.push(`${sel} off-window: ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)} in ${W}×${H}`)
      }
    }
    /* Text that should never be clipped silently (names get an ellipsis on purpose only where we set one). */
    for (const e of root.querySelectorAll('.who b, .p-row .top b, .p-head h3, .pill, .opt, .p-back, .s2-q')) {
      if (!e.getClientRects().length) continue
      if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis') out.push(`clipped text: "${e.textContent.slice(0, 40)}" (${e.className || e.tagName})`)
    }
    /* Rows: nothing on the name line may overflow the row. */
    for (const t of root.querySelectorAll('.p-row .top, .msg .who')) {
      if (!t.getClientRects().length) continue
      const r = t.getBoundingClientRect()
      /* Icon buttons pulled out on purpose (a negative right margin, so their icon's ink meets the content edge) may
         reach that far, no further. */
      for (const c of t.children) { const b = c.getBoundingClientRect(), pulled = Math.max(0, -parseFloat(getComputedStyle(c).marginRight) || 0); if (b.width && b.right > r.right + 4.5 + pulled) out.push(`overflows its line: "${c.textContent.slice(0, 30)}" (${c.className})`) }
    }
    /* Long words never push a card wider than itself. */
    for (const e of root.querySelectorAll('.card, .panel')) if (e.getClientRects().length && e.scrollWidth > e.clientWidth + 1) out.push(`${e.className} scrolls sideways`)
    return out
  })
  for (const f of found) problems.push(`[${label}] ${f}`)
  await page.screenshot({ path: `${OUT}/${String(++shotN).padStart(2, '0')}-${label}.png` })
}

const L = page => page.locator('inspeck-live')
const browser = await pw[ENGINE].launch()
const step = async (label, fn) => { try { await fn() } catch (e) { problems.push(`[${label}] FAILED: ${e.message.split('\n')[0]}`) } }

/* 1. Desktop: long names and words everywhere they appear. */
await step('desktop', async () => {
  const page = await newPage(browser)
  await page.keyboard.press('c')
  await check(page, 'pins')
  const h1 = await L(page).locator('.pin').nth(1).boundingBox()
  await page.mouse.move(h1.x + 12, h1.y + 12); await check(page, 'peek-long')
  await L(page).locator('.pin').nth(1).click(); await check(page, 'thread-long')
  await page.keyboard.press('Escape')
  await L(page).locator('[data-action="inbox"]').click(); await check(page, 'panel')
  await L(page).locator('[data-action="p-filter"]').click()
  await L(page).locator('[data-action="p-scope"][data-scope="all"]').click()
  await L(page).locator('[data-action="p-resolved"]').click()
  await page.keyboard.press('Escape'); await page.mouse.move(5, 400); await check(page, 'panel-all-long')
  await L(page).locator('.p-row').nth(1).hover(); await check(page, 'panel-row-hover-long')
  await page.keyboard.press('Escape')
  /* A very long comment typed into the box, then the name step's quote. */
  await page.evaluate(() => localStorage.removeItem('inspeck-live:me'))
  await page.reload(); await page.waitForFunction(() => !!window.__INSPECK_LIVE__?.app)
  await page.keyboard.press('c')
  const q = await page.locator('.faq .q b').first().boundingBox()
  await page.mouse.move(q.x + 5, q.y + 5); await page.waitForTimeout(150); await page.mouse.click(q.x + 5, q.y + 5)
  await page.keyboard.type(LONG.slice(0, 260)); await check(page, 'composer-long')
  await page.keyboard.press('Enter'); await check(page, 'name-step-long-quote')
  await page.context().close()
})

/* 2. Near the window's edges: a comment on something at the far right and bottom. */
await step('edges', async () => {
  const page = await newPage(browser)
  await page.keyboard.press('c')
  const target = await page.evaluate(() => { const els = [...document.querySelectorAll('a, button, h3, b')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth - 140 && r.top > 0 && r.bottom < innerHeight }); const r = els[0]?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })
  if (target) { await page.mouse.move(target.x, target.y); await page.waitForTimeout(150); await page.mouse.click(target.x, target.y); await check(page, 'edge-right') }
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const last = await page.evaluate(() => { const r = [...document.querySelectorAll('p, b, h2, h3')].pop().getBoundingClientRect(); return { x: r.left + 10, y: r.top + r.height / 2 } })
  await page.mouse.move(last.x, last.y); await page.waitForTimeout(150); await page.mouse.click(last.x, last.y); await check(page, 'edge-bottom')
  await page.context().close()
})

/* 3. Many pins: 40 comments on one page. */
await step('many', async () => {
  const many = Array.from({ length: 40 }, (_, i) => base({ id: `c-m${i}`, element: { selector: i % 2 ? 'h1' : 'a.btn.primary', tag: i % 2 ? 'h1' : 'a', text: i % 2 ? 'Roadmaps your whole team can follow' : 'Start your 14-day Pro trial today' }, messages: [msg(`mm${i}`, i % 3 ? sam : priya, `Comment number ${i + 1}`, i * 7)] }))
  const page = await newPage(browser, { seed: many })
  const t0 = Date.now(); await page.keyboard.press('c'); await page.waitForTimeout(100)
  await check(page, 'many-pins')
  await L(page).locator('[data-action="inbox"]').click(); await check(page, 'many-panel')
  const scrolls = await L(page).locator('.p-list').evaluate(e => e.scrollHeight > e.clientHeight)
  if (!scrolls) problems.push('[many] panel list does not scroll with 40 comments')
  const ph = await L(page).locator('.panel').boundingBox(); if (ph.height > 560 + 1) problems.push(`[many] panel taller than its max: ${ph.height}`)
  await page.context().close()
})

/* 4. Phone width, touch. */
await step('phone', async () => {
  const page = await newPage(browser, { mobile: true })
  await check(page, 'phone-closed')
  await L(page).locator('.tb .logo').tap(); await check(page, 'phone-open')
  const b = await page.locator('h1').boundingBox()
  await page.touchscreen.tap(b.x + 40, b.y + 20); await check(page, 'phone-composer')
  await page.keyboard.type('Too long on phones'); await check(page, 'phone-typing')
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await L(page).locator('.pin').first().tap(); await check(page, 'phone-thread')
  await page.keyboard.press('Escape')
  await L(page).locator('[data-action="inbox"]').tap(); await check(page, 'phone-panel')
  await L(page).locator('.p-row').first().tap(); await check(page, 'phone-panel-thread')
  await page.context().close()
})

/* 5. Reduced motion: the whole loop still works, nothing waits on an animation. */
await step('reduced', async () => {
  const page = await newPage(browser, { reduced: true })
  await page.keyboard.press('c')
  const q = await page.locator('.faq .q b').first().boundingBox()
  await page.mouse.move(q.x + 5, q.y + 5); await page.waitForTimeout(150); await page.mouse.click(q.x + 5, q.y + 5)
  await page.keyboard.type('Reduced motion check'); await page.keyboard.press('Enter')
  await L(page).locator('.card.thread .msg').first().waitFor()
  await L(page).locator('[data-action="resolve"]').click()
  await L(page).locator('.toast').getByText('Resolved').waitFor()
  await L(page).locator('.toast [data-action="undo"]').click()
  await L(page).locator('[data-action="inbox"]').click(); await check(page, 'reduced-panel')
  const anim = await L(page).locator('.panel').evaluate(e => getComputedStyle(e).transitionDuration)
  if (!/^0s/.test(anim)) problems.push(`[reduced] panel still transitions: ${anim}`)
  await page.context().close()
})

/* 6. Empty: no comments anywhere; and no name yet. */
await step('empty', async () => {
  const page = await newPage(browser, { seed: [], named: false })
  await check(page, 'empty-closed')
  await page.keyboard.press('c')
  await L(page).locator('[data-action="inbox"]').click(); await check(page, 'empty-panel')
  await L(page).locator('[data-action="p-me"]').click(); await check(page, 'empty-me')
  await page.context().close()
})

await browser.close()
console.log(problems.length ? problems.join('\n') : 'no problems')
