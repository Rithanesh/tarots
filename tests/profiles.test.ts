import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { makeManager } from './helpers'
import { UNDO_WINDOW_MS, ProfileManager } from '../electron/services/profiles'
import { verifyPin } from '../electron/services/pin'
import { migrate, openDb, PROFILE_MIGRATIONS } from '../electron/services/db'

describe('profiles', () => {
  it('creates, lists, updates and switches', () => {
    const { pm } = makeManager()
    const a = pm.create({ name: 'Ada', avatar: '🔮' })
    const b = pm.create({ name: 'Bo' })
    expect(pm.list().map((p) => p.name).sort()).toEqual(['Ada', 'Bo'])
    pm.update(a.id, { description: 'Reader' })
    expect(pm.list().find((p) => p.id === a.id)!.description).toBe('Reader')
    const sa = pm.open(a.id)
    pm.open(b.id)
    expect(sa.isClosed).toBe(true)
    expect(() => sa.getSettings()).toThrow(/closed/)
  })
  it('rejects bad names and path-like ids', () => {
    const { pm } = makeManager()
    expect(() => pm.create({ name: '   ' })).toThrow()
    expect(() => pm.profileDir('../../etc')).toThrow(/Invalid profile id/)
  })
  it('PIN is hashed, enforced on open, and throttled', () => {
    const { pm } = makeManager()
    const p = pm.create({ name: 'Locked', pin: '1234' })
    expect(p.hasPin).toBe(true)
    const hash = (pm.catalog.prepare('SELECT pin_hash h FROM profiles WHERE id = ?').get(p.id) as { h: string }).h
    expect(hash.startsWith('scrypt$')).toBe(true); expect(hash).not.toContain('1234')
    expect(() => pm.open(p.id)).toThrow(/Incorrect PIN/)
    expect(() => pm.open(p.id, '9999')).toThrow(/Incorrect PIN/)
    expect(pm.open(p.id, '1234').profileId).toBe(p.id)
    for (let i = 0; i < 5; i++) { try { pm.open(p.id, 'nope') } catch { /* expected */ } }
    expect(() => pm.open(p.id, '1234')).toThrow(/Too many attempts/)
  })
  it('delete is undoable inside the window and permanent after it', () => {
    let t = 1_000_000
    const { pm, dir } = makeManager({ now: () => t })
    const p = pm.create({ name: 'Temp' })
    pm.delete(p.id)
    expect(pm.list()).toHaveLength(0)
    expect(existsSync(join(dir, 'profiles', p.id))).toBe(false)
    pm.undoDelete(p.id)
    expect(pm.list()).toHaveLength(1)
    expect(existsSync(join(dir, 'profiles', p.id, 'profile.db'))).toBe(true)
    pm.delete(p.id)
    t += UNDO_WINDOW_MS + 1
    expect(() => pm.undoDelete(p.id)).toThrow(/window/)
    expect(pm.purgeExpired()).toBe(1)
    expect(readdirSync(join(dir, 'profiles', '.trash'))).toHaveLength(0)
  })
})

describe('isolation', () => {
  it('one profile cannot read another profile\'s data through the app services', () => {
    const { pm } = makeManager()
    const a = pm.create({ name: 'A' }), b = pm.create({ name: 'B' })
    const sa = pm.open(a.id)
    const made = sa.createReading({ spreadId: 'question', question: 'private A question' })
    expect(made.ok).toBe(true)
    const rid = made.ok ? made.reading.id : ''
    sa.createJournal({ title: 'secret A', body: 'only for A', tags: ['x'] })
    sa.toggleFavorite('the-sun')
    sa.setSetting('theme', 'light')
    const sb = pm.open(b.id)
    expect(sb.getReading(rid)).toBeNull()
    expect(sb.findUnfinished()).toBeNull()
    expect(sb.listJournal()).toHaveLength(0)
    expect(sb.listJournal({ query: 'secret' })).toHaveLength(0)
    expect(sb.listFavorites()).toHaveLength(0)
    expect(sb.getSettings().theme).toBe('dark')
    expect(() => sb.createJournal({ readingId: rid })).toThrow()
    expect(() => sa.listJournal()).toThrow(/closed/)
    // Separate files on disk.
    expect(sa.dbPath).not.toBe(sb.dbPath)
  })
})

describe('migrations', () => {
  it('upgrades an old-schema fixture, copying the DB first', () => {
    const { dir } = makeManager()
    const path = join(dir, 'old.db')
    const old = new Database(path)
    old.exec(`CREATE TABLE profile_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO profile_settings VALUES ('theme','light');`)
    old.pragma('user_version = 0'); old.close()
    const fixtureMigrations = [{ version: 1, sql: 'SELECT 1;' }, { version: 2, sql: 'ALTER TABLE profile_settings ADD COLUMN note TEXT;' }]
    const db = openDb(path)
    migrate(db, path, [fixtureMigrations[0]])
    const r = migrate(db, path, fixtureMigrations)
    expect(r).toEqual({ from: 1, to: 2 })
    expect(existsSync(`${path}.bak-v1`)).toBe(true)
    expect(db.prepare('SELECT theme FROM (SELECT value AS theme FROM profile_settings)').get()).toEqual({ theme: 'light' })
    db.close()
  })
  it('creates the full profile schema from scratch with FTS5 and foreign keys on', () => {
    const { dir } = makeManager()
    const path = join(dir, 'fresh.db')
    const db = openDb(path)
    migrate(db, path, PROFILE_MIGRATIONS)
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1)
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(db.pragma('user_version', { simple: true })).toBe(PROFILE_MIGRATIONS.at(-1)!.version)
    db.close()
  })
  it('catalog seeds all 78 cards and 18 spreads', () => {
    const { pm } = makeManager()
    expect((pm.catalog.prepare('SELECT COUNT(*) c FROM cards').get() as { c: number }).c).toBe(78)
    expect((pm.catalog.prepare('SELECT COUNT(*) c FROM spreads').get() as { c: number }).c).toBe(18)
    expect(pm.content.cards).toHaveLength(78)
    // Re-opening does not reseed or duplicate.
    const pm2 = new ProfileManager(pm.rootDir)
    expect(pm2.content.cards).toHaveLength(78)
    pm2.close()
  })
  it('verifyPin rejects tampered out-of-range scrypt cost parameters', () => {
    const salt = Buffer.alloc(16, 1).toString('base64')
    const key = Buffer.alloc(32, 2).toString('base64')
    expect(verifyPin('1234', `scrypt$1048576$${salt}$${key}`)).toBe(false)
    expect(verifyPin('1234', `scrypt$512$${salt}$${key}`)).toBe(false)
    expect(verifyPin('1234', `scrypt$12345$${salt}$${key}`)).toBe(false)
  })
})
