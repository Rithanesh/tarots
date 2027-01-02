import { readFileSync, writeFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { totalmem } from 'node:os'
import { z } from 'zod'
import { CLOUD_PROVIDER_IDS, getCloudPreset, type CloudProviderId } from '@shared/cloudProviders'
import type { AiConnectionConfig } from '@shared/ipc'
import { DEFAULT_OLLAMA_URL, OllamaClient, OllamaTransport, pickModel, validateOllamaUrl, type OllamaModel } from './ollama'
import { DEFAULT_OPENAI_URL, OpenAiClient, OpenAiTransport, pickOpenAiModel, validateOpenAiUrl } from './openaiCompat'
import { createCloudTransport, listCloudModels, pickCloudModel, redactApiKey, validateCloudUrl } from './cloud'
import { ENC_PREFIX, NOOP_CIPHER, type SecretCipher } from './secretStore'
import type { GenerateRequest, InferenceTransport } from './transport'

export const CloudProfileSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(80),
  provider: z.enum(CLOUD_PROVIDER_IDS),
  baseUrl: z.string().max(300),
  model: z.string().max(200).nullable(),
  apiKey: z.string().min(1).max(2000)
})
export type CloudProfile = z.infer<typeof CloudProfileSchema>

export const ConnectionSchema = z.object({
  provider: z.enum(['auto', 'ollama', 'openai', 'gguf', 'cloud']),
  ollamaUrl: z.string().max(200),
  ollamaModel: z.string().max(200).nullable(),
  openaiUrl: z.string().max(200),
  openaiModel: z.string().max(200).nullable(),
  openaiApiKey: z.string().max(2000).nullable(),
  allowRemote: z.boolean(),
  cloudProfiles: z.array(CloudProfileSchema).max(20).default([]),
  activeCloudId: z.string().max(64).nullable().default(null),
  cloudFallback: z.boolean().default(false)
})
export type Connection = z.infer<typeof ConnectionSchema>
export const DEFAULT_CONNECTION: Connection = {
  provider: 'auto',
  ollamaUrl: DEFAULT_OLLAMA_URL,
  ollamaModel: null,
  openaiUrl: DEFAULT_OPENAI_URL,
  openaiModel: null,
  openaiApiKey: null,
  allowRemote: false,
  cloudProfiles: [],
  activeCloudId: null,
  cloudFallback: false
}

export interface Detection { reachable: boolean; version: string | null; models: OllamaModel[]; suggested: { name: string; reason: string } | null; error?: string }
export interface Resolved { ref: string | null; label: string; via: 'ollama' | 'openai' | 'gguf' | 'cloud' | null; note?: string }

export class AiConnection {
  private cache: { at: number; key: string; d: Detection } | null = null
  private openaiCache: { at: number; key: string; d: Detection } | null = null
  constructor(
    private file: string,
    private selectedGguf: () => { ref: string | null; label: string },
    private fetchImpl: typeof fetch = fetch,
    private ram = totalmem(),
    private cipher: SecretCipher = NOOP_CIPHER
  ) {}

  private write(next: Connection) {
    const onDisk: Connection = {
      ...next,
      openaiApiKey: next.openaiApiKey ? this.cipher.encrypt(next.openaiApiKey) : null,
      cloudProfiles: next.cloudProfiles.map((p) => ({
        ...p,
        apiKey: this.cipher.encrypt(p.apiKey)
      }))
    }
    writeFileSync(this.file, JSON.stringify(onDisk, null, 1), { mode: 0o600 })
    this.cache = null
    this.openaiCache = null
    return next
  }

  get(): Connection {
    try {
      const parsed = ConnectionSchema.parse({ ...DEFAULT_CONNECTION, ...JSON.parse(readFileSync(this.file, 'utf8')) })
      return {
        ...parsed,
        openaiApiKey: parsed.openaiApiKey ? this.cipher.decrypt(parsed.openaiApiKey) || null : null,
        cloudProfiles: parsed.cloudProfiles
          .map((p) => ({
            ...p,
            apiKey: p.apiKey.startsWith(ENC_PREFIX) ? this.cipher.decrypt(p.apiKey) : p.apiKey
          }))
          .filter((p) => p.apiKey.length > 0)
      }
    } catch {
      return { ...DEFAULT_CONNECTION, cloudProfiles: [] }
    }
  }

