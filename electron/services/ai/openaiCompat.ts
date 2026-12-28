import type { GenerateRequest, InferenceTransport } from './transport'
import type { OllamaModel } from './ollama'

export const DEFAULT_OPENAI_URL = 'http://127.0.0.1:1234/v1'

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

/** Reading text goes to this URL, so anything off this machine needs explicit opt-in. */
export function validateOpenAiUrl(raw: string, allowRemote: boolean): string {
  let u: URL
  try { u = new URL(raw.trim()) } catch { throw new Error('Enter a full URL such as http://127.0.0.1:1234/v1') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('The URL must start with http:// or https://')
  if (u.username || u.password) throw new Error('Do not put credentials in the URL')
  if (!LOOPBACK.has(u.hostname) && !allowRemote) {
    throw new Error('That address is not on this computer. Tick "Allow a server on my network" to confirm that your readings may be sent there.')
  }
  const cleanPath = u.pathname.replace(/\/+$/, '')
  const normalizedPath = cleanPath === '' ? '/v1' : cleanPath
  return `${u.origin}${normalizedPath}`
}

const NOT_CHAT = /(embed|bge-|nomic|minilm|rerank|whisper|clip|vision|llava|moondream)/i
const PREFERRED = /(llama3|llama-3|qwen|gemma|mistral|phi|granite|smollm|deepseek)/i

/** Picks a suitable chat model reported by an OpenAI-compatible server. */
export function pickOpenAiModel(models: OllamaModel[]): { name: string; reason: string } | null {
  const chat = models.filter((m) => !NOT_CHAT.test(m.name))
  if (!chat.length) return null
  const ranked = [...chat].sort((a, b) => {
    const pa = PREFERRED.test(a.name) ? 1 : 0, pb = PREFERRED.test(b.name) ? 1 : 0
    if (pa !== pb) return pb - pa
    return a.name.localeCompare(b.name)
  })
  return { name: ranked[0].name, reason: 'Loaded on your OpenAI-compatible server and suited for readings.' }
}

const redactErr = (text: string, key: string | null) => {
  let out = text
  if (key && key.trim().length >= 6) out = out.split(key.trim()).join('[REDACTED]')
  return out.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-[REDACTED]').replace(/\bAIza[A-Za-z0-9_-]{12,}\b/g, 'AIza[REDACTED]')
}

const cleanErrBody = (raw: string): string => {
  const trimmed = raw.trim()
  if (!trimmed || /^\s*<(!doctype|html)/i.test(trimmed)) return ''
  return trimmed.slice(0, 160)
}

const formatHttpError = (status: number, rawBody: string, apiKey: string | null, model?: string): string => {
  const detail = cleanErrBody(rawBody)
  const suffix = detail ? `: ${detail}` : ''
  let msg: string
  if (status === 401 || status === 403) msg = `API key rejected or unauthorized (HTTP ${status})${suffix}`
  else if (status === 404 && model) msg = `Model "${model}" was not found on the server (HTTP 404).`
  else if (status === 429) msg = `Rate limit or quota reached on the API server (HTTP 429)${suffix}`
  else if (status === 522) msg = 'Upstream API server timed out connecting to its origin (HTTP 522). The gateway listed models, but the chat backend did not respond in time — try again, pick a different model, or switch to a local model.'
  else if (status === 524) msg = 'Upstream API server timed out waiting for the model to reply (HTTP 524). Try a faster model or shorter depth (Quick/Standard).'
  else if (status === 502 || status === 503 || status === 504) msg = `API server temporarily unavailable or timed out (HTTP ${status})${suffix}`
  else msg = `Server error ${status}${suffix}`
  return redactErr(msg, apiKey)
}

/** Talks to LM Studio, Bionic, llama.cpp server, or any OpenAI-compatible /v1 API (local or cloud). */
export class OpenAiClient {
  constructor(
    readonly baseUrl: string,
    private apiKey: string | null = null,
    private fetchImpl: typeof fetch = fetch,
    private isCloud = false
  ) {}

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = { ...extra }
    if (this.apiKey?.trim()) h['Authorization'] = `Bearer ${this.apiKey.trim()}`
    return h
  }

  private async req(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
    const ac = new AbortController()
    const timer = init.timeoutMs ? setTimeout(() => ac.abort(), init.timeoutMs) : null
    const signal = init.signal ? AbortSignal.any([init.signal, ac.signal]) : ac.signal
    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: this.headers((init.headers as Record<string, string> | undefined) ?? {}),
        signal
      })
    } catch (e) {
      if ((e as Error).name === 'AbortError' && init.signal?.aborted) throw e
      const hint = this.isCloud
        ? 'Check the API base URL, your API key, and your internet connection.'
        : 'Is LM Studio / Bionic running with the local server enabled?'
      throw new Error(redactErr(`Cannot reach server at ${this.baseUrl}. ${hint}`, this.apiKey))
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async models(): Promise<OllamaModel[]> {
    const r = await this.req('/models', { timeoutMs: this.isCloud ? 8000 : 3000 })
    if (!r.ok) {
      const t = await r.text().catch(() => '')
      throw new Error(formatHttpError(r.status, t, this.apiKey))
    }
    const j = (await r.json()) as { data?: { id?: string; size?: number }[] }
    return (j.data ?? [])
      .filter((m): m is { id: string; size?: number } => typeof m.id === 'string' && m.id.length > 0)
      .map((m) => ({ name: m.id, sizeBytes: m.size ?? 0 }))
  }

  async chat(
    model: string,
    body: { messages: { role: string; content: string }[]; temperature: number; max_tokens: number; response_format?: unknown },
    onToken: (t: string) => void,
    signal: AbortSignal
  ): Promise<string> {
    const doPost = (payload: Record<string, unknown>) =>
      this.req('/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, stream: true, ...payload }),
        signal,
        timeoutMs: this.isCloud ? 150_000 : 90_000
      })

    let r = await doPost(body as unknown as Record<string, unknown>)
    // Some OpenAI-compatible servers reject response_format json_schema; retry once without it.
    if (r.status === 400 && body.response_format) {
      const errText = await r.text().catch(() => '')
      if (/response_format|json_schema|schema|strict|structured/i.test(errText)) {
        const { response_format: _drop, ...rest } = body
        r = await doPost(rest as unknown as Record<string, unknown>)
      } else {
        throw new Error(redactErr(`Server error 400${errText ? `: ${errText.slice(0, 160)}` : ''}`, this.apiKey))
      }
    }
    if (!r.ok || !r.body) {
      const t = await r.text().catch(() => '')
      throw new Error(formatHttpError(r.status, t, this.apiKey, model))
    }

    // Handle non-streaming JSON responses cleanly if a server ignores stream: true.
    const ct = r.headers.get('content-type') ?? ''
    if (ct.includes('application/json')) {
      const j = (await r.json()) as { choices?: { message?: { content?: string }; text?: string }[]; error?: { message?: string } | string }
      if (j.error) throw new Error(typeof j.error === 'string' ? j.error : j.error.message ?? 'server error')
      const content = j.choices?.[0]?.message?.content ?? j.choices?.[0]?.text ?? ''
      if (content) onToken(content)
      return content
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
        if (!line || line.startsWith(':') || !line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (payload === '[DONE]') return out
        let j: { choices?: { delta?: { content?: string }; message?: { content?: string } }[]; error?: { message?: string } | string }
        try { j = JSON.parse(payload) } catch { continue }
        if (j.error) throw new Error(typeof j.error === 'string' ? j.error : j.error.message ?? 'server error')
        const t = j.choices?.[0]?.delta?.content ?? j.choices?.[0]?.message?.content ?? ''
        if (t) { out += t; onToken(t) }
      }
    }
    return out
  }
}

