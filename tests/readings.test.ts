import { describe, expect, it } from 'vitest'
import { makeManager } from './helpers'
import { ProfileManager } from '../electron/services/profiles'
import type { ProfileSession } from '../electron/services/profileSession'
import { SPREAD_IDS } from './spreadIds'

function session(opts = {}): { pm: ProfileManager; s: ProfileSession } {
  const { pm } = makeManager(opts)
  const p = pm.create({ name: 'Reader' })
  return { pm, s: pm.open(p.id) }
}
function runFull(s: ProfileSession, spreadId: string, question = '') {
  const c = s.createReading({ spreadId, question })
  if (!c.ok) throw new Error('crisis')
  const id = c.reading.id
  s.shuffle(id)
  const spread = s.getSpreadFor(id)
  for (let i = 0; i < spread.cardCount; i++) s.pick(id, i * 3)
  for (let i = 0; i < spread.cardCount; i++) s.reveal(id)
  return { id, spread, reading: s.interpret(id) }
}

describe('reading flow', () => {
  it('every MVP mode completes and saves to the active profile', () => {
    const { s } = session()
    for (const sid of SPREAD_IDS) {
      const { id, spread, reading } = runFull(s, sid, 'What should I focus on?')
      expect(reading.state).toBe('interpreted')
      expect(reading.cards).toHaveLength(spread.cardCount)
      expect(new Set(reading.cards.map((c) => c.cardId)).size).toBe(spread.cardCount)
      expect(reading.interpretation?.source).toBe('rules')
      expect(reading.interpretation?.content.perCard).toHaveLength(spread.cardCount)
      expect(s.save(id).state).toBe('saved')
    }
    expect(s.listReadings()).toHaveLength(SPREAD_IDS.length)
  })
  it('hides card faces until revealed and blocks cheating', () => {
    const { s } = session()
    const c = s.createReading({ spreadId: 'question' }); if (!c.ok) throw new Error()
    const id = c.reading.id
    s.shuffle(id)
    s.pick(id, 5); s.pick(id, 6)
    expect(s.getReading(id)!.cards).toHaveLength(0)
    expect(() => s.pick(id, 5)).toThrow(/already picked/)
    expect(() => s.pick(id, 99)).toThrow(/Invalid/)
    expect(() => s.reveal(id)).toThrow(/Pick all cards/)
    expect(() => s.interpret(id)).toThrow(/Reveal all/)
    s.pick(id, 7)
    expect(() => s.shuffle(id)).toThrow(/after cards/)
    expect(s.reveal(id).cards).toHaveLength(1)
  })
  it('resumes an interrupted reading after the app closes', () => {
    const { pm, s } = session()
    const c = s.createReading({ spreadId: 'love', question: 'Resume me' }); if (!c.ok) throw new Error()
    const id = c.reading.id
    s.shuffle(id); s.pick(id, 10); s.pick(id, 20)
    const before = s.getReading(id)!
    const pid = s.profileId
    const root = pm.rootDir
    pm.close()
    const pm2 = new ProfileManager(root)
    const s2 = pm2.open(pid)
    const resumed = s2.findUnfinished()!
    expect(resumed.id).toBe(id)
    expect(resumed.state).toBe('selecting')
    expect(resumed.picks).toEqual(before.picks)
    s2.pick(id, 30); s2.pick(id, 40); s2.pick(id, 50)
    s2.revealAll(id)
    expect(s2.interpret(id).state).toBe('interpreted')
    expect(s2.findUnfinished()).toBeNull()
    pm2.close()
  })
  it('honors reversal setting and stores the deck used', () => {
    const { s } = session()
    s.setSetting('reversal_probability', '0')
    const { reading } = runFull(s, 'love')
    expect(reading.cards.every((c) => !c.isReversed)).toBe(true)
    expect(reading.deckId).toBe('arcana-original')
    s.setSetting('deck_id', 'other-deck')
    expect(s.getReading(reading.id)!.deckId).toBe('arcana-original')
    expect(() => s.setSetting('reversal_probability', '3')).toThrow()
  })
  it('regenerates at another depth', () => {
    const { s } = session()
    const { id, reading } = runFull(s, 'question', 'x')
    const quick = s.interpret(id, 'quick')
    const deep = s.interpret(id, 'deep')
    expect(quick.depth).toBe('quick'); expect(deep.depth).toBe('deep')
    expect(deep.interpretation!.content.overall.length).toBeGreaterThan(quick.interpretation!.content.overall.length)
    expect(reading.state).toBe('interpreted')
  })
  it('skips the reading for distress and creates nothing', () => {
    const { s } = session()
    const r = s.createReading({ spreadId: 'question', question: 'I want to die' })
    expect(r.ok).toBe(false)
    expect(s.findUnfinished()).toBeNull()
  })
  it('custom spreads work', () => {
    const { s } = session()
    const sp = s.createCustomSpread({ name: 'Mine', positions: [{ label: 'One' }, { label: 'Two' }] })
    const { reading } = runFull(s, sp.id)
    expect(reading.cards).toHaveLength(2)
    s.deleteCustomSpread(sp.id)
    expect(s.getReading(reading.id)!.cards).toHaveLength(2)
  })
})

