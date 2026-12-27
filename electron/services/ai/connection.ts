import { readFileSync, writeFileSync } from 'node:fs'
import { totalmem } from 'node:os'
import { z } from 'zod'
import { DEFAULT_OLLAMA_URL, OllamaClient, OllamaTransport, pickModel, validateOllamaUrl, type OllamaModel } from './ollama'
import { DEFAULT_OPENAI_URL, OpenAiClient, OpenAiTransport, pickOpenAiModel, validateOpenAiUrl } from './openaiCompat'
import type { GenerateRequest, InferenceTransport } from './transport'

export const ConnectionSchema = z.object({
  provider: z.enum(['auto', 'ollama', 'openai', 'gguf']),
  ollamaUrl: z.string().max(200),
  ollamaModel: z.string().max(200).nullable(),
  openaiUrl: z.string().max(200),
  openaiModel: z.string().max(200).nullable(),
  openaiApiKey: z.string().max(200).nullable(),
  allowRemote: z.boolean()
})
export type Connection = z.infer<typeof ConnectionSchema>
export const DEFAULT_CONNECTION: Connection = {
  provider: 'auto',
  ollamaUrl: DEFAULT_OLLAMA_URL,
  ollamaModel: null,
  openaiUrl: DEFAULT_OPENAI_URL,
  openaiModel: null,
  openaiApiKey: null,
  allowRemote: false
}

export interface Detection { reachable: boolean; version: string | null; models: OllamaModel[]; suggested: { name: string; reason: string } | null; error?: string }
export interface Resolved { ref: string | null; label: string; via: 'ollama' | 'openai' | 'gguf' | null; note?: string }

export class AiConnection {
  private cache: { at: number; key: string; d: Detection } | null = null
  private openaiCache: { at: number; key: string; d: Detection } | null = null
  constructor(private file: string, private selectedGguf: () => { ref: string | null; label: string }, private fetchImpl: typeof fetch = fetch, private ram = totalmem()) {}

  get(): Connection {
    try { return ConnectionSchema.parse({ ...DEFAULT_CONNECTION, ...JSON.parse(readFileSync(this.file, 'utf8')) }) } catch { return { ...DEFAULT_CONNECTION } }
  }
  set(patch: Partial<Connection>): Connection {
    const next = ConnectionSchema.parse({ ...this.get(), ...patch })
    next.ollamaUrl = validateOllamaUrl(next.ollamaUrl, next.allowRemote)
    next.openaiUrl = validateOpenAiUrl(next.openaiUrl, next.allowRemote)
    writeFileSync(this.file, JSON.stringify(next, null, 1), { mode: 0o600 })
    this.cache = null
    this.openaiCache = null
    return next
  }
  client(c = this.get()): OllamaClient { return new OllamaClient(validateOllamaUrl(c.ollamaUrl, c.allowRemote), this.fetchImpl) }
  openaiClient(c = this.get()): OpenAiClient { return new OpenAiClient(validateOpenAiUrl(c.openaiUrl, c.allowRemote), c.openaiApiKey, this.fetchImpl) }

  /** Looks for Ollama at the configured address (default: this computer). Cached briefly so status checks stay cheap. */
  async detect(force = false): Promise<Detection> {
    const c = this.get(); const key = `${c.ollamaUrl}|${c.allowRemote}`
    if (!force && this.cache && this.cache.key === key && Date.now() - this.cache.at < 8000) return this.cache.d
    let d: Detection
    try {
      const cl = this.client(c); const version = await cl.version()
      if (!version) d = { reachable: false, version: null, models: [], suggested: null }
      else { const models = await cl.models(); d = { reachable: true, version, models, suggested: pickModel(models, this.ram) } }
    } catch (e) { d = { reachable: false, version: null, models: [], suggested: null, error: e instanceof Error ? e.message : 'failed' } }
    this.cache = { at: Date.now(), key, d }
    return d
  }

