import type { Card } from '../schemas'

export interface DrawnWithCard { card: Card; reversed: boolean; position: string }

export interface Patterns {
  suitCounts: Record<string, number>
  elementCounts: Record<string, number>
  majorCount: number
  majorRatio: number
  reversedCount: number
  repeatedNumbers: { number: number; cardNames: string[] }[]
  courtCards: string[]
  dominantSuit: string | null
  dominantElement: string | null
  tone: { positive: number; mixed: number; challenging: number }
  overallTone: 'hopeful' | 'balanced' | 'challenging'
}

export function analyze(draw: DrawnWithCard[]): Patterns {
  const suitCounts: Record<string, number> = {}
  const elementCounts: Record<string, number> = {}
  const byNumber = new Map<number, string[]>()
  const tone = { positive: 0, mixed: 0, challenging: 0 }
  let majorCount = 0, reversedCount = 0
  const courtCards: string[] = []
  for (const { card, reversed } of draw) {
    if (card.arcana === 'major') majorCount++
    else {
      suitCounts[card.suit!] = (suitCounts[card.suit!] ?? 0) + 1
      byNumber.set(card.number, [...(byNumber.get(card.number) ?? []), card.name])
      if (card.number >= 11) courtCards.push(card.name)
    }
    elementCounts[card.element] = (elementCounts[card.element] ?? 0) + 1
    if (reversed) reversedCount++
    tone[card.tone]++
  }
  // Major Arcana repeat by number too, but only count minors for "repeated numbers" (numbers collide across arcana).
  const repeatedNumbers = [...byNumber.entries()].filter(([, names]) => names.length > 1).map(([number, cardNames]) => ({ number, cardNames }))
  const top = (rec: Record<string, number>, min: number) => {
    const entries = Object.entries(rec).sort((a, b) => b[1] - a[1])
    if (!entries.length || entries[0][1] < min) return null
    if (entries[1] && entries[1][1] === entries[0][1]) return null
    return entries[0][0]
  }
  const score = tone.positive - tone.challenging - (reversedCount > draw.length / 2 ? 0 : 0)
  const overallTone = draw.length === 0 ? 'balanced' : score > 0 && tone.positive >= tone.challenging + 1 ? 'hopeful' : score < 0 ? 'challenging' : 'balanced'
  return {
    suitCounts, elementCounts, majorCount,
    majorRatio: draw.length ? majorCount / draw.length : 0,
    reversedCount, repeatedNumbers, courtCards,
    dominantSuit: top(suitCounts, 2), dominantElement: top(elementCounts, 2),
    tone, overallTone
  }
}
