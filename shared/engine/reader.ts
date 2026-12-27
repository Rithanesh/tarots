import type { InterpretationContent } from '../schemas'
import type { Depth, Mode } from '../types'
import { analyze, type DrawnWithCard, type Patterns } from './patterns'
import { yesNoTendency } from './yesno'
import { assessQuestion } from './safety'

export interface Combination { cards: [string, string]; text: string }

export interface ReadingContext {
  seed: string
  mode: Mode
  question: string
  depth: Depth
  spread: { name: string; positions: { label: string; description: string }[] }
  draw: DrawnWithCard[]
  combos: Combination[]
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}
const choose = <T,>(arr: readonly T[], seed: string, key: string): T => arr[hash(seed + '|' + key) % arr.length]
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const listJoin = (xs: string[]) => xs.length <= 1 ? (xs[0] ?? '') : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`
const nameOf = (d: DrawnWithCard) => d.reversed ? `${d.card.name} (reversed)` : d.card.name
const trimQ = (q: string) => { const t = q.trim().replace(/\s+/g, ' '); return t.length > 160 ? t.slice(0, 157) + '...' : t }

const OPENERS = [
  'Here is a gentle reflection on your draw.',
  'Let the cards act as a mirror rather than a forecast.',
  'These cards offer themes to think about, not certainties.',
  'Take what resonates and leave the rest.'
]
const TONE_LINES: Record<Patterns['overallTone'], string[]> = {
  hopeful: ['The overall feeling is encouraging, with supportive energy around you.', 'The mood leans hopeful, which suggests room for confidence.'],
  balanced: ['The overall feeling is balanced, with light and difficulty both present.', 'The mood is mixed, which invites a thoughtful and steady approach.'],
  challenging: ['The overall feeling is demanding, which may point to a situation that needs patience and care.', 'The mood leans toward challenge, a call to look honestly and be gentle with yourself.']
}

function overall(ctx: ReadingContext, p: Patterns): string {
  const { seed, depth, draw } = ctx
  const parts: string[] = [choose(OPENERS, seed, 'open')]
  const q = trimQ(ctx.question)
  if (q && depth !== 'quick') parts.push(`You asked: "${q}".`)
  parts.push(choose(TONE_LINES[p.overallTone], seed, 'tone'))
  if (depth === 'quick') return parts.join(' ')
  if (p.dominantSuit) parts.push(`${cap(p.dominantSuit)} appear more than once, putting the focus on ${suitFocus(p.dominantSuit)}.`)
  if (draw.length > 1 && p.majorRatio >= 0.5) parts.push('Many Major Arcana cards suggest that this matters on a deeper, longer-term level.')
  else if (draw.length > 2 && p.majorCount === 0) parts.push('With only Minor Arcana cards, the focus is on everyday matters and practical choices.')
  if (p.reversedCount > 0 && draw.length > 1) parts.push(`${p.reversedCount === 1 ? 'One card is' : `${p.reversedCount} cards are`} reversed, pointing to areas that are internal, delayed, or in need of a closer look.`)
  if (depth === 'deep') {
    const themes = new Map<string, number>()
    for (const d of draw) for (const t of d.card.themes) themes.set(t, (themes.get(t) ?? 0) + 1)
    const top = [...themes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([t]) => t)
    if (top.length) parts.push(`Recurring themes in this reading include ${listJoin(top)}.`)
    if (draw.length > 0) {
      const cardList = listJoin(draw.map((d) => nameOf(d)))
      parts.push(`Together, ${cardList} form a story about paying close attention to both what is visible on the surface and what is shifting quietly beneath it.`)
    }
    if (p.dominantElement) {
      parts.push(`Because ${p.dominantElement} leads this spread, notice how ${elementFeel(p.dominantElement)} shapes your instincts and reactions right now.`)
    }
    parts.push('Read each card in relation to the others rather than in isolation, and give yourself space to test one small, honest step before deciding what comes next.')
  }
  return parts.join(' ')
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const suitFocus = (s: string) => ({ wands: 'action, passion and creativity', cups: 'feelings and relationships', swords: 'thoughts and communication', pentacles: 'work, money and everyday life' } as Record<string, string>)[s] ?? s

const ADULT_SUIT: Record<string, string> = {
  wands: 'On the intimate side this leans toward passion and initiative: notice what excites you, and move at a pace everyone involved welcomes.',
  cups: 'Emotional closeness is in the foreground: tenderness, vulnerability and feeling safe come before anything else.',
  swords: 'Honest communication is the theme: say what you want and what you do not, and listen to the answer. Consent is clear, ongoing and can change at any time.',
  pentacles: 'Body and comfort matter: sensation, rest, trust and practical care make the ground for intimacy.'
}
export const ADULT_NOTICE = 'This section is for adults (18+) and focuses on reflection, communication and consent. It does not replace talking openly with a partner, and it is not sexual-health or therapy advice.'
function adultLine(d: DrawnWithCard): string {
  const base = d.card.suit ? ADULT_SUIT[d.card.suit] : `This archetype colors desire with ${d.card.keywords[0]} and ${d.card.keywords[1]}. Ask what you want from closeness, and what you would rather not.`
  return d.reversed ? `Reversed, this may point to hesitation or something unspoken. ${base}` : base
}

const TANTRIC_SUIT: Record<string, string> = {
  wands: 'In the Tantric lens (Fire / Prana): notice where vital warmth, breath, and creative spark want conscious pacing rather than rushing.',
  cups: 'In the Tantric lens (Water / Rasa): invite softness, emotional fluidity, and deep listening beneath words.',
  swords: 'In the Tantric lens (Air / Witness): pause to observe thoughts without judgment, breathe deeply, and name needs and boundaries clearly.',
  pentacles: 'In the Tantric lens (Earth / Embodiment): ground in the body, slow down, and savor simple sensory presence and nervous-system safety.'
}
export const TANTRIC_NOTICE = 'This Tantric reflection focuses on mindfulness, breath, embodiment, presence, and consensual connection. It is for personal reflection, not therapy or medical advice.'
function tantricLine(d: DrawnWithCard): string {
  const base = d.card.suit ? TANTRIC_SUIT[d.card.suit] : `In the Tantric lens, this Major Arcana archetype invites embodied awareness of ${d.card.keywords[0]} and ${d.card.keywords[1]}.`
  return d.reversed ? `Reversed, notice where energy feels held back, rushed, or ungrounded. ${base}` : base
}

function cardText(ctx: ReadingContext, d: DrawnWithCard, i: number): string {
  const text = cardTextBase(ctx, d, i)
  if (ctx.depth === 'quick') return text
  if (ctx.mode === 'adult') return `${text} ${adultLine(d)}`
  if (ctx.mode === 'tantric') return `${text} ${tantricLine(d)}`
  return text
}
function cardTextBase(ctx: ReadingContext, d: DrawnWithCard, i: number): string {
  const pos = ctx.spread.positions[i]
  const m = d.reversed ? d.card.reversed : d.card.upright
  if (ctx.depth === 'quick') return `${nameOf(d)}: ${m.short}`
  if (ctx.depth === 'standard') return `In the position "${pos.label}" (${lc(pos.description.replace(/\.$/, ''))}), ${nameOf(d)} suggests: ${m.medium}`
  return `In the position "${pos.label}" (${lc(pos.description.replace(/\.$/, ''))}), ${nameOf(d)} appears. ${m.long} Keywords: ${d.card.keywords.join(', ')}.`
}

function relationships(ctx: ReadingContext, p: Patterns): string[] {
  const out: string[] = []
  const ids = ctx.draw.map((d) => d.card.id)
  for (const c of ctx.combos) {
    if (ids.includes(c.cards[0]) && ids.includes(c.cards[1])) {
      const a = ctx.draw.find((d) => d.card.id === c.cards[0])!, b = ctx.draw.find((d) => d.card.id === c.cards[1])!
      out.push(`${a.card.name} with ${b.card.name}: ${c.text}`)
    }
  }
  for (let i = 0; i < ctx.draw.length - 1 && out.length < 4; i++) {
    const a = ctx.draw[i], b = ctx.draw[i + 1]
    if (ctx.combos.some((c) => c.cards.includes(a.card.id) && c.cards.includes(b.card.id))) continue
    out.push(`${ctx.spread.positions[i].label} and ${ctx.spread.positions[i + 1].label}: ${nameOf(a)} brings ${a.card.keywords[0]}, while ${nameOf(b)} brings ${b.card.keywords[0]}. Consider how these two themes influence each other.`)
  }
  if (p.dominantElement) out.push(`${cap(p.dominantElement)} is the leading element, which colors the reading with ${elementFeel(p.dominantElement)}.`)
  for (const r of p.repeatedNumbers) out.push(`The number ${r.number} repeats (${listJoin(r.cardNames)}), emphasizing the stage of the story that this number represents.`)
  if (p.courtCards.length >= 2) out.push(`Several court cards (${listJoin(p.courtCards)}) suggest that people, roles or aspects of your own personality are involved.`)
  return out
}
const elementFeel = (e: string) => ({ fire: 'energy and motivation', water: 'emotion and intuition', air: 'thought and communication', earth: 'practical, grounded matters' } as Record<string, string>)[e] ?? e

function oppChallenge(ctx: ReadingContext) {
  const opportunities: string[] = [], challenges: string[] = []
  ctx.draw.forEach((d, i) => {
    const pos = ctx.spread.positions[i].label
    const supportive = (d.card.tone === 'positive' && !d.reversed) || (d.card.tone === 'challenging' && d.reversed)
    const hard = (d.card.tone === 'challenging' && !d.reversed) || (d.card.tone === 'positive' && d.reversed)
    if (supportive) opportunities.push(`${pos}: ${nameOf(d)} points toward ${d.card.keywords[0]} and ${d.card.keywords[1]}.`)
    else if (hard) challenges.push(`${pos}: ${nameOf(d)} asks you to look at ${d.card.keywords[2] ?? d.card.keywords[0]} with care.`)
  })
  if (!opportunities.length) opportunities.push('Even a tense draw can be a chance to pause and notice what you need.')
  if (!challenges.length) challenges.push('No strong obstacles show up here. Stay mindful of overlooking small details.')
  return { opportunities, challenges }
}

export function templateReading(ctx: ReadingContext): InterpretationContent {
  const p = analyze(ctx.draw)
  const assessed = assessQuestion(ctx.question)
  const { opportunities, challenges } = oppChallenge(ctx)
  const maxActions = ctx.depth === 'quick' ? 1 : ctx.depth === 'standard' ? 2 : 3
  const maxQ = ctx.depth === 'quick' ? 1 : ctx.depth === 'standard' ? 2 : 4
  const content: InterpretationContent = {
    overall: overall(ctx, p),
    perCard: ctx.draw.map((d, i) => ({ position: ctx.spread.positions[i].label, cardId: d.card.id, text: cardText(ctx, d, i) })),
    relationships: ctx.depth === 'quick' ? [] : relationships(ctx, p),
    opportunities: ctx.depth === 'quick' ? [] : opportunities,
    challenges: ctx.depth === 'quick' ? [] : challenges,
    actions: ctx.draw.slice(0, maxActions).map((d) => d.card.growth),
    reflectionQuestions: ctx.draw.slice(0, maxQ).map((d) => d.card.reflectionQuestions[d.reversed ? 1 : 0])
  }
  if (ctx.mode === 'yes-no' && ctx.draw[0]) {
    const t = yesNoTendency(ctx.draw[0].card, ctx.draw[0].reversed)
    content.tendency = { label: t.label, reasoning: t.reasoning }
  }
  if (assessed.kind === 'sensitive') content.notice = assessed.notice
  if (ctx.mode === 'adult') content.notice = content.notice ? `${content.notice} ${ADULT_NOTICE}` : ADULT_NOTICE
  if (ctx.mode === 'tantric') content.notice = content.notice ? `${content.notice} ${TANTRIC_NOTICE}` : TANTRIC_NOTICE
  return content
}

export function wordCount(c: InterpretationContent): number {
  const all = [c.overall, ...c.perCard.map((x) => x.text), ...c.relationships, ...c.opportunities, ...c.challenges, ...c.actions, ...c.reflectionQuestions]
  return all.join(' ').split(/\s+/).filter(Boolean).length
}
