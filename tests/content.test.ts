import { describe, expect, it } from 'vitest'
import { bundledContent } from '../electron/services/content'
import { CardSchema, SpreadSchema } from '@shared/schemas'
import { MODES } from '@shared/schemas'
import { cardIdFromTitle } from '@shared/commons'
import { readdirSync, readFileSync } from 'node:fs'

describe('card data', () => {
  const c = bundledContent()
  it('has exactly 78 unique ids, 22 major and 56 minor', () => {
    expect(c.cards).toHaveLength(78)
    expect(new Set(c.cards.map((x) => x.id)).size).toBe(78)
    expect(c.cards.filter((x) => x.arcana === 'major')).toHaveLength(22)
    for (const s of ['wands', 'cups', 'swords', 'pentacles']) expect(c.cards.filter((x) => x.suit === s)).toHaveLength(14)
  })
  it('has no empty required fields', () => { for (const card of c.cards) expect(() => CardSchema.parse(card), card.id).not.toThrow() })
  it('includes rich descriptive keywords and longer meanings for every card', () => {
    for (const card of c.cards) {
      expect(card.keywords.length, card.id).toBeGreaterThanOrEqual(6)
      expect(card.upright.long.length, card.id).toBeGreaterThan(card.upright.medium.length)
      expect(card.reversed.long.length, card.id).toBeGreaterThan(card.reversed.medium.length)
    }
  })
  it('keeps the tone warm, never fatalistic', () => {
    for (const card of c.cards) {
      const text = JSON.stringify([card.upright, card.reversed, card.love, card.career, card.general, card.growth]).toLowerCase()
      expect(text, card.id).not.toMatch(/you will die|doomed|cursed|inevitabl/)
    }
  })
})

describe('spreads', () => {
  it('ships all built-in modes as valid JSON files with valid combo card IDs', () => {
    const files = readdirSync('src/data/spreads')
    expect(files).toHaveLength(18)
    const modes = files.map((f) => SpreadSchema.parse(JSON.parse(readFileSync(`src/data/spreads/${f}`, 'utf8'))).mode)
    expect(new Set(modes).size).toBe(16) // adult spreads share 'adult', tantric spreads share 'tantric'
    for (const m of modes) expect(MODES).toContain(m)
    const cardIds = new Set(bundledContent().cards.map((c) => c.id))
    const combos = JSON.parse(readFileSync('src/data/combinations.json', 'utf8')) as { cards: string[] }[]
    for (const co of combos) for (const id of co.cards) expect(cardIds.has(id), id).toBe(true)
  })
  it('rejects a spread whose positions do not match cardCount', () => {
    const bad = { id: 'x', name: 'x', mode: 'question', description: 'x', cardCount: 2, positions: [{ label: 'a', description: 'a', hint: 'a', x: 1, y: 1 }], suggestedQuestions: [] }
    expect(SpreadSchema.safeParse(bad).success).toBe(false)
  })
  it('maps Wikimedia RWS Wheel of Fortune title to canonical wheel-of-fortune id', () => {
    expect(cardIdFromTitle('File:RWS Tarot 10 Wheel of Fortune.jpg')).toBe('wheel-of-fortune')
  })
})
