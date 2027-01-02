import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { tmpDir } from './helpers'
import {
  AnthropicClient,
  AnthropicTransport,
  createCloudTransport,
  pickCloudModel,
  redactApiKey,
  validateCloudUrl
} from '../electron/services/ai/cloud'
import { AiConnection, RoutedTransport } from '../electron/services/ai/connection'
import type { InferenceTransport } from '../electron/services/ai/transport'

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } })
const sseAnthropic = (chunks: string[]) =>
  new Response(
    new Blob([
      chunks.map((t) => `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } })}\n\n`).join('') +
        'data: {"type":"message_stop"}\n\n'
    ]).stream(),
    { status: 200, headers: { 'content-type': 'text/event-stream' } }
  )

describe('cloud URL validation and key redaction', () => {
  it('requires https for remote hosts, normalizes /keys dashboard URLs, and handles Anthropic /v1', () => {
    expect(validateCloudUrl('https://api.example.com/keys', 'openai')).toBe('https://api.example.com/v1')
    expect(validateCloudUrl('https://api.example.com/', 'openai')).toBe('https://api.example.com/v1')
    expect(validateCloudUrl('https://api.example.com/custom/v1/', 'openai')).toBe('https://api.example.com/custom/v1')
    expect(validateCloudUrl('https://api.anthropic.com/v1/', 'anthropic')).toBe('https://api.anthropic.com')
    expect(validateCloudUrl('http://127.0.0.1:4000/v1', 'openai')).toBe('http://127.0.0.1:4000/v1')
    expect(() => validateCloudUrl('http://api.example.com/v1', 'openai')).toThrow(/https:\/\//)
    expect(() => validateCloudUrl('https://user:pass@api.example.com/v1', 'openai')).toThrow(/credentials/)
  })

  it('redacts raw keys and sk-/AIza patterns from error messages', () => {
    expect(redactApiKey('bad key sk-1234567890abcdef and my-secret-value', 'my-secret-value')).toBe('bad key sk-[REDACTED] and [REDACTED]')
    expect(redactApiKey('invalid AIzaSyFakeKeyValueHere123')).toBe('invalid AIza[REDACTED]')
  })

  it('picks preset default model when present or falls back cleanly', () => {
    expect(pickCloudModel('openai', [{ name: 'gpt-4o-mini', sizeBytes: 0 }, { name: 'gpt-4o', sizeBytes: 0 }])?.name).toBe('gpt-4o-mini')
    expect(pickCloudModel('custom', [{ name: 'my-chat-model', sizeBytes: 0 }])?.name).toBe('my-chat-model')
    expect(pickCloudModel('gemini', [])?.name).toBe('gemini-2.5-flash')
  })
})

describe('Anthropic native transport', () => {
  it('sends x-api-key + anthropic-version, clamps temperature to <=1, and streams text_delta', async () => {
    let seenHeaders: Headers | null = null
    let seenBody: any = null
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      seenHeaders = new Headers(init?.headers)
      seenBody = JSON.parse(String(init?.body))
      return sseAnthropic(['{"over', 'all":"calm"}'])
    }) as unknown as typeof fetch

    const t = new AnthropicTransport(new AnthropicClient('https://api.anthropic.com', 'sk-ant-test-key-123', fetchImpl))
    await t.load('cloud:p1:claude-sonnet-4-20250514')
    const tokens: string[] = []
    const out = await t.generate(
      { id: 'j1', prompt: 'hi', system: 'sys', temperature: 1.5, maxTokens: 500 },
      (tok) => tokens.push(tok)
    )
    expect(out).toBe('{"overall":"calm"}')
    expect(tokens).toEqual(['{"over', 'all":"calm"}'])
    expect(seenHeaders!.get('x-api-key')).toBe('sk-ant-test-key-123')
    expect(seenHeaders!.get('anthropic-version')).toBe('2023-06-01')
    expect(seenBody.temperature).toBe(1)
    expect(seenBody.system).toBe('sys')
  })
})

