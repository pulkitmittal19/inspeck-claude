/* Settings › Comments on your live site, in the notes widget, in each engine: its page loads only when opened;
 * with nothing set up, "Set up in Claude" asks the chat (a listening chat wakes with it and Settings closes;
 * otherwise the page gives the line to send); once set up, each address has a switch, and off is instant while on goes through the chat. */
import { test, expect } from '@playwright/test'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ready, watcher, world } from './hosts-lib.mjs'

let w
test.beforeEach(() => { w = world() })
test.afterEach(async () => { await w.cleanup() })
test.setTimeout(120_000)

const shadow = (page, fn, arg) => page.evaluate(([src, arg]) => new Function('root', 'arg', `return (${src})(root, arg)`)(document.querySelector('inspeck-root').shadowRoot, arg), [fn.toString(), arg])
const inside = (page, sel) => shadow(page, (root, sel) => { const r = root.querySelector(sel)?.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null }, sel)
const tap = async (page, sel) => { await expect.poll(() => inside(page, sel)).not.toBeNull(); const p = await inside(page, sel); await page.mouse.click(p.x, p.y); await page.waitForTimeout(350) }
const textOf = (page, sel) => shadow(page, (root, sel) => root.querySelector(sel)?.textContent ?? null, sel)
const open = async page => { await page.evaluate(() => window.__INSPECK__.app.open || window.__INSPECK__.app.setOpen(true)); await page.waitForTimeout(500) }
const toSites = async page => {
  await open(page)
  await tap(page, '[data-action="settings"]')
  expect(await page.evaluate(() => !!window.__INSPECK_SITES__), 'not loaded until the page opens').toBe(false)
  await tap(page, '[data-page="sites"]')
}

test('nothing set up: Set up in Claude wakes a listening chat with the ask and closes Settings, and nothing switches on from the page', async ({ context }) => {
  const A = w.app('alpha', 5311)
  const chat = await w.chat('one', A.dir)
  await w.up()
  const p = await context.newPage(); await p.goto(A.url); await ready(p)
  await chat.bindTab(p)
  const listener = watcher(chat)
  await p.waitForTimeout(1500)
  await toSites(p)
  await expect.poll(() => textOf(p, '.sites-ask')).toBe('Set up in Claude')
  await tap(p, '.sites-ask')
  /* The rest happens in the chat: Settings closes. */
  await expect.poll(() => inside(p, '.sites-ask')).toBeNull()
  const said = await listener.done
  expect(said).toMatch(/clicked Set up in Claude under “Comments on your live site”/)
  expect(said).toMatch(/Nothing is switched on until they answer it/)
})

test('no chat listening: the page gives the line to send there', async ({ context }) => {
  const A = w.app('beta', 5312)
  await w.chat('two', A.dir)
  await w.up()
  const p = await context.newPage(); await p.goto(A.url); await ready(p)
  await toSites(p)
  await tap(p, '.sites-ask')
  await expect.poll(() => textOf(p, '.sites .listen-msg span')).toBe('Set up comments on my live site')
  const asks = JSON.parse(readFileSync(join(w.home, 'requests.json'), 'utf8'))
  expect(asks.map(a => a.kind)).toEqual(['comments-on'])
})

test('set up: each address has a switch; off asks the service at once, on asks the chat', async ({ context }) => {
  const A = w.app('gamma', 5313)
  await w.chat('three', A.dir)
  await w.up()
  /* As setting up from the chat leaves it: this project's key and the address switched on. */
  writeFileSync(join(w.home, 'cloud.json'), JSON.stringify({ [realpathSync(A.dir)]: { project: 'p_test0000000000000000000', ownerKey: 'ik_x', api: 'http://127.0.0.1:9', created: '2026-11-26T00:00:00Z', sites: { 'https://staging.gamma.example': true } } }), { mode: 0o600 })
  const p = await context.newPage(); await p.goto(A.url); await ready(p)
  await toSites(p)
  await expect.poll(() => textOf(p, '.site-row span')).toBe('staging.gamma.example')
  expect(await shadow(p, root => root.querySelector('.site-row .switch').getAttribute('aria-checked'))).toBe('true')
  /* Off goes to the service (unreachable here): the page says so in plain words and keeps the switch on. */
  await tap(p, '.site-row .switch')
  await expect.poll(() => textOf(p, '.sites-err')).toMatch(/didn’t answer/)
  expect(await shadow(p, root => root.querySelector('.site-row .switch').getAttribute('aria-checked'))).toBe('true')
})
