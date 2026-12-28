import { getCloudPreset, type CloudProviderId } from '@shared/cloudProviders'
import type { GenerateRequest, InferenceTransport } from './transport'
import type { OllamaModel } from './ollama'
import { OpenAiClient, OpenAiTransport, pickOpenAiModel } from './openaiCompat'

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

/** Strips any echoed API key or sk- token pattern before surfacing error messages to UI or logs. */
export function redactApiKey(text: string, apiKey?: string | null): string {
  let out = text
  if (apiKey && apiKey.trim().length >= 6) {
    out = out.split(apiKey.trim()).join('[REDACTED]')
  }
  return out.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-[REDACTED]').replace(/\bAIza[A-Za-z0-9_-]{12,}\b/g, 'AIza[REDACTED]')
}

/** Validates and normalizes a cloud API base URL. HTTPS is required for non-loopback hosts. */
export function validateCloudUrl(raw: string, protocol: 'openai' | 'anthropic'): string {
  let u: URL
  try { u = new URL(raw.trim()) } catch { throw new Error('Enter a valid API base URL such as https://api.openai.com/v1') }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOOPBACK.has(u.hostname))) {
    throw new Error('Cloud API URLs must use https:// (http:// is allowed only for localhost)')
  }
  if (u.username || u.password) throw new Error('Do not put credentials in the URL')

  let path = u.pathname.replace(/\/+$/, '')
  // Users occasionally paste a key-management page URL (e.g. https://gateway.example/keys).
  path = path.replace(/\/(keys|dashboard|console|settings|pricing)$/i, '')

  if (protocol === 'anthropic') {
    path = path.replace(/\/v1$/i, '')
    return `${u.origin}${path}`
  }

  if (path === '') path = '/v1'
  return `${u.origin}${path}`
}

/** Picks a sensible default chat model for a cloud provider. */
export function pickCloudModel(provider: CloudProviderId, models: OllamaModel[]): { name: string; reason: string } | null {
  const preset = getCloudPreset(provider)
  if (preset.defaultModel && models.some((m) => m.name === preset.defaultModel)) {
    return { name: preset.defaultModel, reason: `Recommended default for ${preset.label}.` }
  }
  const picked = pickOpenAiModel(models)
  if (picked) return { name: picked.name, reason: `Available via ${preset.label}.` }
  if (preset.defaultModel && models.length === 0) {
    return { name: preset.defaultModel, reason: `Default model for ${preset.label}.` }
  }
  return null
}

/** Talks to Anthropic's native /v1/messages API (x-api-key auth, SSE streaming). */
export class AnthropicClient {
  constructor(
    readonly baseUrl: string,
    private apiKey: string,
    private fetchImpl: typeof fetch = fetch
  ) {}

  private headers(): Record<string, string> {
    return {
      'x-api-key': this.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json'
    }
  }

