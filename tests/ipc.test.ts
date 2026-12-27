import { describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { makeManager, tmpDir } from './helpers'
import { createHandlers, dispatch, type Deps } from '../electron/ipc/handlers'
import { DeckService } from '../electron/services/decks'
import { ModelManager } from '../electron/services/models'
import { AiReader } from '../electron/services/ai/aiReader'
import { AiConnection } from '../electron/services/ai/connection'
import { ImageFetcher } from '../electron/services/imageFetcher'
import type { InferenceTransport } from '../electron/services/ai/transport'
import { IPC } from '@shared/ipc'
import { CHANNELS } from '@shared/channels'

function setup(transportGen?: InferenceTransport['generate']) {
  const { pm } = makeManager()
  const events: { e: string; p: any }[] = []
  const transport: InferenceTransport = { async load() {}, async unload() {}, generate: transportGen ?? (async () => 'bad'), cancel() {}, dispose() {} }
  const models = new ModelManager(tmpDir())
  const ai = new AiReader(transport, () => models.getSettings())
  const deps: Deps = {
    pm, decks: new DeckService('assets', tmpDir(), pm.content.cards.map((c) => ({ id: c.id, name: c.name }))), models, ai, aiConn: new AiConnection(join(tmpDir(), 'c.json'), () => ({ ref: models.selectedPath(), label: models.selected() ?? '' }), (async () => { throw new Error('offline') }) as unknown as typeof fetch), fetcher: new ImageFetcher(new DeckService('assets', tmpDir(), [])), appVersion: '0.1.0', emit: (e, p) => events.push({ e, p }),
    credits: () => ({ art: 'a', data: 'd' }), ui: { saveFile: async () => null, openFile: async () => null, openImage: async () => null, htmlToPdf: async () => Buffer.from('') }
  }
  const h = createHandlers(deps)
  const call = (c: string, i?: unknown) => dispatch(h, c, i)
  return { pm, events, call, models, deps }
}
const data = async <T = any>(p: Promise<any>): Promise<T> => { const r = await p; if (!r.ok) throw new Error(r.error); return r.data }

describe('ipc dispatch', () => {
  it('rejects unknown channels, bad input and calls with no profile', async () => {
    const { call } = setup()
    expect(await call('fs:readFile', '/etc/passwd')).toEqual({ ok: false, error: 'Unknown channel' })
    expect(await call('__proto__', {})).toEqual({ ok: false, error: 'Unknown channel' })
    expect(await call('profiles:create', { name: 5 })).toEqual({ ok: false, error: 'Invalid input' })
    expect(await call('readings:pick', { id: 'x', index: -1 })).toEqual({ ok: false, error: 'Invalid input' })
    expect(await call('journal:list', {})).toEqual({ ok: false, error: 'No profile is open' })
  })
  it('exposes no channel that takes a file path or raw SQL from the renderer', () => {
    for (const [name, schema] of Object.entries(IPC)) {
      const keys = 'shape' in schema ? Object.keys((schema as any).shape) : []
      expect(keys.filter((k) => /^(path|file|filePath|sql|query_sql)$/i.test(k)), name).toEqual([])
    }
  })
  it('runs a full reading end to end through the IPC layer', async () => {
    const { call } = setup()
    const p = await data(call('profiles:create', { name: 'Ada' }))
    await data(call('profiles:open', { id: p.id }))
    expect((await data(call('catalog:cards'))).length).toBe(78)
    expect((await data(call('catalog:spreads'))).length).toBe(18)
    const made = await data(call('readings:create', { spreadId: 'yes-no', question: 'Should I go?' }))
    expect(made.ok).toBe(true)
    const id = made.reading.id
    await data(call('readings:shuffle', { id }))
    await data(call('readings:pick', { id, index: 3 }))
    await data(call('readings:revealAll', { id }))
    const r = await data(call('readings:interpret', { id }))
    expect(r.interpretation.content.tendency.label).toBeTruthy()
    await data(call('readings:save', { id }))
    const list = await data(call('readings:list'))
    expect(list).toHaveLength(1); expect(list[0].spreadName).toBe('Yes / No')
    expect((await data(call('daily:get', { date: '2026-12-20' }))).cardId).toBeTruthy()
    expect((await data(call('profiles:list')))[0].readingCount).toBe(1)
  })
  it('stops the reading for distress', async () => {
    const { call } = setup()
    const p = await data(call('profiles:create', { name: 'A' })); await data(call('profiles:open', { id: p.id }))
    const r = await data(call('readings:create', { spreadId: 'question', question: 'I want to die' }))
    expect(r).toMatchObject({ ok: false, crisis: true })
  })
  it('AI failure leaves the template reading in place and reports a fallback', async () => {
    const { call, events, models } = setup()
    const p = await data(call('profiles:create', { name: 'A' })); await data(call('profiles:open', { id: p.id }))
    const made = await data(call('readings:create', { spreadId: 'question' })); const id = made.reading.id
    await call('readings:shuffle', { id }); for (let i = 0; i < 3; i++) await call('readings:pick', { id, index: i }); await call('readings:revealAll', { id }); await call('readings:interpret', { id })
    await data(call('ai:generate', { readingId: id }))
    await vi.waitFor(() => expect(events.some((e) => e.e === 'ai:done')).toBe(true))
    expect(events.find((e) => e.e === 'ai:done')!.p).toMatchObject({ source: 'rules', reason: 'no model selected' })
    expect((await data(call('readings:get', { id }))).interpretation.source).toBe('rules')
    expect(models.selected()).toBeNull()
  })
  it('discards an AI result if the profile changed mid-job', async () => {
    let release!: (s: string) => void
    const { call, events, models } = setup(() => new Promise<string>((r) => { release = r }))
    const model = join(tmpDir(), 'm.gguf'); writeFileSync(model, Buffer.concat([Buffer.from('GGUF'), Buffer.alloc(64)]))
    models.select(models.importLocal(model))
    const a = await data(call('profiles:create', { name: 'A' })), b = await data(call('profiles:create', { name: 'B' }))
    await data(call('profiles:open', { id: a.id }))
    const made = await data(call('readings:create', { spreadId: 'question' })); const id = made.reading.id
    await call('readings:shuffle', { id }); for (let i = 0; i < 3; i++) await call('readings:pick', { id, index: i }); await call('readings:revealAll', { id })
    await data(call('ai:generate', { readingId: id }))
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    await data(call('profiles:open', { id: b.id })) // switching cancels jobs and closes A
    release('{}')
    await new Promise((r) => setTimeout(r, 50))
    expect(events.filter((e) => e.e === 'ai:done')).toHaveLength(0)
    const back = await data(call('profiles:open', { id: a.id }))
    expect(back.id).toBe(a.id)
    expect((await data(call('readings:get', { id }))).interpretation).toBeNull()
  })
  it('credits and disclaimer are available', async () => {
    const { call } = setup()
    const c = await data(call('about:credits')); expect(c.disclaimer).toMatch(/not medical/i)
  })
})

describe('preload channel list', () => {
  it('matches the IPC schema table exactly', () => { expect([...CHANNELS].sort()).toEqual(Object.keys(IPC).sort()) })
})

describe('deck service', () => {
  const ids = JSON.parse(readFileSync('src/data/cards.json', 'utf8')).map((c: any) => c.id)
  const svc = new DeckService('assets', tmpDir(), ids.map((id: string) => ({ id, name: id })))
  it('lists Arcana Original as complete and first', () => {
    const d = svc.list()[0]
    expect(d).toMatchObject({ id: 'arcana-original', generated: true, partial: false, coveredCards: 78, userDeck: false })
  })
  it('falls back to Arcana Original for unknown decks and rejects traversal', () => {
    const r = svc.resolve('missing-deck', 'the-sun')!
    expect(r.fellBack).toBe(true); expect(r.path).toContain(join('arcana-original', 'the-sun.svg'))
    expect(svc.resolve('arcana-original', '../../etc/passwd')).toBeNull()
    expect(svc.resolve('../x', 'the-sun')!.fellBack).toBe(true)
    expect(svc.resolve('arcana-original', 'back')!.alt).toMatch(/back/i)
  })
  it('every card has art with alt text', () => { for (const id of ids) expect(svc.resolve('arcana-original', id)!.alt.length, id).toBeGreaterThan(10) })
})