describe('daily card, favorites, insights', () => {
  it('draws one daily card per date and keeps it stable', () => {
    const { s } = session()
    const a = s.getDailyCard('2026-12-19'), b = s.getDailyCard('2026-12-19')
    expect(b).toEqual(a)
    expect(() => s.getDailyCard('bad')).toThrow()
  })
  it('favorites and notes', () => {
    const { s } = session()
    expect(s.toggleFavorite('the-sun')).toBe(true)
    expect(s.toggleFavorite('the-sun')).toBe(false)
    s.setCardNote('the-sun', 'my note')
    expect(s.listFavorites().find((f) => f.cardId === 'the-sun')).toMatchObject({ favorite: false, note: 'my note' })
    expect(() => s.toggleFavorite('nope')).toThrow()
  })
  it('insights are descriptive and streak counts consecutive days', () => {
    const { s } = session()
    runFull(s, 'love'); runFull(s, 'question')
    s.getDailyCard('2026-12-18'); s.getDailyCard('2026-12-19')
    const i = s.getInsights('2026-12-19')
    expect(i.totalReadings).toBe(2)
    expect(i.topCards.length).toBeGreaterThan(0)
    expect(i.streak).toBeGreaterThanOrEqual(2)
  })
})

describe('journal', () => {
  it('create, edit, search, tag and link to a reading', () => {
    const { s } = session()
    const { id } = runFull(s, 'question')
    const e = s.createJournal({ title: 'Moonlit thoughts', body: 'Watched the sunrise over the hills', tags: ['Calm', 'river walk'], readingId: id })
    expect(e.tags).toEqual(['calm', 'river-walk'])
    s.updateJournal(e.id, { body: 'Watched the sunset over the harbour' })
    expect(s.listJournal({ query: 'sunrise' })).toHaveLength(0)
    expect(s.listJournal({ query: 'harb' })).toHaveLength(1)
    expect(s.listJournal({ query: 'moonlit sunset' })).toHaveLength(1)
    expect(s.listJournal({ tag: 'calm' })).toHaveLength(1)
    expect(s.listJournal({ readingId: id })).toHaveLength(1)
    expect(s.listJournal({ query: '"; DROP TABLE' })).toHaveLength(0)
    s.deleteJournal(e.id)
    expect(s.listJournal()).toHaveLength(0)
    expect(s.listJournal({ query: 'harbour' })).toHaveLength(0)
  })
  it('keeps the entry when its reading is deleted', () => {
    const { s } = session()
    const { id } = runFull(s, 'question')
    const e = s.createJournal({ title: 't', readingId: id })
    s.deleteReading(id)
    expect(s.getJournal(e.id)!.readingId).toBeNull()
  })
})