/** Speaks to any OpenAI-compatible HTTP API (LM Studio, Bionic, llama-server). Model reference is "openai:<name>". */
export class OpenAiTransport implements InferenceTransport {
  private model: string | null = null
  private jobs = new Map<string, AbortController>()

  constructor(private client: OpenAiClient, private verifyModels = true) {}

  async load(ref: string) {
    const name = ref.startsWith('cloud:') ? ref.split(':').slice(2).join(':') : ref.replace(/^openai:/, '')
    if (this.verifyModels) {
      const have = await this.client.models()
      if (have.length > 0 && !have.some((m) => m.name === name)) {
        throw new Error(`Model "${name}" is not loaded on the server.`)
      }
    }
    this.model = name
  }

  async unload() { this.model = null }

  async generate(r: GenerateRequest, onToken: (t: string) => void) {
    if (!this.model) throw new Error('No OpenAI-compatible model selected')
    const ac = new AbortController()
    this.jobs.set(r.id, ac)
    try {
      return await this.client.chat(
        this.model,
        {
          messages: [{ role: 'system', content: r.system }, { role: 'user', content: r.prompt }],
          temperature: r.temperature,
          max_tokens: r.maxTokens,
          ...(r.schema ? { response_format: { type: 'json_schema', json_schema: { name: 'tarot_reading', strict: true, schema: r.schema } } } : {})
        },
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
