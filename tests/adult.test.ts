import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { makeManager, tmpDir } from './helpers'
import { DeckService } from '../electron/services/decks'
import { ImageFetcher, SAFETY_BLOCK } from '../electron/services/imageFetcher'
import { createHandlers, dispatch } from '../electron/ipc/handlers'
import { ModelManager } from '../electron/services/models'
import { AiReader } from '../electron/services/ai/aiReader'
import { AiConnection } from '../electron/services/ai/connection'
import { templateReading } from '@shared/engine/reader'
import { bundledContent } from '../electron/services/content'

const content = bundledContent()
const cards = content.cards.map((c) => ({ id: c.id, name: c.name }))
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)])

describe('adult spreads and readings are gated per profile', () => {
  it('hidden and unusable until enabled; hidden again when disabled', () => {
    const { pm } = makeManager(); const s = pm.open(pm.create({ name: 'A' }).id)
    expect(s.listSpreads().filter((x) => x.adult)).toHaveLength(0)
    expect(() => s.createReading({ spreadId: 'adult-desire' })).toThrow(/Unknown spread/)
    s.setSetting('adult_enabled', 'true')
    expect(s.listSpreads().filter((x) => x.adult).map((x) => x.id).sort()).toEqual(['adult-desire', 'adult-shared'])
    const made = s.createReading({ spreadId: 'adult-desire', question: 'What do I want?' }); if (!made.ok) throw new Error()
    const id = made.reading.id; s.shuffle(id); for (let i = 0; i < 4; i++) s.pick(id, i); s.revealAll(id); s.interpret(id)
    expect(s.listReadings()).toHaveLength(1)
    s.setSetting('adult_enabled', 'false')
    expect(s.listReadings()).toHaveLength(0); expect(s.findUnfinished()).toBeNull()
  })
  it('one profile enabling it does not affect another', () => {
    const { pm } = makeManager(); const a = pm.create({ name: 'A' }), b = pm.create({ name: 'B' })
    pm.open(a.id).setSetting('adult_enabled', 'true')
    expect(pm.open(b.id).getSettings().adult_enabled).toBe('false')
  })
})

describe('adult reading text', () => {
  const draw = (ids: string[]) => ids.map((id, i) => ({ card: content.cardById.get(id)!, reversed: i === 1, position: `P${i}` }))
  const base = { seed: 's', question: 'q', spread: { name: 'x', positions: [{ label: 'P0', description: 'd.' }, { label: 'P1', description: 'd.' }] }, combos: [] }
  it('adds a consent-centered line and notice, but not in quick depth', () => {
    const r = templateReading({ ...base, mode: 'adult', depth: 'standard', draw: draw(['the-lovers', 'ace-of-swords']) })
    expect(r.notice).toMatch(/18\+/); expect(r.perCard[1].text).toMatch(/Consent is clear/); expect(r.perCard[1].text).toMatch(/Reversed, this may point/)
    expect(templateReading({ ...base, mode: 'adult', depth: 'quick', draw: draw(['the-lovers', 'ace-of-swords']) }).perCard[0].text).not.toMatch(/intimate|desire/i)
    expect(templateReading({ ...base, mode: 'question', depth: 'standard', draw: draw(['the-lovers', 'ace-of-swords']) }).notice).toBeUndefined()
  })
})

