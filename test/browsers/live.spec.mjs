/* The live widget (comments on a deployed site), in each engine with the real mouse and keyboard.
 *
 * Its pages come from a pretend deployed site (https://northstar.example), served from cloud/ by the test itself,
 * so it runs as it would on a real host. Its picking is checked against the same cases as the notes widget's
 * (picking.spec.mjs), on the same page: the two must pick the same element at the same spot. */
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const cloud = join(import.meta.dirname, '..', '..', 'cloud')
const SITE = 'https://northstar.example'
const live = () => readFileSync(join(cloud, 'public', 'live.js'))

/** Serve the pretend site: /dev/* and /public/* from cloud/. */
async function site(page, html) {
  await page.route(`${SITE}/**`, route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/public/live.js') return route.fulfill({ body: live(), contentType: 'text/javascript' })
    if (path.startsWith('/dev/')) {
      const body = html && path === '/dev/northstar.html' ? html : readFileSync(join(cloud, path.slice(1)), 'utf8')
      return route.fulfill({ body, contentType: 'text/html' })
    }
    return route.fulfill({ status: 404, body: '' })
  })
}

const ready = page => page.waitForFunction(() => !!window.__INSPECK_LIVE__?.app, null, { timeout: 15_000 })
const app = (page, fn) => page.evaluate(fn)
const pickOf = page => page.evaluate(() => {
  const { target, textPick } = window.__INSPECK_LIVE__.app
  const name = target ? (target.id ? `#${target.id}` : target.tagName.toLowerCase()) : 'none'
  return textPick ? `text in ${name}` : name
})
/** Centre of an element, or of a word in it. */
const pointOf = (page, sel, word) => page.evaluate(({ sel, word }) => {
  const el = document.querySelector(sel)
  el.scrollIntoView({ block: 'center' })
  if (word) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode());) {
      const i = n.textContent.indexOf(word)
      if (i < 0) continue
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word.length)
      const b = r.getBoundingClientRect()
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
    }
  }
  const b = el.getBoundingClientRect()
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
}, { sel, word })

test.describe('on a deployed site', () => {
  test.beforeEach(async ({ page }) => { await site(page); await page.goto(`${SITE}/dev/northstar.html`); await ready(page) })

  test('the how-to line goes for good after the first click, even while Inspeck stays open', async ({ page }) => {
    const root = page.locator('inspeck-live')
    await page.keyboard.press('c')
    await expect(root.locator('.hint')).toBeVisible()
    await choose(page, 'h1')
    await expect(root.locator('.hint')).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(root.locator('.card')).toBeHidden()
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(true)
    await page.waitForTimeout(300)
    await expect(root.locator('.hint')).toBeHidden()
  })

  test('starts closed: one button, nothing else on the page; the button or C opens it, Esc closes it', async ({ page }) => {
    const root = page.locator('inspeck-live')
    await expect(root).toHaveCount(1)
    expect(await page.evaluate(() => !!window.__INSPECK__ || !!document.querySelector('inspeck-root'))).toBe(false)
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(false)
    await expect(root.locator('.outline')).toBeHidden()
    await root.locator('.logo').click()
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(true)
    await expect(root.locator('.hint')).toBeVisible()
    await page.keyboard.press('Escape')
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(false)
    await page.mouse.click(5, 300)
    await page.keyboard.press('c')
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(true)
    /* The hint is for the first open only, in this browser, reloads included. */
    await expect(root.locator('.hint')).toBeHidden()
    await page.reload(); await ready(page)
    await page.keyboard.press('c')
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(true)
    await expect(root.locator('.hint')).toBeHidden()
  })

  test('picks what the notes widget picks: the words in a button, ↑ the button, ↑ its card; a badge whole', async ({ page }) => {
    await page.keyboard.press('c')
    const p = await pointOf(page, '.btn.primary', 'Start your')
    await page.mouse.move(p.x, p.y, { steps: 2 })
    await expect.poll(() => pickOf(page)).toBe('text in a')
    await page.keyboard.press('ArrowUp')
    await expect.poll(() => pickOf(page)).toBe('a')
    await page.keyboard.press('ArrowUp')
    expect(await app(page, () => window.__INSPECK_LIVE__.app.target.className)).toContain('plan pro')
    const b = await pointOf(page, '.badge')
    await page.mouse.move(b.x, b.y, { steps: 2 })
    await expect.poll(() => app(page, () => window.__INSPECK_LIVE__.app.target?.className)).toBe('badge')
  })

  test('a press chooses what is picked, and the page never hears it; holding Space lets the page have it', async ({ page }) => {
    await page.keyboard.press('c')
    const m = await pointOf(page, '#more')
    await page.mouse.move(m.x, m.y, { steps: 2 })
    await page.mouse.click(m.x, m.y)
    expect(await page.evaluate(() => document.getElementById('more-menu').hidden), 'the menu did not open').toBe(true)
    expect(await app(page, () => window.__INSPECK_LIVE__.app.chosen?.address.element.cue)).toBe('More')
    await page.keyboard.press('Escape')
    expect(await app(page, () => window.__INSPECK_LIVE__.app.chosen)).toBe(null)
    await page.keyboard.down('Space')
    await page.mouse.click(m.x, m.y)
    await page.keyboard.up('Space')
    expect(await page.evaluate(() => document.getElementById('more-menu').hidden), 'the menu opened').toBe(false)
    expect(await app(page, () => window.__INSPECK_LIVE__.app.chosen)).toBe(null)
  })

  test('dragging over the page marks an area with the elements inside it', async ({ page }) => {
    await page.keyboard.press('c')
    const box = await page.evaluate(() => { const r = document.querySelector('.faq').getBoundingClientRect(); return { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 } })
    await page.mouse.move(box.x, box.y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.w, box.y + box.h, { steps: 8 })
    await page.mouse.up()
    const chosen = await app(page, () => { const c = window.__INSPECK_LIVE__.app.chosen; return c && { kind: c.kind, members: c.members?.length ?? 0 } })
    expect(chosen?.kind).toBe('element') // the whole FAQ section is one element
    await page.keyboard.press('Escape')
    const plans = await page.evaluate(() => { const r = [...document.querySelectorAll('.plan')].slice(0, 2).map(e => e.getBoundingClientRect()); return { x: r[0].left - 4, y: r[0].top - 4, x2: r[1].right + 4, y2: r[1].bottom + 4 } })
    await page.mouse.move(plans.x, plans.y)
    await page.mouse.down()
    await page.mouse.move(plans.x2, plans.y2, { steps: 8 })
    await page.mouse.up()
    expect(await app(page, () => { const c = window.__INSPECK_LIVE__.app.chosen; return c && [c.kind, c.members.length] })).toEqual(['area', 2])
  })

  test('the button can be dragged anywhere: it does not open, and stays there after a reload', async ({ page }) => {
    const before = await page.locator('inspeck-live .tb').boundingBox()
    await page.mouse.move(before.x + 20, before.y + 20)
    await page.mouse.down()
    await page.mouse.move(before.x - 300, before.y - 200, { steps: 6 })
    await page.mouse.up()
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(false)
    /* Measured at rest: under the pointer the closed button grows a little, as the notes widget's does. */
    await page.mouse.move(5, 5); await page.waitForTimeout(300)
    const after = await page.locator('inspeck-live .tb').boundingBox()
    expect(Math.round(before.x - after.x)).toBeGreaterThan(250)
    await page.reload()
    await ready(page)
    const kept = await page.locator('inspeck-live .tb').boundingBox()
    expect(Math.abs(kept.x - after.x)).toBeLessThan(2)
  })
})

