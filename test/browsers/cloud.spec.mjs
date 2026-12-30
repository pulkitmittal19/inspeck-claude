/* The live widget with the real comment service (cloud/, under `wrangler dev` on this Mac): two people on a
 * pretend deployed site, in each engine. What one writes reaches the other as it's written; an address that's
 * off shows nothing; switching it off while people are on the page takes the widget away. */
import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const cloud = join(import.meta.dirname, '..', '..', 'cloud')
const API = 'http://127.0.0.1:8797'
/* Plain http: WebKit won't let an https page call the service on 127.0.0.1, and it checks the widget works on an
 * http staging site too (no crypto.randomUUID there). The real service is https. */
const SITE = 'http://staging.northstar.example'
const POST = 'Enter'

let server, dir
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'inspeck-cloud-e2e-'))
  server = spawn('npx', ['wrangler', 'dev', '--port', '8797', '--ip', '127.0.0.1', '--persist-to', dir, '--show-interactive-dev-session=false', '--log-level', 'warn'],
    { cwd: cloud, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: 'ignore' })
  for (let i = 0; i < 300; i++) {
    try { if ((await fetch(`${API}/v1/health`)).ok) return } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('wrangler dev did not start')
})
test.afterAll(() => { server?.kill(); rmSync(dir, { recursive: true, force: true }) })

const newProject = async () => (await fetch(`${API}/v1/projects`, { method: 'POST' })).json()
const owner = (p, method, path, body) => fetch(`${API}/v1/p/${p.project}/owner${path}`, { method, headers: { authorization: `Bearer ${p.ownerKey}` }, body: body && JSON.stringify(body) })
const switchOn = (p, on = true) => owner(p, 'PUT', '/origins', { origin: SITE, on })

/** The pretend site, with the one line a developer adds: live.js from the service, and their project. */
async function site(page, p, name) {
  const html = readFileSync(join(cloud, 'dev', 'northstar.html'), 'utf8')
    .replace(/<script src="\.\.\/public\/live\.js"[^>]*><\/script>/, `<script src="${API}/live.js" data-project="${p.project}" async></script>`)
  await page.route(`${SITE}/**`, route => route.fulfill({ body: html, contentType: 'text/html' }))
  if (name) await page.addInitScript(name => {
    if (!localStorage.getItem('inspeck-live:me')) localStorage.setItem('inspeck-live:me', JSON.stringify({ id: `priya-${Date.now()}`, secret: 'x'.repeat(40) + Math.random().toString(36).slice(2), name }))
  }, name)
  await page.goto(`${SITE}/dev/northstar.html`)
}
const ready = page => page.waitForFunction(() => !!window.__INSPECK_LIVE__?.app, null, { timeout: 15_000 })
const widget = page => page.locator('inspeck-live')
async function choose(page, sel) {
  const b = await page.locator(sel).first().boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 2 })
  await page.waitForTimeout(120)
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
}

test('an address that is off shows nothing at all', async ({ page }) => {
  const p = await newProject()
  await site(page, p)
  await page.waitForTimeout(1500)
  await expect(widget(page)).toHaveCount(0)
  expect(await page.evaluate(() => window.__INSPECK_LIVE__)).toBeUndefined()
})

test('two people on the site: a comment and its reply reach the other as they are written; off takes it away', async ({ page, browser }) => {
  const p = await newProject()
  await switchOn(p)

  /* Rahul comments, giving his name after Post. */
  await site(page, p)
  await ready(page)
  await page.keyboard.press('c')
  await choose(page, '.faq .q b')
  await page.keyboard.type('Say when the change applies')
  await page.keyboard.press(POST)
  await page.keyboard.type('Rahul')
  await page.keyboard.press('Enter')
  await expect(widget(page).locator('.card.thread .msg')).toHaveCount(1)

  /* Priya, in another browser, sees it and replies. */
  const other = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const priya = await other.newPage()
  await site(priya, p, 'Priya')
  await ready(priya)
  await expect(widget(priya).locator('.count')).toHaveText('1')
  await priya.keyboard.press('c')
  await widget(priya).locator('.pin').click()
  const reply = widget(priya).locator('.card.thread [data-field="reply"]')
  await reply.fill('On the next billing date')
  await widget(priya).locator('.card.thread [data-action="reply"]').click()
  await expect(widget(priya).locator('.card.thread .msg')).toHaveCount(2)

  /* Rahul's open thread shows her reply without a reload. */
  await expect(widget(page).locator('.card.thread .msg')).toHaveCount(2)
  await expect(widget(page).locator('.card.thread .msg p').nth(1)).toHaveText('On the next billing date')

  /* What the developer's Claude reads: one comment on this page, two messages, from two people. */
  const [c, ...rest] = await (await owner(p, 'GET', '/comments')).json()
  expect(rest).toHaveLength(0)
  expect(c.page).toBe('/dev/northstar.html')
  expect(c.messages.map(m => m.by.name)).toEqual(['Rahul', 'Priya'])

  /* The owner switches the address off: the widget leaves both pages. */
  await switchOn(p, false)
  await expect(widget(page)).toHaveCount(0)
  await expect(widget(priya)).toHaveCount(0)
  await other.close()
})

