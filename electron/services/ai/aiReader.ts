import type { InterpretationContent } from '@shared/schemas'
import type { Card } from '@shared/schemas'
import type { Depth } from '@shared/types'
import { getLanguageInfo } from '@shared/languages'
import { DAILY_CARD_SYSTEM_PROMPT, FOLLOW_UP_SYSTEM_PROMPT, OUTPUT_SCHEMA, PERIOD_SUMMARY_SYSTEM_PROMPT, PROMPT_VERSION, SYSTEM_PROMPT, TRANSLATE_SYSTEM_PROMPT, buildDailyCardPrompt, buildFollowUpPrompt, buildPeriodSummaryPrompt, buildReadingPrompt, buildTranslatePrompt, hasBannedPredictiveLanguage, validateAiOutput, type AiLanguage, type AiStyle, type PromptCard } from './prompt'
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

  async generateReading(a: { jobId: string; modelPath: string | null; question: string; spreadName: string; mode?: string; style?: AiStyle; language?: AiLanguage; depth: Depth; cards: PromptCard[]; templateSummary: string; allCards: Card[]; onToken: (t: string) => void }): Promise<AiOutcome> {
    if (assessQuestion(a.question).kind === 'crisis') return { source: 'rules', reason: 'distress' }
    if (!a.modelPath) return { source: 'rules', reason: 'no model selected' }
    try {
      if (this.loaded !== a.modelPath) await this.load(a.modelPath)
      const s = this.getSettings()
      this.active.add(a.jobId)
      const lang: AiLanguage = a.language === 'ta' ? 'ta' : 'en'
      const cardBonus =
        a.depth === 'deep'
          ? (a.cards.length >= 10 ? 8192 : a.cards.length >= 6 ? 6400 : 5200)
          : a.depth === 'standard'
            ? (a.cards.length >= 10 ? 4800 : a.cards.length >= 6 ? 3600 : 2800)
            : (a.cards.length >= 10 ? 2200 : 1400)
      const langBonus = Math.round(cardBonus * getLanguageInfo(lang).tokenMultiplier)
      const maxTokens = Math.min(8192, Math.max(s.maxTokens, langBonus))
      const temperature = a.depth === 'quick' ? Math.min(s.temperature, 0.65) : s.temperature
      const basePrompt = buildReadingPrompt({ question: a.question, spreadName: a.spreadName, mode: a.mode, style: a.style, language: lang, depth: a.depth, cards: a.cards, templateSummary: a.templateSummary })
      const drawnMeta = a.cards.map((c) => ({ cardId: c.card.id, position: c.position }))
      const raw = await this.transport.generate({
        id: a.jobId, system: SYSTEM_PROMPT, schema: OUTPUT_SCHEMA, temperature, maxTokens, prompt: basePrompt
      }, a.onToken)
      this.touch()
      let v = validateAiOutput(raw, drawnMeta, a.allCards)
      // Retry once on structural/count errors (common with local models on larger Deep readings).
      if (!v.ok && this.active.has(a.jobId) && /^(not valid JSON|schema mismatch|wrong number of card entries|missing card|unknown card id)/.test(v.reason)) {
        console.warn(`[ai] attempt 1 failed (${v.reason}); retrying once`)
        const expected = a.cards.map((c, i) => `${i + 1}. "${c.position}" -> "${c.card.id}"`).join(', ')
        const retryPrompt = `${basePrompt}\n\nIMPORTANT CORRECTION: Your previous output failed validation (${v.reason}). Return valid JSON ONLY with EXACTLY ${a.cards.length} items in "perCard" matching these pairs verbatim: ${expected}.`
        const raw2 = await this.transport.generate({
          id: a.jobId, system: SYSTEM_PROMPT, schema: OUTPUT_SCHEMA, temperature: Math.min(temperature, 0.55), maxTokens, prompt: retryPrompt
        }, a.onToken)
        this.touch()
        v = validateAiOutput(raw2, drawnMeta, a.allCards)
      }
      return v.ok ? { source: 'ai', content: v.content, promptVersion: PROMPT_VERSION } : { source: 'rules', reason: v.reason }
    } catch (e) {
      this.loaded = null
      return { source: 'rules', reason: e instanceof Error ? e.message : 'model failed' }
    } finally { this.active.delete(a.jobId) }
  }

  async translateReading(a: {
    jobId: string
    modelPath: string | null
    content: InterpretationContent
    targetLanguage: AiLanguage
    allCards: Card[]
    onToken: (t: string) => void
  }): Promise<AiOutcome> {
    if (!a.modelPath) return { source: 'rules', reason: 'no model selected' }
    try {
      if (this.loaded !== a.modelPath) await this.load(a.modelPath)
      const s = this.getSettings()
      this.active.add(a.jobId)
      const info = getLanguageInfo(a.targetLanguage)
      const sourceLen = JSON.stringify(a.content).length
      const maxTokens = Math.min(8192, Math.max(s.maxTokens, Math.round((sourceLen / 2.2) * info.tokenMultiplier) + 1200))
      const basePrompt = buildTranslatePrompt({ content: a.content, targetLanguage: a.targetLanguage })
      const drawnMeta = a.content.perCard.map((c) => ({ cardId: c.cardId, position: c.position }))
      const raw = await this.transport.generate(
        { id: a.jobId, system: TRANSLATE_SYSTEM_PROMPT, schema: OUTPUT_SCHEMA, temperature: 0.35, maxTokens, prompt: basePrompt },
        a.onToken
      )
      this.touch()
      let v = validateAiOutput(raw, drawnMeta, a.allCards)
      if (!v.ok && this.active.has(a.jobId) && /^(not valid JSON|schema mismatch|wrong number of card entries|missing card|unknown card id)/.test(v.reason)) {
        console.warn(`[ai] translate attempt 1 failed (${v.reason}); retrying once`)
        const expected = drawnMeta.map((c, i) => `${i + 1}. "${c.position}" -> "${c.cardId}"`).join(', ')
        const retryPrompt = `${basePrompt}\n\nIMPORTANT CORRECTION: Your previous output failed validation (${v.reason}). Return valid JSON ONLY with EXACTLY ${drawnMeta.length} items in "perCard" matching these pairs verbatim: ${expected}.`
        const raw2 = await this.transport.generate(
          { id: a.jobId, system: TRANSLATE_SYSTEM_PROMPT, schema: OUTPUT_SCHEMA, temperature: 0.25, maxTokens, prompt: retryPrompt },
          a.onToken
        )
        this.touch()
        v = validateAiOutput(raw2, drawnMeta, a.allCards)
      }
      if (!v.ok) return { source: 'rules', reason: v.reason }
      const merged: InterpretationContent = {
        ...v.content,
        perCard: v.content.perCard.map((p, i) => ({
          ...p,
          position: drawnMeta[i]?.position ?? p.position
        })),
        ...(a.content.tendency ? { tendency: a.content.tendency } : {}),
        ...(a.content.notice ? { notice: a.content.notice } : {})
      }
      return { source: 'ai', content: merged, promptVersion: `tr-${a.targetLanguage}` }
    } catch (e) {
      this.loaded = null
      return { source: 'rules', reason: e instanceof Error ? e.message : 'model failed' }
    } finally {
      this.active.delete(a.jobId)
    }
  }

  async generateDaily(a: { jobId: string; modelPath: string | null; card: Card; isReversed: boolean; date: string; language?: AiLanguage; onToken: (t: string) => void }): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
    if (!a.modelPath) return { ok: false, reason: 'no model selected' }
    try {
      if (this.loaded !== a.modelPath) await this.load(a.modelPath)
      const s = this.getSettings()
      this.active.add(a.jobId)
      const lang: AiLanguage = a.language === 'ta' ? 'ta' : 'en'
      const text = await this.transport.generate(
        {
          id: a.jobId,
          system: DAILY_CARD_SYSTEM_PROMPT,
          temperature: s.temperature,
          maxTokens: Math.min(1200, Math.max(lang === 'ta' ? 750 : 450, Math.min(s.maxTokens, 900))),
          prompt: buildDailyCardPrompt({ card: a.card, isReversed: a.isReversed, date: a.date, language: lang })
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

  async generatePeriodSummary(a: { jobId: string; modelPath: string | null; period: 'weekly' | 'monthly'; label: string; cards: { date: string; card: Card; isReversed: boolean }[]; language?: AiLanguage; onToken: (t: string) => void }): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
    if (!a.modelPath) return { ok: false, reason: 'no model selected' }
    try {
      if (this.loaded !== a.modelPath) await this.load(a.modelPath)
      const s = this.getSettings()
      this.active.add(a.jobId)
      const lang: AiLanguage = a.language === 'ta' ? 'ta' : 'en'
      const text = await this.transport.generate(
        {
          id: a.jobId,
          system: PERIOD_SUMMARY_SYSTEM_PROMPT,
          temperature: s.temperature,
          maxTokens: Math.min(8192, Math.max(s.maxTokens, lang === 'ta' ? 2200 : 1200)),
          prompt: buildPeriodSummaryPrompt({ period: a.period, label: a.label, cards: a.cards, language: lang })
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

  async followUp(a: { jobId: string; modelPath: string | null; reading: string; history: { role: 'user' | 'assistant'; content: string }[]; message: string; language?: AiLanguage; onToken: (t: string) => void }): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
    if (assessQuestion(a.message).kind === 'crisis') return { ok: false, reason: 'distress' }
    if (!a.modelPath) return { ok: false, reason: 'no model selected' }
    try {
      if (this.loaded !== a.modelPath) await this.load(a.modelPath)
      const s = this.getSettings()
      this.active.add(a.jobId)
      const lang: AiLanguage = a.language === 'ta' ? 'ta' : 'en'
      const text = await this.transport.generate({ id: a.jobId, system: FOLLOW_UP_SYSTEM_PROMPT, temperature: s.temperature, maxTokens: Math.min(1400, Math.max(lang === 'ta' ? 900 : 600, Math.min(s.maxTokens, 1000))), prompt: buildFollowUpPrompt({ reading: a.reading, history: a.history, message: a.message, language: lang }) }, a.onToken)
      this.touch()
      const clean = text.trim()
      if (!clean) return { ok: false, reason: 'empty response' }
      if (hasBannedPredictiveLanguage(clean)) return { ok: false, reason: 'predictive language' }
      return { ok: true, text: clean }
    } catch (e) { this.loaded = null; return { ok: false, reason: e instanceof Error ? e.message : 'model failed' } }
    finally { this.active.delete(a.jobId) }
  }
}
