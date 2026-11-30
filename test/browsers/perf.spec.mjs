/* How fast Inspeck is on a heavy page, so a change can be compared with the build before it: how long it takes to
 * start, and how the page copes while the pointer moves over it and Inspeck picks what's under it.
 * Chrome only: it measures Inspeck, not the engine. Each run prints one "PERF" line to compare by hand; the
 * assertions only catch a real stall, so the test doesn't fail on a busy machine. */
import { test, expect } from '@playwright/test'
import { inspeckOn } from './helpers.mjs'

test('heavy page: start-up time, and hovering 240 points without a stalled frame', async ({ page }, info) => {
  test.skip(info.project.name !== 'chrome', 'measures Inspeck, not the engine')
  const t0 = Date.now()
  await page.goto('tables/heavy.html')
  await page.waitForFunction(() => !!window.__INSPECK__?.app, null, { timeout: 30_000 })
  const boot = Date.now() - t0
  const elements = await page.evaluate(() => document.getElementsByTagName('*').length)

  await inspeckOn(page)
  await page.evaluate(() => {
    window.__long = []
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__long.push(e.duration) }).observe({ type: 'longtask', buffered: false })
  })
  const { width, height } = page.viewportSize()
  const points = []
  for (let r = 0; r < 12; r++) for (let c = 0; c < 20; c++) points.push([40 + c * ((width - 80) / 19), 60 + r * ((height - 120) / 11)])
  const t1 = Date.now()
  for (const [x, y] of points) await page.mouse.move(x, y, { steps: 1 })
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const moves = Date.now() - t1
  const long = await page.evaluate(() => window.__long)
  console.log(`PERF heavy.html elements=${elements} boot=${boot}ms hover240=${moves}ms perMove=${(moves / points.length).toFixed(1)}ms longTasks=${long.length} maxLong=${Math.round(Math.max(0, ...long))}ms`)
  /* Inspeck picks once the pointer rests: rest it in the middle of the page. */
  await page.mouse.move(width / 2, height / 2)
  await expect.poll(() => page.evaluate(() => !!window.__INSPECK__.app.target), { message: 'something is picked where the pointer rests' }).toBe(true)
  expect(long.filter(d => d > 200).length, 'no frame held up 200 ms or more').toBe(0)
})
