import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, copyFileSync, openSync, readSync, closeSync } from 'node:fs'
import { cpus, totalmem, arch } from 'node:os'
import { join, basename } from 'node:path'
import { z } from 'zod'
import type { HardwareInfo, ModelInfo, ModelSettings } from '@shared/types'

const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.gguf$/
export const ModelSettingsSchema = z.object({
  threads: z.number().int().min(1).max(64), contextLength: z.number().int().min(512).max(32768),
  temperature: z.number().min(0).max(2), maxTokens: z.number().int().min(64).max(8192), idleUnloadMinutes: z.number().int().min(0).max(240)
})
export const DEFAULT_MODEL_SETTINGS: ModelSettings = { threads: Math.max(1, Math.min(8, cpus().length - 2)), contextLength: 4096, temperature: 0.7, maxTokens: 2048, idleUnloadMinutes: 10 }

export interface Candidate { id: string; name: string; tier: 'light' | 'standard' | 'advanced'; fileName: string; url: string | null; sha256: string | null; sizeBytes: number | null; license: string }

export function detectHardware(ramBytes = totalmem(), cores = cpus().length): HardwareInfo {
  const gb = ramBytes / 1024 ** 3
  return { totalRamGb: Math.round(gb * 10) / 10, cores, arch: arch(), suggestedTier: gb >= 24 ? 'advanced' : gb >= 12 ? 'standard' : 'light' }
}
export function memoryCheck(modelBytes: number, ramBytes = totalmem()): { ok: boolean; message: string } {
  const need = modelBytes * 1.3
  return ramBytes * 0.75 >= need ? { ok: true, message: 'Enough memory for this model.' } : { ok: false, message: `This model needs roughly ${(need / 1024 ** 3).toFixed(1)} GB free; this computer has ${(ramBytes / 1024 ** 3).toFixed(1)} GB in total. Try a smaller model.` }
}

export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256'); const s = createReadStream(path)
    s.on('data', (c) => h.update(c)); s.on('error', reject); s.on('end', () => resolve(h.digest('hex')))
  })
}

export class ModelManager {
  private stateFile: string
  private controllers = new Map<string, AbortController>()
  constructor(readonly modelsDir: string, private candidates: Candidate[] = [], private fetchImpl: typeof fetch = fetch) {
    mkdirSync(modelsDir, { recursive: true })
    this.stateFile = join(modelsDir, 'models.json')
  }
  private state(): { settings: ModelSettings; selected: string | null } {
    try { const s = JSON.parse(readFileSync(this.stateFile, 'utf8')); return { settings: ModelSettingsSchema.parse({ ...DEFAULT_MODEL_SETTINGS, ...s.settings }), selected: typeof s.selected === 'string' ? s.selected : null } }
    catch { return { settings: DEFAULT_MODEL_SETTINGS, selected: null } }
  }
  private save(s: { settings: ModelSettings; selected: string | null }) { writeFileSync(this.stateFile, JSON.stringify(s, null, 1)) }

  getSettings(): ModelSettings { return this.state().settings }
  setSettings(patch: Partial<ModelSettings>): ModelSettings { const st = this.state(); st.settings = ModelSettingsSchema.parse({ ...st.settings, ...patch }); this.save(st); return st.settings }
  selected(): string | null { const s = this.state().selected; return s && existsSync(join(this.modelsDir, s)) ? s : null }
  selectedPath(): string | null { const s = this.selected(); return s ? join(this.modelsDir, s) : null }
  select(fileName: string | null): void {
    if (fileName !== null && !(FILE_RE.test(fileName) && existsSync(join(this.modelsDir, fileName)))) throw new Error('Model not installed')
    const st = this.state(); st.selected = fileName; this.save(st)
  }

