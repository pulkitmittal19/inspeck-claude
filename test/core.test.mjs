/* widget/src/core is shared by every Inspeck widget: the notes widget on localhost and the comments widget on a
 * live site. It only reads the page (picking, addresses, finding things again), so both pick and record an element
 * identically. These checks keep it that way: nothing in core may reach the local server, Claude, storage or the
 * network, or import anything from outside core. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(import.meta.dirname, '..', 'widget', 'src', 'core')
const files = readdirSync(dir).filter(f => f.endsWith('.ts'))

test('core holds the shared page-reading modules', () => {
  for (const name of ['address', 'area', 'dom', 'label', 'pick', 'refind', 'selector', 'transient']) {
    assert.ok(files.includes(`${name}.ts`), `core/${name}.ts`)
  }
})

test('core imports only from core', () => {
  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8')
    for (const [, from] of src.matchAll(/(?:^|\n)\s*(?:import|export)[^'"\n]*?from\s+['"]([^'"]+)['"]/g)) {
      assert.match(from, /^\.\/[\w-]+$/, `core/${f} imports '${from}': core may only import its own files`)
    }
    assert.doesNotMatch(src, /\bimport\s*\(/, `core/${f} loads a module at run time`)
  }
})

test('core never reaches the server, Claude, storage or the network', () => {
  const banned = [
    [/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/, 'the network'],
    [/localStorage|sessionStorage|indexedDB|document\.cookie/, 'storage'],
    [/__INSPECK__|127\.0\.0\.1|localhost|4848|x-inspeck/, 'the local Inspeck server'],
    [/\bClaude\b/, 'Claude'],
  ]
  for (const f of files) {
    const code = readFileSync(join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
    for (const [re, what] of banned) assert.doesNotMatch(code, re, `core/${f} touches ${what}`)
  }
})