test('stays off on a developer\'s machine, where the notes widget is', async ({ page }) => {
  const html = readFileSync(join(cloud, 'dev', 'northstar.html'), 'utf8').replace(/ data-dev(?= async)/, '')
  await page.route('http://localhost:5999/**', route => {
    const path = new URL(route.request().url()).pathname
    return path === '/public/live.js' ? route.fulfill({ body: live(), contentType: 'text/javascript' }) : route.fulfill({ body: html, contentType: 'text/html' })
  })
  await page.goto('http://localhost:5999/dev/northstar.html')
  await page.waitForLoadState('load')
  expect(await page.evaluate(() => !!window.__INSPECK_LIVE__ || !!document.querySelector('inspeck-live'))).toBe(false)
})

/* The notes widget's own picking cases, on its own test page: the live widget must pick the same. */
const CASES = [
  ['button text', 'save', 'changes', 'text in #save'],
  ['button icon that ignores the pointer', 'save-icon', null, '#save-icon'],
  ['icon-only button: icon', 'more-icon', null, '#more-icon'],
  ['role table: badge', 'aria-badge', null, '#aria-badge'],
  ['table: padded cell text', 'td-plan', 'Team', 'text in #td-plan'],
  ['link card: title', 'card-title', null, '#card-title'],
  ['link card: chip', 'card-chip', null, '#card-chip'],
  ['avatar with initials', 'initials', 'AL', '#initials'],
  ['stretched link card: title', 'stretched-title', null, '#stretched-title'],
  ['stretched link card: link', 'stretched-link', null, '#stretched-link'],
  ['menu item: icon', 'mi-icon', null, '#mi-icon'],
  ['label: checkbox', 'checkbox', null, '#checkbox'],
]

test('picks exactly what the notes widget picks on its own test page', async ({ page }) => {
  await page.route('**/__live/live.js', route => route.fulfill({ body: live(), contentType: 'text/javascript' }))
  await page.goto('picking.html')
  /* The notes widget stays closed: only the live one picks. */
  await page.evaluate(() => { const s = document.createElement('script'); s.src = '/__live/live.js'; s.dataset.dev = ''; s.dataset.store = 'memory'; document.head.append(s) })
  await ready(page)
  await page.keyboard.press('c')
  const misses = []
  for (const [name, id, word, want] of CASES) {
    const p = await pointOf(page, `#${id}`, word)
    await page.mouse.move(p.x + 40, p.y + 40)
    await page.mouse.move(p.x, p.y, { steps: 2 })
    await page.waitForTimeout(150)
    const got = await pickOf(page)
    if (got !== want) misses.push(`${name}: picked ${got}, wanted ${want}`)
  }
  expect(misses).toEqual([])
})

/* ---------- comments: the box, the name step, pins, threads, @-tags (part 3) ---------- */

const KEY = 'inspeck-live:store:dev'
const priya = { id: 'p-priya', name: 'Priya' }
const seeded = (extra = {}) => ({
  id: 'c-seed', page: '/dev/northstar.html', url: `${SITE}/dev/northstar.html`,
  element: { selector: 'a.btn.primary', tag: 'a', text: 'Start your 14-day Pro trial today' },
  at: { x: 600, y: 400 }, rect: { x: 400, y: 380, w: 200, h: 40 }, status: 'open',
  messages: [{ id: 'm-1', by: priya, text: 'The button text gets cut off on my phone.', mentions: [], at: new Date(Date.now() - 2 * 3600e3).toISOString(), seen: { w: 390, h: 844, dpr: 3, browser: 'Safari 18' } }],
  ...extra,
})
/** Comments already on the site before the page opens (once per test, not again on reload). */
const seed = (page, comments) => page.addInitScript(({ KEY, comments }) => {
  if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify({ comments, secrets: {} }))
}, { KEY, comments })

const shadow = page => page.locator('inspeck-live')
async function choose(page, sel, word) {
  const p = await pointOf(page, sel, word)
  await page.mouse.move(p.x, p.y, { steps: 2 })
  await page.waitForTimeout(120)
  await page.mouse.click(p.x, p.y)
}
const comments = page => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY) ?? '{"comments":[]}').comments, KEY)

