/** Randomness is injected so tests can verify behavior; production passes crypto.randomInt. Non-cryptographic RNGs are never used. */
export type RandomInt = (minInclusive: number, maxExclusive: number) => number

/** Fisher–Yates shuffle (returns a new array). */
export function secureShuffle<T>(items: readonly T[], randomInt: RandomInt): T[] {
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** probability is 0..1. 0 disables reversals. */
export function rollReversed(probability: number, randomInt: RandomInt): boolean {
  if (!(probability > 0)) return false
  if (probability >= 1) return true
  return randomInt(0, 10000) < Math.round(probability * 10000)
}

export interface DeckSlot { cardId: string; reversed: boolean }

export function buildShuffledDeck(cardIds: readonly string[], reversalProbability: number, randomInt: RandomInt): DeckSlot[] {
  if (new Set(cardIds).size !== cardIds.length) throw new Error('duplicate card ids in deck')
  return secureShuffle(cardIds, randomInt).map((cardId) => ({ cardId, reversed: rollReversed(reversalProbability, randomInt) }))
}
