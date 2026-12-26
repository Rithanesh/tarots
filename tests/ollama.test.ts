import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { tmpDir } from './helpers'
import { OllamaClient, OllamaTransport, pickModel, validateOllamaUrl } from '../electron/services/ai/ollama'
import { AiConnection, RoutedTransport } from '../electron/services/ai/connection'
import type { InferenceTransport } from '../electron/services/ai/transport'

const GB = 1024 ** 3
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status })
function fakeOllama(opts: { up?: boolean; models?: { name: string; size: number }[]; chat?: (body: any, signal: AbortSignal) => Response } = {}) {
  const log: { url: string; body?: any }[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined; log.push({ url, body })
    if (opts.up === false) throw new TypeError('fetch failed')
    if (url.endsWith('/api/version')) return json({ version: '0.5.1' })
    if (url.endsWith('/api/tags')) return json({ models: opts.models ?? [] })
    if (url.endsWith('/api/chat')) return opts.chat ? opts.chat(body, init!.signal as AbortSignal) : ndjson(['{"a":1}'])
    return new Response('nope', { status: 404 })
  }) as unknown as typeof fetch
  return { impl, log }
}
const ndjson = (parts: string[]) => new Response(new Blob([parts.map((p, i) => JSON.stringify({ message: { content: p }, done: i === parts.length - 1 }) + '\n').join('')]).stream(), { status: 200 })

describe('ollama url safety', () => {
  it('allows loopback, blocks others unless opted in, rejects junk', () => {
    expect(validateOllamaUrl('http://127.0.0.1:11434/', false)).toBe('http://127.0.0.1:11434')
    expect(validateOllamaUrl('http://localhost:11434', false)).toBe('http://localhost:11434')
    expect(() => validateOllamaUrl('http://192.168.1.20:11434', false)).toThrow(/not on this computer/)
    expect(validateOllamaUrl('http://192.168.1.20:11434', true)).toBe('http://192.168.1.20:11434')
    expect(() => validateOllamaUrl('ftp://localhost', true)).toThrow(/http/)
    expect(() => validateOllamaUrl('not a url', true)).toThrow(/full URL/)
    expect(() => validateOllamaUrl('http://user:pw@localhost:11434', true)).toThrow(/credentials/)
  })
})

describe('auto-pick model', () => {
  const m = (name: string, gb: number) => ({ name, sizeBytes: gb * GB })
  it('skips embedding models, prefers a fitting well-known chat model', () => {
    expect(pickModel([m('nomic-embed-text:latest', 0.3), m('llama3.2:3b', 2), m('qwen2.5:14b', 9.5)], 16 * GB)!.name).toBe('llama3.2:3b')
    expect(pickModel([m('nomic-embed-text:latest', 0.3)], 16 * GB)).toBeNull()
    expect(pickModel([], 16 * GB)).toBeNull()
  })
  it('takes the largest fitting model up to 9 GB, never one that will not fit', () => {
    expect(pickModel([m('llama3.2:3b', 2), m('llama3.1:8b', 4.9), m('llama3.3:70b', 40)], 32 * GB)!.name).toBe('llama3.1:8b')
    expect(pickModel([m('llama3.1:8b', 4.9), m('llama3.2:1b', 1.3)], 8 * GB)!.name).toBe('llama3.2:1b')
  })
  it('falls back to the smallest chat model with a warning when nothing fits', () => {
    const r = pickModel([m('llama3.1:8b', 4.9), m('qwen2.5:7b', 4.7)], 4 * GB)!
    expect(r.name).toBe('qwen2.5:7b'); expect(r.reason).toMatch(/too large/)
  })
})

describe('ollama transport', () => {
  it('streams tokens, sends the schema as format, and verifies the model exists', async () => {
    const f = fakeOllama({ models: [{ name: 'llama3.2:3b', size: 2 * GB }], chat: () => ndjson(['{"over', 'all":"hi"}']) })
    const t = new OllamaTransport(new OllamaClient('http://127.0.0.1:11434', f.impl), () => 2048)
    await expect(t.load('ollama:missing')).rejects.toThrow(/not installed/)
    await t.load('ollama:llama3.2:3b')
    const tokens: string[] = []
    const out = await t.generate({ id: 'j', prompt: 'p', system: 's', schema: { type: 'object' }, temperature: 0.4, maxTokens: 300 }, (x) => tokens.push(x))
    expect(out).toBe('{"overall":"hi"}'); expect(tokens).toHaveLength(2)
    const body = f.log.find((l) => l.url.endsWith('/api/chat'))!.body
    expect(body).toMatchObject({ model: 'llama3.2:3b', stream: true, format: { type: 'object' }, options: { temperature: 0.4, num_predict: 300, num_ctx: 2048 } })
    expect(body.messages.map((x: any) => x.role)).toEqual(['system', 'user'])
  })
  it('cancels an in-flight request', async () => {
    const f = fakeOllama({ models: [{ name: 'm', size: GB }], chat: (_b, signal) => new Response(new ReadableStream({ start(c) { signal.addEventListener('abort', () => c.error(Object.assign(new Error('aborted'), { name: 'AbortError' }))) } }), { status: 200 }) })
    const t = new OllamaTransport(new OllamaClient('http://127.0.0.1:11434', f.impl)); await t.load('ollama:m')
    const p = t.generate({ id: 'j1', prompt: 'p', system: 's', temperature: 0.5, maxTokens: 10 }, () => {})
    await new Promise((r) => setTimeout(r, 10)); t.cancel('j1')
    await expect(p).rejects.toThrow(/cancelled/)
  })
  it('gives friendly errors when Ollama is down', async () => {
    const t = new OllamaTransport(new OllamaClient('http://127.0.0.1:11434', fakeOllama({ up: false }).impl))
    await expect(t.load('ollama:m')).rejects.toThrow(/Cannot reach Ollama/)
  })
})

