import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { ProfileManager } from '../electron/services/profiles'

const dirs: string[] = []
const managers: ProfileManager[] = []
export function tmpDir(): string { const d = mkdtempSync(join(tmpdir(), 'tarot-')); dirs.push(d); return d }
export function makeManager(opts: ConstructorParameters<typeof ProfileManager>[1] = {}): { pm: ProfileManager; dir: string } {
  const dir = tmpDir()
  const pm = new ProfileManager(dir, opts)
  managers.push(pm)
  return { pm, dir }
}
afterEach(() => {
  for (const m of managers.splice(0)) { try { m.close() } catch { /* already closed */ } }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
