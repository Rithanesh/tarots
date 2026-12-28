import type { GenerateRequest, InferenceTransport } from './transport'

export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434'
export interface OllamaModel { name: string; sizeBytes: number }

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

/** Reading text goes to this URL, so anything off this machine needs explicit opt-in. */
export function validateOllamaUrl(raw: string, allowRemote: boolean): string {
  let u: URL
  try { u = new URL(raw.trim()) } catch { throw new Error('Enter a full URL such as http://127.0.0.1:11434') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('The URL must start with http:// or https://')
  if (u.username || u.password) throw new Error('Do not put credentials in the URL')
  if (!LOOPBACK.has(u.hostname) && !allowRemote) throw new Error('That address is not on this computer. Tick "Allow a server on my network" to confirm that your readings may be sent there.')
  return u.origin
}

const NOT_CHAT = /(embed|bge-|nomic|minilm|rerank|whisper|clip|vision|llava|moondream)/i
const PREFERRED = /(llama3|llama-3|qwen|gemma|mistral|phi|granite|smollm|deepseek)/i

/** Picks a chat model that fits in memory. Prefers well-known instruct families, then the largest fit up to ~9 GB (bigger is slow, not better, for this task). */
export function pickModel(models: OllamaModel[], ramBytes: number): { name: string; reason: string } | null {
  const chat = models.filter((m) => !NOT_CHAT.test(m.name))
  if (!chat.length) return null
  const budget = ramBytes * 0.75
  const fits = chat.filter((m) => m.sizeBytes * 1.3 <= budget)
  const pool = fits.length ? fits : [...chat].sort((a, b) => a.sizeBytes - b.sizeBytes).slice(0, 1)
  const cap = 9 * 1024 ** 3
  const ranked = [...pool].sort((a, b) => {
    const pa = PREFERRED.test(a.name) ? 1 : 0, pb = PREFERRED.test(b.name) ? 1 : 0
    if (pa !== pb) return pb - pa
    const sa = a.sizeBytes <= cap ? a.sizeBytes : -a.sizeBytes, sb = b.sizeBytes <= cap ? b.sizeBytes : -b.sizeBytes
    return sb - sa || a.name.localeCompare(b.name)
  })
  const best = ranked[0]
  return { name: best.name, reason: fits.length ? 'Fits in memory and suits short readings.' : 'Smallest installed chat model (it may be too large for this computer).' }
}

export class OllamaClient {
  constructor(readonly baseUrl: string, private fetchImpl: typeof fetch = fetch) {}
  private async req(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
    const ac = new AbortController(); const timer = init.timeoutMs ? setTimeout(() => ac.abort(), init.timeoutMs) : null
    const signal = init.signal ? AbortSignal.any([init.signal, ac.signal]) : ac.signal
    try { return await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, signal }) }
    catch (e) { if ((e as Error).name === 'AbortError' && init.signal?.aborted) throw e; throw new Error(`Cannot reach Ollama at ${this.baseUrl}. Is it running?`) }
    finally { if (timer) clearTimeout(timer) }
  }
  async version(): Promise<string | null> { try { const r = await this.req('/api/version', { timeoutMs: 1500 }); return r.ok ? ((await r.json()) as { version?: string }).version ?? 'unknown' : null } catch { return null } }
  async models(): Promise<OllamaModel[]> {
    const r = await this.req('/api/tags', { timeoutMs: 4000 }); if (!r.ok) throw new Error(`Ollama answered HTTP ${r.status}`)
    const j = (await r.json()) as { models?: { name: string; size?: number }[] }
    return (j.models ?? []).map((m) => ({ name: m.name, sizeBytes: m.size ?? 0 }))
  }
  async chat(model: string, body: Record<string, unknown>, onToken: (t: string) => void, signal: AbortSignal): Promise<string> {
    const r = await this.req('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true, ...body }), signal })
    if (!r.ok || !r.body) { const t = await r.text().catch(() => ''); throw new Error(r.status === 404 ? `Model "${model}" is not installed in Ollama.` : `Ollama error ${r.status}${t ? `: ${t.slice(0, 160)}` : ''}`) }
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '', out = ''
    for (;;) {
      const { value, done } = await reader.read(); if (done) break
      buf += dec.decode(value, { stream: true })
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (!line) continue
        let j: { message?: { content?: string }; error?: string; done?: boolean }
        try { j = JSON.parse(line) } catch { continue }
        if (j.error) throw new Error(j.error)
        const t = j.message?.content ?? ''; if (t) { out += t; onToken(t) }
      }
    }
    return out
  }
}

/** Speaks to Ollama's HTTP API. The model reference is "ollama:<name>". */
export class OllamaTransport implements InferenceTransport {
  private model: string | null = null
  private jobs = new Map<string, AbortController>()
  constructor(private client: OllamaClient, private numCtx = () => 4096) {}
  async load(ref: string) {
    const name = ref.replace(/^ollama:/, '')
    const have = await this.client.models()
    if (!have.some((m) => m.name === name || m.name === `${name}:latest`)) throw new Error(`Model "${name}" is not installed in Ollama.`)
    this.model = name
  }
  async unload() { if (this.model) { try { await this.client.chat(this.model, { messages: [], keep_alive: 0 }, () => {}, new AbortController().signal) } catch { /* best effort */ } } this.model = null }
  async generate(r: GenerateRequest, onToken: (t: string) => void) {
    if (!this.model) throw new Error('No Ollama model selected')
    const ac = new AbortController(); this.jobs.set(r.id, ac)
    try {
      return await this.client.chat(this.model, {
        messages: [{ role: 'system', content: r.system }, { role: 'user', content: r.prompt }],
        ...(r.schema ? { format: r.schema } : {}),
        options: { temperature: r.temperature, num_predict: r.maxTokens, num_ctx: this.numCtx() }, keep_alive: '10m'
      }, onToken, ac.signal)
    } catch (e) { if ((e as Error).name === 'AbortError') throw new Error('cancelled'); throw e } finally { this.jobs.delete(r.id) }
  }
  cancel(id: string) { this.jobs.get(id)?.abort() }
  dispose() { for (const a of this.jobs.values()) a.abort(); this.jobs.clear() }
}
