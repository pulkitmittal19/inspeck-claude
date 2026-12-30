/* The live widget (comments on a deployed site), in each engine with the real mouse and keyboard.
 *
 * Its pages come from a pretend deployed site (https://northstar.example), served from cloud/ by the test itself,
 * so it runs as it would on a real host. Its picking is checked against the same cases as the notes widget's
 * (picking.spec.mjs), on the same page: the two must pick the same element at the same spot. */
import { test, expect } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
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
    /* It says a click gives both: the CSS (inspect) and a comment; holding Space says how to get back. */
    await expect(root.locator('.hint')).toHaveText(/^Click to inspect or comment\W*hold\W*Space\W*to use the page$/)
    await page.keyboard.down('Space')
    await expect(root.locator('.hint')).toHaveText(/^Using the page\W*let go of\W*Space\W*to inspect or comment$/)
    await page.keyboard.up('Space')
    await expect(root.locator('.hint')).toHaveText(/^Click to inspect or comment/)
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
/** The same, left on a laptop-size screen (where the screen size isn't the point). */
const wide = c => ({ ...c, messages: c.messages.map(m => ({ ...m, seen: { ...m.seen, w: 1440, h: 900 } })) })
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
    await expect(box.locator('.s2-quote')).toHaveCount(0)
    await page.keyboard.type('Rahul')
    await page.keyboard.press('Enter')
    await expect(shadow(page).locator('.card.thread .msg')).toHaveCount(1)
    await expect(shadow(page).locator('.toast')).toBeHidden()
    await expect(shadow(page).locator('.pin')).toHaveCount(1)
    const [c] = await comments(page)
    expect(c.page).toBe('/dev/northstar.html')
    expect(c.messages[0].by.name).toBe('Rahul')
    expect(c.messages[0].text).toBe('Say when the change applies')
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
    await expect(card.locator('.line.failed')).toHaveText('Not sent · This comment was deleted.')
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
    await expect(box.locator('.s2-q')).toHaveText('What’s your name?')
  })

  test('holding Option measures as the plugin and Figma do: spacing, then the distance to another; not with a box open', async ({ page }) => {
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    const layer = shadow(page).locator('.spacing')
    const btn = await pointOf(page, '.btn.primary')
    await page.mouse.move(btn.x, btn.y, { steps: 2 }); await page.waitForTimeout(150)
    await page.keyboard.down('Alt')
    await expect(layer).toBeVisible()
    await expect(layer.locator('.band.padding').first()).toBeAttached()
    await expect(layer.locator('.sp-label').first()).toBeAttached()
    /* Still held, onto another: the distance between them. */
    const h1 = await pointOf(page, 'h1')
    await page.mouse.move(h1.x, h1.y, { steps: 4 }); await page.waitForTimeout(150)
    await expect(layer.locator('.anchor-box')).toHaveCount(1)
    await expect(layer.locator('.sp-label.dist').first()).toBeAttached()
    await page.keyboard.up('Alt')
    await expect(layer).toBeHidden()
    /* A comment box open: Option draws nothing. */
    await choose(page, 'h1')
    await page.keyboard.down('Alt')
    await page.waitForTimeout(200)
    await expect(layer).toBeHidden()
    await page.keyboard.up('Alt')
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
    await expect(box.locator('.line.unsent')).toHaveText('Not sent yet · Enter to send, Esc to discard.')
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
    await expect(panelEl.locator('.p-row[data-id="c-seed"]')).toHaveCount(1)
    /* Back on screen: the pin returns and the panel's line goes. */
    await page.evaluate(() => { document.querySelector('.plans').style.display = '' })
    await expect(pin).toBeVisible()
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

  test('lists every page\'s open comments by default: this page\'s first, newest first, the rest under one line', async ({ page }) => {
    await openPanel(page)
    await expect(panel(page)).toBeVisible()
    await expect(panel(page).locator('.p-count')).toHaveText('3')
    await expect(rows(page)).toHaveCount(3)
    await expect(rows(page).nth(0).locator('.top b')).toHaveText('Priya')
    await expect(rows(page).nth(0).locator('.reps')).toHaveText('2 replies')
    await expect(rows(page).nth(1).locator('.reps')).toHaveCount(0)
    /* Each row names its page; the other page’s comment opens with a notice saying why it isn’t here. */
    await expect(rows(page).locator('.pg')).toHaveText(['Northstar', 'Northstar', 'Changelog'])
    await expect(rows(page).last()).toHaveAttribute('data-id', 'c-log')
    /* One list, no heading inside it. */
    await expect(panel(page).locator('.p-sub')).toHaveCount(0)
    await expect(panel(page).locator('[data-action="p-filter"]')).not.toHaveClass(/on-dot/)
    /* This page alone: a choice, marked on the filter. */
    await panel(page).locator('[data-action="p-filter"]').click()
    await shadow(page).locator('[data-action="p-scope"][data-scope="page"]').click()
    await expect(rows(page)).toHaveCount(2)
    await expect(rows(page).locator('.pg')).toHaveCount(0)
    await expect(panel(page).locator('[data-action="p-filter"]')).toHaveClass(/on-dot/)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()
    expect(await app(page, () => window.__INSPECK_LIVE__.app.open)).toBe(true)
  })

  test('one filter menu: every page (with each page named), and resolved ones faded', async ({ page }) => {
    await openPanel(page)
    await panel(page).locator('[data-action="p-filter"]').click()
    await expect(shadow(page).locator('[data-action="p-scope"][data-scope="all"]')).toHaveAttribute('aria-checked', 'true')
    await expect(rows(page)).toHaveCount(3)
    await expect(rows(page).last().locator('.pg')).toHaveText('Changelog')
    await shadow(page).locator('[data-action="p-resolved"]').click()
    await expect(rows(page)).toHaveCount(4)
    await expect(rows(page).last()).toHaveClass(/done/)
    await expect(rows(page).last().locator('.meta')).toHaveText('Resolved')
    await expect(rows(page).last().locator('.avck')).toHaveCount(1)
    await expect(panel(page).locator('[data-action="p-filter"]')).toHaveClass(/on-dot/)
  })

  test('a row opens its thread beside its pin, clear of the panel, and stays selected; ↑ ↓ switch; a reply goes in', async ({ page }) => {
    await openPanel(page)
    await rows(page).nth(0).click()
    const card = shadow(page).locator('.card.thread')
    await expect(card.locator('.msg')).toHaveCount(3)
    await expect(rows(page).nth(0)).toHaveClass(/\bon\b/)
    /* Always the list, as in Figma: no way back, no count of threads. */
    await expect(panel(page).locator('.p-pos, [data-action="p-back"], .slot')).toHaveCount(0)
    await page.keyboard.press('ArrowDown')
    await expect(card.locator('.msg p')).toHaveText(['Headline feels long'])
    await expect(rows(page).nth(1)).toHaveClass(/\bon\b/)
    await expect(rows(page).nth(0)).not.toHaveClass(/\bon\b/)
    /* The thread never sits under the panel. */
    await page.waitForTimeout(300)
    const [cb, pb] = [await card.boundingBox(), await panel(page).boundingBox()]
    expect(cb.x + cb.width <= pb.x || cb.y >= pb.y + pb.height || cb.x >= pb.x + pb.width, 'thread clear of the panel').toBe(true)
    await card.locator('[data-action="more"]').click()
    await shadow(page).locator('.menu.compact [data-action="copy"]').click()
    await expect(shadow(page).locator('.menu.compact')).toBeHidden()
    await page.evaluate(() => localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's', name: 'Rahul' })))
    await page.reload(); await ready(page); await page.keyboard.press('c'); await openPanel(page)
    await rows(page).nth(1).click()
    await card.locator('[data-field="reply"]').fill('Two lines on phones is fine')
    await card.locator('[data-action="reply"]').click()
    await expect(card.locator('.msg')).toHaveCount(2)
    /* The list follows at once. */
    await expect(rows(page).nth(1).locator('.reps')).toHaveText('1 reply')
  })

  test('resolve straight from the list, with Undo', async ({ page }) => {
    await openPanel(page)
    await rows(page).nth(1).hover()
    await rows(page).nth(1).locator('[data-action="p-resolve"]').click()
    await expect(rows(page)).toHaveCount(2)
    await shadow(page).locator('.toast [data-action="undo"]').click()
    await expect(rows(page)).toHaveCount(3)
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
    await expect(shadow(page).locator('.card.thread')).toBeVisible()
    await expect(rows(page).nth(0)).toHaveClass(/\bon\b/)
    await page.keyboard.press('ArrowDown')
    await expect(rows(page).nth(1)).toHaveClass(/\bon\b/)
    /* Esc closes the thread first (its row no longer selected), then the panel. */
    await page.keyboard.press('Escape')
    await expect(shadow(page).locator('.card.thread')).toBeHidden()
    await expect(panel(page).locator('.p-row.on')).toHaveCount(0)
    await expect(rows(page)).toHaveCount(3)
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
    const slot = shadow(page).locator('.card.thread')
    const before = await slot.locator('.msg').count()
    await slot.locator('[data-field="reply"]').fill('Looks good now')
    await page.keyboard.press('Enter')
    await expect(slot.locator('.msg')).toHaveCount(before + 1)
    await expect(slot.locator('.reply.ask')).toHaveCount(0)
    await expect(slot.locator('.msg').last().locator('.who b')).toHaveText('Priya Sharma')
  })

  test('All comments always opens at the top right: moved by its header, closed and opened, or after a reload', async ({ page }) => {
    const corner = async () => { await page.waitForTimeout(400); const b = await panel(page).boundingBox(); return [Math.round(1280 - b.x - b.width), Math.round(b.y)] }
    /* A place kept from before (it used to stay where it was dragged) counts for nothing. */
    await page.evaluate(() => localStorage.setItem('inspeck-live:panel', '{"r":480,"t":300}'))
    await openPanel(page)
    expect(await corner()).toEqual([12, 12])
    await page.waitForTimeout(400) /* settled: it arrives with a small scale */
    const before = await panel(page).boundingBox()
    await page.mouse.move(before.x + 60, before.y + 18)
    await page.mouse.down()
    await page.mouse.move(before.x - 300, before.y + 150, { steps: 6 })
    await page.mouse.up()
    const after = await panel(page).boundingBox()
    expect(Math.round(before.x - after.x)).toBeGreaterThan(300)
    /* A row's thread and its replies leave it where it was dragged while it's open. */
    await rows(page).nth(0).click()
    await page.waitForTimeout(400)
    expect(Math.abs((await panel(page).boundingBox()).x - after.x)).toBeLessThan(2)
    await openPanel(page); await expect(panel(page)).toBeHidden()
    await openPanel(page)
    expect(await corner()).toEqual([12, 12])
    await page.reload(); await ready(page); await page.keyboard.press('c'); await openPanel(page)
    expect(await corner()).toEqual([12, 12])
  })

  test('with the Inspeck button dragged to the top right, All comments opens just under it', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('inspeck-live:pos', JSON.stringify({ r: 16, b: innerHeight - 60 })))
    await page.reload(); await ready(page); await page.keyboard.press('c'); await page.waitForTimeout(500)
    await openPanel(page); await page.waitForTimeout(400)
    const tb = await shadow(page).locator('.tb').boundingBox(), b = await panel(page).boundingBox()
    expect(Math.round(b.y - tb.y - tb.height)).toBe(8)
    expect(Math.round(1280 - b.x - b.width)).toBe(12)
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
    /* Opened from the panel: the panel is open on this page too, the comment selected in it. */
    await expect(panel(page)).toBeVisible()
    await expect(panel(page).locator('.p-row[data-id="c-log"]')).toHaveClass(/\bon\b/)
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
    /* This screen's first: c-a (on screen), then c-b. */
    await expect(panelEl.locator('.p-row').nth(0)).toHaveAttribute('data-id', 'c-a')
    await expect(panelEl.locator('.p-row').nth(1)).toHaveAttribute('data-id', 'c-b')
    await page.evaluate(() => { window.__samePage = true })
    await panelEl.locator('.p-row[data-id="c-b"]').click()
    await expect(page).toHaveURL(`${SITE}/dev/northstar.html#b`)
    await expect(page.locator('#vb')).toBeVisible()
    expect(await page.evaluate(() => window.__samePage), 'switched in place, not loaded').toBe(true)
    await expect(pin('c-b')).toBeVisible()
    await expect(pin('c-a')).toBeHidden()
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['Beta needs a clearer label.'])
    await expect(panelEl.locator('.p-row[data-id="c-b"]')).toHaveClass(/\bon\b/)
    /* A comment already on screen never moves the page. */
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
    await seed(page, [onA, wide(onB({ url: `${SITE}/dev/northstar.html` }))])
    await page.goto(`${SITE}/dev/northstar.html`); await ready(page)
    await page.keyboard.press('c')
    await shadow(page).locator('[data-action="inbox"]').click()
    await shadow(page).locator('.panel .p-row[data-id="c-b"]').click()
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['Beta needs a clearer label.'])
    await expect(page).toHaveURL(`${SITE}/dev/northstar.html`)
    await expect(shadow(page).locator('.pin[data-id="c-b"]')).toBeHidden()
    /* Nothing can take you there: the thread says it can't find it, what it was on, and what you can do. */
    await expect(shadow(page).locator('.card.thread .where')).toHaveText('Can’t find what this comment is on“Beta button” may have changed or been removed. Reply, or resolve it if it’s fixed.')
    /* Drawn again (the app switched views itself): the line goes. */
    await page.evaluate(() => { va.hidden = true; vb.hidden = false })
    await expect(shadow(page).locator('.card.thread .where')).toBeHidden()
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
    await expect(shadow(page).locator('.card.thread .where')).toBeHidden()
  })

  test('a menu nothing points to, closed: the thread says what it is inside', async ({ page }) => {
    await site(page, APP())
    await seed(page, [wide(on('c-m', 'body > div', 'div', 'Rhonda Rhodes, added by Daniel Kim R. Rhodes, added by Priya Shah', '#b', { element: { selector: 'body > div', tag: 'div', text: 'Rhonda Rhodes, added by Daniel Kim R. Rhodes, added by Priya Shah', within: 'Some other button', anchor: '#nowhere' } }))])
    await page.goto(`${URL0}#b`); await ready(page)
    await page.keyboard.press('c')
    await openRow(page, 'c-m')
    await expect(shadow(page).locator('.card.thread .where')).toHaveText('This comment is inside a popupOpen “Some other button” and you’ll see it there.')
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
    await shadow(page).locator('.panel .p-row[data-id="c-row"]').click()
    await expect(pin(page, 'c-row')).toBeVisible()
    await expect(page).toHaveURL(URL0)
  })
})