describe('connection resolver', () => {
  const gguf = (ref: string | null) => () => ({ ref, label: ref ? 'my.gguf' : '' })
  const make = (f: ReturnType<typeof fakeOllama>, g = gguf(null), ram = 16 * GB) => new AiConnection(join(tmpDir(), 'c.json'), g, f.impl, ram)
  it('auto: detects Ollama and picks a model; otherwise uses the gguf file; otherwise nothing', async () => {
    const up = make(fakeOllama({ models: [{ name: 'llama3.2:3b', size: 2 * GB }] }))
    expect(await up.resolve()).toMatchObject({ ref: 'ollama:llama3.2:3b', via: 'ollama' })
    const down = make(fakeOllama({ up: false }), gguf('/m/my.gguf'))
    expect(await down.resolve()).toMatchObject({ ref: '/m/my.gguf', via: 'gguf' })
    expect((await make(fakeOllama({ up: false })).resolve()).ref).toBeNull()
  })
  it('an explicit model choice wins; ollama-only does not fall back; gguf-only ignores Ollama', async () => {
    const f = fakeOllama({ models: [{ name: 'llama3.2:3b', size: 2 * GB }, { name: 'qwen2.5:7b', size: 4.7 * GB }] })
    const c = make(f, gguf('/m/my.gguf')); c.set({ ollamaModel: 'qwen2.5:7b' })
    expect((await c.resolve()).ref).toBe('ollama:qwen2.5:7b')
    const only = make(fakeOllama({ up: false }), gguf('/m/my.gguf')); only.set({ provider: 'ollama' })
    expect(await only.resolve()).toMatchObject({ ref: null, note: expect.stringMatching(/not reachable/) })
    const g = make(f, gguf('/m/my.gguf')); g.set({ provider: 'gguf' })
    expect((await g.resolve()).ref).toBe('/m/my.gguf')
  })
  it('manual connection: persists, validates, and refuses a remote host without opt-in', () => {
    const f = fakeOllama(); const c = make(f)
    expect(() => c.set({ ollamaUrl: 'http://10.0.0.5:11434' })).toThrow(/not on this computer/)
    expect(c.set({ ollamaUrl: 'http://10.0.0.5:11434', allowRemote: true }).ollamaUrl).toBe('http://10.0.0.5:11434')
    expect(c.get().allowRemote).toBe(true)
  })
  it('reports a clear error for an unreachable manual address', async () => {
    const c = make(fakeOllama({ up: false })); const d = await c.detect(true)
    expect(d.reachable).toBe(false)
  })
})

describe('routed transport', () => {
  it('sends ollama: refs to Ollama and everything else to the gguf worker', async () => {
    const calls: string[] = []
    const mk = (n: string): InferenceTransport => ({ async load(r) { calls.push(`${n}.load:${r}`) }, async unload() {}, async generate() { calls.push(`${n}.gen`); return n }, cancel() {}, dispose() {} })
    const r = new RoutedTransport(mk('gguf'), () => mk('ollama') as never)
    await r.load('/x/m.gguf', { threads: 1, contextLength: 1024, gpu: false }); expect(await r.generate({ id: '1', prompt: '', system: '', temperature: 0, maxTokens: 1 }, () => {})).toBe('gguf')
    await r.load('ollama:llama3', { threads: 1, contextLength: 1024, gpu: false }); expect(await r.generate({ id: '2', prompt: '', system: '', temperature: 0, maxTokens: 1 }, () => {})).toBe('ollama')
    expect(calls).toEqual(['gguf.load:/x/m.gguf', 'gguf.gen', 'ollama.load:ollama:llama3', 'ollama.gen'])
  })
})
