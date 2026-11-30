/* Alignment and grid audit, comments widget, every state. Usage: LIVE=<live.js> node alignlive.mjs <engine> */
import { createRequire } from 'module'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const require = createRequire('/Users/pulkitmittal/pixelsnap landing page/inspeck-v1/package.json')
const pw = require('@playwright/test')
const ENGINE = process.argv[2] ?? 'chromium'
const cloud = '/Users/pulkitmittal/pixelsnap landing page/inspeck-v1/cloud'
const SITE = 'https://northstar.example', KEY = 'inspeck-live:store:dev'
const msg = (id, by, text, mins) => ({ id, by, text, mentions: [], at: new Date(Date.now() - mins * 60e3).toISOString(), seen: { w: 1, h: 1, dpr: 1, browser: 'x' } })
const P = { id: 'p-priya', name: 'Priya' }, S = { id: 'p-sam', name: 'Sam' }
const base = x => ({ page: '/dev/northstar.html', url: `${SITE}/dev/northstar.html`, at: { x: 1, y: 1 }, rect: { x: 0, y: 0, w: 1, h: 1 }, status: 'open', ...x })
const seed = [
  base({ id: 'c1', element: { selector: 'a.btn.primary', tag: 'a', text: 'Start your 14-day Pro trial today' }, messages: [msg('a', P, 'The button text gets cut off on my phone.', 120), msg('b', S, 'Same on iPad.', 50)] }),
  base({ id: 'c2', element: { selector: 'h1', tag: 'h1', text: 'Roadmaps your whole team can follow' }, messages: [msg('c', S, 'Headline feels long', 300)] }),
  base({ id: 'c3', page: '/dev/changelog.html', url: `${SITE}/dev/changelog.html`, element: { selector: '#log-1', tag: 'div', text: 'Roadmap sharing, rebuilt' }, messages: [msg('e', P, 'Add a screenshot here?', 100)] }),
  base({ id: 'c4', status: 'resolved', element: { selector: 'h1', tag: 'h1', text: 'Roadmaps your whole team can follow' }, messages: [msg('d', S, 'Typo fixed', 900)] }),
]
const browser = await pw[ENGINE].launch()
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })).newPage()
await page.route(`${SITE}/**`, r => { const p = new URL(r.request().url()).pathname; return p === '/public/live.js' ? r.fulfill({ body: readFileSync(process.env.LIVE || join(cloud, 'public/live.js')), contentType: 'text/javascript' }) : r.fulfill({ body: readFileSync(join(cloud, 'dev/northstar.html'), 'utf8'), contentType: 'text/html' }) })
await page.addInitScript(({ KEY, seed }) => { localStorage.setItem(KEY, JSON.stringify({ comments: seed, secrets: {} })); localStorage.setItem('inspeck-live:hinted', '1') }, { KEY, seed })
await page.addInitScript({ path: new URL('./audit.js', import.meta.url).pathname })
await page.goto(`${SITE}/dev/northstar.html`); await page.waitForFunction(() => !!window.__INSPECK_LIVE__?.app)
const L = page.locator('inspeck-live')
const all = new Set()
async function audit(state, checks = []) {
  await page.waitForTimeout(450)
  const out = await page.evaluate(checks => window.__audit(document.querySelector('inspeck-live').shadowRoot, checks), checks)
  for (const o of out) { const k = o.startsWith('grid') ? o : `${state}: ${o}`; all.add(k) }
}
const away = () => page.mouse.move(640, 790)
const THREAD = [
  ['thread: words start where the name does', '.msg .who b', 'left', '.msg p', 'left'],
  ['thread: reply field lines up with the words', '.msg .who b', 'left', '.reply .well', 'left'],
  ['thread: avatars in one column', '.msg > .av', 'left', '.reply > .av', 'left'],
  ['thread: reply avatar centred on the field', '.reply > .av', 'cy', '.reply .well', 'cy'],
  ['thread: tools centred on the name line', '.msg .who', 'cy', '.acts .ib', 'cy'],
  ['thread: name and time on one line', '.msg .who b', 'cy', '.msg .who .when', 'cy'],
  ['thread: last tool icon ends at the content edge', '.msg:first-child p', 'right', '.acts .ib:last-child svg', 'right'],
]
await audit('closed')
await page.keyboard.press('c'); await away(); await page.waitForTimeout(600); await audit('open', [['bar: buttons centred in the pill', '.tb', 'cy', '.tb .row button', 'cy']])
const q = await page.locator('.faq .q b').first().boundingBox()
await page.mouse.move(q.x + 5, q.y + 5); await page.waitForTimeout(150); await page.mouse.click(q.x + 5, q.y + 5)
await page.keyboard.type('Say when'); await away()
await audit('composer', [
  ['composer: arrow right edge = field right edge', '.composer .well', 'right', '.composer .send', 'right'],
  ['composer: field 12 in from the card', '.composer', 'left', '.composer .well', 'left', 12],
])
await page.keyboard.press('Enter')
await audit('name step', [
  ['name: hint starts with the question', '.s2-q', 'left', '.s2-hint', 'left'],
  ['name: field starts with the question', '.s2-q', 'left', '.step2 .well', 'left'],
  ['name: quote starts with the question', '.s2-q', 'left', '.s2-quote', 'left'],
  ['name: Back text starts with the question', '.s2-q', 'left', '[data-action="name-back"]', 'textLeft'],
  ['name: Post right = field right', '.step2 .well', 'right', '[data-action="name-post"]', 'right'],
])
await page.keyboard.type('Rahul'); await page.keyboard.press('Enter'); await away()
await audit('thread', THREAD)
await L.locator('[data-field="reply"]').click(); await page.keyboard.type('Hi @S')
await audit('reply + mention', [...THREAD,
  ['reply: arrow right = field right', '.reply .well', 'right', '.reply .send', 'right'],
  ['mention list starts at the field', '.reply .well', 'left', '.mentions', 'left'],
])
await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
await L.locator('[data-action="inbox"]').click(); await away()
const ROWS = [
  ['rows: words start where the name does', '.p-row .top b', 'left', '.p-row p', 'left'],
  ['rows: name and time on one line', '.p-row .top b', 'cy', '.p-row .top .t', 'cy'],
  ['rows: avatar top = name line top', '.p-row > .av, .p-row > .avr', 'top', '.p-row .top', 'top'],
  ['panel: title starts at the avatars', '.p-head h3', 'textLeft', '.p-row > .av, .p-row > .avr', 'left'],
]
await audit('panel', [...ROWS,
  ['rows: replies start with the words', '.p-row .reps', 'left', '.p-row:has(.reps) p', 'left'],
  ['panel: close icon ends at the row content edge', '[data-action="p-close"] svg', 'right', '.p-row .row-body', 'right'],
  ['panel: header controls centred', '.p-head h3', 'cy', '.p-head .ib', 'cy'],
])
await L.locator('[data-action="p-filter"]').click()
await audit('filter menu', [['menu: labels in one column', '.p-menu .opt:nth-of-type(2)', 'textLeft', '.p-menu .opt:last-of-type', 'textLeft'], ['menu: heading starts with the labels', '.p-menu .lab', 'textLeft', '.p-menu .opt', 'textLeft']])
await L.locator('[data-action="p-scope"][data-scope="all"]').click(); await L.locator('[data-action="p-resolved"]').click(); await page.keyboard.press('Escape'); await away()
await audit('all pages', [...ROWS,
  ['rows: page right = row content right', '.p-row .pg', 'right', '.p-row .row-body', 'right'],
  ['rows: page centred on the name line', '.p-row .top b', 'cy', '.p-row .pg', 'cy'],
])
await L.locator('.p-row:not(.done)').first().hover()
await audit('row hover', [['rows: Resolve icon ends at the content edge', '.p-row:hover .row-body', 'right', '.p-row:hover .qa svg', 'right']])
await L.locator('.p-row.done').first().hover()
await audit('resolved row hover', [['rows: Reopen text ends at the content edge', '.p-row:hover .row-body', 'right', '.p-row:hover .qa', 'textRight']])
await L.locator('.p-row:not(.done)').first().click(); await away()
await audit('panel thread', [...THREAD, ['nav: the chevron (its ink, 3.9 into its box) starts at the avatars', '.p-back svg', 'left', '.msg > .av', 'left', 4],
  ['nav: down icon ends at the content edge', '.msg:first-child p', 'right', '[data-action="p-next"] svg', 'right']])
await page.keyboard.press('Escape')
await L.locator('[data-action="p-me"]').click()
await audit('me menu', [['me: field starts with the title', '.me-title', 'left', '.p-menu .well', 'left'], ['me: Save right = field right', '.p-menu .well', 'right', '[data-action="p-me-save"]', 'right']])
await browser.close()
console.log([...all].join('\n') || 'clean')
