/* The widget's CSS reading, without a browser: the parts that are pure logic.
 * Bundled from the TypeScript sources on the fly, so these test what ships. */
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
let rules, cascade, describe

before(async () => {
  const out = mkdtempSync(join(tmpdir(), 'inspeck-css-'))
  const bundle = async (name) => {
    const file = join(out, `${name}.mjs`)
    await build({ entryPoints: [join(root, `widget/src/css/${name}.ts`)], outfile: file, bundle: true, format: 'esm', platform: 'neutral', logLevel: 'silent' })
    return import(pathToFileURL(file).href)
  }
  ;[rules, cascade, describe] = await Promise.all([bundle('rules'), bundle('cascade'), bundle('describe')])
})

test('selector lists split only at top-level commas', () => {
  assert.deepEqual(rules.splitList('a, :is(b, c) > d, [data-x="1,2"]'), ['a', ':is(b, c) > d', '[data-x="1,2"]'])
})

test('the rightmost compound decides the index bucket', () => {
  assert.equal(rules.bucketOf('.card > .btn:hover'), '.btn')
  assert.equal(rules.bucketOf('main #save'), '#save')
  assert.equal(rules.bucketOf('ul li'), 'li')
  assert.equal(rules.bucketOf('[role=menuitem]:hover'), '*')
  assert.equal(rules.bucketOf('.hover\\:bg-primary:hover'), '.hover:bg-primary', 'Tailwind escapes are undone')
})

test('specificity follows the spec for :is, :where and :not', () => {
  assert.equal(rules.specificity('#a .b c'), 1e6 + 1e3 + 1)
  assert.equal(rules.specificity(':where(#a) .b'), 1e3)
  assert.equal(rules.specificity(':is(#a, .b) span'), 1e6 + 1)
  assert.equal(rules.specificity('.btn:not(.ghost)'), 2e3)
  assert.equal(rules.specificity('[role=menuitem]:hover'), 2e3)
})

test('a box shorthand gives each side its part', () => {
  assert.equal(cascade.sideOf('8px 14px', 'left'), '14px')
  assert.equal(cascade.sideOf('1px 2px 3px', 'left'), '2px')
  assert.equal(cascade.sideOf('var(--a) var(--b)', 'top'), 'var(--a)')
  assert.equal(cascade.sideOf('var(--pad)', 'top'), null, 'a lone var() might hold several values')
  assert.deepEqual(cascade.parts('calc(1px + 2px) var(--x, 3px) 4px'), ['calc(1px + 2px)', 'var(--x, 3px)', '4px'])
})

test('values compress to the shortest shorthand', () => {
  assert.equal(describe.compress(['8px', '8px', '8px', '8px']), '8px')
  assert.equal(describe.compress(['8px', '16px', '8px', '16px']), '8px 16px')
  assert.equal(describe.compress(['0px', 'var(--s)', '4px', 'var(--s)']), '0px var(--s) 4px')
})

test('a font shorthand yields just the longhand asked for', () => {
  const v = '600 13px/20px var(--font-body)'
  assert.equal(describe.fontPart(v, 'font-size'), '13px')
  assert.equal(describe.fontPart(v, 'line-height'), '20px')
  assert.equal(describe.fontPart(v, 'font-weight'), '600')
  assert.equal(describe.fontPart(v, 'font-family'), 'var(--font-body)')
  assert.equal(describe.fontPart('500 var(--text-sm) / 1.5 Inter', 'line-height'), '1.5')
  assert.equal(describe.fontPart('var(--font-heading)', 'font-size'), null)
})

test('Tailwind plumbing is stripped down to the token', () => {
  assert.equal(describe.unplumb('var(--tw-font-weight, var(--font-weight-medium))'), 'var(--font-weight-medium)')
  assert.equal(describe.unplumb('var(--tw-leading, var(--text-sm--line-height))'), 'var(--text-sm--line-height)')
  assert.equal(describe.unplumb('var(--radius-200)'), 'var(--radius-200)')
})