  private async req(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
    const ac = new AbortController()
    const timer = init.timeoutMs ? setTimeout(() => ac.abort(), init.timeoutMs) : null
    const signal = init.signal ? AbortSignal.any([init.signal, ac.signal]) : ac.signal
    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: this.headers(),
        signal
      })
    } catch (e) {
      if ((e as Error).name === 'AbortError' && init.signal?.aborted) throw e
      throw new Error(redactApiKey(`Cannot reach ${this.baseUrl}. Check the URL and your internet connection.`, this.apiKey))
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async models(): Promise<OllamaModel[]> {
    const r = await this.req('/v1/models', { timeoutMs: 8000 })
    if (!r.ok) {
      const t = await r.text().catch(() => '')
      throw new Error(redactApiKey(`Anthropic answered HTTP ${r.status}${t ? `: ${t.slice(0, 160)}` : ''}`, this.apiKey))
    }
    const j = (await r.json()) as { data?: { id?: string }[] }
    return (j.data ?? [])
      .filter((m): m is { id: string } => typeof m.id === 'string' && m.id.length > 0)
      .map((m) => ({ name: m.id, sizeBytes: 0 }))
  }

  async chat(
    model: string,
    body: { system: string; prompt: string; temperature: number; maxTokens: number },
    onToken: (t: string) => void,
    signal: AbortSignal
  ): Promise<string> {
    const r = await this.req('/v1/messages', {
      method: 'POST',
      body: JSON.stringify({
        model,
        system: body.system,
        max_tokens: body.maxTokens,
        temperature: Math.min(1, Math.max(0, body.temperature)),
        messages: [{ role: 'user', content: body.prompt }],
        stream: true
      }),
      signal,
      timeoutMs: 150_000
    })
    if (!r.ok || !r.body) {
      const t = await r.text().catch(() => '')
      throw new Error(redactApiKey(r.status === 404 ? `Model "${model}" was not found.` : `Anthropic error ${r.status}${t ? `: ${t.slice(0, 160)}` : ''}`, this.apiKey))
    }

    const ct = r.headers.get('content-type') ?? ''
    if (ct.includes('application/json')) {
      const j = (await r.json()) as { content?: { type?: string; text?: string }[]; error?: { message?: string } }
      if (j.error) throw new Error(redactApiKey(j.error.message ?? 'Anthropic error', this.apiKey))
      const text = (j.content ?? []).filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text!).join('')
      if (text) onToken(text)
      return text
    }

    const reader = r.body.getReader()
    const dec = new TextDecoder()
    let buf = '', out = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim()
        buf = buf.slice(nl + 1)
        if (!line || !line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload || payload === '[DONE]') continue
        let j: { type?: string; delta?: { type?: string; text?: string }; error?: { message?: string } }
        try { j = JSON.parse(payload) } catch { continue }
        if (j.type === 'error' || j.error) {
          throw new Error(redactApiKey(j.error?.message ?? 'Anthropic streaming error', this.apiKey))
        }
        if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta' && j.delta.text) {
          out += j.delta.text
          onToken(j.delta.text)
        }
      }
    }
    return out
  }
}

/** InferenceTransport wrapper for Anthropic native API. Model reference is "cloud:<profileId>:<model>". */
export class AnthropicTransport implements InferenceTransport {
  private model: string | null = null
  private jobs = new Map<string, AbortController>()
  constructor(private client: AnthropicClient) {}

  async load(ref: string) {
    const parts = ref.split(':')
    this.model = parts.length >= 3 ? parts.slice(2).join(':') : ref
  }

  async unload() { this.model = null }

  async generate(r: GenerateRequest, onToken: (t: string) => void) {
    if (!this.model) throw new Error('No Anthropic model selected')
    const ac = new AbortController()
    this.jobs.set(r.id, ac)
    try {
      return await this.client.chat(
        this.model,
        { system: r.system, prompt: r.prompt, temperature: r.temperature, maxTokens: r.maxTokens },
        onToken,
        ac.signal
      )
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw new Error('cancelled')
      throw e
    } finally {
      this.jobs.delete(r.id)
    }
  }

  cancel(id: string) { this.jobs.get(id)?.abort() }
  dispose() { for (const a of this.jobs.values()) a.abort(); this.jobs.clear() }
}

export function createCloudTransport(
  provider: CloudProviderId,
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): InferenceTransport {
  const preset = getCloudPreset(provider)
  const cleanUrl = validateCloudUrl(baseUrl, preset.protocol)
  if (preset.protocol === 'anthropic') {
    return new AnthropicTransport(new AnthropicClient(cleanUrl, apiKey, fetchImpl))
  }
  return new OpenAiTransport(new OpenAiClient(cleanUrl, apiKey, fetchImpl, true), false)
}

export async function listCloudModels(
  provider: CloudProviderId,
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<OllamaModel[]> {
  const preset = getCloudPreset(provider)
  const cleanUrl = validateCloudUrl(baseUrl, preset.protocol)
  if (preset.protocol === 'anthropic') {
    return new AnthropicClient(cleanUrl, apiKey, fetchImpl).models()
  }
  return new OpenAiClient(cleanUrl, apiKey, fetchImpl, true).models()
}
