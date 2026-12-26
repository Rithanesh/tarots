import type { Card } from '../schemas'

export interface Tendency { score: number; label: string; reasoning: string }

export function yesNoScore(card: Card, reversed: boolean): number {
  const base = card.tone === 'positive' ? 1 : card.tone === 'challenging' ? -1 : 0
  return reversed ? -base * 0.5 : base
}

export function yesNoTendency(card: Card, reversed: boolean): Tendency {
  const score = yesNoScore(card, reversed)
  const label = score >= 1 ? 'Leaning yes' : score > 0 ? 'Gently leaning yes' : score === 0 ? 'Balanced or unclear' : score > -1 ? 'Gently leaning no' : 'Leaning no'
  const orient = reversed ? 'reversed' : 'upright'
  const meaning = reversed ? card.reversed.medium : card.upright.medium
  const reasoning = `${card.name} (${orient}) carries a ${card.tone} tone, which points toward "${label.toLowerCase()}". ${meaning} This is a tendency to reflect on, not a verdict.`
  return { score, label, reasoning }
}
