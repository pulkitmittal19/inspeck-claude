/* Small helpers for ids, keys and comparing secrets. */

const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** A random id with `bytes` of randomness (16 = 128 bits: unguessable). */
export const randomId = (bytes = 16): string => b64url(crypto.getRandomValues(new Uint8Array(bytes)))

export const newId = (): string => crypto.randomUUID()

/** sha-256 of a secret, hex. Only hashes are kept, never a secret itself. */
export async function hash(secret: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)))
  return [...d].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** Equal, compared without stopping at the first difference. */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}