/* ---------- screens.html: things that open on top, steps, rows (QA-COMMENTS-PLAN.md B, C, D, G, H, E) ---------- */

test.describe('things that open on top, steps and rows (screens.html)', () => {
  const S2 = `${SITE}/dev/screens.html`
  const me = page => page.addInitScript(() => localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's', name: 'Rahul' })))
  const inspeck = (page, on) => page.evaluate(on => window.__INSPECK_LIVE__.app.setOpen(on), on)
  const pinOf = (page, id) => shadow(page).locator(`.pin[data-id="${id}"]`)
  const near = (page, id, sel) => page.evaluate(({ id, sel }) => {
    const b = document.querySelector(sel).getBoundingClientRect()
    const p = document.querySelector('inspeck-live').shadowRoot.querySelector(`.pin[data-id="${id}"]`).getBoundingClientRect()
    const x = p.left + p.width / 2, y = p.top + p.height / 2
    return x >= b.left - 4 && x <= b.right + 14 && y >= b.top - 14 && y <= b.bottom
  }, { id, sel })
  /* Place a comment through Inspeck, as a person would, and give back what was saved. */
  const place = async (page, sel, words) => {
    await page.keyboard.press('c')
    await choose(page, sel)
    await page.keyboard.type(words)
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await comments(page)).length).toBeGreaterThan(0)
    return (await comments(page)).at(-1)
  }
  const openRow = async (page, id) => {
    await shadow(page).locator('[data-action="inbox"]').click()
    await shadow(page).locator(`.panel .p-row[data-id="${id}"]`).click()
  }
  test.beforeEach(async ({ page }) => { await site(page) })

  test('a comment on a modal’s second tab saves both; closed, opening it opens the modal and the tab for you', async ({ page }) => {
    await me(page)
    await page.goto(S2); await ready(page)
    await page.locator('#open-profile').click()
    await page.locator('#tab-billing').click()
    const c = await place(page, '#change-card', 'Wrong card icon')
    expect(c.element.within).toBe('Edit profile › Billing')
    expect(c.element.anchor).toBe('#open-profile')
    expect(c.element.step).toBe('Edit profile')
    await inspeck(page, false)
    await page.keyboard.press('Escape')
    await expect(page.locator('.dialog')).toHaveCount(0)
    await inspeck(page, true)
    /* Closed: the pin waits on the button that opens it. */
    await expect(pinOf(page, c.id)).toBeVisible()
    await expect.poll(() => near(page, c.id, '#open-profile')).toBe(true)
    await openRow(page, c.id)
    await expect(page.locator('#change-card')).toBeVisible()
    await expect(page.locator('#tab-billing')).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => near(page, c.id, '#change-card')).toBe(true)
    await expect(shadow(page).locator('.card.thread .where')).toBeHidden()
  })

  test('a step-by-step modal: a comment on step 2 shows only on step 2; opening it opens the modal and presses the way to step 2', async ({ page }) => {
    await me(page)
    await page.goto(S2); await ready(page)
    await page.locator('#open-invite').click()
    await page.locator('#continue').click()
    await expect(page.locator('.dialog h2')).toHaveText('Invite people · Message')
    const c = await place(page, '#continue', 'Say what the note is for')
    expect(c.element.step).toBe('2. Message')
    expect(c.element.within).toBe('Invite people')
    expect(c.element.presses).toEqual(['Continue'])
    await inspeck(page, false)
    await page.keyboard.press('Escape')
    await page.locator('#open-invite').click()
    await expect(page.locator('.dialog h2')).toHaveText('Invite people · Who')
    await inspeck(page, true)
    /* Step 1's Continue looks the same and sits in the same place: no pin on it. */
    await expect(pinOf(page, c.id)).toBeHidden()
    await openRow(page, c.id)
    await expect(page.locator('.dialog h2')).toHaveText('Invite people · Message')
    await expect(pinOf(page, c.id)).toBeVisible()
    await expect(shadow(page).locator('.card.thread .where')).toBeHidden()
    /* Closed altogether: opening it opens the modal, then presses Continue. */
    await inspeck(page, false)
    await page.keyboard.press('Escape')
    await expect(page.locator('.dialog')).toHaveCount(0)
    await inspeck(page, true)
    await openRow(page, c.id)
    await expect(page.locator('.dialog h2')).toHaveText('Invite people · Message')
    await expect.poll(() => near(page, c.id, '#continue')).toBe(true)
  })

  test('a step whose label was reworded ("Message" is now "2. Message") still finds its comment there', async ({ page }) => {
    await seed(page, [seeded({ id: 'c-step', page: '/dev/screens.html', url: S2,
      element: { selector: '#continue', tag: 'button', text: 'Continue', within: 'Invite people', anchor: '#open-invite', step: 'Message', presses: ['Continue'] } })])
    await page.goto(S2); await ready(page)
    await page.keyboard.press('c')
    await openRow(page, 'c-step')
    await expect(page.locator('.dialog h2')).toHaveText('Invite people · Message')
    await expect(pinOf(page, 'c-step')).toBeVisible()
    await expect(shadow(page).locator('.card.thread .where')).toBeHidden()
  })

  test('with the panel open beside it, the thread never covers its pin, what it is on, or the panel', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 })
    await seed(page, [seeded({ id: 'c-step', page: '/dev/screens.html', url: S2,
      element: { selector: '#continue', tag: 'button', text: 'Continue', within: 'Invite people', anchor: '#open-invite', step: '2. Message', presses: ['Continue'] } })])
    await page.goto(S2); await ready(page)
    await page.keyboard.press('c')
    await openRow(page, 'c-step')
    await expect(pinOf(page, 'c-step')).toBeVisible()
    await page.waitForTimeout(400)
    const box = async l => { const b = await l.boundingBox(); return { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height } }
    const card = await box(shadow(page).locator('.card.thread'))
    const meets = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    expect(meets(card, await box(pinOf(page, 'c-step'))), 'covers its pin').toBe(false)
    expect(meets(card, await box(page.locator('#continue'))), 'covers what it is on').toBe(false)
    expect(meets(card, await box(shadow(page).locator('.panel'))), 'under the panel').toBe(false)
  })

  test('a comment outside the open modal: the modal closes and the comment opens in its place', async ({ page }) => {
    await seed(page, [
      seeded({ id: 'c-step', page: '/dev/screens.html', url: S2, element: { selector: '#continue', tag: 'button', text: 'Continue', within: 'Invite people', anchor: '#open-invite', step: '2. Message', presses: ['Continue'] } }),
      seeded({ id: 'c-h1', page: '/dev/screens.html', url: S2, element: { selector: 'h1', tag: 'h1', text: 'Contacts' } }),
    ])
    await page.goto(S2); await ready(page)
    /* In "Edit profile", a comment in "Invite people": Edit profile closes (Esc), Invite people opens at its step. */
    await page.click('#open-profile')
    await expect(page.locator('#profile')).toBeVisible()
    await page.keyboard.press('c')
    await openRow(page, 'c-step')
    await expect(page.locator('#profile')).toHaveCount(0)
    await expect(page.locator('.dialog h2')).toHaveText('Invite people · Message')
    await expect(pinOf(page, 'c-step')).toBeVisible()
    /* An app whose modal ignores Esc: its Close button is pressed instead. A comment on the page behind it. */
    await page.evaluate(() => addEventListener('keydown', e => { if (e.key === 'Escape') e.stopImmediatePropagation() }, true))
    await shadow(page).locator('.panel .p-row[data-id="c-h1"]').click()
    await expect(page.locator('#invite')).toHaveCount(0)
    await expect(pinOf(page, 'c-h1')).toBeVisible()
    await expect(shadow(page).locator('.card.thread .where')).toBeHidden()
  })

  test('a comment on another step of the open modal: the modal stays open and moves to that step', async ({ page }) => {
    await seed(page, [seeded({ id: 'c-step', page: '/dev/screens.html', url: S2, element: { selector: '#continue', tag: 'button', text: 'Continue', within: 'Invite people', anchor: '#open-invite', step: '2. Message', presses: ['Continue'] } })])
    await page.goto(S2); await ready(page)
    await page.click('#open-invite')
    await page.evaluate(() => { document.querySelector('#invite').dataset.kept = '1' })
    await page.keyboard.press('c')
    await openRow(page, 'c-step')
    await expect(page.locator('.dialog h2')).toHaveText('Invite people · Message')
    await expect(page.locator('#invite[data-kept]')).toHaveCount(1)
    await expect(pinOf(page, 'c-step')).toBeVisible()
  })

  test('the CSS, as in the plugin: hover only outlines; the comment box has it folded, and its head opens it', async ({ page }) => {
    await me(page)
    await page.goto(S2); await ready(page)
    await page.addStyleTag({ content: ':root { --space-2: 8px; --radius-md: 10px; --brand-500: #2563eb } #sort { padding: var(--space-2); border-radius: var(--radius-md); background: var(--brand-500) }' })
    await page.keyboard.press('c')
    const sort = await page.locator('#sort').boundingBox()
    /* Hover: the outline, nothing more. */
    await page.mouse.move(sort.x + 2, sort.y + 2, { steps: 2 })
    await page.waitForTimeout(300)
    await expect(shadow(page).locator('.css, .css-sec')).toHaveCount(0)
    /* Click: the comment box, its CSS folded behind its head. */
    await page.mouse.move(sort.x + 2, sort.y + 2, { steps: 2 })
    await page.mouse.click(sort.x + 2, sort.y + 2)
    const box = shadow(page).locator('.card.composer')
    const toggle = box.locator('.css-toggle')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    const body = box.locator('.css-sec .reveal')
    await expect(body).toHaveAttribute('inert', '')
    await expect.poll(() => body.evaluate(e => e.offsetHeight)).toBe(0)
    /* Its head opens it, and the words keep the cursor. */
    await page.keyboard.type('Brand blue is too loud')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(body).not.toHaveAttribute('inert', '')
    await expect.poll(() => body.evaluate(e => e.offsetHeight)).toBeGreaterThan(100)
    await expect(box.locator('.css .tok')).toHaveText(['brand-500', 'space-2', 'radius-md'])
    await expect.poll(() => shadow(page).locator('[data-field="text"]').evaluate(f => f.getRootNode().activeElement === f)).toBe(true)
    /* The comment goes as always. */
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await comments(page)).map(x => x.messages[0].text)).toEqual(['Brand blue is too loud'])
  })

  test('no CSS for an area: it is not one element', async ({ page }) => {
    await me(page)
    await page.goto(S2); await ready(page)
    await page.keyboard.press('c')
    const a = await page.locator('#open-profile').boundingBox(), b = await page.locator('#open-invite').boundingBox()
    await page.mouse.move(a.x - 4, a.y - 4)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width + 4, b.y + b.height + 4, { steps: 8 })
    await page.mouse.up()
    await expect(shadow(page).locator('.card.composer')).toBeVisible()
    await expect(shadow(page).locator('.card.composer .css-sec')).toHaveCount(0)
  })

  test('a menu that opens on the press, and its submenu: both opened for you, one after the other', async ({ page }) => {
    await me(page)
    await page.goto(S2); await ready(page)
    await page.locator('#more').click()
    await page.locator('#share').click()
    const c = await place(page, '#invite-email', 'Say who gets it')
    expect(c.element.within).toBe('More › Share')
    expect(c.element.anchor).toBe('#more')
    await inspeck(page, false)
    await page.keyboard.press('Escape')
    await expect(page.locator('body > .menu')).toHaveCount(0)
    await inspeck(page, true)
    await expect.poll(() => near(page, c.id, '#more')).toBe(true)
    await openRow(page, c.id)
    await expect(page.locator('#invite-email')).toBeVisible()
    await expect.poll(() => near(page, c.id, '#invite-email')).toBe(true)
  })

  test('a section that opens and closes: opened for you; an open menu is never pressed again', async ({ page }) => {
    await me(page)
    await page.goto(S2); await ready(page)
    await page.locator('#advanced').click()
    const c = await place(page, '#reset', 'Ask before resetting')
    expect(c.element.within).toBe('Advanced')
    await inspeck(page, false)
    await page.locator('#advanced').click()
    await expect(page.locator('#reset')).toBeHidden()
    await inspeck(page, true)
    await openRow(page, c.id)
    await expect(page.locator('#reset')).toBeVisible()
    await expect.poll(() => near(page, c.id, '#reset')).toBe(true)
    /* Already open: opening the comment again leaves it open. */
    await shadow(page).locator(`.panel .p-row[data-id="${c.id}"]`).click()
    await page.waitForTimeout(600)
    await expect(page.locator('#reset')).toBeVisible()
  })

  test('while a modal is open, pins of the page behind it hide; they come back when it closes', async ({ page }) => {
    await seed(page, [seeded({ id: 'c-h1', page: '/dev/screens.html', url: S2, element: { selector: 'h1', tag: 'h1', text: 'Contacts' } })])
    await page.goto(S2); await ready(page)
    await page.keyboard.press('c')
    await expect(pinOf(page, 'c-h1')).toBeVisible()
    await inspeck(page, false)
    await page.locator('#open-profile').click()
    await inspeck(page, true)
    await expect(pinOf(page, 'c-h1')).toBeHidden()
    await shadow(page).locator('[data-action="inbox"]').click()
    await expect(shadow(page).locator('.panel .p-row[data-id="c-h1"]')).toHaveCount(1)
    /* Closed from the page (its backdrop), as a person closes it. */
    await inspeck(page, false)
    await page.mouse.click(8, 8)
    await expect(page.locator('.dialog')).toHaveCount(0)
    await inspeck(page, true)
    await expect(pinOf(page, 'c-h1')).toBeVisible()
  })

  test('the same Edit in every row: after a sort, the pin stays on its own row', async ({ page }) => {
    await me(page)
    await page.goto(S2); await ready(page)
    const c = await place(page, '#rows tr:nth-child(1) .edit', 'Edit should be a link')
    expect(c.element.row).toBe('Olivia Rhye')
    await page.keyboard.press('Escape')
    await inspeck(page, false)
    await page.locator('#sort').click()
    await expect(page.locator('#rows tr:nth-child(3) td:first-child')).toHaveText('Olivia Rhye')
    await inspeck(page, true)
    await expect(pinOf(page, c.id)).toBeVisible()
    expect(await near(page, c.id, '#rows tr:nth-child(3) .edit')).toBe(true)
  })

  test('two comments on one element sit side by side, both clickable', async ({ page }) => {
    const on = (id, t) => seeded({ id, page: '/dev/screens.html', url: S2, element: { selector: '#sort', tag: 'button', text: 'Sort by name' }, messages: [{ ...seeded().messages[0], id: `m-${id}`, text: t }] })
    await seed(page, [on('c-1', 'First'), on('c-2', 'Second')])
    await page.goto(S2); await ready(page)
    await page.keyboard.press('c')
    await expect(pinOf(page, 'c-1')).toBeVisible()
    await expect(pinOf(page, 'c-2')).toBeVisible()
    const [a, b] = [await pinOf(page, 'c-1').boundingBox(), await pinOf(page, 'c-2').boundingBox()]
    expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(24)
    await pinOf(page, 'c-2').click()
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['Second'])
  })

  test('something only a phone shows, opened on a computer: the thread says it was left on a phone-size screen', async ({ page }) => {
    await seed(page, [seeded({ id: 'c-ph', page: '/dev/screens.html', url: S2, element: { selector: '#phone-menu', tag: 'button', text: 'Phone menu' } })])
    await page.goto(S2); await ready(page)
    await page.keyboard.press('c')
    await openRow(page, 'c-ph')
    await expect(shadow(page).locator('.card.thread .where')).toHaveText('This comment was left on a phoneMake your window narrower to see it.')
  })

  test('making a comment inside a modal that keeps focus: the box keeps it, and Esc closes the box, not the modal', async ({ page }) => {
    await me(page)
    await page.goto(S2); await ready(page)
    await page.locator('#open-profile').click()
    await page.keyboard.press('c')
    await choose(page, '#tab-general')
    await page.keyboard.type('Tabs need more space')
    await expect(shadow(page).locator('.card.composer textarea')).toHaveValue('Tabs need more space')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(shadow(page).locator('.card.composer')).toBeHidden()
    await expect(page.locator('.dialog')).toHaveCount(1)
  })

  test('a comment whose app moved its address: opened by its link, it shows where the app is now', async ({ page }) => {
    await seed(page, [seeded({ id: 'c-old', page: '/', url: `${SITE}/#contacts`, element: { selector: 'h1', tag: 'h1', text: 'Contacts' } })])
    await page.goto(`${S2}?inspeck=c-old`); await ready(page)
    await expect(shadow(page).locator('.card.thread .msg p')).toHaveText(['The button text gets cut off on my phone.'])
    await expect(pinOf(page, 'c-old')).toBeVisible()
    await shadow(page).locator('.card.thread').press('Escape')
    await page.keyboard.press('Escape')
    await expect(pinOf(page, 'c-old')).toHaveCount(0)
  })

  test('Inspeck shows up as soon as the page is parsed, not after its slowest image', async ({ page }) => {
    await page.route(`${SITE}/slow.png`, async r => { await new Promise(res => setTimeout(res, 2500)); r.fulfill({ contentType: 'image/png', body: Buffer.alloc(0) }) })
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const i = new Image(); i.src = '/slow.png'; document.body.append(i) }))
    await page.goto(S2, { waitUntil: 'domcontentloaded' })
    await ready(page)
    expect(await page.evaluate(() => document.readyState)).not.toBe('complete')
    await expect(shadow(page).locator('.tb')).toBeVisible()
  })
})