  /** Redacted view safe to send over IPC — never exposes raw API keys. */
  publicConfig(c = this.get()): AiConnectionConfig {
    return {
      provider: c.provider,
      ollamaUrl: c.ollamaUrl,
      ollamaModel: c.ollamaModel,
      openaiUrl: c.openaiUrl,
      openaiModel: c.openaiModel,
      openaiApiKey: null,
      hasOpenAiApiKey: !!c.openaiApiKey,
      allowRemote: c.allowRemote,
      cloudProfiles: c.cloudProfiles.map(({ apiKey, ...rest }) => ({ ...rest, hasApiKey: !!apiKey })),
      activeCloudId: c.activeCloudId,
      cloudFallback: c.cloudFallback
    }
  }

  set(patch: Partial<Pick<Connection, 'provider' | 'ollamaUrl' | 'ollamaModel' | 'openaiUrl' | 'openaiModel' | 'openaiApiKey' | 'allowRemote' | 'activeCloudId' | 'cloudFallback'>>): Connection {
    const next = ConnectionSchema.parse({ ...this.get(), ...patch })
    next.ollamaUrl = validateOllamaUrl(next.ollamaUrl, next.allowRemote)
    next.openaiUrl = validateOpenAiUrl(next.openaiUrl, next.allowRemote)
    if (next.activeCloudId && !next.cloudProfiles.some((p) => p.id === next.activeCloudId)) {
      next.activeCloudId = next.cloudProfiles[0]?.id ?? null
    }
    return this.write(next)
  }

  saveCloudProfile(input: { id?: string; label: string; provider: CloudProviderId; baseUrl: string; model: string | null; apiKey?: string | null; makeActive?: boolean; enableFallback?: boolean }): Connection {
    const cur = this.get()
    const preset = getCloudPreset(input.provider)
    const baseUrl = validateCloudUrl(input.baseUrl || preset.defaultUrl, preset.protocol)
    const existing = input.id ? cur.cloudProfiles.find((p) => p.id === input.id) : undefined
    const apiKey = input.apiKey?.trim() || existing?.apiKey || ''
    if (!apiKey) throw new Error('Enter an API key to save this cloud provider.')
    const profile: CloudProfile = CloudProfileSchema.parse({
      id: existing?.id ?? randomUUID(),
      label: input.label.trim() || preset.label,
      provider: input.provider,
      baseUrl,
      model: input.model?.trim() || null,
      apiKey
    })
    const profiles = existing
      ? cur.cloudProfiles.map((p) => (p.id === existing.id ? profile : p))
      : [...cur.cloudProfiles, profile]
    const next = ConnectionSchema.parse({
      ...cur,
      cloudProfiles: profiles,
      activeCloudId: input.makeActive || !cur.activeCloudId ? profile.id : cur.activeCloudId,
      cloudFallback: input.enableFallback !== undefined ? input.enableFallback : cur.cloudFallback
    })
    return this.write(next)
  }

  deleteCloudProfile(id: string): Connection {
    const cur = this.get()
    const profiles = cur.cloudProfiles.filter((p) => p.id !== id)
    const activeCloudId = cur.activeCloudId === id ? (profiles[0]?.id ?? null) : cur.activeCloudId
    return this.write(ConnectionSchema.parse({ ...cur, cloudProfiles: profiles, activeCloudId }))
  }

  client(c = this.get()): OllamaClient { return new OllamaClient(validateOllamaUrl(c.ollamaUrl, c.allowRemote), this.fetchImpl) }
  openaiClient(c = this.get()): OpenAiClient { return new OpenAiClient(validateOpenAiUrl(c.openaiUrl, c.allowRemote), c.openaiApiKey, this.fetchImpl) }

  cloudTransport(ref: string): InferenceTransport {
    const parts = ref.split(':')
    const profileId = parts[1]
    const p = this.get().cloudProfiles.find((x) => x.id === profileId)
    if (!p) throw new Error('Saved cloud API profile was not found.')
    return createCloudTransport(p.provider, p.baseUrl, p.apiKey, this.fetchImpl)
  }

