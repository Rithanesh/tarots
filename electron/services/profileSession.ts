import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { openDb, migrate, PROFILE_MIGRATIONS, type Db } from './db'
import { AI_LANGUAGE_IDS } from '@shared/languages'
import type { Content } from './content'
import { buildShuffledDeck, rollReversed, secureShuffle, type DeckSlot, type RandomInt } from '@shared/engine/rng'
import { assertTransition } from '@shared/engine/state'
import { templateReading } from '@shared/engine/reader'
import { assessQuestion } from '@shared/engine/safety'
import { buildMonthAheadSpread, isValidYm } from '@shared/monthSpread'
import { InterpretationSchema, SpreadSchema, type InterpretationContent, type Spread } from '@shared/schemas'
import type { DailyCard, Depth, FavoriteCard, Insights, JournalEntry, Mode, ReadingRecord, ReadingState, StoredInterpretation } from '@shared/types'

export const DEFAULT_DECK = 'arcana-original'
export const SETTING_DEFAULTS = {
  deck_id: DEFAULT_DECK, reversal_probability: '0.5', default_depth: 'standard', theme: 'dark', reduced_motion: 'system',
  streak_enabled: 'false', ai_enabled: 'true', ai_style: 'warm', ai_language: 'en', auto_fetch_images: 'false', adult_enabled: 'false',
  pdf_template: 'parchment', pdf_thumbnails: 'true'
} as const
export type SettingKey = keyof typeof SETTING_DEFAULTS
const SETTING_KEYS = Object.keys(SETTING_DEFAULTS) as SettingKey[]

export class CrisisError extends Error {
  constructor(public readonly userMessage: string) { super('crisis') }
}

type CreateResult = { ok: true; reading: ReadingRecord } | { ok: false; crisis: true; message: string }

export class ProfileSession {
  private closed = false
  readonly db: Db

  constructor(readonly profileId: string, readonly dbPath: string, private content: Content, private rnd: RandomInt = randomInt) {
    this.db = openDb(dbPath)
    migrate(this.db, dbPath, PROFILE_MIGRATIONS)
  }

  private guard(): void { if (this.closed) throw new Error('Profile session is closed') }
  close(): void {
    if (this.closed) return
    this.closed = true
    try { this.db.pragma('wal_checkpoint(TRUNCATE)') } catch { /* ignore */ }
    this.db.close()
  }
  get isClosed(): boolean { return this.closed }

