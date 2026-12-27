import type { InterpretationContent } from '@shared/schemas'
import type { Card } from '@shared/schemas'
import type { Depth } from '@shared/types'
import { DAILY_CARD_SYSTEM_PROMPT, FOLLOW_UP_SYSTEM_PROMPT, OUTPUT_SCHEMA, PERIOD_SUMMARY_SYSTEM_PROMPT, PROMPT_VERSION, SYSTEM_PROMPT, buildDailyCardPrompt, buildFollowUpPrompt, buildPeriodSummaryPrompt, buildReadingPrompt, hasBannedPredictiveLanguage, validateAiOutput, type AiStyle, type PromptCard } from './prompt'
import type { InferenceTransport } from './transport'
import type { ModelSettings } from '@shared/types'
import { assessQuestion } from '@shared/engine/safety'

export type AiOutcome =
  | { source: 'ai'; content: InterpretationContent; promptVersion: string }
  | { source: 'rules'; reason: string }

/** Coordinates a (lazily loaded) local model. Never throws: any failure yields a 'rules' outcome so the template reading stays. */
export class AiReader {
  private loaded: string | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private active = new Set<string>()
  constructor(private transport: InferenceTransport, private getSettings: () => ModelSettings) {}

  get loadedModel(): string | null { return this.loaded }

  async load(modelPath: string): Promise<void> {
    const s = this.getSettings()
    await this.transport.load(modelPath, { threads: s.threads, contextLength: s.contextLength, gpu: true })
    this.loaded = modelPath
    this.touch()
  }
  async unload(): Promise<void> { this.clearTimer(); this.cancelAll(); await this.transport.unload().catch(() => undefined); this.loaded = null }
  cancelAll(): void { for (const id of this.active) this.transport.cancel(id); this.active.clear() }
  private clearTimer() { if (this.idleTimer) clearTimeout(this.idleTimer); this.idleTimer = null }
  private touch() {
    this.clearTimer()
    const m = this.getSettings().idleUnloadMinutes
    if (m > 0) { this.idleTimer = setTimeout(() => { void this.unload() }, m * 60_000); this.idleTimer.unref?.() }
  }

  async generateReading(a: { jobId: string; modelPath: string | null; question: string; spreadName: string; mode?: string; style?: AiStyle; depth: Depth; cards: PromptCard[]; templateSummary: string; allCards: Card[]; onToken: (t: string) => void }): Promise<AiOutcome> {
    if (assessQuestion(a.question).kind === 'crisis') return { source: 'rules', reason: 'distress' }
    if (!a.modelPath) return { source: 'rules', reason: 'no model selected' }
    try {
      if (this.loaded !== a.modelPath) await this.load(a.modelPath)
      const s = this.getSettings()
      this.active.add(a.jobId)
      const cardBonus = a.cards.length >= 10 ? 2800 : a.cards.length >= 6 ? 2200 : 0
      const baseMax = a.depth === 'deep' ? Math.max(s.maxTokens, 2000) : a.depth === 'standard' ? Math.max(s.maxTokens, 1400) : s.maxTokens
      const maxTokens = Math.max(baseMax, cardBonus)
      const raw = await this.transport.generate({
        id: a.jobId, system: SYSTEM_PROMPT, schema: OUTPUT_SCHEMA, temperature: s.temperature, maxTokens,
        prompt: buildReadingPrompt({ question: a.question, spreadName: a.spreadName, mode: a.mode, style: a.style, depth: a.depth, cards: a.cards, templateSummary: a.templateSummary })
      }, a.onToken)
      this.touch()
      const v = validateAiOutput(raw, a.cards.map((c) => ({ cardId: c.card.id, position: c.position })), a.allCards)
      return v.ok ? { source: 'ai', content: v.content, promptVersion: PROMPT_VERSION } : { source: 'rules', reason: v.reason }
    } catch (e) {
      this.loaded = null
      return { source: 'rules', reason: e instanceof Error ? e.message : 'model failed' }
    } finally { this.active.delete(a.jobId) }
  }

  async generateDaily(a: { jobId: string; modelPath: string | null; card: Card; isReversed: boolean; date: string; onToken: (t: string) => void }): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
    if (!a.modelPath) return { ok: false, reason: 'no model selected' }
    try {
      if (this.loaded !== a.modelPath) await this.load(a.modelPath)
      const s = this.getSettings()
      this.active.add(a.jobId)
      const text = await this.transport.generate(
        {
          id: a.jobId,
          system: DAILY_CARD_SYSTEM_PROMPT,
          temperature: s.temperature,
          maxTokens: Math.min(s.maxTokens, 300),
          prompt: buildDailyCardPrompt({ card: a.card, isReversed: a.isReversed, date: a.date })
        },
        a.onToken
      )
      this.touch()
      const clean = text.trim()
      if (!clean) return { ok: false, reason: 'empty response' }
      if (hasBannedPredictiveLanguage(clean)) return { ok: false, reason: 'predictive language' }
      return { ok: true, text: clean }
    } catch (e) {
      this.loaded = null
      return { ok: false, reason: e instanceof Error ? e.message : 'model failed' }
    } finally {
      this.active.delete(a.jobId)
    }
  }

  async generatePeriodSummary(a: { jobId: string; modelPath: string | null; period: 'weekly' | 'monthly'; label: string; cards: { date: string; card: Card; isReversed: boolean }[]; onToken: (t: string) => void }): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
    if (!a.modelPath) return { ok: false, reason: 'no model selected' }
    try {
      if (this.loaded !== a.modelPath) await this.load(a.modelPath)
      const s = this.getSettings()
      this.active.add(a.jobId)
      const text = await this.transport.generate(
        {
          id: a.jobId,
          system: PERIOD_SUMMARY_SYSTEM_PROMPT,
          temperature: s.temperature,
          maxTokens: Math.max(s.maxTokens, 1000),
          prompt: buildPeriodSummaryPrompt({ period: a.period, label: a.label, cards: a.cards })
        },
        a.onToken
      )
      this.touch()
      const clean = text.trim()
      if (!clean) return { ok: false, reason: 'empty response' }
      if (hasBannedPredictiveLanguage(clean)) return { ok: false, reason: 'predictive language' }
      return { ok: true, text: clean }
    } catch (e) {
      this.loaded = null
      return { ok: false, reason: e instanceof Error ? e.message : 'model failed' }
    } finally {
      this.active.delete(a.jobId)
    }
  }

  async followUp(a: { jobId: string; modelPath: string | null; reading: string; history: { role: 'user' | 'assistant'; content: string }[]; message: string; onToken: (t: string) => void }): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
    if (assessQuestion(a.message).kind === 'crisis') return { ok: false, reason: 'distress' }
    if (!a.modelPath) return { ok: false, reason: 'no model selected' }
    try {
      if (this.loaded !== a.modelPath) await this.load(a.modelPath)
      const s = this.getSettings()
      this.active.add(a.jobId)
      const text = await this.transport.generate({ id: a.jobId, system: FOLLOW_UP_SYSTEM_PROMPT, temperature: s.temperature, maxTokens: Math.min(s.maxTokens, 500), prompt: buildFollowUpPrompt({ reading: a.reading, history: a.history, message: a.message }) }, a.onToken)
      this.touch()
      return { ok: true, text: text.trim() }
    } catch (e) { this.loaded = null; return { ok: false, reason: e instanceof Error ? e.message : 'model failed' } }
    finally { this.active.delete(a.jobId) }
  }
}