describe('adult decks', () => {
  const pages = (list: { title: string; w?: number; h?: number; license?: string; desc?: string }[]) => Object.fromEntries(list.map((p, i) => [i, { title: p.title, index: i, imageinfo: [{ url: `https://upload.wikimedia.org/${encodeURIComponent(p.title)}`, thumburl: `https://upload.wikimedia.org/t/${encodeURIComponent(p.title)}`, descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title)}`, mime: 'image/jpeg', width: p.w ?? 1200, height: p.h ?? 800, extmetadata: { LicenseShortName: { value: p.license ?? 'Public domain' }, Artist: { value: 'Old Master' }, ImageDescription: { value: p.desc ?? 'Miniature painting of lovers' } } }] }]))
  const fake = (list: Parameters<typeof pages>[0]) => (async (url: string) => url.includes('/w/api.php') ? new Response(JSON.stringify({ query: { pages: pages(list) } })) : new Response(new Uint8Array(jpg), { headers: { 'content-length': String(jpg.length) } })) as unknown as typeof fetch
  const spec = { name: 'Test Deck', queries: ['q1'], adult: true, caption: true }

  it('builds a hidden-by-default adult deck from free images only, with the safety filter', async () => {
    let allowed = true
    const decks = new DeckService('assets', tmpDir(), cards, () => allowed)
    const f = new ImageFetcher(decks, fake([
      { title: 'File:Kama Sutra miniature 1.jpg' }, { title: 'File:Kama Sutra miniature 2.jpg' }, { title: 'File:Shunga print 3.jpg' },
      { title: 'File:NC art.jpg', license: 'CC BY-NC 4.0' }, { title: 'File:Tiny.jpg', w: 200, h: 200 },
      { title: 'File:Young girl and boy.jpg' }, { title: 'File:Innocent scene.jpg', desc: 'A child watches' }
    ]), 0)
    const r = await f.buildPooledDeck(spec, cards, () => {})
    expect(r.added).toHaveLength(3); expect(r.rejected).toBeGreaterThanOrEqual(3)
    expect(decks.list().find((d) => d.id === r.deckId)).toMatchObject({ adult: true, caption: true, userDeck: true, coveredCards: 3 })
    allowed = false
    expect(decks.list().some((d) => d.id === r.deckId)).toBe(false)
    expect(decks.resolve(r.deckId, cards[0].id)!.fellBack).toBe(true) // not served
    expect(() => decks.cardStatus(r.deckId)).toThrow(/not found/)
    expect(() => decks.clone(r.deckId, 'x')).toThrow(/not found/)
    expect(() => decks.setImage(r.deckId, cards[5].id, jpg)).toThrow(/not found/)
  })
  it('refuses to build when nothing safe and free is found', async () => {
    const decks = new DeckService('assets', tmpDir(), cards, () => true)
    await expect(new ImageFetcher(decks, fake([{ title: 'File:NC.jpg', license: 'CC BY-NC 4.0' }]), 0).buildPooledDeck(spec, cards, () => {})).rejects.toThrow(/No free-licensed images/)
  })
  it('safety block covers minors and non-consensual terms', () => {
    for (const w of ['child', 'Teen girl', 'underage', 'rape', 'non-consensual', 'loli', 'incest', 'infant']) expect(SAFETY_BLOCK.test(w), w).toBe(true)
    expect(SAFETY_BLOCK.test('Kama Sutra miniature lovers Rajasthan')).toBe(false)
  })
})

describe('adult ipc', () => {
  function setup() {
    const { pm } = makeManager(); const models = new ModelManager(tmpDir())
    const decks = new DeckService('assets', tmpDir(), cards, () => pm.current?.adultEnabled ?? false)
    const offline = (async () => { throw new Error('offline') }) as unknown as typeof fetch
    const h = createHandlers({ pm, decks, models, ai: new AiReader({ async load() {}, async unload() {}, async generate() { return '' }, cancel() {}, dispose() {} }, () => models.getSettings()),
      aiConn: new AiConnection(join(tmpDir(), 'c.json'), () => ({ ref: null, label: '' }), offline), fetcher: new ImageFetcher(decks, offline, 0), appVersion: 't', emit: () => {}, credits: () => ({ art: '', data: '' }),
      ui: { saveFile: async () => null, openFile: async () => null, openImage: async () => null, htmlToPdf: async () => Buffer.from('') } })
    return { pm, decks, call: (c: string, i?: unknown) => dispatch(h, c, i) }
  }
  it('buildPool is refused while adult content is off', async () => {
    const { pm, call } = setup(); pm.open(pm.create({ name: 'A' }).id)
    expect(await call('decks:buildPool', { preset: 'kamasutra' })).toMatchObject({ ok: false, error: expect.stringMatching(/Turn on adult/) })
    expect(await call('decks:buildPool', { preset: 'nonsense' })).toEqual({ ok: false, error: 'Invalid input' })
  })
  it('turning adult off while an adult deck is the default resets to Arcana Original', async () => {
    const { pm, decks, call } = setup(); const s = pm.open(pm.create({ name: 'A' }).id)
    await call('settings:set', { key: 'adult_enabled', value: 'true' })
    const id = decks.createDeck({ name: 'Mature', adult: true, caption: true, license: 'x', source: 'x' })
    await call('settings:set', { key: 'deck_id', value: id }); expect(s.getSettings().deck_id).toBe(id)
    await call('settings:set', { key: 'adult_enabled', value: 'false' })
    expect(s.getSettings().deck_id).toBe('arcana-original')
  })
})
