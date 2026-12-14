/* Tailwind apps: the card names the class behind each value (bg-blue-500, py-1.5 px-3), as it names a var(), in
 * Tailwind 3 (values written out in full) and 4 (layers and variables). Each case on the page says what it wants
 * (see widget/dev/tables/tailwind/cases.html). Copy and notes keep the CSS as written, the classes after it. */
import { test, expect } from '@playwright/test'
import { hover, inspeckOn, notesWith } from './helpers.mjs'

for (const v of [3, 4]) {
  test(`Tailwind ${v}: every value names the classes that set it, and only those`, async ({ page }) => {
    await page.goto(`tables/tailwind/tw${v}.html`)
    await inspeckOn(page)
    const wrong = await page.evaluate(() => {
      const app = window.__INSPECK__.app
      const out = []
      for (const el of document.querySelectorAll('[data-classes]')) {
        app.card.showHover(el)
        const lines = app.card.description.lines
        for (const [keys, want] of Object.entries(JSON.parse(el.dataset.classes))) {
          const l = lines.find(x => keys.split('|').includes(x.prop))
          const u = l?.utility
          const got = !u ? '-' : `${u.plain ? '~' : ''}${u.where === 'parent' ? '^' : u.where === 'above' ? '<' : ''}${u.name}`
          if (want === '-' ? got !== '-' : got !== want) out.push(`${el.dataset.case} · ${keys}: want ${want}, got ${l ? got : 'no line'} (${l?.value})`)
        }
      }
      return out
    })
    expect(wrong).toEqual([])
  })
}

test('Tailwind: the card draws the classes as chips with what they come to; the tip, Copy and a note keep the CSS', async ({ page }) => {
  await page.goto('tables/tailwind/tw3.html')
  await inspeckOn(page)
  const got = await page.evaluate(() => {
    const app = window.__INSPECK__.app
    const at = (sel, prop) => {
      app.card.showHover(document.querySelector(sel))
      const row = [...app.card.el.querySelectorAll('.css .decl')].find(r => r.querySelector('.c-prop')?.textContent === prop)
      return { chips: [...row.querySelectorAll('.tok')].map(t => t.textContent), res: row.querySelector('.res')?.textContent ?? null, tip: row.dataset.tip, note: row.dataset.tipNote ?? null }
    }
    return {
      bg: at('[data-case="token button"]', 'background'),
      pad: at('[data-case="token button"]', 'padding'),
      typed: at('[data-case="typed-in values"]', 'background'),
      parent: at('[data-case="space between, from the parent"]', 'margin'),
      inline: at('[data-case="inline style"]', 'background'),
    }
  })
  expect(got.bg).toEqual({ chips: ['bg-brand-500'], res: '#004CE6', tip: 'background: #004CE6; /* bg-brand-500 */', note: null })
  expect(got.pad).toMatchObject({ chips: ['py-1.5', 'px-3'], res: '6px 12px', tip: 'padding: 0.375rem 0.75rem; /* py-1.5 px-3 */' })
  /* Typed in: reads as written, like any hard-coded value; the tip still names the class. */
  expect(got.typed).toMatchObject({ chips: [], tip: 'background: #004CE6; /* bg-[#004ce6] */' })
  expect(got.parent).toMatchObject({ chips: ['space-y-4'], note: 'This class is on the parent element' })
  expect(got.inline).toMatchObject({ chips: [], tip: 'background: #004CE6;' })
})

test('Tailwind: a note on an element carries each value as written, with its classes for Claude', async ({ page }, info) => {
  await page.goto('tables/tailwind/tw3.html')
  await inspeckOn(page)
  const send = async (sel, text) => {
    const box = await page.evaluate(sel => { const el = document.querySelector(sel); el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.right - 6, y: b.top + b.height / 2 } }, sel)
    /* Clear of its words (a note on words is about the type). Let the scroll settle, then come in from beside it. */
    await page.waitForTimeout(300)
    await page.mouse.move(box.x + 200, box.y)
    await hover(page, page.mainFrame(), box.x, box.y)
    await page.mouse.click(box.x, box.y)
    await page.keyboard.type(text, { delay: 10 })
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await notesWith(page, text)).length, { timeout: 10_000 }).toBe(1)
    /* The note box closes before the next one. */
    await page.waitForTimeout(800)
    return Object.fromEntries((await notesWith(page, text))[0].css.map(l => [l.property, l]))
  }
  const btn = await send('[data-case="token button"]', `use the darker blue (${info.project.name})`)
  expect(btn.background).toMatchObject({ value: '#004CE6', class: 'bg-brand-500' })
  expect(btn.padding).toMatchObject({ value: '0.375rem 0.75rem', resolved: '6px 12px', class: 'py-1.5 px-3' })
  const child = await send('[data-case="space between, from the parent"]', `less space above (${info.project.name})`)
  expect(child.margin.class).toBe('space-y-4 (on the parent)')
  const inline = await send('[data-case="inline style"]', `not inline (${info.project.name})`)
  expect(inline.padding).toMatchObject({ value: '6px' })
  expect(inline.padding.class).toBeUndefined()
})

test('Tailwind: a line height written as a ratio shows the height it comes to', async ({ page }) => {
  await page.goto('tables/tailwind/tw3.html')
  await inspeckOn(page)
  const lh = await page.evaluate(() => {
    const app = window.__INSPECK__.app
    app.card.showHover(document.querySelector('[data-case="label styled by its component"]'))
    return app.card.description.lines.find(l => l.prop === 'line-height')
  })
  expect(lh).toEqual({ prop: 'line-height', value: '1.42857', resolved: '20px' })
})