  list(): ModelInfo[] {
    const installed = readdirSync(this.modelsDir).filter((f) => FILE_RE.test(f))
    const out: ModelInfo[] = this.candidates.map((c) => ({ ...c, installed: installed.includes(c.fileName), imported: false }))
    for (const f of installed) if (!out.some((m) => m.fileName === f)) out.push({ id: f, name: f, tier: 'standard', fileName: f, sizeBytes: statSync(join(this.modelsDir, f)).size, sha256: null, url: null, license: 'user-provided', installed: true, imported: true })
    for (const m of out) if (m.installed) m.sizeBytes = statSync(join(this.modelsDir, m.fileName)).size
    return out
  }

  /** HTTPS only, resumable, SHA-256 verified before the file is moved into place. */
  async download(a: { url: string; sha256: string; fileName?: string }, onProgress: (done: number, total: number | null) => void): Promise<string> {
    const u = new URL(a.url)
    if (u.protocol !== 'https:') throw new Error('Downloads must use HTTPS')
    if (!/^[0-9a-f]{64}$/i.test(a.sha256)) throw new Error('A SHA-256 checksum is required to download a model')
    const fileName = a.fileName ?? basename(u.pathname)
    if (!FILE_RE.test(fileName)) throw new Error('Model file must be a .gguf with a simple name')
    const final = join(this.modelsDir, fileName), part = `${final}.part`
    const ac = new AbortController(); this.controllers.set(fileName, ac)
    try {
      const have = existsSync(part) ? statSync(part).size : 0
      let curUrl = a.url
      let res: Response | null = null
      for (let hop = 0; hop <= 5; hop++) {
        const hu = new URL(curUrl)
        if (hu.protocol !== 'https:') throw new Error('Downloads must use HTTPS')
        const r = await this.fetchImpl(curUrl, { headers: have ? { Range: `bytes=${have}-` } : {}, redirect: 'manual', signal: ac.signal })
        if (r.status >= 300 && r.status < 400) {
          const loc = r.headers.get('location')
          if (!loc || hop === 5) throw new Error('Too many or invalid redirects')
          curUrl = new URL(loc, curUrl).toString()
          continue
        }
        if (r.url && new URL(r.url).protocol !== 'https:') throw new Error('Downloads must use HTTPS')
        res = r
        break
      }
      if (!res || !res.ok || !res.body) throw new Error(`Download failed (HTTP ${res?.status ?? 0})`)
      const resumed = res.status === 206
      let done = resumed ? have : 0
      const lenHeader = Number(res.headers.get('content-length') ?? NaN)
      const total = Number.isFinite(lenHeader) ? lenHeader + (resumed ? have : 0) : null
      const out = createWriteStream(part, { flags: resumed ? 'a' : 'w' })
      const reader = res.body.getReader()
      for (;;) {
        const { value, done: fin } = await reader.read()
        if (fin) break
        if (!out.write(value)) await new Promise((r) => out.once('drain', r))
        done += value.byteLength; onProgress(done, total)
      }
      await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())))
      const actual = await sha256File(part)
      if (actual !== a.sha256.toLowerCase()) { rmSync(part, { force: true }); throw new Error('Checksum mismatch: the downloaded file was discarded') }
      renameSync(part, final)
      return fileName
    } finally { this.controllers.delete(fileName) }
  }
  cancelDownload(fileName: string): void { this.controllers.get(fileName)?.abort() }

  importLocal(srcPath: string): string {
    const name = basename(srcPath)
    if (!FILE_RE.test(name)) throw new Error('File name must be simple and end in .gguf')
    const fd = openSync(srcPath, 'r'); const magic = Buffer.alloc(4)
    try { readSync(fd, magic, 0, 4, 0) } finally { closeSync(fd) }
    if (magic.toString('latin1') !== 'GGUF') throw new Error('Not a GGUF file')
    copyFileSync(srcPath, join(this.modelsDir, name))
    return name
  }
  remove(fileName: string): void {
    if (!FILE_RE.test(fileName)) throw new Error('Invalid model name')
    rmSync(join(this.modelsDir, fileName), { force: true })
    const st = this.state(); if (st.selected === fileName) { st.selected = null; this.save(st) }
  }
}
