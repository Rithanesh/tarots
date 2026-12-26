import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

// scrypt (memory-hard, built into Node). PIN is a UI lock only: the database is not encrypted.
const N = 16384, R = 8, P = 1, KEYLEN = 32

export function hashPin(pin: string): string {
  const salt = randomBytes(16)
  const key = scryptSync(pin, salt, KEYLEN, { N, r: R, p: P })
  return `scrypt$${N}$${salt.toString('base64')}$${key.toString('base64')}`
}

export function verifyPin(pin: string, stored: string): boolean {
  const [alg, n, saltB64, keyB64] = stored.split('$')
  if (alg !== 'scrypt' || !n || !saltB64 || !keyB64) return false
  const expected = Buffer.from(keyB64, 'base64')
  const actual = scryptSync(pin, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: R, p: P })
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
