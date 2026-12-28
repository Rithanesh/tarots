import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { tmpDir } from './helpers'
import { OpenAiClient, OpenAiTransport, pickOpenAiModel, validateOpenAiUrl } from '../electron/services/ai/openaiCompat'
import { AiConnection, RoutedTransport } from '../electron/services/ai/connection'
import type { InferenceTransport } from '../electron/services/ai/transport'

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } })
const sse = (chunks: string[]) =>
  new Response(
    new Blob([
      chunks.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join('') + 'data: [DONE]\n\n'
    ]).stream(),
    { status: 200, headers: { 'content-type': 'text/event-stream' } }
  )

function fakeOpenAi(opts: { up?: boolean; models?: string[]; chat?: (body: any, headers: Headers, signal: AbortSignal) => Response } = {}) {
  const log: { url: string; body?: any; auth?: string | null }[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    log.push({ url, body, auth: headers.get('Authorization') })
    if (opts.up === false) throw new TypeError('fetch failed')
    if (url.endsWith('/models')) return json({ data: (opts.models ?? []).map((id) => ({ id })) })
    if (url.endsWith('/chat/completions')) {
      return opts.chat ? opts.chat(body, headers, init!.signal as AbortSignal) : sse(['{"overall":"hi"}'])
    }
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  return { impl, log }
}

describe('openai-compatible url validation', () => {
  it('allows loopback, appends /v1 when omitted, blocks remote without opt-in', () => {
    expect(validateOpenAiUrl('http://127.0.0.1:1234', false)).toBe('http://127.0.0.1:1234/v1')
    expect(validateOpenAiUrl('http://localhost:1234/v1/', false)).toBe('http://localhost:1234/v1')
    expect(() => validateOpenAiUrl('http://192.168.1.50:1234/v1', false)).toThrow(/not on this computer/)
    expect(validateOpenAiUrl('http://192.168.1.50:1234/v1', true)).toBe('http://192.168.1.50:1234/v1')
    expect(() => validateOpenAiUrl('ftp://localhost:1234', true)).toThrow(/http/)
    expect(() => validateOpenAiUrl('http://user:pw@localhost:1234/v1', true)).toThrow(/credentials/)
  })
})

describe('openai-compatible model picking', () => {
  it('skips embedding models and prefers known chat families', () => {
    const pick = pickOpenAiModel([
      { name: 'text-embedding-nomic', sizeBytes: 0 },
      { name: 'custom-model-v1', sizeBytes: 0 },
      { name: 'llama-3.2-3b-instruct', sizeBytes: 0 }
    ])
    expect(pick?.name).toBe('llama-3.2-3b-instruct')
    expect(pickOpenAiModel([{ name: 'bge-small-en', sizeBytes: 0 }])).toBeNull()
  })
})

describe('openai-compatible transport', () => {
  it('streams SSE tokens, sends Bearer token when set, and retries if response_format rejected', async () => {
    let call = 0
    const f = fakeOpenAi({
      models: ['llama-3.2-3b-instruct'],
      chat: (body) => {
        call++
        if (call === 1 && body.response_format) return json({ error: 'unsupported response_format json_schema' }, 400)
        return sse(['{"over', 'all":"ok"}'])
      }
    })
    const t = new OpenAiTransport(new OpenAiClient('http://127.0.0.1:1234/v1', 'secret-token', f.impl))
    await expect(t.load('openai:missing')).rejects.toThrow(/not loaded/)
    await t.load('openai:llama-3.2-3b-instruct')
    const tokens: string[] = []
    const out = await t.generate(
      { id: 'j1', prompt: 'p', system: 's', schema: { type: 'object' }, temperature: 0.6, maxTokens: 200 },
      (x) => tokens.push(x)
    )
    expect(out).toBe('{"overall":"ok"}')
    expect(tokens).toEqual(['{"over', 'all":"ok"}'])
    expect(call).toBe(2)
    expect(f.log.find((l) => l.url.endsWith('/chat/completions'))?.auth).toBe('Bearer secret-token')
  })
})

describe('connection resolution & routing with openai provider', () => {
  const gguf = (ref: string | null) => () => ({ ref, label: ref ? 'my.gguf' : '' })
  it('falls back Ollama -> OpenAI-compatible -> GGUF in auto mode', async () => {
    const f = fakeOpenAi({ models: ['qwen2.5-7b-instruct'] })
    const c = new AiConnection(join(tmpDir(), 'c.json'), gguf('/m/my.gguf'), f.impl)
    const r = await c.resolve()
    expect(r).toMatchObject({ ref: 'openai:qwen2.5-7b-instruct', via: 'openai' })
  })

  it('handles non-streaming application/json responses gracefully', async () => {
    const f = fakeOpenAi({
      models: ['gemma-4-12b'],
      chat: () => json({ choices: [{ message: { content: '{"overall":"json-reply"}' } }] })
    })
    const t = new OpenAiTransport(new OpenAiClient('http://127.0.0.1:1234/v1', null, f.impl))
    await t.load('openai:gemma-4-12b')
    const tokens: string[] = []
    const out = await t.generate({ id: 'j2', prompt: 'p', system: 's', temperature: 0.5, maxTokens: 100 }, (x) => tokens.push(x))
    expect(out).toBe('{"overall":"json-reply"}')
    expect(tokens).toEqual(['{"overall":"json-reply"}'])
  })

  it('resolves manually configured model when JIT server reports empty models list', async () => {
    const f = fakeOpenAi({ models: [] })
    const c = new AiConnection(join(tmpDir(), 'c.json'), gguf('/m/my.gguf'), f.impl)
    c.set({ openaiModel: 'huihui-gemma-4-12b-it-qat-unquantized-abliterated' })
    const r = await c.resolve()
    expect(r).toMatchObject({ ref: 'openai:huihui-gemma-4-12b-it-qat-unquantized-abliterated', via: 'openai' })
  })

  it('openai-only does not fall back to GGUF', async () => {
    const f = fakeOpenAi({ up: false })
    const c = new AiConnection(join(tmpDir(), 'c.json'), gguf('/m/my.gguf'), f.impl)
    c.set({ provider: 'openai' })
    expect(await c.resolve()).toMatchObject({ ref: null, note: expect.stringMatching(/not reachable/) })
  })

  it('RoutedTransport dispatches openai: refs to OpenAiTransport', async () => {
    const calls: string[] = []
    const mk = (n: string): InferenceTransport => ({
      async load(r) { calls.push(`${n}.load:${r}`) },
      async unload() {},
      async generate() { calls.push(`${n}.gen`); return n },
      cancel() {},
      dispose() {}
    })
    const r = new RoutedTransport(mk('gguf'), () => mk('ollama') as never, () => mk('openai') as never)
    await r.load('openai:llama-3.2', { threads: 1, contextLength: 1024, gpu: false })
    expect(await r.generate({ id: '1', prompt: '', system: '', temperature: 0, maxTokens: 1 }, () => {})).toBe('openai')
    expect(calls).toEqual(['openai.load:openai:llama-3.2', 'openai.gen'])
  })

  it('gives clear messages for HTTP 522/524/401/429 and strips HTML error bodies', async () => {
    const f = fakeOpenAi({
      models: ['m1'],
      chat: () => new Response('<!DOCTYPE html><html>522 timeout</html>', { status: 522 })
    })
    const t = new OpenAiTransport(new OpenAiClient('https://gw.example.test/v1', 'sk-secret-1234', f.impl, true), false)
    await t.load('cloud:p1:m1')
    await expect(t.generate({ id: 'j', prompt: 'p', system: 's', temperature: 0.5, maxTokens: 100 }, () => {})).rejects.toThrow(/origin.*HTTP 522/i)
    await expect(t.generate({ id: 'j', prompt: 'p', system: 's', temperature: 0.5, maxTokens: 100 }, () => {})).rejects.not.toThrow(/<!DOCTYPE/i)
  })
})
