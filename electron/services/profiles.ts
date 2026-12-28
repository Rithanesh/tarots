import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { openDb, migrate, CATALOG_MIGRATIONS, type Db } from './db'
import { seedAndLoadContent, type Content } from './content'
import { ProfileSession } from './profileSession'
import { hashPin, verifyPin } from './pin'
import { PROFILE_NAME, PinSchema } from '@shared/schemas'
import type { ProfileSummary } from '@shared/types'
import type { RandomInt } from '@shared/engine/rng'

export const UNDO_WINDOW_MS = 30_000
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

interface ProfileRow { id: string; name: string; avatar: string; description: string; pin_hash: string | null; created_at: number; last_active: number | null; deleted_at: number | null }

export class ProfileManager {
  readonly catalog: Db
  readonly content: Content
  private session: ProfileSession | null = null
  private failures = new Map<string, { count: number; until: number }>()

  constructor(readonly rootDir: string, private opts: { now?: () => number; rnd?: RandomInt } = {}) {
    mkdirSync(join(rootDir, 'profiles'), { recursive: true })
    const path = join(rootDir, 'catalog.db')
    this.catalog = openDb(path)
    migrate(this.catalog, path, CATALOG_MIGRATIONS)
    this.content = seedAndLoadContent(this.catalog)
    this.purgeExpired()
  }
  private now(): number { return this.opts.now?.() ?? Date.now() }

  profileDir(id: string): string {
    if (!ID_RE.test(id)) throw new Error('Invalid profile id')
    return join(this.rootDir, 'profiles', id)
  }

  list(): ProfileSummary[] {
    const rows = this.catalog.prepare('SELECT * FROM profiles WHERE deleted_at IS NULL ORDER BY COALESCE(last_active, created_at) DESC').all() as ProfileRow[]
    return rows.map((r) => this.summary(r))
  }
  private summary(r: ProfileRow): ProfileSummary {
    let readingCount = 0
    if (this.session?.profileId === r.id && !this.session.isClosed) readingCount = this.session.readingCount()
    else {
      const p = join(this.profileDir(r.id), 'profile.db')
      if (existsSync(p)) {
        const s = new ProfileSession(r.id, p, this.content, this.opts.rnd)
        try { readingCount = s.readingCount() } finally { s.close() }
      }
    }
    return { id: r.id, name: r.name, avatar: r.avatar, description: r.description, hasPin: !!r.pin_hash, createdAt: r.created_at, lastActive: r.last_active, readingCount }
  }

