import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { makeManager, tmpDir } from './helpers'
import { backupCurrentProfile, restoreProfile } from '../electron/services/backup'
import { readingToHtml, readingToMarkdown } from '@shared/export'

function seeded() {
  const { pm } = makeManager()
  const p = pm.create({ name: 'Source', avatar: '🔮' })
  const s = pm.open(p.id)
  const c = s.createReading({ spreadId: 'love', question: 'Backup me' }); if (!c.ok) throw new Error()
  const id = c.reading.id
  s.shuffle(id); for (let i = 0; i < 5; i++) s.pick(id, i); s.revealAll(id); s.interpret(id); s.save(id)
  s.createJournal({ title: 'Kept', body: 'journal body', tags: ['a'], readingId: id })
  s.toggleFavorite('the-star'); s.setSetting('theme', 'light')
  return { pm, s, id }
}

describe('backup and restore', () => {
  it('backup then restore gives identical data in a new profile', async () => {
    const { pm, s, id } = seeded()
    const zip = join(tmpDir(), 'b.zip')
    await backupCurrentProfile(pm, zip, '0.1.0')
    const before = { reading: s.getReading(id), journal: s.listJournal(), fav: s.listFavorites(), settings: s.getSettings() }
    const restored = restoreProfile(pm, zip)
    expect(restored.name).toBe('Source (restored)'); expect(pm.list()).toHaveLength(2)
    const r = pm.open(restored.id)
    expect(r.getReading(id)).toEqual(before.reading)
    expect(r.listJournal()).toEqual(before.journal)
    expect(r.listFavorites()).toEqual(before.fav)
    expect(r.getSettings()).toEqual(before.settings)
    expect(r.listJournal({ query: 'journal' })).toHaveLength(1)
  })
  it('rejects tampered, traversal and newer-schema backups', async () => {
    const { pm } = seeded()
    const zip = join(tmpDir(), 'b.zip')
    await backupCurrentProfile(pm, zip, '0.1.0')
    const files = unzipSync(new Uint8Array(readFileSync(zip)))
    const out = (name: string, f: Record<string, Uint8Array>) => { const p = join(tmpDir(), name); writeFileSync(p, zipSync(f)); return p }
    expect(() => restoreProfile(pm, out('t.zip', { ...files, 'profile.db': new Uint8Array([1, 2, 3]) }))).toThrow(/integrity/)
    expect(() => restoreProfile(pm, out('p.zip', { ...files, '../evil.txt': strToU8('x') }))).toThrow(/unsafe/)
    expect(() => restoreProfile(pm, out('a.zip', { ...files, '/abs/evil': strToU8('x') }))).toThrow(/unsafe/)
    const m = JSON.parse(Buffer.from(files['manifest.json']).toString()); m.schemaVersion = 99
    expect(() => restoreProfile(pm, out('n.zip', { ...files, 'manifest.json': strToU8(JSON.stringify(m)) }))).toThrow(/newer/)
    expect(pm.list()).toHaveLength(1)
  })
})

describe('export', () => {
  it('renders markdown and safe printable html', () => {
    const { pm, s, id } = seeded()
    const r = s.getReading(id)!; const spread = s.getSpreadFor(id)
    const md = readingToMarkdown(r, spread, pm.content.cardById, { ...r.interpretation!.content, overall: 'Hello <script>alert(1)</script>' }, 'Rules')
    expect(md).toContain('# Love'); expect(md).toContain('**Question:** Backup me'); expect(md).toContain('Not medical, legal')
    const html = readingToHtml(md)
    expect(html).not.toContain('<script>'); expect(html).toContain('&lt;script&gt;')
  })
})
