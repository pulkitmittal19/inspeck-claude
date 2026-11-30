import { readFileSync } from 'node:fs'
import { defineConfig } from 'tsup'
import type { Plugin } from 'esbuild'

/* The widget's stylesheet is a long, commented template string; shipped as written, its comments and
   indentation cost a few KB. Built, they're dropped: comments out, each run of space down to one. */
const lightCss: Plugin = {
  name: 'light-css',
  setup(build) {
    build.onLoad({ filter: /widget[\\/]src[\\/]styles\.ts$/ }, args => {
      const src = readFileSync(args.path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      return { contents: src.replace(/`([\s\S]*?)`/g, (_, css: string) => '`' + css.replace(/\s+/g, ' ').replace(/ ?([{};,>]) ?/g, '$1').replace(/: /g, ':').trim() + '`'), loader: 'ts' }
    })
  },
}

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

/* Two self-contained files, both committed to the repo. Claude Code installs a
   plugin by copying it from GitHub and never runs npm install, so each has to
   carry its dependencies inside it. */
export default defineConfig([
  /* The server Claude Code starts with each session. Node is the only requirement. */
  {
    entry: { inspeck: 'server/src/index.ts' },
    outDir: 'server/dist',
    format: ['esm'],
    outExtension: () => ({ js: '.mjs' }),
    platform: 'node',
    target: 'node20',
    noExternal: [/.*/],
    /* One file: Claude Code copies the plugin as it is, so a split-off chunk would be left behind. */
    splitting: false,
    clean: ['inspeck.mjs'],
    define: { __INSPECK_VERSION__: JSON.stringify(version) },
    /* Some bundled dependencies still call require(); give them one. */
    banner: { js: "import { createRequire as __inspeckRequire } from 'node:module'; const require = __inspeckRequire(import.meta.url);" },
  },
  /* The widget a page loads with one <script> tag, served by the server above. */
  {
    /* Settings › Comments on your live site is its own small file, loaded only when that page opens. */
    entry: { inspeck: 'widget/src/index.ts', 'inspeck-sites': 'widget/src/sites.ts' },
    esbuildPlugins: [lightCss],
    outDir: 'server/dist/widget',
    format: ['iife'],
    outExtension: () => ({ js: '.js' }),
    platform: 'browser',
    target: ['chrome120', 'safari16'],
    minify: true,
    clean: true,
    define: { __INSPECK_VERSION__: JSON.stringify(version) },
  },
  /* The live widget: comments on a deployed site. Served from Inspeck's comment service, never by the plugin, and
     never named inspeck.js (that name is the notes widget's: pages and `inspeck init` look for it). */
  {
    entry: { live: 'widget/src/live/index.ts' },
    outDir: 'cloud/public',
    format: ['iife'],
    outExtension: () => ({ js: '.js' }),
    platform: 'browser',
    target: ['chrome120', 'safari16'],
    minify: true,
    clean: ['live.js'],
    define: { __INSPECK_VERSION__: JSON.stringify(version) },
  },
  /* The npm package `inspeck`: a Vite plugin that adds the widget's script tag
     in development. Both module formats, for ESM and CommonJS Vite configs. */
  {
    entry: { vite: 'packages/inspeck/src/vite.ts' },
    outDir: 'packages/inspeck/dist',
    format: ['esm', 'cjs'],
    outExtension: ({ format }) => ({ js: format === 'cjs' ? '.cjs' : '.js' }),
    platform: 'node',
    target: 'node20',
    clean: ['vite.js', 'vite.cjs'],
  },
  /* `npx inspeck init`: the command, and its parts on their own for the tests. */
  {
    entry: { bin: 'packages/inspeck/src/bin.ts', cli: 'packages/inspeck/src/cli.ts' },
    outDir: 'packages/inspeck/dist',
    format: ['esm'],
    outExtension: () => ({ js: '.js' }),
    platform: 'node',
    target: 'node20',
    splitting: false,
  },
])
