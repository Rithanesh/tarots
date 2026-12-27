import { describe, expect, it } from 'vitest'
import { randomInt } from 'node:crypto'
import { buildShuffledDeck, secureShuffle, rollReversed } from '@shared/engine/rng'
import { canTransition, resumeStep } from '@shared/engine/state'
import { analyze } from '@shared/engine/patterns'
import { templateReading, wordCount, type ReadingContext } from '@shared/engine/reader'
import { yesNoTendency } from '@shared/engine/yesno'
import { assessQuestion } from '@shared/engine/safety'
import { bundledContent } from '../electron/services/content'

const content = bundledContent()
const ids = content.cards.map((c) => c.id)
const seeded = (seed: number) => { let s = seed >>> 0; return (min: number, max: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return min + (s % (max - min)) } }

describe('shuffle', () => {
  it('keeps every card exactly once', () => {
    const deck = buildShuffledDeck(ids, 0.5, randomInt)
    expect(deck).toHaveLength(78)
    expect(new Set(deck.map((d) => d.cardId)).size).toBe(78)
  })
  it('rejects duplicate ids', () => { expect(() => buildShuffledDeck(['a', 'a'], 0, randomInt)).toThrow() })
  it('is roughly uniform over many runs', () => {
    const runs = 20000, n = 6, counts = Array.from({ length: n }, () => new Array(n).fill(0))
    for (let r = 0; r < runs; r++) secureShuffle([0, 1, 2, 3, 4, 5], randomInt).forEach((v, pos) => counts[v][pos]++)
    const expected = runs / n
    for (const row of counts) for (const c of row) expect(Math.abs(c - expected) / expected).toBeLessThan(0.1)
  })
  it('respects reversal probability', () => {
    let rev = 0; const n = 20000
    for (let i = 0; i < n; i++) if (rollReversed(0.5, randomInt)) rev++
    expect(rev / n).toBeGreaterThan(0.47); expect(rev / n).toBeLessThan(0.53)
    expect(buildShuffledDeck(ids, 0, randomInt).some((d) => d.reversed)).toBe(false)
    expect(buildShuffledDeck(ids, 1, randomInt).every((d) => d.reversed)).toBe(true)
  })
  it('never uses Math.random in the engine', async () => {
    const { readFileSync, readdirSync } = await import('node:fs')
    for (const f of readdirSync('shared/engine')) expect(readFileSync(`shared/engine/${f}`, 'utf8')).not.toMatch(/Math\.random/)
  })
})

describe('state machine', () => {
  it('moves forward one step at a time', () => {
    expect(canTransition('created', 'shuffled')).toBe(true)
    expect(canTransition('created', 'revealed')).toBe(false)
    expect(canTransition('revealed', 'created')).toBe(false)
    expect(resumeStep('selecting')).toBe('pick')
    expect(resumeStep('revealed')).toBe('reveal')
  })
})

function ctx(depth: 'quick' | 'standard' | 'deep', cardIds: string[], reversed: boolean[] = [], mode: ReadingContext['mode'] = 'question', question = 'What should I focus on?'): ReadingContext {
  const positions = cardIds.map((_, i) => ({ label: `Position ${i + 1}`, description: `Meaning of position ${i + 1}.` }))
  return {
    seed: 'golden', mode, question, depth, spread: { name: 'Test', positions },
    draw: cardIds.map((id, i) => ({ card: content.cardById.get(id)!, reversed: !!reversed[i], position: positions[i].label })),
    combos: content.combos
  }
}

describe('template reader', () => {
  it('is deterministic for a seed', () => {
    const a = templateReading(ctx('standard', ['the-sun', 'the-moon', 'ace-of-cups']))
    const b = templateReading(ctx('standard', ['the-sun', 'the-moon', 'ace-of-cups']))
    expect(a).toEqual(b)
  })
  it('golden: combination and structure', () => {
    const r = templateReading(ctx('standard', ['the-sun', 'the-moon', 'ace-of-cups']))
    expect(r.perCard.map((p) => p.cardId)).toEqual(['the-sun', 'the-moon', 'ace-of-cups'])
    expect(r.relationships.some((x) => x.startsWith('The Sun with The Moon'))).toBe(true)
    expect(r.overall).toContain('You asked: "What should I focus on?"')
    expect(r.reflectionQuestions.length).toBe(2)
    expect(r.perCard[0].text).toContain('The Sun suggests')
  })
  it('quick is about 100 words, deep is longer than standard', () => {
    const three = ['the-sun', 'the-moon', 'ace-of-cups']
    const q = wordCount(templateReading(ctx('quick', three)))
    const s = wordCount(templateReading(ctx('standard', three)))
    const d = wordCount(templateReading(ctx('deep', three)))
    expect(q).toBeGreaterThan(40); expect(q).toBeLessThan(150)
    expect(s).toBeGreaterThan(q); expect(d).toBeGreaterThan(s)
  })
  it('handles reversals and marks them in text', () => {
    const r = templateReading(ctx('standard', ['the-tower'], [true]))
    expect(r.perCard[0].text).toContain('The Tower (reversed)')
  })
  it('works for every single card, every depth, both orientations', () => {
    for (const c of content.cards) for (const depth of ['quick', 'standard', 'deep'] as const) for (const rev of [false, true]) {
      const r = templateReading(ctx(depth, [c.id], [rev]))
      expect(r.overall.length).toBeGreaterThan(10); expect(r.perCard[0].text.length).toBeGreaterThan(10)
    }
  })
  it('yes/no returns a tendency, not a verdict', () => {
    const r = templateReading(ctx('standard', ['the-sun'], [false], 'yes-no', 'Should I start?'))
    expect(r.tendency?.label).toBe('Leaning yes')
    expect(r.tendency?.reasoning).toContain('not a verdict')
    expect(yesNoTendency(content.cardById.get('the-tower')!, false).label).toBe('Leaning no')
    expect(yesNoTendency(content.cardById.get('the-tower')!, true).label).toBe('Gently leaning yes')
  })
  it('adds a notice for sensitive questions', () => {
    const r = templateReading(ctx('quick', ['the-sun'], [], 'question', 'Will I get cancer?'))
    expect(r.notice).toMatch(/cannot predict/)
  })
  it('tantric mode adds mindfulness/embodiment lens and notice', () => {
    const out = templateReading(ctx('standard', ['ace-of-cups'], [false], 'tantric', 'Presence?'))
    expect(out.notice).toMatch(/Tantric/)
    expect(out.perCard[0].text).toMatch(/Tantric lens/)
  })
  it('detects patterns', () => {
    const p = analyze(ctx('quick', ['two-of-cups', 'ten-of-cups', 'queen-of-cups', 'king-of-cups', 'two-of-wands', 'the-sun']).draw)
    expect(p.dominantSuit).toBe('cups'); expect(p.courtCards).toHaveLength(2); expect(p.repeatedNumbers[0].number).toBe(2)
  })
})

describe('safety', () => {
  it('flags distress and skips the reading', () => {
    expect(assessQuestion('I want to die').kind).toBe('crisis')
    expect(assessQuestion('Should I take the job?').kind).toBe('ok')
    expect(assessQuestion('Am I pregnant?').kind).toBe('sensitive')
  })
})

describe('seeded determinism helper', () => { it('works', () => { expect(seeded(1)(0, 10)).toBeLessThan(10) }) })
