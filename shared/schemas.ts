import { z } from 'zod'

export const SUITS = ['wands', 'cups', 'swords', 'pentacles'] as const
export const ELEMENTS = ['fire', 'water', 'air', 'earth'] as const
export const DEPTHS = ['quick', 'standard', 'deep'] as const
export const MODES = [
  'card-of-the-day',
  'yes-no',
  'two-choices',
  'love',
  'relationship',
  'question',
  'month-ahead',
  'tantric',
  'celtic-cross',
  'career',
  'shadow-work',
  'mind-body-spirit',
  'timeline',
  'healing',
  'year-ahead',
  'adult',
  'custom'
] as const
export const READING_STATES = ['created', 'shuffled', 'selecting', 'revealed', 'interpreted', 'saved'] as const

export const SuitSchema = z.enum(SUITS)
export const ElementSchema = z.enum(ELEMENTS)
export const DepthSchema = z.enum(DEPTHS)
export const ModeSchema = z.enum(MODES)
export const ReadingStateSchema = z.enum(READING_STATES)

const Tiered = z.object({ short: z.string().min(1), medium: z.string().min(1), long: z.string().min(1) })

export const CardSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  arcana: z.enum(['major', 'minor']),
  suit: SuitSchema.nullable(),
  number: z.number().int().min(0).max(21),
  rank: z.string().nullable(),
  element: ElementSchema,
  astrology: z.string().nullable(),
  tone: z.enum(['positive', 'mixed', 'challenging']),
  keywords: z.array(z.string().min(1)).min(3),
  upright: Tiered,
  reversed: Tiered,
  love: z.string().min(1),
  career: z.string().min(1),
  general: z.string().min(1),
  growth: z.string().min(1),
  symbolism: z.string().min(1),
  themes: z.array(z.string().min(1)).min(1),
  reflectionQuestions: z.array(z.string().min(1)).min(2),
  reviewStatus: z.enum(['draft', 'reviewed']),
  origin: z.string().min(1)
})
export type Card = z.infer<typeof CardSchema>

export const SpreadPositionSchema = z.object({
  label: z.string().min(1),
  description: z.string().min(1),
  hint: z.string().min(1),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100)
})
export const SpreadSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  mode: ModeSchema,
  category: z.string().optional(),
  purpose: z.string().optional(),
  description: z.string().min(1),
  cardCount: z.number().int().min(1).max(15),
  positions: z.array(SpreadPositionSchema).min(1),
  suggestedQuestions: z.array(z.string()),
  builtin: z.boolean().default(true),
  adult: z.boolean().default(false)
}).refine((s) => s.positions.length === s.cardCount, { message: 'positions.length must equal cardCount' })
export type Spread = z.infer<typeof SpreadSchema>

export const DeckManifestSchema = z.object({
  id: z.string(),
  name: z.string(),
  license: z.string(),
  author: z.string(),
  source: z.string(),
  generated: z.boolean().default(false),
  partial: z.boolean().default(false),
  ext: z.enum(['svg', 'webp', 'png', 'jpg']),
  cards: z.record(z.string(), z.object({ file: z.string(), alt: z.string(), custom: z.boolean().optional(), source: z.string().optional() })),
  back: z.object({ file: z.string(), alt: z.string() }),
  cloneOf: z.string().optional(),
  adult: z.boolean().optional(),
  caption: z.boolean().optional(),
  images: z.array(z.record(z.string(), z.unknown())).optional()
}).passthrough()
export type DeckManifest = z.infer<typeof DeckManifestSchema>

export const InterpretationSchema = z.object({
  overall: z.string(),
  perCard: z.array(z.object({ position: z.string(), cardId: z.string(), text: z.string() })),
  relationships: z.array(z.string()),
  opportunities: z.array(z.string()),
  challenges: z.array(z.string()),
  actions: z.array(z.string()),
  reflectionQuestions: z.array(z.string()),
  tendency: z.object({ label: z.string(), reasoning: z.string() }).optional(),
  notice: z.string().optional()
})
export type InterpretationContent = z.infer<typeof InterpretationSchema>

export const PROFILE_NAME = z.string().trim().min(1).max(40)
export const PinSchema = z.string().min(4).max(32)
