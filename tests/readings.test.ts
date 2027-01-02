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
  it('month-ahead adapts card count to the calendar weeks of the selected month (4, 5, or 6)', async () => {
    const { getMonthWeeks } = await import('@shared/monthSpread')
    expect(getMonthWeeks('2027-02').map((w) => w.rangeLabel)).toEqual(['Feb 1–7', 'Feb 8–14', 'Feb 15–21', 'Feb 22–28'])
    expect(getMonthWeeks('2027-01').map((w) => w.rangeLabel)).toEqual(['Jan 1–3', 'Jan 4–10', 'Jan 11–17', 'Jan 18–24', 'Jan 25–31'])
    expect(getMonthWeeks('2027-05').map((w) => w.rangeLabel)).toEqual(['May 1–2', 'May 3–9', 'May 10–16', 'May 17–23', 'May 24–30', 'May 31'])

    const { s } = session()
    for (const [ym, expectedCards] of [['2027-02', 5], ['2027-01', 6], ['2027-05', 7]] as const) {
      const created = s.createReading({ spreadId: 'month-ahead', month: ym, question: 'How does this month unfold?' })
      if (!created.ok) throw new Error('unexpected crisis')
      const id = created.reading.id
      const spread = s.getSpreadFor(id)
      expect(spread.cardCount).toBe(expectedCards)
      expect(spread.positions).toHaveLength(expectedCards)
      s.shuffle(id)
      for (let i = 0; i < expectedCards; i++) s.pick(id, i * 2)
      s.revealAll(id)
      const done = s.interpret(id)
      expect(done.cards).toHaveLength(expectedCards)
      expect(done.interpretation!.content.perCard).toHaveLength(expectedCards)
    }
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
    expect(i.allTimeReadings).toBe(2)
    expect(i.topCards.length).toBeGreaterThan(0)
    expect(i.streak).toBeGreaterThanOrEqual(2)
  })
  it('insights filter readings by month key when ym is provided', () => {
    const { s } = session()
    const a = runFull(s, 'question')
    const b = runFull(s, 'question')
    const c = runFull(s, 'question')
    const db = (s as unknown as { db: { prepare: (sql: string) => { run: (...args: unknown[]) => void } } }).db
    db.prepare('UPDATE readings SET created_at = ? WHERE id = ?').run(new Date(2026, 11, 15, 12, 0).getTime(), a.id)
    db.prepare('UPDATE readings SET created_at = ? WHERE id = ?').run(new Date(2027, 0, 1, 12, 0).getTime(), b.id)
    db.prepare('UPDATE readings SET created_at = ? WHERE id = ?').run(new Date(2027, 0, 2, 12, 0).getTime(), c.id)

    const jan = s.getInsights('2027-01-02', '2027-01')
    expect(jan.totalReadings).toBe(2)
    expect(jan.allTimeReadings).toBe(3)
    const dec = s.getInsights('2027-01-02', '2026-12')
    expect(dec.totalReadings).toBe(1)
    expect(dec.allTimeReadings).toBe(3)
    const empty = s.getInsights('2027-01-02', '2026-11')
    expect(empty.totalReadings).toBe(0)
    expect(empty.allTimeReadings).toBe(3)
    expect(empty.topCards).toHaveLength(0)
    const all = s.getInsights('2027-01-02')
    expect(all.totalReadings).toBe(3)
    expect(() => s.getInsights('2027-01-02', 'bad')).toThrow()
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
  it('saves reading comments and exports comments, linked journal notes, and follow-up Q&A to Markdown and PDF HTML', async () => {
    const { readingToMarkdown, readingToHtml } = await import('@shared/export')
    const { s, pm } = session()
    const { id } = runFull(s, 'question')
    const saved = s.setReadingNotes(id, 'Felt surprisingly calm about this change.')
    expect(saved.notes).toBe('Felt surprisingly calm about this change.')
    expect(s.getReading(id)!.notes).toBe('Felt surprisingly calm about this change.')

    s.addMessage(id, 'user', 'What should I focus on first?')
    s.addMessage(id, 'assistant', 'Start with one quiet, honest conversation.')
    s.createJournal({ title: 'Evening note', body: 'Slept well after writing this down.', readingId: id })

    const rec = s.getReading(id)!
    const md = readingToMarkdown(rec, s.getSpreadFor(id), pm.content.cardById, rec.interpretation!.content, 'AI', {
      notes: rec.notes,
      followUps: s.listMessages(id),
      journalEntries: s.listJournal({ readingId: id }).map((j) => ({ title: j.title, body: j.body }))
    })
    expect(md).toContain('## Your comments & notes')
    expect(md).toContain('Felt surprisingly calm about this change.')
    expect(md).toContain('Evening note')
    expect(md).toContain('## Follow-up questions & answers')
    expect(md).toContain('What should I focus on first?')
    expect(md).toContain('Start with one quiet, honest conversation.')

    const html = readingToHtml(md)
    expect(html).toContain('Your comments &amp; notes')
    expect(html).toContain('Follow-up questions &amp; answers')
    expect(html).toContain('What should I focus on first?')
    expect(html).toContain('Start with one quiet, honest conversation.')
  })

  it('listInterpretations keeps original AI and translations switchable', () => {
    const { s } = session()
    const { id } = runFull(s, 'question')
    const base = s.getReading(id)!.interpretation!.content
    s.storeInterpretation(id, { source: 'ai', modelId: 'm', depth: 'standard', promptVersion: 'p6', content: { ...base, overall: 'English original.' } })
    s.storeInterpretation(id, { source: 'ai', modelId: 'm', depth: 'standard', promptVersion: 'tr-ta', content: { ...base, overall: 'தமிழ் மொழிபெயர்ப்பு.' } })
    const versions = s.listInterpretations(id)
    expect(versions).toHaveLength(2)
    expect(versions.map((v) => v.promptVersion).sort()).toEqual(['p6', 'tr-ta'])
  })
})