test.describe('comments', () => {
  test.beforeEach(async ({ page }) => { await site(page) })

  test('the first comment asks only for the words, then the name as its own step; the pin and thread follow', async ({ page }) => {
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    await choose(page, '.faq .q b')
    const box = shadow(page).locator('.card.composer')
    await expect(box).toBeVisible()
    await expect(box.locator('[data-field="name"]')).toHaveCount(0)
    await page.keyboard.type('Say when the change applies')
    await page.keyboard.press('Enter')
    await expect(box.locator('.s2-q')).toHaveText('What’s your name?')
    await expect(box.locator('.s2-quote')).toContainText('Say when the change applies')
    await page.keyboard.type('Rahul')
    await page.keyboard.press('Enter')
    await expect(shadow(page).locator('.card.thread .msg')).toHaveCount(1)
    await expect(shadow(page).locator('.toast')).toBeHidden()
    await expect(shadow(page).locator('.pin')).toHaveCount(1)
    const [c] = await comments(page)
    expect(c.page).toBe('/dev/northstar.html')
    expect(c.messages[0].by.name).toBe('Rahul')
    expect(c.element.tag).toBe('b')
    /* The second comment goes straight through: the name is remembered in this browser. */
    await page.keyboard.press('Escape')
    await choose(page, 'h1')
    await page.keyboard.type('Shorter headline?')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await comments(page)).length).toBe(2)
  })

  test('a reply before you have a name asks for it in the reply\'s place, then sends; Back keeps the words', async ({ page }) => {
    await seed(page, [seeded()])
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    await shadow(page).locator('.pin').click()
    const card = shadow(page).locator('.card.thread')
    await expect(card.locator('.reply .av.anon svg')).toHaveCount(1)
    await card.locator('[data-field="reply"]').fill('Same on Android')
    await page.keyboard.press('Enter')
    await expect(card.locator('.reply.ask .s2-q')).toHaveText('What’s your name?')
    await expect(card.locator('.reply.ask .s2-quote')).toHaveText('“Same on Android”')
    await expect(card.locator('[data-action="name-post"]')).toBeDisabled()
    await card.locator('[data-action="name-back"]').click()
    await expect(card.locator('[data-field="reply"]')).toHaveValue('Same on Android')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Rahul Shah')
    await expect(card.locator('.s2-hint .mention')).toHaveText('@Rahul')
    await page.keyboard.press('Enter')
    await expect(card.locator('.msg')).toHaveCount(2)
    await expect(card.locator('.msg').nth(1).locator('.who b')).toHaveText('Rahul Shah')
    await expect(card.locator('.reply > .av')).toHaveText('RS')
    await expect(card.locator('[data-field="reply"]')).toHaveValue('')
  })

  test('a reply that fails keeps its words and says why, under the field', async ({ page }) => {
    await seed(page, [seeded()])
    await page.addInitScript(() => localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's', name: 'Rahul' })))
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    await shadow(page).locator('.pin').click()
    const card = shadow(page).locator('.card.thread')
    /* Gone from the store behind the open thread's back (no event in this tab): the reply can't land. */
    await page.evaluate(KEY => localStorage.setItem(KEY, JSON.stringify({ comments: [], secrets: {} })), KEY)
    await card.locator('[data-field="reply"]').fill('Shorter label?')
    await page.keyboard.press('Enter')
    await expect(card.locator('.line.failed')).toHaveText('Couldn’t send. That comment is gone.')
    await expect(card.locator('[data-field="reply"]')).toHaveValue('Shorter label?')
    await expect(card.locator('[data-action="reply"]')).toBeEnabled()
  })

  test('pins show only while Inspeck is open; closed, the button counts them', async ({ page }) => {
    await seed(page, [seeded()])
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await expect(shadow(page).locator('.pin')).toHaveCount(0)
    await expect(shadow(page).locator('.count')).toHaveText('1')
    await page.keyboard.press('c')
    await expect(shadow(page).locator('.pin')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(shadow(page).locator('.pin')).toHaveCount(0)
  })

  test('Enter posts; Shift+Enter starts a new line', async ({ page }) => {
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    await choose(page, 'h1')
    const box = shadow(page).locator('.card.composer')
    await page.keyboard.type('First line')
    await page.keyboard.press('Shift+Enter')
    await page.keyboard.type('second line')
    expect(await box.locator('textarea').inputValue()).toBe('First line\nsecond line')
    await expect(box.locator('[data-field="name"]')).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(box.locator('.s2-quote')).toContainText('First line')
  })

  test('an empty box moves to the next click; unsent words stay, nudge, and Esc drops them', async ({ page }) => {
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    await choose(page, 'h1')
    await choose(page, '.faq .q b')
    expect(await app(page, () => window.__INSPECK_LIVE__.app.chosen?.el.tagName)).toBe('B')
    await page.keyboard.type('Half-written')
    await choose(page, 'h1')
    const box = shadow(page).locator('.card.composer')
    await expect(box).toHaveAttribute('data-unsent', '')
    await expect(box.locator('.line.unsent')).toHaveText('Post it, or press Esc to drop it.')
    expect(await app(page, () => window.__INSPECK_LIVE__.app.chosen?.el.tagName)).toBe('B')
    expect(await box.locator('textarea').inputValue()).toBe('Half-written')
    await page.keyboard.press('Escape')
    await expect(box).toBeHidden()
    expect(await app(page, () => window.__INSPECK_LIVE__.app.chosen)).toBe(null)
  })

  test('another tab sees a new comment and its reply as they are written', async ({ page, context }) => {
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    const other = await context.newPage()
    await site(other)
    await other.goto(`${SITE}/dev/northstar.html`); await ready(other)
    await other.keyboard.press('c')
    await page.keyboard.press('c')
    await choose(page, 'h1')
    await page.keyboard.type('Shorter headline?')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Sam')
    await page.keyboard.press('Enter')
    await expect(shadow(other).locator('.pin')).toHaveCount(1)
    await shadow(other).locator('.pin').click()
    await expect(shadow(other).locator('.card.thread .msg p')).toHaveText(['Shorter headline?'])
    await shadow(page).locator('[data-field="reply"]').fill('Or two lines on phones')
    await shadow(page).locator('[data-action="reply"]').click()
    await expect(shadow(other).locator('.card.thread .msg')).toHaveCount(2)
  })

  test('@ lists the people who commented here; picking one tags them', async ({ page }) => {
    await seed(page, [seeded()])
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.evaluate(() => localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's', name: 'Sam' })))
    await page.reload(); await ready(page)
    await page.keyboard.press('c')
    await shadow(page).locator('.pin').click()
    const reply = shadow(page).locator('[data-field="reply"]')
    await reply.click()
    await page.keyboard.type('Same on iPad @Pr')
    const menu = shadow(page).locator('.mentions')
    await expect(menu).toBeVisible()
    await expect(menu.locator('.opt')).toHaveText(['PPriya'])
    await page.keyboard.press('Enter')
    expect(await reply.inputValue()).toBe('Same on iPad @Priya ')
    await page.keyboard.type('can you check?')
    await shadow(page).locator('[data-action="reply"]').click()
    await expect(shadow(page).locator('.card.thread .msg').nth(1).locator('.mention')).toHaveText('@Priya')
    const [c] = await comments(page)
    expect(c.messages[1].mentions).toEqual([priya.id])
  })

  test('resolve takes the pin away with Undo; deleting your own comment removes it', async ({ page }) => {
    await seed(page, [seeded()])
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    await shadow(page).locator('.pin').click()
    await shadow(page).locator('[data-action="resolve"]').click()
    await expect(shadow(page).locator('.pin')).toHaveCount(0)
    await shadow(page).locator('.toast [data-action="undo"]').click()
    await expect(shadow(page).locator('.pin')).toHaveCount(1)
    /* Priya's comment isn't yours: no Delete. Yours is. */
    await shadow(page).locator('.pin').click()
    await shadow(page).locator('[data-action="more"]').click()
    await expect(shadow(page).locator('[data-action="delete"]')).toHaveCount(0)
    /* Esc closes the menu first, then the thread; Inspeck stays open. */
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(true)
    await choose(page, 'h1')
    await page.keyboard.type('Mine')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Rahul')
    await page.keyboard.press('Enter')
    await expect(shadow(page).locator('.pin')).toHaveCount(2)
    await shadow(page).locator('[data-action="more"]').click()
    await shadow(page).locator('[data-action="delete"]').click()
    await expect(shadow(page).locator('.pin')).toHaveCount(1)
    expect((await comments(page)).map(c => c.id)).toEqual(['c-seed'])
  })

  test('comments stay on their page; a link to one opens its thread', async ({ page }) => {
    await seed(page, [seeded()])
    await page.goto(`${SITE}/dev/changelog.html`); await ready(page)
    await expect(shadow(page).locator('.count')).toBeHidden()
    await page.keyboard.press('c')
    await expect(shadow(page).locator('.pin')).toHaveCount(0)
    await page.goto(`${SITE}/dev/northstar.html#inspeck=c-seed`); await ready(page)
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['The button text gets cut off on my phone.'])
  })

  test('a comment stays on its element when the page changes around it; once its element is off screen it has no pin and the panel lists it apart', async ({ page }) => {
    await seed(page, [seeded()])
    const html = readFileSync(join(cloud, 'dev', 'northstar.html'), 'utf8')
    /* A new plan card before the others: every position on the page moves. */
    await page.route(`${SITE}/dev/northstar.html`, route => route.fulfill({ contentType: 'text/html', body: html.replace('<section class="plans">', '<section class="plans"><div class="plan"><h3>Starter</h3><a class="btn" href="#">Try it</a></div>') }))
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    const pin = shadow(page).locator('.pin')
    await expect(pin).toHaveCount(1)
    await expect(pin).toBeVisible()
    const near = await page.evaluate(() => {
      const b = document.querySelector('.btn.primary').getBoundingClientRect()
      const p = document.querySelector('inspeck-live').shadowRoot.querySelector('.pin').getBoundingClientRect()
      /* The pin's centre on the button's top-right corner (or the end of its words, near the top). */
      const x = p.left + p.width / 2, y = p.top + p.height / 2
      return x >= b.left && x <= b.right + 12 && y >= b.top - 14 && y <= b.bottom
    })
    expect(near, 'the pin sits on the Pro button').toBe(true)
    /* One HTML file with many views: the view holding it is hidden. No pin; the panel lists it apart. */
    await page.evaluate(() => { document.querySelector('.plans').style.display = 'none' })
    await expect(pin).toBeHidden()
    await shadow(page).locator('[data-action="inbox"]').click()
    const panelEl = shadow(page).locator('.panel')
    await expect(panelEl.locator('.p-sub')).toHaveText('Not on screen right now')
    await expect(panelEl.locator('.p-sub + .p-row')).toHaveCount(1)
    /* Back on screen: the pin returns and the panel's line goes. */
    await page.evaluate(() => { document.querySelector('.plans').style.display = '' })
    await expect(pin).toBeVisible()
    await expect(panelEl.locator('.p-sub')).toHaveCount(0)
    /* Gone for good: no pin either. */
    await page.evaluate(() => document.querySelector('.btn.primary').remove())
    await expect(pin).toBeHidden()
  })
})

