import cardsJson from '../../src/data/cards.json'
import combosJson from '../../src/data/combinations.json'
import cardOfTheDay from '../../src/data/spreads/card-of-the-day.json'
import yesNo from '../../src/data/spreads/yes-no.json'
import twoChoices from '../../src/data/spreads/two-choices.json'
import love from '../../src/data/spreads/love.json'
import relationship from '../../src/data/spreads/relationship.json'
import question from '../../src/data/spreads/question.json'
import monthAhead from '../../src/data/spreads/month-ahead.json'
import adultDesire from '../../src/data/spreads/adult-desire.json'
import adultShared from '../../src/data/spreads/adult-shared.json'
import tantricEnergy from '../../src/data/spreads/tantric-energy.json'
import tantricUnion from '../../src/data/spreads/tantric-union.json'
import pastPresentFuture from '../../src/data/spreads/past-present-future.json'
import mindBodySpirit from '../../src/data/spreads/mind-body-spirit.json'
import careerPath from '../../src/data/spreads/career-path.json'
import shadowWork from '../../src/data/spreads/shadow-work.json'
import selfCareHealing from '../../src/data/spreads/self-care-healing.json'
import celticCross from '../../src/data/spreads/celtic-cross.json'
import yearAhead from '../../src/data/spreads/year-ahead.json'
import { createHash } from 'node:crypto'
import { CardSchema, SpreadSchema, type Card, type Spread } from '@shared/schemas'
import type { Combination } from '@shared/engine/reader'
import type { Db } from './db'

export interface Content {
  cards: Card[]
  cardById: Map<string, Card>
  spreads: Spread[]
  combos: Combination[]
}

export function bundledContent(): Content {
  const cards = (cardsJson as unknown[]).map((c) => CardSchema.parse(c))
  const spreads = [
    cardOfTheDay,
    yesNo,
    twoChoices,
    love,
    relationship,
    question,
    monthAhead,
    tantricEnergy,
    tantricUnion,
    pastPresentFuture,
    mindBodySpirit,
    careerPath,
    shadowWork,
    selfCareHealing,
    celticCross,
    yearAhead,
    adultDesire,
    adultShared
  ].map((s) => SpreadSchema.parse(s))
  return { cards, cardById: new Map(cards.map((c) => [c.id, c])), spreads, combos: combosJson as Combination[] }
}

/** Seed catalog.db when bundled content changed (hash compare), then read everything back from the DB. */
export function seedAndLoadContent(catalog: Db): Content {
  const bundled = bundledContent()
  const hash = createHash('sha256').update(JSON.stringify([bundled.cards, bundled.spreads])).digest('hex')
  const row = catalog.prepare("SELECT value FROM settings WHERE key = 'content_hash'").get() as { value: string } | undefined
  if (row?.value !== hash) {
    catalog.transaction(() => {
      catalog.exec('DELETE FROM cards; DELETE FROM spreads;')
      const insC = catalog.prepare('INSERT INTO cards (id, json, review_status) VALUES (?, ?, ?)')
      for (const c of bundled.cards) insC.run(c.id, JSON.stringify(c), c.reviewStatus)
      const insS = catalog.prepare('INSERT INTO spreads (id, json) VALUES (?, ?)')
      for (const s of bundled.spreads) insS.run(s.id, JSON.stringify(s))
      catalog.prepare("INSERT INTO settings (key, value) VALUES ('content_hash', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(hash)
    })()
  }
  const cards = (catalog.prepare('SELECT json FROM cards').all() as { json: string }[]).map((r) => CardSchema.parse(JSON.parse(r.json)))
  const order = new Map(bundled.cards.map((c, i) => [c.id, i]))
  cards.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  const spreads = (catalog.prepare('SELECT json FROM spreads').all() as { json: string }[]).map((r) => SpreadSchema.parse(JSON.parse(r.json)))
  const sOrder = new Map(bundled.spreads.map((s, i) => [s.id, i]))
  spreads.sort((a, b) => (sOrder.get(a.id) ?? 0) - (sOrder.get(b.id) ?? 0))
  return { cards, cardById: new Map(cards.map((c) => [c.id, c])), spreads, combos: bundled.combos }
}