  async testCloud(input: { id?: string; provider: CloudProviderId; baseUrl: string; apiKey?: string | null }): Promise<Detection> {
    const cur = this.get()
    const preset = getCloudPreset(input.provider)
    const existing = input.id ? cur.cloudProfiles.find((p) => p.id === input.id) : undefined
    const key = input.apiKey?.trim() || existing?.apiKey || ''
    if (!key) return { reachable: false, version: null, models: [], suggested: null, error: 'Enter an API key first.' }
    let baseUrl: string
    try {
      baseUrl = validateCloudUrl(input.baseUrl || preset.defaultUrl, preset.protocol)
    } catch (e) {
      return { reachable: false, version: null, models: [], suggested: null, error: e instanceof Error ? e.message : 'Invalid URL' }
    }
    try {
      const models = await listCloudModels(input.provider, baseUrl, key, this.fetchImpl)
      return { reachable: true, version: null, models, suggested: pickCloudModel(input.provider, models) }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'failed'
      return { reachable: false, version: null, models: [], suggested: null, error: redactApiKey(msg, key) }
    }
  }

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
    const c = this.get()
    const keyHash = c.openaiApiKey ? createHash('sha256').update(c.openaiApiKey).digest('hex').slice(0, 16) : ''
    const key = `${c.openaiUrl}|${keyHash}|${c.allowRemote}`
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

  /** Decides which model answers right now: Ollama, LM Studio / Bionic, local GGUF, or active Cloud API key. */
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
    const viaCloud = (): Resolved | null => {
      const p = c.cloudProfiles.find((x) => x.id === c.activeCloudId) ?? c.cloudProfiles[0]
      if (!p) return null
      const preset = getCloudPreset(p.provider)
      const model = p.model?.trim() || preset.defaultModel
      if (!model) return null
      return { ref: `cloud:${p.id}:${model}`, label: `Cloud (${p.label}): ${model}`, via: 'cloud' }
    }
    if (c.provider === 'gguf') return gguf.ref ? { ...gguf, via: 'gguf' } : { ref: null, label: '', via: null }
    if (c.provider === 'ollama') return (await viaOllama()) ?? { ref: null, label: '', via: null, note: 'Ollama is not reachable or has no model.' }
    if (c.provider === 'openai') return (await viaOpenAi()) ?? { ref: null, label: '', via: null, note: 'LM Studio / Bionic server is not reachable or has no loaded model.' }
    if (c.provider === 'cloud') return viaCloud() ?? { ref: null, label: '', via: null, note: 'Add a cloud API key and model in Settings.' }
    return (await viaOllama()) ?? (await viaOpenAi()) ?? (gguf.ref ? { ...gguf, via: 'gguf' } : null) ?? (c.cloudFallback ? viaCloud() : null) ?? { ref: null, label: '', via: null }
  }
}

/** Routes by model reference: "ollama:<name>" -> Ollama, "openai:<name>" -> local OpenAI-compatible, "cloud:<id>:<model>" -> Cloud API, else GGUF worker. */
export class RoutedTransport implements InferenceTransport {
  private active: InferenceTransport | null = null
  constructor(
    private gguf: InferenceTransport,
    private makeOllama: () => OllamaTransport,
    private makeOpenAi?: () => OpenAiTransport,
    private makeCloud?: (ref: string) => InferenceTransport
  ) {}
  async load(ref: string, o: { threads: number; contextLength: number; gpu: boolean }) {
    if (ref.startsWith('ollama:')) {
      const t = this.makeOllama(); await t.load(ref); this.active = t
    } else if (ref.startsWith('openai:')) {
      if (!this.makeOpenAi) throw new Error('OpenAI-compatible transport is not configured')
      const t = this.makeOpenAi(); await t.load(ref); this.active = t
    } else if (ref.startsWith('cloud:')) {
      if (!this.makeCloud) throw new Error('Cloud API transport is not configured')
      const t = this.makeCloud(ref); await t.load(ref, o); this.active = t
    } else {
      await this.gguf.load(ref, o); this.active = this.gguf
    }
  }
  async unload() { await this.active?.unload(); this.active = null }
  generate(r: GenerateRequest, onToken: (t: string) => void) { if (!this.active) throw new Error('No model loaded'); return this.active.generate(r, onToken) }
  cancel(id: string) { this.active?.cancel(id) }
  dispose() { this.active?.dispose(); this.gguf.dispose() }
}