  // ---------- settings ----------
  getSettings(): Record<SettingKey, string> {
    this.guard()
    const rows = this.db.prepare('SELECT key, value FROM profile_settings').all() as { key: string; value: string }[]
    const out: Record<string, string> = { ...SETTING_DEFAULTS }
    for (const r of rows) if (SETTING_KEYS.includes(r.key as SettingKey)) out[r.key] = r.value
    return out as Record<SettingKey, string>
  }
  setSetting(key: SettingKey, value: string): void {
    this.guard()
    if (!SETTING_KEYS.includes(key)) throw new Error('Unknown setting')
    if (key === 'reversal_probability') { const n = Number(value); if (!Number.isFinite(n) || !(n >= 0 && n <= 1)) throw new Error('reversal_probability must be 0..1') }
    if (key === 'default_depth' && !['quick', 'standard', 'deep'].includes(value)) throw new Error('bad depth')
    if (key === 'theme' && !['dark', 'light'].includes(value)) throw new Error('bad theme')
    if (key === 'reduced_motion' && !['system', 'on', 'off'].includes(value)) throw new Error('bad reduced_motion')
    if (key === 'ai_style' && !['warm', 'direct', 'poetic', 'reflective'].includes(value)) throw new Error('bad ai_style')
    if (key === 'ai_language' && !(AI_LANGUAGE_IDS as readonly string[]).includes(value)) throw new Error('bad ai_language')
    if (key === 'pdf_template' && !['parchment', 'celestial', 'botanical', 'minimal'].includes(value)) throw new Error('bad pdf_template')
    if (key === 'deck_id' && !/^[a-z0-9-]+$/.test(value)) throw new Error('bad deck_id')
    if (['streak_enabled', 'ai_enabled', 'auto_fetch_images', 'adult_enabled', 'pdf_thumbnails'].includes(key) && !['true', 'false'].includes(value)) throw new Error('bad boolean setting')
    this.db.prepare('INSERT INTO profile_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  // ---------- spreads ----------
  get adultEnabled(): boolean { return this.getSettings().adult_enabled === 'true' }
  listSpreads(): Spread[] {
    this.guard()
    const custom = (this.db.prepare('SELECT json FROM custom_spreads ORDER BY created_at').all() as { json: string }[]).map((r) => SpreadSchema.parse(JSON.parse(r.json)))
    // Only decks/cards are gated by 18+; all spreads and readings stay visible to every profile.
    return [...this.content.spreads, ...custom]
  }
  private findSpread(id: string): Spread {
    const s = this.listSpreads().find((x) => x.id === id)
    if (!s) throw new Error('Unknown spread')
    return s
  }
  createCustomSpread(input: unknown): Spread {
    this.guard()
    const raw = z.object({ name: z.string().trim().min(1).max(60), description: z.string().max(300).default(''), positions: z.array(z.object({ label: z.string().trim().min(1).max(60), description: z.string().max(200).default('') })).min(1).max(12) }).parse(input)
    const n = raw.positions.length
    const spread = SpreadSchema.parse({
      id: `custom-${randomUUID().slice(0, 8)}`, name: raw.name, mode: 'custom', builtin: false,
      description: raw.description || 'A custom spread.', cardCount: n,
      positions: raw.positions.map((p, i) => ({
        label: p.label, description: p.description || p.label, hint: 'What stands out to you here?',
        x: n === 1 ? 50 : 10 + (80 * i) / (n - 1), y: 50
      })),
      suggestedQuestions: []
    })
    this.db.prepare('INSERT INTO custom_spreads (id, json, created_at) VALUES (?, ?, ?)').run(spread.id, JSON.stringify(spread), Date.now())
    return spread
  }
  deleteCustomSpread(id: string): void {
    this.guard()
    this.db.prepare('DELETE FROM custom_spreads WHERE id = ?').run(id)
  }

  // ---------- readings ----------
  createReading(input: { spreadId: string; question?: string; depth?: Depth; month?: string }): CreateResult {
    this.guard()
    const question = (input.question ?? '').trim().slice(0, 500)
    const assessed = assessQuestion(question)
    if (assessed.kind === 'crisis') return { ok: false, crisis: true, message: assessed.message }
    let spread = this.findSpread(input.spreadId)
    if (spread.id === 'month-ahead') {
      const ym = input.month ?? localDate(Date.now()).slice(0, 7)
      if (!isValidYm(ym)) throw new Error('Invalid month key')
      spread = buildMonthAheadSpread(spread, ym)
    }
    const settings = this.getSettings()
    const id = randomUUID()
    this.db.prepare(`INSERT INTO readings (id, mode, spread_id, spread_json, question, state, depth, deck_id, created_at)
      VALUES (?, ?, ?, ?, ?, 'created', ?, ?, ?)`).run(id, spread.mode, spread.id, JSON.stringify(spread), question, input.depth ?? settings.default_depth, settings.deck_id, Date.now())
    return { ok: true, reading: this.getReading(id)! }
  }

  private row(id: string) {
    const r = this.db.prepare('SELECT * FROM readings WHERE id = ?').get(id) as ReadingRow | undefined
    if (!r) throw new Error('Reading not found')
    return r
  }
  private setState(r: ReadingRow, to: ReadingState): void {
    assertTransition(r.state, to)
    this.db.prepare('UPDATE readings SET state = ? WHERE id = ?').run(to, r.id)
  }

  shuffle(readingId: string): ReadingRecord {
    this.guard()
    const r = this.row(readingId)
    if (r.state === 'created') this.setState(r, 'shuffled')
    else if (!(r.state === 'shuffled' || (r.state === 'selecting' && JSON.parse(r.picks_json).length === 0))) throw new Error('Cannot shuffle after cards have been picked')
    const deck = buildShuffledDeck(this.content.cards.map((c) => c.id), Number(this.getSettings().reversal_probability), this.rnd)
    this.db.prepare('UPDATE readings SET deck_order_json = ? WHERE id = ?').run(JSON.stringify(deck), readingId)
    return this.getReading(readingId)!
  }

  pick(readingId: string, deckIndex: number): ReadingRecord {
    this.guard()
    const r = this.row(readingId)
    if (r.state !== 'shuffled' && r.state !== 'selecting') throw new Error('Reading is not in the picking stage')
    const deck: DeckSlot[] = JSON.parse(r.deck_order_json ?? '[]')
    const picks: number[] = JSON.parse(r.picks_json)
    const spread: Spread = JSON.parse(r.spread_json)
    if (!Number.isInteger(deckIndex) || deckIndex < 0 || deckIndex >= deck.length) throw new Error('Invalid card position')
    if (picks.includes(deckIndex)) throw new Error('Card already picked')
    if (picks.length >= spread.cardCount) throw new Error('All cards already picked')
    this.db.transaction(() => {
      if (r.state === 'shuffled') this.setState(r, 'selecting')
      picks.push(deckIndex)
      this.db.prepare('UPDATE readings SET picks_json = ? WHERE id = ?').run(JSON.stringify(picks), readingId)
      const slot = deck[deckIndex]
      this.db.prepare('INSERT INTO drawn_cards (reading_id, position_index, card_id, is_reversed) VALUES (?, ?, ?, ?)').run(readingId, picks.length - 1, slot.cardId, slot.reversed ? 1 : 0)
    })()
    return this.getReading(readingId)!
  }

  reveal(readingId: string): ReadingRecord {
    this.guard()
    const r = this.row(readingId)
    const spread: Spread = JSON.parse(r.spread_json)
    const picks: number[] = JSON.parse(r.picks_json)
    if (r.state !== 'selecting') throw new Error('Reading is not ready to reveal')
    if (picks.length < spread.cardCount) throw new Error('Pick all cards first')
    const next = r.revealed_count + 1
    this.db.prepare('UPDATE readings SET revealed_count = ? WHERE id = ?').run(next, readingId)
    if (next >= spread.cardCount) this.setState(r, 'revealed')
    return this.getReading(readingId)!
  }
  revealAll(readingId: string): ReadingRecord {
    this.guard()
    const r = this.row(readingId)
    const spread: Spread = JSON.parse(r.spread_json)
    if (r.state !== 'selecting') return this.getReading(readingId)!
    if (JSON.parse(r.picks_json).length < spread.cardCount) throw new Error('Pick all cards first')
    this.db.prepare('UPDATE readings SET revealed_count = ? WHERE id = ?').run(spread.cardCount, readingId)
    this.setState(r, 'revealed')
    return this.getReading(readingId)!
  }

  /** Builds (or rebuilds at another depth) the offline template reading and stores it. */
  interpret(readingId: string, depth?: Depth): ReadingRecord {
    this.guard()
    const r = this.row(readingId)
    if (!['revealed', 'interpreted', 'saved'].includes(r.state)) throw new Error('Reveal all cards first')
    const d: Depth = depth ?? (r.depth as Depth)
    if (d !== r.depth) this.db.prepare('UPDATE readings SET depth = ? WHERE id = ?').run(d, readingId)
    const spread: Spread = JSON.parse(r.spread_json)
    const drawn = this.drawnRows(readingId)
    const content = templateReading({
      seed: `${readingId}:${d}`, mode: r.mode as Mode, question: r.question, depth: d, spread,
      draw: drawn.map((x) => ({ card: this.content.cardById.get(x.card_id)!, reversed: !!x.is_reversed, position: spread.positions[x.position_index].label })),
      combos: this.content.combos
    })
    this.storeInterpretation(readingId, { source: 'rules', modelId: null, depth: d, promptVersion: null, content })
    if (r.state === 'revealed') this.setState(r, 'interpreted')
    return this.getReading(readingId)!
  }

  storeInterpretation(readingId: string, i: { source: 'rules' | 'ai'; modelId: string | null; depth: Depth; promptVersion: string | null; content: InterpretationContent }): void {
    this.guard()
    const content = InterpretationSchema.parse(i.content)
    this.db.prepare(`INSERT INTO interpretations (reading_id, source, model_id, depth, prompt_version, content_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(readingId, i.source, i.modelId, i.depth, i.promptVersion, JSON.stringify(content), Date.now())
  }

  /** Returns the latest stored interpretation per version bucket (original AI + each tr-<lang> translation; falls back to rules). */
  listInterpretations(readingId: string): StoredInterpretation[] {
    this.guard()
    const r = this.row(readingId)
    const rows = this.db.prepare('SELECT * FROM interpretations WHERE reading_id = ? AND depth = ? ORDER BY id DESC').all(readingId, r.depth) as InterpRow[]
    const seen = new Set<string>()
    const out: StoredInterpretation[] = []
    for (const row of rows) {
      const bucket = row.source === 'rules'
        ? 'rules'
        : row.prompt_version?.startsWith('tr-')
          ? row.prompt_version
          : 'ai-original'
      if (seen.has(bucket)) continue
      seen.add(bucket)
      out.push(mapInterp(row))
    }
    const aiVersions = out.filter((x) => x.source === 'ai')
    return aiVersions.length ? aiVersions : out
  }

  save(readingId: string): ReadingRecord {
    this.guard()
    const r = this.row(readingId)
    if (r.state === 'interpreted') this.setState(r, 'saved')
    else if (r.state !== 'saved') throw new Error('Interpret the reading before saving')
    return this.getReading(readingId)!
  }

  setReadingNotes(readingId: string, notes: string): ReadingRecord {
    this.guard()
    this.row(readingId)
    this.db.prepare('UPDATE readings SET notes = ? WHERE id = ?').run(notes.slice(0, 10000), readingId)
    return this.getReading(readingId)!
  }

  deleteReading(readingId: string): void { this.guard(); this.db.prepare('DELETE FROM readings WHERE id = ?').run(readingId) }

  private drawnRows(readingId: string) {
    return this.db.prepare('SELECT position_index, card_id, is_reversed FROM drawn_cards WHERE reading_id = ? ORDER BY position_index').all(readingId) as { position_index: number; card_id: string; is_reversed: number }[]
  }

  getReading(readingId: string): ReadingRecord | null {
    this.guard()
    const r = this.db.prepare('SELECT * FROM readings WHERE id = ?').get(readingId) as ReadingRow | undefined
    if (!r) return null
    const deck: DeckSlot[] = JSON.parse(r.deck_order_json ?? '[]')
    const picks: number[] = JSON.parse(r.picks_json)
    const cards = this.drawnRows(readingId).filter((x) => x.position_index < r.revealed_count)
      .map((x) => ({ positionIndex: x.position_index, cardId: x.card_id, isReversed: !!x.is_reversed }))
    const ir = this.db.prepare('SELECT * FROM interpretations WHERE reading_id = ? AND depth = ? ORDER BY id DESC LIMIT 1').get(readingId, r.depth) as InterpRow | undefined
    return {
      id: r.id, mode: r.mode as Mode, spreadId: r.spread_id, question: r.question, state: r.state, depth: r.depth as Depth, deckId: r.deck_id,
      createdAt: r.created_at, pickCount: picks.length, revealedCount: r.revealed_count, cards,
      interpretation: ir ? mapInterp(ir) : null, deckSize: deck.length, picks, notes: r.notes ?? ''
    }
  }
  getSpreadFor(readingId: string): Spread { return JSON.parse(this.row(readingId).spread_json) }

  listReadings(limit = 100): (ReadingRecord & { spreadName: string })[] {
    this.guard()
    const rows = this.db.prepare("SELECT id, spread_json FROM readings WHERE state IN ('interpreted','saved') ORDER BY created_at DESC LIMIT ?").all(limit) as { id: string; spread_json: string }[]
    return rows.map((x) => ({ ...this.getReading(x.id)!, spreadName: (JSON.parse(x.spread_json) as Spread).name }))
  }
  findUnfinished(): ReadingRecord | null {
    this.guard()
    const r = this.db.prepare("SELECT id FROM readings WHERE state IN ('created','shuffled','selecting','revealed') ORDER BY created_at DESC LIMIT 1").get() as { id: string } | undefined
    return r ? this.getReading(r.id) : null
  }
  readingCount(): number {
    this.guard()
    return (this.db.prepare("SELECT COUNT(*) c FROM readings WHERE state IN ('interpreted','saved')").get() as { c: number }).c
  }

  // ---------- daily card ----------
  getDailyCard(date: string): DailyCard {
    this.guard()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Bad date')
    const existing = this.db.prepare('SELECT * FROM daily_cards WHERE date = ?').get(date) as { card_id: string; is_reversed: number; deck_id: string } | undefined
    if (existing) return { date, cardId: existing.card_id, isReversed: !!existing.is_reversed, deckId: existing.deck_id }
    const s = this.getSettings()
    const [card] = secureShuffle(this.content.cards, this.rnd)
    const reversed = rollReversed(Number(s.reversal_probability), this.rnd)
    this.db.prepare('INSERT INTO daily_cards (date, card_id, is_reversed, deck_id) VALUES (?, ?, ?, ?)').run(date, card.id, reversed ? 1 : 0, s.deck_id)
    return { date, cardId: card.id, isReversed: reversed, deckId: s.deck_id }
  }
  listDailyCards(): DailyCard[] {
    this.guard()
    return (this.db.prepare('SELECT date, card_id, is_reversed, deck_id FROM daily_cards ORDER BY date ASC').all() as { date: string; card_id: string; is_reversed: number; deck_id: string }[])
      .map((r) => ({ date: r.date, cardId: r.card_id, isReversed: !!r.is_reversed, deckId: r.deck_id }))
  }
  getDailyReflection(date: string): { date: string; cardId: string; isReversed: boolean; text: string; source: string } | null {
    this.guard()
    const r = this.db.prepare('SELECT date, card_id, is_reversed, text, source FROM daily_reflections WHERE date = ?').get(date) as { date: string; card_id: string; is_reversed: number; text: string; source: string } | undefined
    return r ? { date: r.date, cardId: r.card_id, isReversed: !!r.is_reversed, text: r.text, source: r.source } : null
  }
  saveDailyReflection(i: { date: string; cardId: string; isReversed: boolean; text: string; source?: string }): void {
    this.guard()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date)) throw new Error('Bad date')
    if (!this.content.cardById.has(i.cardId)) throw new Error('Unknown card')
    const src = i.source === 'rules' ? 'rules' : 'ai'
    this.db.prepare(`INSERT INTO daily_reflections (date, card_id, is_reversed, text, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET card_id = excluded.card_id, is_reversed = excluded.is_reversed, text = excluded.text, source = excluded.source, created_at = excluded.created_at`)
      .run(i.date, i.cardId, i.isReversed ? 1 : 0, i.text.slice(0, 4000), src, Date.now())
  }
  listDoneSummaries(): { period: 'weekly' | 'monthly'; key: string }[] {
    this.guard()
    return (this.db.prepare('SELECT period, period_key FROM period_summaries').all() as { period: 'weekly' | 'monthly'; period_key: string }[])
      .map((r) => ({ period: r.period, key: r.period_key }))
  }
  markSummaryDone(period: 'weekly' | 'monthly', key: string, journalId?: number | null): void {
    this.guard()
    this.db.prepare(`INSERT INTO period_summaries (period, period_key, journal_id, created_at)
      VALUES (?, ?, ?, ?) ON CONFLICT(period, period_key) DO UPDATE SET journal_id = excluded.journal_id, created_at = excluded.created_at`)
      .run(period, key, journalId ?? null, Date.now())
  }
  purgeDailyMonth(ym: string): void {
    this.guard()
    if (!/^\d{4}-\d{2}$/.test(ym)) throw new Error('Bad month key')
    this.db.prepare('DELETE FROM daily_reflections WHERE date LIKE ?').run(`${ym}-%`)
  }

  // ---------- favorites ----------
  listFavorites(): FavoriteCard[] {
    this.guard()
    return (this.db.prepare('SELECT card_id, is_favorite, note, created_at FROM favorite_cards').all() as { card_id: string; is_favorite: number; note: string; created_at: number }[])
      .map((r) => ({ cardId: r.card_id, note: r.note, createdAt: r.created_at, favorite: !!r.is_favorite }))
  }
  toggleFavorite(cardId: string): boolean {
    this.guard()
    if (!this.content.cardById.has(cardId)) throw new Error('Unknown card')
    const row = this.db.prepare('SELECT is_favorite FROM favorite_cards WHERE card_id = ?').get(cardId) as { is_favorite: number } | undefined
    const next = row ? (row.is_favorite ? 0 : 1) : 1
    this.db.prepare('INSERT INTO favorite_cards (card_id, is_favorite, note, created_at) VALUES (?, ?, \'\', ?) ON CONFLICT(card_id) DO UPDATE SET is_favorite = excluded.is_favorite').run(cardId, next, Date.now())
    return !!next
  }
  setCardNote(cardId: string, note: string): void {
    this.guard()
    if (!this.content.cardById.has(cardId)) throw new Error('Unknown card')
    const n = note.slice(0, 2000)
    this.db.prepare('INSERT INTO favorite_cards (card_id, is_favorite, note, created_at) VALUES (?, 0, ?, ?) ON CONFLICT(card_id) DO UPDATE SET note = excluded.note').run(cardId, n, Date.now())
  }

  // ---------- journal ----------
  private mapJournal(r: JournalRow): JournalEntry {
    return { id: r.id, title: r.title, body: r.body, tags: r.tags ? r.tags.split(',').filter(Boolean) : [], readingId: r.reading_id, createdAt: r.created_at, updatedAt: r.updated_at }
  }
  private cleanTags(tags: string[]): string {
    return [...new Set(tags.map((t) => t.trim().toLowerCase().replace(/[,\s]+/g, '-')).filter(Boolean))].slice(0, 12).join(',')
  }
  createJournal(i: { title?: string; body?: string; tags?: string[]; readingId?: string | null }): JournalEntry {
    this.guard()
    if (i.readingId) this.row(i.readingId)
    const now = Date.now()
    const res = this.db.prepare('INSERT INTO journal_entries (title, body, tags, reading_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run((i.title ?? '').slice(0, 200), (i.body ?? '').slice(0, 50000), this.cleanTags(i.tags ?? []), i.readingId ?? null, now, now)
    return this.getJournal(Number(res.lastInsertRowid))!
  }
  updateJournal(id: number, i: { title?: string; body?: string; tags?: string[]; readingId?: string | null }): JournalEntry {
    this.guard()
    const cur = this.getJournal(id)
    if (!cur) throw new Error('Entry not found')
    if (i.readingId) this.row(i.readingId)
    this.db.prepare('UPDATE journal_entries SET title = ?, body = ?, tags = ?, reading_id = ?, updated_at = ? WHERE id = ?').run(
      (i.title ?? cur.title).slice(0, 200), (i.body ?? cur.body).slice(0, 50000), this.cleanTags(i.tags ?? cur.tags),
      i.readingId === undefined ? cur.readingId : i.readingId, Date.now(), id)
    return this.getJournal(id)!
  }
  deleteJournal(id: number): void { this.guard(); this.db.prepare('DELETE FROM journal_entries WHERE id = ?').run(id) }
  getJournal(id: number): JournalEntry | null {
    this.guard()
    const r = this.db.prepare('SELECT * FROM journal_entries WHERE id = ?').get(id) as JournalRow | undefined
    return r ? this.mapJournal(r) : null
  }
  listJournal(opts: { query?: string; tag?: string; readingId?: string } = {}): JournalEntry[] {
    this.guard()
    const where: string[] = [], params: unknown[] = []
    let from = 'journal_entries j'
    const terms = (opts.query ?? '').normalize('NFKC').split(/\s+/).map((t) => t.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean)
    if (terms.length) {
      from = 'journal_entries j JOIN journal_fts f ON f.rowid = j.id'
      where.push('journal_fts MATCH ?'); params.push(terms.map((t) => `"${t}"*`).join(' '))
    }
    if (opts.tag) { where.push("(',' || j.tags || ',') LIKE ?"); params.push(`%,${opts.tag.toLowerCase()},%`) }
    if (opts.readingId) { where.push('j.reading_id = ?'); params.push(opts.readingId) }
    const sql = `SELECT j.* FROM ${from} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY j.updated_at DESC LIMIT 200`
    return (this.db.prepare(sql).all(...params) as JournalRow[]).map((r) => this.mapJournal(r))
  }

  // ---------- follow-up chat ----------
  addMessage(readingId: string, role: 'user' | 'assistant', content: string): void {
    this.guard(); this.row(readingId)
    this.db.prepare('INSERT INTO conversation_messages (reading_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(readingId, role, content.slice(0, 4000), Date.now())
  }
  listMessages(readingId: string, limit = 50): { role: 'user' | 'assistant'; content: string; createdAt: number }[] {
    this.guard()
    const rows = this.db.prepare('SELECT role, content, created_at FROM (SELECT * FROM conversation_messages WHERE reading_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id').all(readingId, limit) as { role: 'user' | 'assistant'; content: string; created_at: number }[]
    return rows.map((r) => ({ role: r.role, content: r.content, createdAt: r.created_at }))
  }

  // ---------- insights ----------
  getInsights(today: string, ym?: string): Insights {
    this.guard()
    if (ym !== undefined && !/^\d{4}-\d{2}$/.test(ym)) throw new Error('Bad month key')
    const readingRows = this.db.prepare("SELECT id, created_at FROM readings WHERE state IN ('interpreted','saved')").all() as { id: string; created_at: number }[]
    const allTimeReadings = readingRows.length
    const scopedIds = ym
      ? new Set(readingRows.filter((r) => localDate(r.created_at).startsWith(`${ym}-`)).map((r) => r.id))
      : null
    const total = scopedIds ? scopedIds.size : allTimeReadings
    const rows = this.db.prepare(`SELECT d.reading_id, d.card_id, d.is_reversed FROM drawn_cards d JOIN readings r ON r.id = d.reading_id WHERE r.state IN ('interpreted','saved')`).all() as { reading_id: string; card_id: string; is_reversed: number }[]
    const scopedRows = scopedIds ? rows.filter((r) => scopedIds.has(r.reading_id)) : rows
    const counts = new Map<string, number>(), suits: Record<string, number> = {}
    let major = 0, rev = 0
    for (const r of scopedRows) {
      counts.set(r.card_id, (counts.get(r.card_id) ?? 0) + 1)
      const c = this.content.cardById.get(r.card_id)
      if (c?.arcana === 'major') major++; else if (c?.suit) suits[c.suit] = (suits[c.suit] ?? 0) + 1
      if (r.is_reversed) rev++
    }
    const days = new Set<string>([
      ...(this.db.prepare('SELECT date FROM daily_cards').all() as { date: string }[]).map((d) => d.date),
      ...readingRows.map((d) => localDate(d.created_at))
    ])
    let streak = 0
    const cursor = new Date(today + 'T12:00:00')
    if (!days.has(today)) cursor.setDate(cursor.getDate() - 1)
    while (days.has(localDate(cursor.getTime()))) { streak++; cursor.setDate(cursor.getDate() - 1) }
    return {
      totalReadings: total,
      allTimeReadings,
      topCards: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([cardId, count]) => ({ cardId, count })),
      suitCounts: suits, majorRatio: scopedRows.length ? major / scopedRows.length : 0, reversedRatio: scopedRows.length ? rev / scopedRows.length : 0, streak
    }
  }
}

function localDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface ReadingRow { id: string; mode: string; spread_id: string; spread_json: string; question: string; state: ReadingState; depth: string; deck_id: string; deck_order_json: string | null; picks_json: string; revealed_count: number; created_at: number; notes?: string }
interface InterpRow { id: number; reading_id: string; source: 'rules' | 'ai'; model_id: string | null; depth: string; prompt_version: string | null; content_json: string; created_at: number }
interface JournalRow { id: number; title: string; body: string; tags: string; reading_id: string | null; created_at: number; updated_at: number }
function mapInterp(r: InterpRow): StoredInterpretation {
  return { id: r.id, source: r.source, modelId: r.model_id, depth: r.depth as Depth, promptVersion: r.prompt_version, content: InterpretationSchema.parse(JSON.parse(r.content_json)), createdAt: r.created_at }
}
