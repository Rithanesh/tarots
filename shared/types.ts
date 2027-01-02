import type { Card, Spread, InterpretationContent } from './schemas'
import type { z } from 'zod'
import type { DepthSchema, ModeSchema, ReadingStateSchema } from './schemas'

export type Depth = z.infer<typeof DepthSchema>
export type Mode = z.infer<typeof ModeSchema>
export type ReadingState = z.infer<typeof ReadingStateSchema>

export interface ProfileSummary {
  id: string
  name: string
  avatar: string
  description: string
  hasPin: boolean
  createdAt: number
  lastActive: number | null
  readingCount: number
}

export interface DrawnCard { positionIndex: number; cardId: string; isReversed: boolean }

export interface ReadingRecord {
  id: string
  mode: Mode
  spreadId: string
  question: string
  state: ReadingState
  depth: Depth
  deckId: string
  createdAt: number
  pickCount: number
  revealedCount: number
  cards: DrawnCard[]
  interpretation: StoredInterpretation | null
  /** Shuffled order is only exposed as indices (0..77) so the UI cannot peek at card faces. */
  deckSize: number
  picks: number[]
  notes?: string
}

export interface StoredInterpretation {
  id: number
  source: 'rules' | 'ai'
  modelId: string | null
  depth: Depth
  promptVersion: string | null
  content: InterpretationContent
  createdAt: number
}

export interface JournalEntry {
  id: number
  title: string
  body: string
  tags: string[]
  readingId: string | null
  createdAt: number
  updatedAt: number
}

export interface FavoriteCard { cardId: string; favorite: boolean; note: string; createdAt: number }
export interface DailyCard { date: string; cardId: string; isReversed: boolean; deckId: string }

export interface DeckInfo {
  id: string
  name: string
  license: string
  author: string
  source: string
  generated: boolean
  partial: boolean
  available: boolean
  coveredCards: number
  userDeck: boolean
  cloneOf: string | null
  adult: boolean
  caption: boolean
}

export interface ModelInfo {
  id: string
  name: string
  tier: 'light' | 'standard' | 'advanced'
  fileName: string
  sizeBytes: number | null
  sha256: string | null
  url: string | null
  license: string
  installed: boolean
  imported: boolean
}

export interface ModelSettings { threads: number; contextLength: number; temperature: number; maxTokens: number; idleUnloadMinutes: number }

export interface Insights {
  totalReadings: number
  allTimeReadings?: number
  topCards: { cardId: string; count: number }[]
  suitCounts: Record<string, number>
  majorRatio: number
  reversedRatio: number
  streak: number
}

export interface HardwareInfo { totalRamGb: number; cores: number; arch: string; suggestedTier: 'light' | 'standard' | 'advanced' }

export type { Card, Spread, InterpretationContent }