/* ---------- round 2: the thread's notice, the lines under a field, the copy (edge cases and load) ---------- */

test.describe('edge cases: notices, lines under a field, copy', () => {
  const S2 = `${SITE}/dev/screens.html`
  const where = page => shadow(page).locator('.card.thread .where')
  const onScreens = (id, element, extra = {}) => wide(seeded({ id, page: '/dev/screens.html', url: S2, element, ...extra }))
  const openRow = async (page, id) => {
    await shadow(page).locator('[data-action="inbox"]').click()
    await shadow(page).locator(`.panel .p-row[data-id="${id}"]`).click()
  }
  const go = async (page, list) => { await site(page); await seed(page, list); await page.goto(S2); await ready(page); await page.keyboard.press('c') }

  test('a step Inspeck can’t reach in a popup it opened: never “open it” while opening, then “another step”; closed by hand, the pin waits on its button', async ({ page }) => {
    await go(page, [onScreens('c-s', { selector: '#nope', tag: 'button', text: 'Send invite', within: 'Invite people', anchor: '#open-invite', step: 'Billing details', presses: ['No such button'] })])
    await openRow(page, 'c-s')
    /* Every 40 ms while it settles: the notice is hidden or already says the right thing. */
    const seen = new Set()
    for (let t = 0; t < 60; t++) { seen.add(await where(page).evaluate(w => (w.hidden ? '' : w.textContent))); await page.waitForTimeout(40) }
    expect([...seen].filter(Boolean)).toEqual(['This comment is on another step of this popupGo to “Billing details” and you’ll see it there.'])
    await expect(page.locator('#invite')).toBeVisible()
    /* Closed by hand: it says how to get back. */
    /* Space lets the click through to the page, as a person would close it. */
    await page.keyboard.down('Space')
    await page.locator('#close-invite').click()
    await page.keyboard.up('Space')
    await expect(page.locator('#invite')).toHaveCount(0)
    /* Its pin now waits on the button that opens it: that shows the way, so no notice. */
    await expect(shadow(page).locator('.pin[data-id="c-s"]')).toBeVisible()
    await expect(where(page)).toBeHidden()
  })

  test('a popup that can’t be opened, through two buttons', async ({ page }) => {
    await go(page, [onScreens('c-g', { selector: '#nope', tag: 'button', text: 'Rename', within: 'Ghost menu › Advanced', anchor: '#nowhere' })])
    await openRow(page, 'c-g')
    await expect(where(page)).toHaveText('This comment is inside a popupOpen “Ghost menu”, then “Advanced” and you’ll see it there.')
  })

  test('not found: one element, an area of one, an area of three, and nothing to name', async ({ page }) => {
    await go(page, [
      onScreens('c-1', { selector: '#gone', tag: 'button', text: 'Export CSV' }),
      onScreens('c-a1', { selector: 'main', tag: 'main' }, { group: [{ selector: '#x1', tag: 'div' }] }),
      onScreens('c-a3', { selector: 'main', tag: 'main' }, { group: [{ selector: '#x1', tag: 'div' }, { selector: '#x2', tag: 'div' }, { selector: '#x3', tag: 'div' }] }),
      onScreens('c-0', { selector: '#gone2', tag: 'div' }),
    ])
    const tail = ' may have changed or been removed. Reply, or resolve it if it’s fixed.'
    await shadow(page).locator('[data-action="inbox"]').click()
    for (const [id, what] of [['c-1', '“Export CSV”'], ['c-a1', 'The element it was on'], ['c-a3', 'The 3 elements it was on'], ['c-0', 'It']]) {
      await shadow(page).locator(`.panel .p-row[data-id="${id}"]`).click()
      await expect(where(page)).toHaveText(`Can’t find what this comment is on${what}${tail}`)
    }
  })

  test('screen size: a phone’s comment on a laptop, then the window made narrow', async ({ page }) => {
    await go(page, [
      seeded({ id: 'c-p', page: '/dev/screens.html', url: S2, element: { selector: '#menu-x', tag: 'button', text: 'Phone menu' } }),
      seeded({ id: 'c-h', page: '/dev/screens.html', url: S2, element: { selector: '#ham', tag: 'button', text: 'Hamburger' } }),
    ])
    await openRow(page, 'c-h')
    await expect(where(page)).toHaveText('This comment was left on a phoneMake your window narrower to see it.')
    /* Narrow now, and still not there: it no longer blames the size. */
    await page.setViewportSize({ width: 390, height: 800 })
    await expect(where(page)).toHaveText(/^Can’t find what this comment is on“Hamburger”/)
    /* The phone-only button does turn up when narrow: no notice, its pin instead. */
    await shadow(page).locator('.panel .p-row[data-id="c-p"]').click()
    await expect(shadow(page).locator('.pin[data-id="c-p"]')).toBeVisible()
    await expect(where(page)).toBeHidden()
  })

  test('a laptop’s comment opened on a phone says so', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await go(page, [onScreens('c-w', { selector: '#wide-only', tag: 'button', text: 'Sidebar toggle' })])
    await openRow(page, 'c-w')
    await expect(where(page)).toHaveText('This comment was left on a bigger screenOpen this page on a computer to see it.')
  })

  test('drawn late: the notice goes once the element turns up', async ({ page }) => {
    await go(page, [onScreens('c-late', { selector: '#late', tag: 'button', text: 'Late button' })])
    await openRow(page, 'c-late')
    await expect(where(page)).toBeVisible()
    await page.evaluate(() => document.querySelector('main, body').insertAdjacentHTML('afterbegin', '<button id="late">Late button</button>'))
    await expect(where(page)).toBeHidden()
    await expect(shadow(page).locator('.pin[data-id="c-late"]')).toBeVisible()
  })

  test('switching threads fast: each shows its own notice, never the one before’s', async ({ page }) => {
    await go(page, [
      onScreens('c-s', { selector: '#nope', tag: 'button', text: 'Send invite', within: 'Invite people', anchor: '#open-invite', step: 'Billing details', presses: ['No such button'] }),
      onScreens('c-1', { selector: '#gone', tag: 'button', text: 'Export CSV' }),
    ])
    await openRow(page, 'c-s')
    await shadow(page).locator('.panel .p-row[data-id="c-1"]').click()
    for (let t = 0; t < 40; t++) {
      const said = await where(page).evaluate(w => (w.hidden ? '' : w.textContent))
      expect(said === '' || said.startsWith('Can’t find what this comment is on“Export CSV”')).toBe(true)
      await page.waitForTimeout(40)
    }
    await expect(where(page)).toHaveText(/^Can’t find what this comment is on“Export CSV”/)
  })

  test('words held, then the comment deleted: one line at a time, the newest', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's', name: 'Rahul' })))
    await go(page, [onScreens('c-h1', { selector: 'h1', tag: 'h1', text: 'Contacts' })])
    await shadow(page).locator('.pin[data-id="c-h1"]').click()
    const card = shadow(page).locator('.card.thread')
    await card.locator('[data-field="reply"]').fill('On it')
    /* A click on the page, away from the card. */
    await page.mouse.click(12, 700)
    await expect(card.locator('.line')).toHaveText(['Not sent yet · Enter to send, Esc to discard.'])
    await page.evaluate(K => localStorage.setItem(K, JSON.stringify({ comments: [], secrets: {} })), KEY)
    await card.locator('[data-field="reply"]').press('Enter')
    await expect(card.locator('.line')).toHaveText(['Not sent · This comment was deleted.'])
    await expect(card.locator('[data-field="reply"]')).toHaveValue('On it')
  })

  test('an old “fixed” mark from the service is ignored: plain Resolved, no note', async ({ page }) => {
    await go(page, [onScreens('c-f', { selector: 'h1', tag: 'h1', text: 'Contacts' }, { status: 'resolved', fixed: { at: new Date().toISOString() } })])
    await shadow(page).locator('[data-action="inbox"]').click()
    await shadow(page).locator('[data-action="p-filter"]').click()
    await shadow(page).locator('[data-action="p-resolved"]').click()
    await page.keyboard.press('Escape')
    const row = shadow(page).locator('.panel .p-row[data-id="c-f"]')
    await expect(row.locator('.meta')).toHaveText('Resolved')
    await row.click()
    await expect(shadow(page).locator('.card.thread .msg')).toHaveCount(1)
    await expect(shadow(page).locator('.card.thread')).not.toContainText('fixed this')
  })

  test('the empty panel shows its icon, on all pages and on this page', async ({ page }) => {
    await go(page, [])
    await shadow(page).locator('[data-action="inbox"]').click()
    const empty = shadow(page).locator('.panel .empty')
    await expect(empty).toHaveText('No open comments on any page.')
    await expect(empty.locator('svg')).toHaveCount(1)
    await shadow(page).locator('[data-action="p-filter"]').click()
    await shadow(page).locator('[data-action="p-scope"][data-scope="page"]').click()
    await page.keyboard.press('Escape')
    await expect(empty).toHaveText(/^No open comments on /)
    await expect(empty.locator('svg')).toHaveCount(1)
  })

  test('the first-run hint fits a 360 px wide screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await site(page); await page.goto(S2); await ready(page)
    await page.keyboard.press('c')
    const hint = shadow(page).locator('.hint')
    await expect(hint).toBeVisible()
    /* Inside the window, on both its lines of words. */
    await expect.poll(async () => { const b = await hint.boundingBox(); return b.x >= 0 && b.x + b.width <= 360 }).toBe(true)
    await page.keyboard.down('Space')
    await expect(hint).toHaveText(/^Using the page/)
    await expect.poll(async () => { const b = await hint.boundingBox(); return b.x >= 0 && b.x + b.width <= 360 }).toBe(true)
    await page.keyboard.up('Space')
  })

  test('load: 20,000 buttons and a notice showing, the page still draws smoothly', async ({ page }) => {
    await go(page, [onScreens('c-g', { selector: '#nope', tag: 'button', text: 'Rename', within: 'Ghost menu', anchor: '#nowhere' })])
    await page.evaluate(() => {
      const box = document.createElement('div'); box.style.cssText = 'height:0;overflow:hidden'
      box.innerHTML = Array.from({ length: 20000 }, (_, i) => `<button>Button ${i}</button>`).join('')
      document.body.append(box)
    })
    await openRow(page, 'c-g')
    await expect(where(page)).toBeVisible()
    const gaps = await page.evaluate(() => new Promise(done => {
      const out = []; let last = performance.now()
      const tick = t => { out.push(t - last); last = t; out.length < 90 ? requestAnimationFrame(tick) : done(out) }
      requestAnimationFrame(tick)
    }))
    gaps.sort((a, b) => a - b)
    const p90 = gaps[Math.floor(gaps.length * 0.9)]
    expect(p90, `90th percentile frame ${p90.toFixed(1)} ms`).toBeLessThan(50)
  })
})

