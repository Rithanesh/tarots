import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { z } from 'zod'
import { PROFILE_MIGRATIONS, migrate, openDb } from './db'
import type { ProfileManager } from './profiles'
import type { ProfileSummary } from '@shared/types'

export const APP_ID = 'tarot-desktop'
export const CURRENT_SCHEMA = PROFILE_MIGRATIONS[PROFILE_MIGRATIONS.length - 1].version
const ManifestSchema = z.object({
  app: z.literal(APP_ID), appVersion: z.string(), schemaVersion: z.number().int().min(1), createdAt: z.number(),
  profile: z.object({ name: z.string().min(1).max(40), avatar: z.string().max(8), description: z.string().max(200) }),
  files: z.array(z.object({ name: z.string(), sha256: z.string().length(64) }))
})
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
/** Only these entry names are allowed in a backup. Anything else (traversal, absolute paths, odd names) is rejected. */
const SAFE_ENTRY = /^(manifest\.json|profile\.db|attachments\/[A-Za-z0-9._-]{1,100})$/

export async function backupCurrentProfile(pm: ProfileManager, destPath: string, appVersion: string): Promise<void> {
  const s = pm.requireSession()
  const meta = pm.catalog.prepare('SELECT name, avatar, description FROM profiles WHERE id = ?').get(s.profileId) as { name: string; avatar: string; description: string }
  const tmp = mkdtempSync(join(tmpdir(), 'tarot-backup-'))
  try {
    const copy = join(tmp, 'profile.db')
    await s.db.backup(copy) // consistent snapshot even while WAL is active
    const db = readFileSync(copy)
    const manifest = { app: APP_ID, appVersion, schemaVersion: CURRENT_SCHEMA, createdAt: Date.now(), profile: meta, files: [{ name: 'profile.db', sha256: sha(db) }] }
    const zip = zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest, null, 1)), 'profile.db': db }, { level: 6 })
    writeFileSync(destPath, zip)
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

const MAX_BACKUP_UNCOMPRESSED = 250 * 1024 * 1024

/** Restores into a NEW profile. An existing profile is never overwritten. */
export function restoreProfile(pm: ProfileManager, zipPath: string): ProfileSummary {
  let totalUncompressed = 0
  const entries = unzipSync(new Uint8Array(readFileSync(zipPath)), {
    filter: (file) => {
      if (!SAFE_ENTRY.test(file.name) || file.name.includes('..')) throw new Error(`Backup contains an unsafe entry: ${file.name}`)
      totalUncompressed += file.originalSize
      if (totalUncompressed > MAX_BACKUP_UNCOMPRESSED) throw new Error('Backup exceeds maximum allowed extracted size')
      return true
    }
  })
  for (const name of Object.keys(entries)) if (!SAFE_ENTRY.test(name) || name.includes('..')) throw new Error(`Backup contains an unsafe entry: ${name}`)
  if (!entries['manifest.json'] || !entries['profile.db']) throw new Error('Backup is missing required files')
  const manifest = ManifestSchema.parse(JSON.parse(Buffer.from(entries['manifest.json']).toString('utf8')))
  if (manifest.schemaVersion > CURRENT_SCHEMA) throw new Error('This backup was made by a newer version of the app')
  for (const f of manifest.files) { const data = entries[f.name]; if (!data || sha(data) !== f.sha256) throw new Error(`Backup integrity check failed for ${f.name}`) }
  const names = new Set(pm.list().map((p) => p.name))
  let name = manifest.profile.name
  if (names.has(name)) name = `${name.slice(0, 29)} (restored)`
  const p = pm.create({ name, avatar: manifest.profile.avatar, description: manifest.profile.description })
  const dest = join(pm.profileDir(p.id), 'profile.db')
  try {
    for (const ext of ['', '-wal', '-shm']) rmSync(dest + ext, { force: true })
    writeFileSync(dest, entries['profile.db'])
    const db = openDb(dest)
    try {
      const ok = db.pragma('integrity_check', { simple: true })
      if (ok !== 'ok') throw new Error('Backup database failed integrity check')
      migrate(db, dest, PROFILE_MIGRATIONS)
      db.pragma('wal_checkpoint(TRUNCATE)')
    } finally { db.close() }
    if (existsSync(join(pm.profileDir(p.id), 'attachments')) === false) mkdirSync(join(pm.profileDir(p.id), 'attachments'), { recursive: true })
    for (const [n, data] of Object.entries(entries)) if (n.startsWith('attachments/')) writeFileSync(join(pm.profileDir(p.id), n), data)
  } catch (e) {
    pm.delete(p.id); pm.purgeExpired()
    throw e
  }
  return pm.list().find((x) => x.id === p.id)!
}