describe('AiConnection cloud profiles & routing', () => {
  const noGguf = () => ({ ref: null, label: '' })
  const hasGguf = () => ({ ref: '/m/local.gguf', label: 'local.gguf' })

  it('saves multiple cloud profiles, never leaks raw keys in publicConfig, and preserves key on edit when blank', () => {
    const down = (async () => { throw new TypeError('offline') }) as unknown as typeof fetch
    const c = new AiConnection(join(tmpDir(), 'c.json'), noGguf, down)

    c.saveCloudProfile({
      label: 'Test Gateway',
      provider: 'custom',
      baseUrl: 'https://gateway.example.test/keys',
      model: 'gpt-test',
      apiKey: 'sk-fake-test-key-0001'
    })
    const pub = c.publicConfig()
    expect(pub.cloudProfiles).toHaveLength(1)
    expect(pub.cloudProfiles[0].baseUrl).toBe('https://gateway.example.test/v1')
    expect(pub.cloudProfiles[0].hasApiKey).toBe(true)
    expect(JSON.stringify(pub)).not.toContain('sk-fake-test-key-0001')

    const id = pub.cloudProfiles[0].id
    c.saveCloudProfile({
      id,
      label: 'Test Gateway Renamed',
      provider: 'custom',
      baseUrl: 'https://gateway.example.test/v1',
      model: 'gpt-test-2',
      apiKey: ''
    })
    expect(c.get().cloudProfiles[0].apiKey).toBe('sk-fake-test-key-0001')
    expect(c.get().cloudProfiles[0].label).toBe('Test Gateway Renamed')

    c.deleteCloudProfile(id)
    expect(c.get().cloudProfiles).toHaveLength(0)
    expect(c.get().activeCloudId).toBeNull()
  })

  it('falls back to cloud in auto mode only when cloudFallback is enabled and no local model exists', async () => {
    const down = (async () => { throw new TypeError('offline') }) as unknown as typeof fetch
    const c = new AiConnection(join(tmpDir(), 'c.json'), noGguf, down)
    c.saveCloudProfile({
      label: 'OpenAI Backup',
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-fake-test-key-0002'
    })
    expect((await c.resolve()).ref).toBeNull()
    c.set({ cloudFallback: true })
    const res = await c.resolve()
    expect(res.via).toBe('cloud')
    expect(res.label).toBe('Cloud (OpenAI Backup): gpt-4o-mini')

    const cLocal = new AiConnection(join(tmpDir(), 'c2.json'), hasGguf, down)
    cLocal.saveCloudProfile({
      label: 'OpenAI Backup',
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-fake-test-key-0003',
      enableFallback: true
    })
    expect((await cLocal.resolve()).via).toBe('gguf')
    cLocal.set({ provider: 'cloud' })
    expect((await cLocal.resolve()).via).toBe('cloud')
  })

  it('tests cloud endpoints, redacts leaked keys on HTTP errors, and routes cloud: refs in RoutedTransport', async () => {
    const fetchImpl = (async (url: string) => {
      if (url.includes('ok.example.test')) return json({ data: [{ id: 'gpt-4o-mini' }, { id: 'text-embedding-3-small' }] })
      return json({ error: 'Invalid API key sk-fake-echoed-secret-9999' }, 401)
    }) as unknown as typeof fetch
    const c = new AiConnection(join(tmpDir(), 'c.json'), noGguf, fetchImpl)
    const ok = await c.testCloud({ provider: 'custom', baseUrl: 'https://ok.example.test/keys', apiKey: 'sk-fake-test-key-0004' })
    expect(ok.reachable).toBe(true)
    expect(ok.suggested?.name).toBe('gpt-4o-mini')

    const bad = await c.testCloud({ provider: 'custom', baseUrl: 'https://bad.example.test/v1', apiKey: 'sk-fake-echoed-secret-9999' })
    expect(bad.reachable).toBe(false)
    expect(bad.error).not.toContain('sk-fake-echoed-secret-9999')
    expect(bad.error).toContain('[REDACTED]')

    const calls: string[] = []
    const mk = (n: string): InferenceTransport => ({ async load(r) { calls.push(`${n}.load:${r}`) }, async unload() {}, async generate() { calls.push(`${n}.gen`); return n }, cancel() {}, dispose() {} })
    const r = new RoutedTransport(mk('gguf'), () => mk('ollama') as never, undefined, (ref) => mk(`cloud(${ref})`))
    await r.load('cloud:p1:gpt-4o-mini', { threads: 1, contextLength: 1024, gpu: false })
    expect(await r.generate({ id: '1', prompt: '', system: '', temperature: 0, maxTokens: 10 }, () => {})).toBe('cloud(cloud:p1:gpt-4o-mini)')
    expect(createCloudTransport('custom', 'https://ok.example.test/v1', 'sk-fake-key-1234', fetchImpl)).toBeTruthy()
  })

  it('encrypts API keys at rest via OS keychain cipher and drops undecryptable ciphertext safely', async () => {
    const { readFileSync } = await import('node:fs')
    const { createElectronCipher } = await import('../electron/services/ai/secretStore')
    const fakeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (s: string) => Buffer.from(`ENC:${s}`),
      decryptString: (b: Buffer) => {
        const str = b.toString('utf8')
        if (!str.startsWith('ENC:')) throw new Error('bad key')
        return str.slice(4)
      }
    }
    const file = join(tmpDir(), 'enc-conn.json')
    const down = (async () => { throw new TypeError('offline') }) as unknown as typeof fetch
    const c = new AiConnection(file, noGguf, down, undefined, createElectronCipher(fakeStorage))
    c.saveCloudProfile({
      label: 'Encrypted OpenAI',
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-fake-secret-cipher-123'
    })
    const disk = readFileSync(file, 'utf8')
    expect(disk).toContain('enc:v1:')
    expect(disk).not.toContain('sk-fake-secret-cipher-123')
    expect(c.get().cloudProfiles[0].apiKey).toBe('sk-fake-secret-cipher-123')

    // When encryption is unavailable on another machine, ciphertext is never leaked as a bearer token.
    const locked = new AiConnection(file, noGguf, down, undefined, createElectronCipher({ ...fakeStorage, isEncryptionAvailable: () => false }))
    expect(locked.get().cloudProfiles).toHaveLength(0)
  })
})
