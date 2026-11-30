/* You, in this browser: a random id (what really tells two Priyas apart), a secret that proves a message is
 * yours, and the name you typed the first time you commented. Kept in this browser only, never asked for again. */
import { h } from '../core/dom'
import { local } from './env'
import { newId, type Me } from './store'

export function loadMe(): Me {
  try {
    const saved = JSON.parse(local.get('me') ?? 'null') as Me | null
    if (saved?.id && saved.secret) return saved
  } catch { /* start fresh */ }
  const me: Me = { id: newId(), secret: newId() + newId(), name: '' }
  local.set('me', JSON.stringify(me))
  return me
}

export function saveName(me: Me, name: string): void {
  me.name = name.trim().slice(0, 60)
  local.set('me', JSON.stringify(me))
}

/** Two letters for an avatar: "Priya Sharma" → "PS", "sam" → "S". */
export const initials = (name: string): string =>
  name.trim().split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase() || '?'

/** A steady colour per person, from their id: muted, never the pink kept for what's active. */
const COLORS = ['#5b6cf0', '#0f9b8e', '#c77a12', '#8b5cf6', '#2f7dd1', '#b4537a', '#4d7c0f', '#64748b']
export function colorOf(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return COLORS[h % COLORS.length]
}

/** Initials, trimmed to their capital height so they sit in the exact centre of whatever round thing holds them. */
export const letters = (name: string): HTMLElement => h('span', { class: 'ini' }, initials(name))

/** Someone's avatar: one size everywhere (24), their colour, their initials. */
export const avatar = (id: string, name: string): HTMLElement =>
  h('span', { class: 'av', style: `background:${colorOf(id)}`, 'aria-hidden': 'true' }, letters(name))