/* ---------- the comments panel (part 4) ---------- */

const reply = (id, by, text, mins, mentions = []) => ({ id, by, text, mentions, at: new Date(Date.now() - mins * 60e3).toISOString(), seen: { w: 1440, h: 900, dpr: 2, browser: 'Chrome 131' } })
const sam = { id: 'p-sam', name: 'Sam' }
const aisha = { id: 'p-aisha', name: 'Aisha' }

test.describe('comments panel', () => {
  test.beforeEach(async ({ page }) => {
    await site(page)
    await seed(page, [
      seeded({ messages: [seeded().messages[0], reply('m-2', sam, 'Same on iPad.', 50), reply('m-3', aisha, 'Agreed, shorter label', 20)] }),
      seeded({ id: 'c-h1', element: { selector: 'h1', tag: 'h1', text: 'Roadmaps your whole team can follow' }, messages: [reply('m-4', aisha, 'Headline feels long', 300)] }),
      seeded({ id: 'c-log', page: '/dev/changelog.html', url: `${SITE}/dev/changelog.html`, element: { selector: '#log-1', tag: 'div', text: 'Roadmap sharing, rebuilt' }, messages: [reply('m-5', sam, 'Add a screenshot here?', 100)] }),
      seeded({ id: 'c-done', element: { selector: 'h1', tag: 'h1', text: 'Roadmaps your whole team can follow' }, status: 'resolved', messages: [reply('m-6', sam, 'Typo fixed', 900)] }),
    ])
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
  })
  const panel = page => shadow(page).locator('.panel')
  const rows = page => panel(page).locator('.p-list .p-row')
  const openPanel = page => shadow(page).locator('[data-action="inbox"]').click()

  test('lists this page\'s open comments, newest first, with how many replies', async ({ page }) => {
    await openPanel(page)
    await expect(panel(page)).toBeVisible()
    await expect(panel(page).locator('.p-count')).toHaveText('2')
    await expect(rows(page)).toHaveCount(2)
    await expect(rows(page).nth(0).locator('.top b')).toHaveText('Priya')
    await expect(rows(page).nth(0).locator('.reps')).toHaveText('2 replies')
    await expect(rows(page).nth(1).locator('.reps')).toHaveCount(0)
    /* On this page alone, rows don't name the page. */
    await expect(rows(page).locator('.pg')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(true)
  })

  test('one filter menu: every page (with each page named), and resolved ones faded', async ({ page }) => {
    await openPanel(page)
    await panel(page).locator('[data-action="p-filter"]').click()
    await shadow(page).locator('[data-action="p-scope"][data-scope="all"]').click()
    await expect(rows(page)).toHaveCount(3)
    await expect(rows(page).last().locator('.pg')).toHaveText('Changelog')
    await shadow(page).locator('[data-action="p-resolved"]').click()
    await expect(rows(page)).toHaveCount(4)
    await expect(rows(page).last()).toHaveClass(/done/)
    await expect(rows(page).last().locator('.meta')).toHaveText('Resolved')
    await expect(rows(page).last().locator('.avck')).toHaveCount(1)
    await expect(panel(page).locator('[data-action="p-filter"]')).toHaveClass(/on-dot/)
  })

  test('a card opens its thread in the panel; ↑ ↓ move between threads; a reply goes in; back returns to the list', async ({ page }) => {
    await openPanel(page)
    await rows(page).nth(0).click()
    const slot = panel(page).locator('.slot')
    await expect(slot.locator('.msg')).toHaveCount(3)
    await expect(panel(page).locator('.p-pos')).toHaveText('1 of 2')
    await page.keyboard.press('ArrowDown')
    await expect(slot.locator('.msg p')).toHaveText(['Headline feels long'])
    await expect(panel(page).locator('.p-pos')).toHaveText('2 of 2')
    /* In the panel the thread has no × (the way back is there), and ⋯ opens above the panel, clickable. */
    await expect(slot.locator('[data-action="close"]')).toHaveCount(0)
    await slot.locator('[data-action="more"]').click()
    await shadow(page).locator('.menu.compact [data-action="copy"]').click()
    await expect(shadow(page).locator('.menu.compact')).toBeHidden()
    await page.evaluate(() => localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's', name: 'Rahul' })))
    await page.reload(); await ready(page); await page.keyboard.press('c'); await openPanel(page)
    await rows(page).nth(1).click()
    await slot.locator('[data-field="reply"]').fill('Two lines on phones is fine')
    await slot.locator('[data-action="reply"]').click()
    await expect(slot.locator('.msg')).toHaveCount(2)
    await panel(page).locator('[data-action="p-back"]').click()
    await expect(rows(page).nth(1).locator('.reps')).toHaveText('1 reply')
  })

  test('resolve straight from the list, with Undo', async ({ page }) => {
    await openPanel(page)
    await rows(page).nth(1).hover()
    await rows(page).nth(1).locator('[data-action="p-resolve"]').click()
    await expect(rows(page)).toHaveCount(1)
    await shadow(page).locator('.toast [data-action="undo"]').click()
    await expect(rows(page)).toHaveCount(2)
  })

  test('a resolved row offers Reopen on hover, in the page\'s place', async ({ page }) => {
    await openPanel(page)
    await panel(page).locator('[data-action="p-filter"]').click()
    await shadow(page).locator('[data-action="p-scope"][data-scope="all"]').click()
    await shadow(page).locator('[data-action="p-resolved"]').click()
    await page.keyboard.press('Escape')
    const done = rows(page).last()
    await expect(done.locator('[data-action="p-reopen"]')).toBeHidden()
    await expect(done.locator('.pg')).toBeVisible()
    await done.hover()
    await expect(done.locator('.pg')).toBeHidden()
    await done.locator('[data-action="p-reopen"]').click()
    await expect(shadow(page).locator('.toast')).toContainText('Reopened')
    await expect(rows(page).filter({ hasText: 'Typo fixed' })).not.toHaveClass(/done/)
  })

  test('the keyboard alone: rows take focus, Enter opens one, ↑ ↓ move, Esc goes back a step at a time', async ({ page }) => {
    await shadow(page).locator('[data-action="inbox"]').focus()
    await page.keyboard.press('Enter')
    await expect(panel(page)).toBeVisible()
    await rows(page).nth(0).focus()
    await page.keyboard.press('Enter')
    await expect(panel(page).locator('.p-pos')).toHaveText('1 of 2')
    await page.keyboard.press('ArrowDown')
    await expect(panel(page).locator('.p-pos')).toHaveText('2 of 2')
    await page.keyboard.press('Escape')
    await expect(rows(page)).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(true)
  })

  test('your name lives behind your avatar: change it, and your initials follow', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's', name: 'Rahul' })))
    await page.reload(); await ready(page); await page.keyboard.press('c'); await openPanel(page)
    await expect(panel(page).locator('.me-btn .av')).toHaveText('R')
    await panel(page).locator('[data-action="p-me"]').click()
    const field = shadow(page).locator('[data-field="rename"]')
    await expect(field).toHaveValue('Rahul')
    await expect(shadow(page).locator('[data-action="p-me-save"]')).toBeDisabled()
    await field.fill('Rahul Shah')
    await expect(shadow(page).locator('.me-tag .mention')).toHaveText('@Rahul')
    await page.keyboard.press('Enter')
    await expect(panel(page).locator('.me-btn .av')).toHaveText('RS')
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('inspeck-live:me')).name)).toBe('Rahul Shah')
  })

  test('no name yet: it can be given behind the avatar, and then a reply goes without asking', async ({ page }) => {
    await expect(panel(page).locator('.me-btn .av.anon')).toHaveCount(0)
    await openPanel(page)
    await expect(panel(page).locator('.me-btn .av.anon')).toHaveCount(1)
    await panel(page).locator('[data-action="p-me"]').click()
    const field = shadow(page).locator('[data-field="rename"]')
    await expect(field).toHaveValue('')
    await expect(field).toHaveAttribute('placeholder', 'Your name')
    await expect(shadow(page).locator('.me-tag')).toBeHidden()
    await expect(shadow(page).locator('[data-action="p-me-save"]')).toBeDisabled()
    await field.fill('Priya Sharma')
    await expect(shadow(page).locator('.me-tag .mention')).toHaveText('@Priya')
    await shadow(page).locator('[data-action="p-me-save"]').click()
    await expect(panel(page).locator('.me-btn .av')).toHaveText('PS')
    await rows(page).nth(0).click()
    await page.waitForTimeout(450)
    const slot = panel(page).locator('.slot')
    const before = await slot.locator('.msg').count()
    await slot.locator('[data-field="reply"]').fill('Looks good now')
    await page.keyboard.press('Enter')
    await expect(slot.locator('.msg')).toHaveCount(before + 1)
    await expect(slot.locator('.reply.ask')).toHaveCount(0)
    await expect(slot.locator('.msg').last().locator('.who b')).toHaveText('Priya Sharma')
  })

  test('the panel moves by its header and stays where it was left', async ({ page }) => {
    await openPanel(page)
    await page.waitForTimeout(400) /* settled: it arrives with a small scale */
    const before = await panel(page).boundingBox()
    await page.mouse.move(before.x + 60, before.y + 18)
    await page.mouse.down()
    await page.mouse.move(before.x - 300, before.y + 150, { steps: 6 })
    await page.mouse.up()
    const after = await panel(page).boundingBox()
    expect(Math.round(before.x - after.x)).toBeGreaterThan(300)
    await page.reload(); await ready(page); await page.keyboard.press('c'); await openPanel(page)
    await page.waitForTimeout(400)
    const kept = await panel(page).boundingBox()
    expect(Math.abs(kept.x - after.x)).toBeLessThan(2)
  })

  test('a comment on another page opens there, on its thread', async ({ page }) => {
    await openPanel(page)
    await panel(page).locator('[data-action="p-filter"]').click()
    await shadow(page).locator('[data-action="p-scope"][data-scope="all"]').click()
    await rows(page).last().click()
    await page.waitForURL(/changelog\.html/)
    await ready(page)
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['Add a screenshot here?'])
    await expect(page).toHaveURL(/changelog\.html$/)
  })
})