  create(input: { name: string; avatar?: string; description?: string; pin?: string }): ProfileSummary {
    const name = PROFILE_NAME.parse(input.name)
    const pin = input.pin ? PinSchema.parse(input.pin) : null
    const id = randomUUID()
    mkdirSync(this.profileDir(id), { recursive: true })
    // Create + migrate the profile DB up front so the folder is always consistent.
    new ProfileSession(id, join(this.profileDir(id), 'profile.db'), this.content, this.opts.rnd).close()
    this.catalog.prepare('INSERT INTO profiles (id, name, avatar, description, pin_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, name, (input.avatar ?? '🌙').slice(0, 8), (input.description ?? '').slice(0, 200), pin ? hashPin(pin) : null, this.now())
    return this.summary(this.row(id))
  }

  update(id: string, input: { name?: string; avatar?: string; description?: string; pin?: string | null; currentPin?: string }): ProfileSummary {
    const r = this.row(id)
    if (r.pin_hash) this.checkPin(r, input.currentPin)
    const name = input.name !== undefined ? PROFILE_NAME.parse(input.name) : r.name
    let pinHash = r.pin_hash
    if (input.pin === null) pinHash = null
    else if (typeof input.pin === 'string') pinHash = hashPin(PinSchema.parse(input.pin))
    this.catalog.prepare('UPDATE profiles SET name = ?, avatar = ?, description = ?, pin_hash = ? WHERE id = ?')
      .run(name, (input.avatar ?? r.avatar).slice(0, 8), (input.description ?? r.description).slice(0, 200), pinHash, id)
    return this.summary(this.row(id))
  }

  private row(id: string): ProfileRow {
    const r = this.catalog.prepare('SELECT * FROM profiles WHERE id = ? AND deleted_at IS NULL').get(id) as ProfileRow | undefined
    if (!r) throw new Error('Profile not found')
    return r
  }

  private checkPin(r: ProfileRow, pin?: string): void {
    if (!r.pin_hash) return
    const f = this.failures.get(r.id)
    if (f && f.until > this.now()) throw new Error('Too many attempts. Try again in a moment.')
    if (!pin || !verifyPin(pin, r.pin_hash)) {
      const count = (f?.count ?? 0) + 1
      this.failures.set(r.id, { count, until: count >= 5 ? this.now() + Math.min(60_000, 2_000 * 2 ** (count - 5)) : 0 })
      throw new Error('Incorrect PIN')
    }
    this.failures.delete(r.id)
  }

  /** Opens a profile. Any previously open profile is closed first (callers cancel jobs / reset AI chat before this). */
  open(id: string, pin?: string): ProfileSession {
    const r = this.row(id)
    this.checkPin(r, pin)
    this.closeCurrent()
    this.session = new ProfileSession(id, join(this.profileDir(id), 'profile.db'), this.content, this.opts.rnd)
    this.catalog.prepare('UPDATE profiles SET last_active = ? WHERE id = ?').run(this.now(), id)
    return this.session
  }
  closeCurrent(): void { this.session?.close(); this.session = null }
  get current(): ProfileSession | null { return this.session && !this.session.isClosed ? this.session : null }
  requireSession(): ProfileSession {
    const s = this.current
    if (!s) throw new Error('No profile is open')
    return s
  }

  /** Soft delete: folder moves to .trash and can be restored for a short window. */
  delete(id: string, pin?: string): { undoUntil: number } {
    const r = this.row(id)
    this.checkPin(r, pin)
    if (this.session?.profileId === id) this.closeCurrent()
    const trash = join(this.rootDir, 'profiles', '.trash')
    mkdirSync(trash, { recursive: true })
    const at = this.now()
    renameSync(this.profileDir(id), join(trash, id))
    this.catalog.prepare('UPDATE profiles SET deleted_at = ? WHERE id = ?').run(at, id)
    return { undoUntil: at + UNDO_WINDOW_MS }
  }

  undoDelete(id: string): ProfileSummary {
    if (!ID_RE.test(id)) throw new Error('Invalid profile id')
    const r = this.catalog.prepare('SELECT * FROM profiles WHERE id = ? AND deleted_at IS NOT NULL').get(id) as ProfileRow | undefined
    if (!r || this.now() - (r.deleted_at as number) > UNDO_WINDOW_MS) throw new Error('Undo window has passed')
    renameSync(join(this.rootDir, 'profiles', '.trash', id), this.profileDir(id))
    this.catalog.prepare('UPDATE profiles SET deleted_at = NULL WHERE id = ?').run(id)
    return this.summary(this.row(id))
  }

  /** Permanently removes deleted profiles whose undo window ended. */
  purgeExpired(): number {
    const rows = this.catalog.prepare('SELECT id, deleted_at FROM profiles WHERE deleted_at IS NOT NULL').all() as { id: string; deleted_at: number }[]
    let n = 0
    for (const r of rows) {
      if (!ID_RE.test(r.id)) continue
      if (this.now() - r.deleted_at > UNDO_WINDOW_MS) {
        rmSync(join(this.rootDir, 'profiles', '.trash', r.id), { recursive: true, force: true })
        this.catalog.prepare('DELETE FROM profiles WHERE id = ?').run(r.id)
        n++
      }
    }
    const trash = join(this.rootDir, 'profiles', '.trash')
    if (existsSync(trash)) for (const f of readdirSync(trash)) if (ID_RE.test(f) && !rows.some((r) => r.id === f)) rmSync(join(trash, f), { recursive: true, force: true })
    return n
  }

  close(): void { this.closeCurrent(); this.catalog.close() }
}
