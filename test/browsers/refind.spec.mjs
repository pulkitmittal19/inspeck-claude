/* Finding a noted element again (widget/src/core: address + refind), the code every Inspeck widget shares.
 * Each case records an element the way a note or a comment does, changes the page the way apps do (words added,
 * a button inserted before it, rows reordered), and checks the element that comes back is the same one, or none:
 * never a different one. Runs the shared code straight in the page, without the widget around it. */
import { test, expect } from '@playwright/test'
import { build } from 'esbuild'
import { join } from 'node:path'

const src = join(import.meta.dirname, '..', '..', 'widget', 'src', 'core')
let core
test.beforeAll(async () => {
  const out = await build({
    stdin: { contents: "export * from './address'; export * from './refind'; export { queryDeep } from './dom'", resolveDir: src, loader: 'ts' },
    bundle: true, format: 'iife', globalName: 'InspeckCore', write: false, logLevel: 'silent', target: 'es2022',
  })
  core = out.outputFiles[0].text
})

async function page(p, html) {
  await p.setContent(`<!doctype html><body style="font: 16px sans-serif">${html}</body>`)
  await p.addScriptTag({ content: core })
}

/* What the widget does when a page comes back: the address first, checked; else the one element that matches. */
const refind = (p, fp) => p.evaluate(fp => {
  const { queryDeep, same, byWords } = window.InspeckCore
  const el = queryDeep(fp.selector)
  const found = el && same(fp, el) ? el : byWords(fp)
  return found ? found.id || found.outerHTML.slice(0, 60) : null
}, fp)

test('words picked inside a button are found again when words are added before them, and not when they change', async ({ page: p }) => {
  await page(p, '<p><button id="save"><span id="icon">★</span> Save draft</button></p>')
  const fp = await p.evaluate(() => {
    const el = document.getElementById('save'), words = [...el.childNodes].find(n => n.nodeType === 3)
    const a = window.InspeckCore.addressOf(el, words)
    return { selector: a.element.selector, ...a.element }
  })
  expect(fp.part).toBe('words')
  expect(fp.text).toBe('Save draft')
  expect(await refind(p, fp)).toBe('save')
  /* A badge added before the words: the words are still there, so the note stays. */
  await p.evaluate(() => document.getElementById('icon').after(Object.assign(document.createElement('b'), { textContent: 'New ' })))
  expect(await refind(p, fp)).toBe('save')
  /* The words themselves changed: not the same thing any more. */
  await p.evaluate(() => { document.getElementById('save').lastChild.textContent = ' Save drafts' })
  expect(await refind(p, fp)).toBe(null)
})

test('an icon button with no words is found by its label after another button is inserted before it', async ({ page: p }) => {
  await page(p, '<div class="bar"><button id="back" aria-label="Back"><svg width="16" height="16"><path d="M1 1h9"/></svg></button><button id="close" aria-label="Close"><svg width="16" height="16"><path d="M1 1l9 9"/></svg></button></div>')
  const fp = await p.evaluate(() => { const a = window.InspeckCore.addressOf(document.getElementById('close')); return { ...a.element } })
  expect(fp.cue).toBe('Close')
  expect(fp.text).toBeUndefined()
  /* A new first button shifts every position: the old path now points at another button, which must not count. */
  await p.evaluate(() => document.querySelector('.bar').prepend(Object.assign(document.createElement('button'), { id: 'menu', ariaLabel: 'Menu' })))
  expect(await refind(p, fp)).toBe('close')
})

test('an area keeps its own members when rows are reordered, and drops one that is gone', async ({ page: p }) => {
  await page(p, '<ul id="list"><li id="a">Alpha plan</li><li id="b">Beta plan</li><li id="c">Gamma plan</li></ul>')
  const members = await p.evaluate(() => {
    const { areaAddressOf } = window.InspeckCore
    const els = ['a', 'b'].map(id => document.getElementById(id))
    return areaAddressOf(document.getElementById('list'), els, { left: 0, top: 0, right: 10, bottom: 10 }).group
  })
  expect(members.map(m => [m.tag, m.text])).toEqual([['li', 'Alpha plan'], ['li', 'Beta plan']])
  /* The list redraws in another order: positions now point at other rows. */
  await p.evaluate(() => { const l = document.getElementById('list'); l.prepend(document.getElementById('c')) })
  expect(await refind(p, members[0])).toBe('a')
  expect(await refind(p, members[1])).toBe('b')
  await p.evaluate(() => document.getElementById('b').remove())
  expect(await refind(p, members[1])).toBe(null)
})

test('the rules that already held still hold: a row "Order #30" is never "Order #3", and edits that keep the start keep the note', async ({ page: p }) => {
  await page(p, '<table><tr><td id="r3">Order #3</td></tr><tr><td id="r30">Order #30</td></tr></table><h2 id="h">Pro plan</h2>')
  const order3 = await p.evaluate(() => ({ ...window.InspeckCore.addressOf(document.getElementById('r3')).element }))
  await p.evaluate(() => document.getElementById('r3').remove())
  expect(await refind(p, order3)).toBe(null)
  const pro = await p.evaluate(() => ({ ...window.InspeckCore.addressOf(document.getElementById('h')).element }))
  await p.evaluate(() => { document.getElementById('h').textContent = 'Pro plan (most popular)' })
  expect(await refind(p, pro)).toBe('h')
})