/* ---------- one page, many views: kept after # or in the query (like an app in one HTML file) ---------- */

test.describe('views kept in the address', () => {
  /* Two views, A and B. Like many single-file apps, it reads the view from #name (or ?tab=) and follows popstate. */
  const VIEWS = `<!doctype html><html><body style="font:16px system-ui;margin:40px">
<section id="va"><h1>View A</h1><button id="ba">Alpha button</button></section>
<section id="vb"><h1>View B</h1><button id="bb">Beta button</button></section>
<script>function show(){ const v = location.hash.slice(1) || new URLSearchParams(location.search).get('tab') || 'a'; va.hidden = v !== 'a'; vb.hidden = v !== 'b' }
addEventListener('popstate', show); show()</script>
<script src="../public/live.js" data-project="dev" data-store="memory" data-dev async></script></body></html>`
  const onB = (extra = {}) => seeded({ id: 'c-b', url: `${SITE}/dev/northstar.html#b`, element: { selector: '#bb', tag: 'button', text: 'Beta button' },
    messages: [{ ...seeded().messages[0], text: 'Beta needs a clearer label.' }], ...extra })
  const onA = seeded({ id: 'c-a', url: `${SITE}/dev/northstar.html`, element: { selector: '#ba', tag: 'button', text: 'Alpha button' },
    messages: [{ ...seeded().messages[0], id: 'm-a', text: 'Alpha is fine.' }] })
  test.beforeEach(async ({ page }) => {
    await site(page, VIEWS)
    /* What ⋯ › Copy link would put on the clipboard. */
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.__copied = t } } }) })
  })

  test('a comment on another #view: opening it switches to that view in place, and its pin shows', async ({ page }) => {
    await seed(page, [onA, onB()])
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    const pin = id => shadow(page).locator(`.pin[data-id="${id}"]`)
    await expect(pin('c-a')).toBeVisible()
    await expect(pin('c-b')).toBeHidden()
    await shadow(page).locator('[data-action="inbox"]').click()
    const panelEl = shadow(page).locator('.panel')
    await expect(panelEl.locator('.p-sub + .p-row')).toHaveAttribute('data-id', 'c-b')
    await page.evaluate(() => { window.__samePage = true })
    await panelEl.locator('.p-row[data-id="c-b"]').click()
    await expect(page).toHaveURL(`${SITE}/dev/northstar.html#b`)
    await expect(page.locator('#vb')).toBeVisible()
    expect(await page.evaluate(() => window.__samePage), 'switched in place, not loaded').toBe(true)
    await expect(pin('c-b')).toBeVisible()
    await expect(pin('c-a')).toBeHidden()
    await expect(panelEl.locator('.slot .msg p')).toHaveText(['Beta needs a clearer label.'])
    /* A comment already on screen never moves the page. */
    await panelEl.locator('[data-action="p-back"]').click()
    await panelEl.locator('.p-row[data-id="c-b"]').click()
    await expect(page).toHaveURL(`${SITE}/dev/northstar.html#b`)
    /* Back in the browser returns to where you were. */
    await page.goBack()
    await expect(page.locator('#va')).toBeVisible()
  })

  test('a link to a comment keeps its #view; opening it shows that view, the thread, and a clean address', async ({ page }) => {
    await seed(page, [onA, onB({ url: 'https://staging.northstar.example/dev/northstar.html#b' })])
    await page.goto(`${SITE}/dev/northstar.html#b`); await ready(page)
    await page.keyboard.press('c')
    await shadow(page).locator('.pin[data-id="c-b"]').click()
    await shadow(page).locator('.card.thread [data-action="more"]').click()
    await shadow(page).locator('.menu.compact [data-action="copy"]').click()
    /* On this address, not the one it was left on: a reviewer on one address is never sent to another. */
    const link = await page.evaluate(() => window.__copied)
    expect(link).toBe(`${SITE}/dev/northstar.html?inspeck=c-b#b`)
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.goto(link); await ready(page)
    await expect(page.locator('#vb')).toBeVisible()
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['Beta needs a clearer label.'])
    await expect(page).toHaveURL(`${SITE}/dev/northstar.html#b`)
    /* Links made before keep working (opened fresh, as a shared link is). */
    await page.goto(`${SITE}/dev/changelog.html`); await ready(page)
    await page.goto(`${SITE}/dev/northstar.html#inspeck=c-a`); await ready(page)
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['Alpha is fine.'])
  })

  test('a view kept in the query (?tab=) opens by loading its address, then its thread', async ({ page }) => {
    await seed(page, [onA, onB({ url: `${SITE}/dev/northstar.html?tab=b` })])
    await page.goto(`${SITE}/dev/northstar.html?tab=a`); await ready(page)
    await page.keyboard.press('c')
    await shadow(page).locator('[data-action="inbox"]').click()
    await shadow(page).locator('.panel .p-row[data-id="c-b"]').click()
    await page.waitForURL(`${SITE}/dev/northstar.html?tab=b`); await ready(page)
    await expect(page.locator('#vb')).toBeVisible()
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['Beta needs a clearer label.'])
  })

  test('a view with no address of its own: the thread still opens in the panel, and the page stays put', async ({ page }) => {
    await seed(page, [onA, onB({ url: `${SITE}/dev/northstar.html` })])
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    await shadow(page).locator('[data-action="inbox"]').click()
    await shadow(page).locator('.panel .p-row[data-id="c-b"]').click()
    await expect(shadow(page).locator('.panel .slot .msg p')).toHaveText(['Beta needs a clearer label.'])
    await expect(page).toHaveURL(`${SITE}/dev/northstar.html`)
    await expect(shadow(page).locator('.pin[data-id="c-b"]')).toBeHidden()
    /* Nothing can take you there: the thread says what it's on. */
    await expect(shadow(page).locator('.panel .slot .where')).toHaveText('Not on screen right now · on “Beta button”')
    /* Drawn again (the app switched views itself): the line goes. */
    await page.evaluate(() => { va.hidden = true; vb.hidden = false })
    await expect(shadow(page).locator('.panel .slot .where')).toBeHidden()
  })
})