test('posting waits with the words held; when the service can\'t be reached they stay, and the arrow retries', async ({ page }) => {
  const p = await newProject()
  await switchOn(p)
  await site(page, p, 'Rahul')
  await ready(page)
  /* The first post hangs for a moment, then fails as if offline; the next one goes through. */
  let posts = 0
  await page.route(`${API}/v1/p/*/comments*`, async route => {
    if (route.request().method() !== 'POST' || posts++ > 0) return route.continue()
    await new Promise(r => setTimeout(r, 600))
    await route.abort('internetdisconnected')
  })
  await page.keyboard.press('c')
  await choose(page, 'h1')
  const card = widget(page).locator('.card.composer')
  await page.keyboard.type('Shorter headline?')
  await page.keyboard.press(POST)
  await expect(card).toHaveAttribute('data-busy', '')
  await expect(card.locator('.send .spin')).toHaveCount(1)
  expect(await card.locator('textarea').evaluate(t => t.readOnly)).toBe(true)
  await expect(card.locator('.line.failed')).toHaveText('Not sent · Check your connection, then press Enter.')
  await expect(card).not.toHaveAttribute('data-busy', '')
  await expect(card.locator('textarea')).toHaveValue('Shorter headline?')
  await card.locator('[data-action="post"]').click()
  await expect(widget(page).locator('.card.thread .msg p')).toHaveText(['Shorter headline?'])
})

test('a reply the service refuses: its own words after “Not sent”, and a deleted comment said plainly', async ({ page }) => {
  const p = await newProject()
  await switchOn(p)
  await site(page, p, 'Rahul')
  await ready(page)
  await page.keyboard.press('c')
  await choose(page, 'h1')
  await page.keyboard.type('Shorter headline?')
  await page.keyboard.press(POST)
  const card = widget(page).locator('.card.thread')
  await expect(card.locator('.msg p')).toHaveText(['Shorter headline?'])
  /* The thread is full (409), then the comment is gone (404): what the service sends, as it sends it. */
  const answers = [[409, 'This thread is full. Start a new comment.'], [404, 'That comment is gone.']]
  await page.route(`${API}/v1/p/*/comments/*/replies*`, route => {
    const [status, error] = answers.shift()
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error }), headers: { 'access-control-allow-origin': '*' } })
  })
  await card.locator('[data-field="reply"]').fill('Agreed')
  await card.locator('[data-field="reply"]').press('Enter')
  await expect(card.locator('.line.failed')).toHaveText('Not sent · This thread is full. Start a new comment.')
  await card.locator('[data-field="reply"]').press('Enter')
  await expect(card.locator('.line.failed')).toHaveText('Not sent · This comment was deleted.')
  await expect(card.locator('.line')).toHaveCount(1)
  await expect(card.locator('[data-field="reply"]')).toHaveValue('Agreed')
})

test('the first load of the comments fails: they arrive on the next try, without a reload', async ({ page }) => {
  const p = await newProject()
  expect((await switchOn(p)).ok).toBe(true)
  await site(page, p, 'Priya'); await ready(page)
  await page.keyboard.press('c'); await choose(page, 'h1'); await page.keyboard.type('Too long'); await page.keyboard.press(POST)
  await expect(widget(page).locator('.card.thread')).toBeVisible()
  let failed = 0
  await page.route(`${API}/v1/p/${p.project}/comments?*`, r => (failed++ ? r.continue() : r.abort()))
  await page.reload(); await ready(page)
  await expect(widget(page).locator('.count')).toHaveText('1', { timeout: 8000 })
  expect(failed).toBeGreaterThan(1)
})