test('colours read as hex', () => {
  assert.equal(describe.hex('rgb(23, 23, 28)'), '#17171C')
  assert.equal(describe.hex('rgb(255, 255, 255)'), '#FFF')
  assert.equal(describe.hex('rgba(0, 0, 0, 0.5)'), '#00000080')
  assert.equal(describe.oklchHex('oklch(0.205 0 none)'), '#171717')
  assert.equal(describe.oklchHex('oklch(1 0 0)'), '#FFF')
})

test('labels skip utility and generated classes', () => {
  const el = (tag, cls, extra = {}) => ({ tagName: tag.toUpperCase(), id: '', classList: cls.split(' ').filter(Boolean), getAttribute: () => null, ...extra })
  assert.equal(describe.labelOf(el('button', 'relative inline-flex items-center px-3 btn-primary')), 'button.btn-primary')
  assert.equal(describe.labelOf(el('h1', 'page-title')), 'h1.page-title')
  assert.equal(describe.labelOf(el('div', 'css-1x9fqa sc-bdVaJa p-200 hover:bg-x')), 'div')
  assert.equal(describe.labelOf(el('button', '', { id: 'radix-:r5:' })), 'button')
})

/* ---------- utility classes (Tailwind's) ---------- */

const fakeEl = (classes, parentClasses = []) => ({
  classList: { contains: c => classes.includes(c) },
  parentElement: { classList: { contains: c => parentClasses.includes(c) } },
})
/* A rule in a Tailwind 3 stylesheet that sets one kind of thing, or in Tailwind 4's utilities layer. */
const style = (...props) => Object.assign([...props], { length: props.length })
const tw3 = (...props) => ({ layerName: null, sheet: { tw: true }, style: style(...props) })
const tw4 = () => ({ layerName: 'utilities', sheet: { tw: false }, style: style('padding') })

test('a utility class is the one class the rule’s last compound names, whatever comes before it', () => {
  const name = (sel, el, entry = tw3('background-color')) => rules.utilityOf(entry, sel, el)?.name ?? null
  assert.equal(name('.bg-blue-500', fakeEl(['bg-blue-500'])), 'bg-blue-500')
  assert.equal(name('.hover\\:bg-blue-600:hover', fakeEl(['hover:bg-blue-600'])), 'hover:bg-blue-600')
  assert.equal(name('.dark\\:bg-gray-800:is(.dark *)', fakeEl(['dark:bg-gray-800'])), 'dark:bg-gray-800')
  assert.equal(name('.dark\\:bg-gray-800:where(.dark, .dark *)', fakeEl(['dark:bg-gray-800'])), 'dark:bg-gray-800')
  assert.equal(name('.group:hover .group-hover\\:bg-x', fakeEl(['group-hover:bg-x'])), 'group-hover:bg-x')
  assert.equal(name('.group\\/item:hover .group-hover\\/item\\:bg-x', fakeEl(['group-hover/item:bg-x'])), 'group-hover/item:bg-x')
  assert.equal(name('.peer:checked ~ .peer-checked\\:bg-x', fakeEl(['peer-checked:bg-x'])), 'peer-checked:bg-x')
  assert.equal(name('#app .tw-bg-blue-500', fakeEl(['tw-bg-blue-500'])), 'tw-bg-blue-500')
  assert.equal(name('.\\!px-2', fakeEl(['!px-2'])), '!px-2')
  assert.equal(name('.-mt-2', fakeEl(['-mt-2'])), '-mt-2')
  assert.equal(name('.bg-blue-500\\/50', fakeEl(['bg-blue-500/50'])), 'bg-blue-500/50')
  assert.equal(name('.bg-\\[\\#004ce6\\]', fakeEl(['bg-[#004ce6]'])), 'bg-[#004ce6]')
  assert.equal(name('.data-\\[state\\=open\\]\\:bg-x[data-state="open"]', fakeEl(['data-[state=open]:bg-x'])), 'data-[state=open]:bg-x')
  assert.equal(name('.\\32 xl\\:p-4', fakeEl(['2xl:p-4'])), '2xl:p-4')
  /* Nesting, resolved: the parent comes wrapped in :is(). */
  assert.equal(name(':is(.hover\\:bg-x):hover', fakeEl(['hover:bg-x'])), 'hover:bg-x')
  /* Not on the element: not its class. Two classes: a component's rule. */
  assert.equal(name('.bg-blue-500', fakeEl(['other'])), null)
  assert.equal(name('.btn.btn-primary', fakeEl(['btn', 'btn-primary'])), null)
})