  /** Looks for an OpenAI-compatible local server (LM Studio / Bionic / llama-server). */
  async detectOpenAi(force = false): Promise<Detection> {
    const c = this.get(); const key = `${c.openaiUrl}|${c.openaiApiKey ?? ''}|${c.allowRemote}`
    if (!force && this.openaiCache && this.openaiCache.key === key && Date.now() - this.openaiCache.at < 8000) return this.openaiCache.d
    let d: Detection
    try {
      const cl = this.openaiClient(c)
      const models = await cl.models()
      d = { reachable: true, version: null, models, suggested: pickOpenAiModel(models) }
    } catch (e) {
      d = { reachable: false, version: null, models: [], suggested: null, error: e instanceof Error ? e.message : 'failed' }
    }
    this.openaiCache = { at: Date.now(), key, d }
    return d
  }

  /** Decides which model answers right now: Ollama, OpenAI-compatible (LM Studio / Bionic), or local GGUF file. */
  async resolve(): Promise<Resolved> {
    const c = this.get(); const gguf = this.selectedGguf()
    const viaOllama = async (): Promise<Resolved | null> => {
      const d = await this.detect()
      if (!d.reachable) return null
      const name = c.ollamaModel && d.models.some((m) => m.name === c.ollamaModel) ? c.ollamaModel : c.provider === 'ollama' && c.ollamaModel ? c.ollamaModel : d.suggested?.name ?? null
      return name ? { ref: `ollama:${name}`, label: `Ollama: ${name}`, via: 'ollama' } : null
    }
    const viaOpenAi = async (): Promise<Resolved | null> => {
      const d = await this.detectOpenAi()
      if (!d.reachable) return null
      const name = c.openaiModel && (d.models.length === 0 || d.models.some((m) => m.name === c.openaiModel)) ? c.openaiModel : c.provider === 'openai' && c.openaiModel ? c.openaiModel : d.suggested?.name ?? null
      return name ? { ref: `openai:${name}`, label: `Local API: ${name}`, via: 'openai' } : null
    }
    if (c.provider === 'gguf') return gguf.ref ? { ...gguf, via: 'gguf' } : { ref: null, label: '', via: null }
    if (c.provider === 'ollama') return (await viaOllama()) ?? { ref: null, label: '', via: null, note: 'Ollama is not reachable or has no model.' }
    if (c.provider === 'openai') return (await viaOpenAi()) ?? { ref: null, label: '', via: null, note: 'LM Studio / Bionic server is not reachable or has no loaded model.' }
    return (await viaOllama()) ?? (await viaOpenAi()) ?? (gguf.ref ? { ...gguf, via: 'gguf' } : { ref: null, label: '', via: null })
  }
}

/** Routes by model reference: "ollama:<name>" -> Ollama, "openai:<name>" -> OpenAI-compatible, else GGUF worker. */
export class RoutedTransport implements InferenceTransport {
  private active: InferenceTransport | null = null
  constructor(
    private gguf: InferenceTransport,
    private makeOllama: () => OllamaTransport,
    private makeOpenAi?: () => OpenAiTransport
  ) {}
  async load(ref: string, o: { threads: number; contextLength: number; gpu: boolean }) {
    if (ref.startsWith('ollama:')) {
      const t = this.makeOllama(); await t.load(ref); this.active = t
    } else if (ref.startsWith('openai:')) {
      if (!this.makeOpenAi) throw new Error('OpenAI-compatible transport is not configured')
      const t = this.makeOpenAi(); await t.load(ref); this.active = t
    } else {
      await this.gguf.load(ref, o); this.active = this.gguf
    }
  }
  async unload() { await this.active?.unload(); this.active = null }
  generate(r: GenerateRequest, onToken: (t: string) => void) { if (!this.active) throw new Error('No model loaded'); return this.active.generate(r, onToken) }
  cancel(id: string) { this.active?.cancel(id) }
  dispose() { this.active?.dispose(); this.gguf.dispose() }
}