/* ---------- round 3: a read through the code for ways a comment loses its place ---------- */

test.describe('comments that lose their place', () => {
  const URL0 = `${SITE}/dev/northstar.html`
  const LIVE = '<script src="/public/live.js" data-project="dev" data-store="memory" data-dev async></script>'
  const doc = body => `<!doctype html><html><body style="font:16px system-ui;margin:40px">${body}${LIVE}</body></html>`
  const on = (id, element, extra = {}) => wide(seeded({ id, url: URL0, element, ...extra }))
  const pinOf = (page, id) => shadow(page).locator(`.pin[data-id="${id}"]`)
  const where = page => shadow(page).locator('.card.thread .where')
  const rowOf = (page, id) => shadow(page).locator(`.panel .p-row[data-id="${id}"]`)
  const openRow = async (page, id) => { await shadow(page).locator('[data-action="inbox"]').click(); await rowOf(page, id).click() }
  const me = page => page.addInitScript(() => localStorage.setItem('inspeck-live:me', JSON.stringify({ id: 'me-1', secret: 's', name: 'Rahul' })))
  /** The pin is at an element's top-right corner. */
  const near = (page, id, sel) => page.evaluate(({ id, sel }) => {
    const b = document.querySelector(sel).getBoundingClientRect()
    const p = document.querySelector('inspeck-live').shadowRoot.querySelector(`.pin[data-id="${id}"]`).getBoundingClientRect()
    const x = p.left + p.width / 2, y = p.top + p.height / 2
    return x >= b.left - 4 && x <= b.right + 14 && y >= b.top - 14 && y <= b.bottom
  }, { id, sel })
  const go = async (page, html, list = []) => { await site(page, html); if (list.length) await seed(page, list); await page.goto(URL0); await ready(page) }
  /** Drag an area from one point to another. */
  const drag = async (page, from, to) => {
    await page.mouse.move(from[0], from[1]); await page.mouse.down()
    await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 }); await page.mouse.move(to[0], to[1], { steps: 4 }); await page.mouse.up()
  }

  test('an app that drops its #view when it loads, and the element is gone: the page loads at most once more, never again and again', async ({ page }) => {
    let loads = 0
    page.on('request', r => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads++ })
    await go(page, doc('<h1>Home</h1><script>if (location.hash) history.replaceState(null, "", location.pathname + location.search)</script>'),
      [on('c-x', { selector: '#gone', tag: 'button', text: 'Removed button' }, { url: `${URL0}#details` })])
    await page.keyboard.press('c')
    await openRow(page, 'c-x')
    await page.waitForTimeout(7000)
    expect(loads, 'the first load, and one more to bring its view back').toBeLessThanOrEqual(2)
    await ready(page)
    await expect(where(page)).toContainText('Can’t find what this comment is on')
  })

  test('a link opened on an app that tidies its address before Inspeck reads it still opens its comment, once', async ({ page }) => {
    await site(page, doc('<h1>Home</h1><script>history.replaceState(null, "", location.pathname)</script>'))
    await seed(page, [on('c-h', { selector: 'h1', tag: 'h1', text: 'Home' })])
    await page.goto(`${URL0}?inspeck=c-h`); await ready(page)
    await expect(shadow(page).locator('.card.thread')).toBeVisible()
    await page.reload(); await ready(page)
    await page.waitForTimeout(400)
    await expect(shadow(page).locator('.card.thread')).toBeHidden()
  })

  test('a link to a comment that was deleted says so', async ({ page }) => {
    await site(page, doc('<h1>Home</h1>')); await seed(page, [on('c-h', { selector: 'h1', tag: 'h1', text: 'Home' })])
    await page.goto(`${URL0}?inspeck=c-nope`); await ready(page)
    await expect(shadow(page).locator('.toast')).toHaveText('That comment was deleted.')
  })

  test('a label whose number changed is still the same label; "Order #3" is never "Order #30"', async ({ page }) => {
    await go(page, doc('<h1>Contacts</h1><nav><button>All (13)</button> <button>Archived (2)</button></nav><div><p>Order #30</p><p>Order #31</p></div>'), [
      on('c-tab', { selector: 'nav > button:nth-of-type(1)', tag: 'button', text: 'All (12)' }),
      on('c-order', { selector: 'div > p:nth-of-type(1)', tag: 'p', text: 'Order #3' }),
    ])
    await page.keyboard.press('c')
    await expect(pinOf(page, 'c-tab')).toBeVisible()
    expect(await near(page, 'c-tab', 'nav > button')).toBe(true)
    await expect(pinOf(page, 'c-order')).toBeHidden()
  })

  test('an area keeps its place when something is added above it, as a single element does', async ({ page }) => {
    await go(page, doc('<main><section><h2>New banner</h2><p>Just added</p></section><section><h2>Pricing plans</h2><p id="x">Pick one that fits</p></section></main>'), [
      on('c-area', { selector: 'main > section:nth-of-type(1)', tag: 'section', name: '2 elements' }, { group: [
        { selector: 'main > section:nth-of-type(1) > h2', tag: 'h2', text: 'Pricing plans' }, { selector: 'main > section:nth-of-type(1) > p', tag: 'p', text: 'Pick one that fits' }] }),
    ])
    await page.keyboard.press('c')
    await expect(pinOf(page, 'c-area')).toBeVisible()
  })

  test('an area drawn over empty space has a pin where it was drawn', async ({ page }) => {
    await me(page)
    await go(page, doc('<h1>Home</h1><div id="blank" style="height:500px"></div>'))
    await page.keyboard.press('c')
    await drag(page, [300, 250], [500, 350])
    await page.keyboard.type('Something is missing here'); await page.keyboard.press('Enter')
    await expect.poll(async () => (await comments(page)).length).toBe(1)
    const [c] = await comments(page)
    expect(c.group).toEqual([])
    await expect(pinOf(page, c.id)).toBeVisible()
    await page.waitForTimeout(400) /* settled: it arrives with a small scale */
    const b = await pinOf(page, c.id).boundingBox()
    expect(Math.abs(b.x + 12 - 500)).toBeLessThan(3)
    expect(Math.abs(b.y + 12 - 250)).toBeLessThan(3)
    await page.waitForTimeout(900)
    await expect(where(page)).toBeHidden()
  })

  test('an area drawn inside a modal: with the modal closed its pin waits on the button, and opening it opens the modal', async ({ page }) => {
    await me(page); await site(page)
    await page.goto(`${SITE}/dev/screens.html`); await ready(page)
    await page.locator('#open-profile').click()
    const t = await page.locator('#profile h2').boundingBox(), r = await page.locator('#profile .tabs').boundingBox()
    await page.keyboard.press('c')
    await drag(page, [t.x - 6, t.y - 4], [r.x + r.width + 6, r.y + r.height + 4])
    await page.keyboard.type('Too tight'); await page.keyboard.press('Enter')
    await expect.poll(async () => (await comments(page)).length).toBe(1)
    const [c] = await comments(page)
    expect(c.group.length).toBe(2)
    expect(c.element.within).toBe('Edit profile')
    await page.evaluate(() => window.__INSPECK_LIVE__.app.setOpen(false))
    await page.keyboard.press('Escape')
    await expect(page.locator('.dialog')).toHaveCount(0)
    await page.evaluate(() => window.__INSPECK_LIVE__.app.setOpen(true))
    await expect(pinOf(page, c.id)).toBeVisible()
    expect(await near(page, c.id, '#open-profile')).toBe(true)
    await openRow(page, c.id)
    await expect(page.locator('#profile .tabs')).toBeVisible()
    await expect.poll(() => near(page, c.id, '#profile h2')).toBe(true)
  })

  test('the same button on another tab: the pin stays with its own tab', async ({ page }) => {
    await me(page)
    /* One panel drawn for the tab that's chosen, as Radix draws them: Save is in the same place on both. */
    await go(page, doc(`<h1>Settings</h1><div role="tablist"><button role="tab" id="t-billing" aria-controls="p-billing" aria-selected="true">Billing</button><button role="tab" id="t-team" aria-controls="p-team" aria-selected="false">Team</button></div><div id="slot"></div>
<script>const slot = document.getElementById('slot')
function show(n) { for (const t of document.querySelectorAll('[role=tab]')) t.setAttribute('aria-selected', String(t.id === 't-' + n)); slot.innerHTML = '<div role="tabpanel" id="p-' + n + '" aria-labelledby="t-' + n + '"><button class="save">Save changes</button></div>' }
document.addEventListener('click', e => { const t = e.target.closest('[role=tab]'); if (t) show(t.id.slice(2)) }); show('billing')</script>`))
    await page.keyboard.press('c')
    await choose(page, '.save')
    await page.keyboard.type('Wrong colour'); await page.keyboard.press('Enter')
    await expect.poll(async () => (await comments(page)).length).toBe(1)
    const [c] = await comments(page)
    expect(c.element.within).toBe('Billing')
    await page.evaluate(() => { window.__INSPECK_LIVE__.app.comments.close(); show('team') })
    /* On Team it waits on the Billing tab, never on Team's Save. */
    await expect.poll(() => near(page, c.id, '#t-billing')).toBe(true)
    await openRow(page, c.id)
    await expect(page.locator('#p-billing .save')).toBeVisible()
    await expect.poll(() => near(page, c.id, '.save')).toBe(true)
  })

  for (const [kind, name] of [['radix-dialog', 'Radix and shadcn'], ['headless-dialog', 'Headless UI'], ['mui-dialog', 'MUI'], ['antd-modal', 'Ant Design']]) {
    test(`a real ${name} modal over the page: pins behind it hide, and opening a comment behind it closes it`, async ({ page }) => {
      const tables = join(import.meta.dirname, '..', '..', 'widget', 'dev', 'tables')
      test.skip(!existsSync(join(tables, 'overlays-bundle.js')), 'the overlays bundle is built locally')
      await site(page, `<!doctype html><html><head><script>window.process={env:{NODE_ENV:'production'}}</script></head><body><div id="root"></div><script src="/lib.js"></script>${LIVE}</body></html>`)
      await page.route(`${SITE}/lib.js`, r => r.fulfill({ contentType: 'text/javascript', body: readFileSync(join(tables, 'overlays-bundle.js')) }))
      await seed(page, [on('c-h', { selector: 'h1', tag: 'h1', text: 'Overlays' })])
      await page.goto(URL0); await ready(page)
      await page.keyboard.press('c')
      await expect(pinOf(page, 'c-h')).toBeVisible()
      await page.evaluate(k => window.overlay.open(k), kind)
      await expect(page.locator(`[data-ov="${kind}"]`)).toBeVisible()
      await expect(pinOf(page, 'c-h')).toBeHidden()
      await openRow(page, 'c-h')
      await expect(page.locator(`[data-ov="${kind}"]`)).toBeHidden({ timeout: 5000 })
      await expect(pinOf(page, 'c-h')).toBeVisible()
      await expect(shadow(page).locator('.card.thread')).toBeVisible()
    })
  }

  test('a menu, a popover or a cookie notice that leaves the page usable hides no pins', async ({ page }) => {
    await go(page, doc('<main><h1>Home</h1><button>Buy</button></main><div role="dialog" aria-label="Cookies" style="position:fixed;bottom:0;left:0">We use cookies <button>OK</button></div><div aria-hidden="true" style="position:fixed;inset:0;pointer-events:none"><div>glow</div></div>'),
      [on('c-h', { selector: 'h1', tag: 'h1', text: 'Home' })])
    await page.keyboard.press('c')
    await expect(pinOf(page, 'c-h')).toBeVisible()
  })

  test('a link opened on an app that moves to another address a moment after loading: the thread stays open', async ({ page }) => {
    await site(page, doc('<h1>Home</h1><script>setTimeout(() => history.replaceState(null, "", "/en/dev/northstar.html"), 1500)</script>'))
    await seed(page, [on('c-h', { selector: 'h1', tag: 'h1', text: 'Home' })])
    await page.goto(`${URL0}?inspeck=c-h`); await ready(page)
    await expect(shadow(page).locator('.card.thread')).toBeVisible()
    await page.waitForTimeout(2600)
    await expect(shadow(page).locator('.card.thread')).toBeVisible()
    await expect(pinOf(page, 'c-h')).toBeVisible()
  })

  test('words being written stay when the app changes its address by itself', async ({ page }) => {
    await me(page)
    await go(page, doc('<h1>Home</h1>'))
    await page.keyboard.press('c')
    await choose(page, 'h1')
    await page.keyboard.type('Half a thought')
    await page.evaluate(() => history.pushState(null, '', '/dev/other.html'))
    await page.waitForTimeout(900)
    await expect(shadow(page).locator('.card textarea')).toHaveValue('Half a thought')
    /* Posted, it belongs to where it was started. */
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await comments(page)).map(c => c.page)).toEqual(['/dev/northstar.html'])
  })

  test('/, /index.html and a page with or without its last slash are one page', async ({ page }) => {
    await page.route(`${SITE}/**`, r => r.request().url().endsWith('live.js') ? r.fulfill({ body: live(), contentType: 'text/javascript' }) : r.fulfill({ contentType: 'text/html', body: doc('<h1>Home</h1>') }))
    await seed(page, [on('c-i', { selector: 'h1', tag: 'h1', text: 'Home' }, { page: '/index.html', url: `${SITE}/index.html` })])
    await page.goto(`${SITE}/`); await ready(page)
    await page.keyboard.press('c')
    await expect(pinOf(page, 'c-i')).toBeVisible()
  })
})