/* ---------- every way an app keeps a screen: one pretend app, each case ---------- */

test.describe('every way an app keeps a screen', () => {
  /** A pretend app in one HTML file. `follows`: it redraws when its address changes; otherwise it reads its address
      only when the page loads (contacts-jc's contact details do). `late`: part of it is drawn after the page loads. */
  const APP = ({ follows = true, late = false } = {}) => `<!doctype html><html><body style="font:16px system-ui;margin:40px">
<section id="va"><h1>View A</h1><button id="ba">Alpha button</button>
  <div id="area" style="height:120px;overflow:auto;border:1px solid #ccc;margin-top:24px">${Array.from({ length: 12 }, (_, i) => `<p id="row-${i + 1}" style="margin:0;height:40px">Row number ${i + 1}</p>`).join('')}</div>
  <button id="far" style="display:block;margin-top:1600px">Far down the page</button></section>
<section id="vb"><h1>View B</h1><button id="bb">Beta button</button>
  <button id="menu-btn" aria-haspopup="menu" aria-expanded="false">2 duplicates found</button></section>
<section id="vd"><h1>Detail</h1><button id="db">Detail button</button></section>
<script>
function show() { const v = location.hash.slice(1) || new URLSearchParams(location.search).get('tab') || 'a'
  va.hidden = v !== 'a'; vb.hidden = v !== 'b'; vd.hidden = v !== 'b/detail' }
${follows ? "addEventListener('popstate', show)" : ''}
show()
${late ? "setTimeout(() => va.insertAdjacentHTML('beforeend', '<button id=\"late\" style=\"display:block;margin-top:1400px\">Drawn late</button>'), 600)" : ''}
/* A menu as many apps draw it: put on the page when opened, taken off when closed, named only by aria-label. */
document.getElementById('menu-btn').addEventListener('click', e => {
  const b = e.currentTarget, open = b.getAttribute('aria-expanded') === 'true'
  b.setAttribute('aria-expanded', String(!open))
  if (open) document.querySelector('[role=menu]')?.remove()
  else document.body.insertAdjacentHTML('beforeend', '<div role="menu" aria-label="Matching contacts" style="position:fixed;top:220px;left:320px;background:#fff;border:1px solid #ccc;padding:8px"><div role="menuitem">Rhonda Rhodes, added by Daniel Kim</div><div role="menuitem">R. Rhodes, added by Priya Shah</div></div>')
})
</script>
<script src="../public/live.js" data-project="dev" data-store="memory" data-dev async></script></body></html>`
  const URL0 = `${SITE}/dev/northstar.html`
  const on = (id, selector, tag, text, hash = '', extra = {}) => seeded({ id, url: `${URL0}${hash}`, element: { selector, tag, text },
    messages: [{ ...seeded().messages[0], id: `m-${id}`, text: `About ${text}.` }], ...extra })
  const pin = (page, id) => shadow(page).locator(`.pin[data-id="${id}"]`)
  const openRow = async (page, id) => {
    await shadow(page).locator('[data-action="inbox"]').click()
    await shadow(page).locator(`.panel .p-row[data-id="${id}"]`).click()
  }

  test('a view the app reads only when the page loads: switching in place does nothing, so its address loads and the thread opens on it', async ({ page }) => {
    await site(page, APP({ follows: false }))
    await seed(page, [on('c-a', '#ba', 'button', 'Alpha button'), on('c-d', '#db', 'button', 'Detail button', '#b/detail')])
    await page.goto(URL0); await ready(page)
    await page.keyboard.press('c')
    await openRow(page, 'c-d')
    await expect(page.locator('#db')).toBeVisible({ timeout: 8000 })
    await ready(page)
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['About Detail button.'])
    await expect(pin(page, 'c-d')).toBeVisible()
    await expect(page).toHaveURL(`${URL0}#b/detail`)
  })

  test('in a menu linked to nothing: the comment knows the button marked open; with the menu closed its pin waits there', async ({ page }) => {
    await site(page, APP())
    await page.addInitScript(() => localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's', name: 'Rahul' })))
    await page.goto(`${URL0}#b`); await ready(page)
    await page.locator('#menu-btn').click()
    await expect(page.locator('body > [role=menu]')).toBeVisible()
    await page.keyboard.press('c')
    /* On the whole menu, as Mayank's comment on contacts-jc was. */
    await choose(page, 'body > [role=menu]')
    await page.keyboard.type('Limit this list?')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await comments(page)).length).toBe(1)
    const [c] = await comments(page)
    expect(c.element.within).toBe('2 duplicates found')
    expect(c.element.anchor).toBe('#menu-btn')
    /* The menu closed (it leaves the page): the pin is on its button. */
    await page.evaluate(() => window.__INSPECK_LIVE__.app.setOpen(false))
    await page.locator('#menu-btn').click()
    await expect(page.locator('body > [role=menu]')).toHaveCount(0)
    await page.evaluate(() => window.__INSPECK_LIVE__.app.setOpen(true))
    await expect(pin(page, c.id)).toBeVisible()
    const near = await page.evaluate(id => {
      const b = document.getElementById('menu-btn').getBoundingClientRect()
      const p = document.querySelector('inspeck-live').shadowRoot.querySelector(`.pin[data-id="${id}"]`).getBoundingClientRect()
      const x = p.left + p.width / 2, y = p.top + p.height / 2
      return x >= b.left && x <= b.right + 12 && y >= b.top - 14 && y <= b.bottom
    }, c.id)
    expect(near, 'the pin sits on the menu button').toBe(true)
    /* Another view: no pin. Opening it from the panel goes back to view B, the pin on the button again. */
    await page.evaluate(() => { location.hash = 'a' })
    await expect(pin(page, c.id)).toBeHidden()
    await openRow(page, c.id)
    await expect(page).toHaveURL(`${URL0}#b`)
    await expect(pin(page, c.id)).toBeVisible()
    await expect(shadow(page).locator('.panel .slot .where')).toBeHidden()
  })

  test('a menu nothing points to, closed: the thread says what it is inside', async ({ page }) => {
    await site(page, APP())
    await seed(page, [on('c-m', 'body > div', 'div', 'Rhonda Rhodes, added by Daniel Kim R. Rhodes, added by Priya Shah', '#b', { element: { selector: 'body > div', tag: 'div', text: 'Rhonda Rhodes, added by Daniel Kim R. Rhodes, added by Priya Shah', within: 'Some other button', anchor: '#nowhere' } })])
    await page.goto(`${URL0}#b`); await ready(page)
    await page.keyboard.press('c')
    await openRow(page, 'c-m')
    await expect(shadow(page).locator('.panel .slot .where')).toHaveText('Not on screen right now · inside “Some other button”')
  })

  test('far down the page, from a link: the page scrolls to it and the thread opens beside it', async ({ page }) => {
    await site(page, APP())
    await seed(page, [on('c-far', '#far', 'button', 'Far down the page')])
    await page.goto(`${URL0}?inspeck=c-far`); await ready(page)
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['About Far down the page.'])
    await expect(page.locator('#far')).toBeInViewport()
    await expect(pin(page, 'c-far')).toBeInViewport()
  })

  test('drawn late, after the page loads: the moment it appears, the page scrolls to it', async ({ page }) => {
    await site(page, APP({ late: true }))
    await seed(page, [on('c-late', '#late', 'button', 'Drawn late')])
    await page.goto(`${URL0}?inspeck=c-late`); await ready(page)
    await expect(page.locator('#late')).toBeInViewport({ timeout: 5000 })
    await expect(pin(page, 'c-late')).toBeVisible()
  })

  test('in a scroll area of its own: no pin while scrolled out of sight, back when scrolled in; the panel scrolls it into view', async ({ page }) => {
    await site(page, APP())
    await seed(page, [on('c-row', '#row-12', 'p', 'Row number 12')])
    await page.goto(URL0); await ready(page)
    await page.keyboard.press('c')
    /* Row 12 is below the area's edge: drawn, but out of sight. */
    await expect(pin(page, 'c-row')).toBeHidden()
    await page.evaluate(() => { document.getElementById('area').scrollTop = 400 })
    await expect(pin(page, 'c-row')).toBeVisible()
    await page.evaluate(() => { document.getElementById('area').scrollTop = 0 })
    await expect(pin(page, 'c-row')).toBeHidden()
    /* Still on this screen: the panel doesn't list it apart, and opening it scrolls the area to it. */
    await shadow(page).locator('[data-action="inbox"]').click()
    await expect(shadow(page).locator('.panel .p-sub')).toHaveCount(0)
    await shadow(page).locator('.panel .p-row[data-id="c-row"]').click()
    await expect(pin(page, 'c-row')).toBeVisible()
    await expect(page).toHaveURL(URL0)
  })
})