test('a rule that styles children gives the parent’s class', () => {
  const u = (sel, entry = tw3('margin-top', 'margin-bottom')) => rules.utilityOf(entry, sel, fakeEl([], ['space-y-6', '*:p-2']))
  assert.deepEqual(u('.space-y-6 > :not([hidden]) ~ :not([hidden])'), { name: 'space-y-6', where: 'parent' })
  assert.deepEqual(u(':where(.space-y-6 > :not(:last-child))', tw4()), { name: 'space-y-6', where: 'parent' })
  assert.deepEqual(u('.\\*\\:p-2 > *', tw3('padding')), { name: '*:p-2', where: 'parent' })
  assert.equal(u('.other > *'), null)
})

test('only utility rules count: one kind of thing in Tailwind 3, the utilities layer in Tailwind 4', () => {
  const el = fakeEl(['x', 'Card_box__a1b2c', '_a1b2c', 'css-1x2y3z'])
  assert.ok(rules.utilityOf(tw3('padding-left', 'padding-right'), '.x', el))
  assert.ok(rules.utilityOf(tw3('font-family', 'font-size', 'line-height', 'font-weight'), '.x', el), 'a type class of the project’s own')
  assert.ok(rules.utilityOf(tw3('--tw-gradient-from', '--tw-gradient-stops'), '.x', el), 'only Tailwind’s variables')
  assert.equal(rules.utilityOf(tw3('background-color', 'padding-left', 'color'), '.x', el), null, 'a component (@apply, daisyUI)')
  assert.equal(rules.utilityOf({ layerName: null, sheet: { tw: false }, style: style('padding') }, '.x', el), null, 'not Tailwind’s stylesheet')
  assert.equal(rules.utilityOf({ layerName: 'components', sheet: { tw: false }, style: style('padding') }, '.x', el), null)
  assert.ok(rules.utilityOf({ layerName: 'tailwind.utilities', sheet: { tw: false }, style: style('padding') }, '.x', el))
  for (const c of ['Card_box__a1b2c', '_a1b2c', 'css-1x2y3z']) assert.equal(rules.utilityOf(tw3('padding'), `.${c}`, el), null, c)
})

test('a typed-in value is told from a theme one, past variants and before an opacity', () => {
  for (const n of ['bg-[#004ce6]', 'p-[13px]', 'bg-[#004CE6]/10', 'md:w-[calc(100%-2rem)]', 'bg-(--brand)', '[mask-type:luminance]', 'hover:!text-[13px]'])
    assert.ok(rules.isArbitrary(n), n)
  for (const n of ['bg-blue-500', 'bg-blue-500/50', 'bg-blue-500/[.37]', 'data-[state=open]:bg-blue-500', 'supports-[display:grid]:grid', '[&>svg]:size-4', '-mt-2', '!px-2', 'px-2!'])
    assert.ok(!rules.isArbitrary(n), n)
})

test('rules for elements, not classes, are defaults', () => {
  assert.ok(rules.isBase('*'))
  assert.ok(rules.isBase('button'))
  assert.ok(rules.isBase('[type="button"]'))
  assert.ok(!rules.isBase('.px-3'))
  assert.ok(!rules.isBase('#save'))
  assert.ok(!rules.isBase('button.btn'))
})
