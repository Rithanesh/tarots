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
  const cost = Number(n)
  // Guard against tampered cost parameters causing excessive CPU/memory usage.
  if (!Number.isInteger(cost) || cost < 1024 || cost > 65536 || (cost & (cost - 1)) !== 0) return false
  const salt = Buffer.from(saltB64, 'base64')
  const expected = Buffer.from(keyB64, 'base64')
  if (salt.length < 8 || salt.length > 64 || expected.length !== KEYLEN) return false
  const actual = scryptSync(pin, salt, expected.length, { N: cost, r: R, p: P })
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
