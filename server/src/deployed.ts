/* Where a project is deployed: the addresses its host reported to GitHub, then what its own files say.
 * Used only when the person asks Claude to set up live comments; Claude checks each address and asks before
 * switching one on. A guess is marked as a guess, and an address that looks like the real site for customers
 * (a custom domain, the production deploy) is marked so Claude can warn. */
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { originOf } from './cloud.js'

export interface Found { address: string; from: string; production: boolean; guess?: true }

/** An address whose name says it's for testing (staging.app.com, app-preview.web.app): never the customers' site. */
const testing = (origin: string) => /(^|[.-])(staging|stage|stg|preview|dev|develop|test|testing|qa|uat|sandbox|beta)([.-]|$)/i.test(new URL(origin).hostname)

const read = (root: string, file: string): string | null => { try { return readFileSync(join(root, file), 'utf8') } catch { return null } }
const json = <T>(root: string, file: string): T | null => { try { return JSON.parse(read(root, file) ?? 'null') } catch { return null } }

function run(cmd: string, args: string[], cwd: string): Promise<string | null> {
  return new Promise(ok => execFile(cmd, args, { cwd, timeout: 6000, encoding: 'utf8' }, (err, out) => ok(err ? null : out)))
}

/** owner/repo of the GitHub remote, if there is one. */
async function githubRepo(root: string): Promise<string | null> {
  const url = (await run('git', ['remote', 'get-url', 'origin'], root))?.trim() ?? ''
  return /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(url)?.[1] ?? null
}

/** The addresses hosts (Vercel, Netlify, Cloudflare Pages, GitHub Pages…) reported on the repo's latest deploys. */
async function fromGitHub(root: string): Promise<Found[]> {
  const repo = await githubRepo(root)
  if (!repo) return []
  type Deploy = { environment: string; statuses_url: string }
  type Status = { state: string; environment_url?: string; target_url?: string }
  /* A public repo answers without signing in; a private one through the gh command, when it's set up. */
  const get = async <T>(path: string): Promise<T | null> => {
    try {
      const r = await fetch(`https://api.github.com/${path}`, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(6000) })
      if (r.ok) return await r.json() as T
    } catch { /* try gh */ }
    const out = await run('gh', ['api', path], root)
    try { return out ? JSON.parse(out) as T : null } catch { return null }
  }
  const deploys = await get<Deploy[]>(`repos/${repo}/deployments?per_page=20`) ?? []
  const found = new Map<string, Found>()
  for (const d of deploys) {
    if (found.size >= 6) break
    const statuses = await get<Status[]>(d.statuses_url.replace('https://api.github.com/', '')) ?? []
    const url = statuses.find(s => s.state === 'success' && (s.environment_url || s.target_url))
    const origin = url && originOf(url.environment_url || url.target_url!)
    if (!origin || found.has(origin) || /github\.com$/.test(new URL(origin).host)) continue
    found.set(origin, { address: origin, from: `GitHub deployment (${d.environment})`, production: /prod/i.test(d.environment) && !testing(origin) })
  }
  return [...found.values()]
}

/** What the project's own files name. */
function fromFiles(root: string): Found[] {
  const out: Found[] = []
  const add = (address: string | null | undefined, from: string, production: boolean, guess?: true) => {
    const origin = address && originOf(address.trim())
    if (origin && !out.some(f => f.address === origin)) out.push({ address: origin, from, production: production && !testing(origin), ...(guess ? { guess } : {}) })
  }
  for (const f of ['CNAME', 'public/CNAME', 'static/CNAME', 'docs/CNAME']) add(read(root, f)?.split('\n')[0], f, true)
  add(json<{ homepage?: string }>(root, 'package.json')?.homepage, 'package.json homepage', true)
  const firebase = json<{ projects?: { default?: string } }>(root, '.firebaserc')?.projects?.default
  if (firebase) add(`https://${firebase}.web.app`, '.firebaserc', true, true)
  const vercel = json<{ projectName?: string }>(root, '.vercel/project.json')?.projectName
  if (vercel) add(`https://${vercel}.vercel.app`, '.vercel/project.json', true, true)
  const wrangler = read(root, 'wrangler.toml') ?? read(root, 'wrangler.jsonc') ?? read(root, 'wrangler.json') ?? ''
  for (const m of wrangler.matchAll(/pattern["']?\s*[:=]\s*["']([^"'*/]+)/g)) add(m[1], 'wrangler config', true)
  return out
}

/** Every address found, the host's own reports first. */
export async function findDeployed(root: string): Promise<Found[]> {
  const all = [...await fromGitHub(root), ...fromFiles(root)]
  return all.filter((f, i) => all.findIndex(x => x.address === f.address) === i)
}
