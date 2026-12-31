export const AI_LANGUAGE_IDS = ['en', 'ta'] as const
export type AiLanguage = (typeof AI_LANGUAGE_IDS)[number]

export interface AiLanguageInfo {
  id: AiLanguage
  label: string
  nativeLabel: string
  description: string
  promptInstruction: string
  /** Multiplier applied to token budgets (scripts like Tamil use more tokens per word). */
  tokenMultiplier: number
}

export const AI_LANGUAGES: readonly AiLanguageInfo[] = [
  {
    id: 'en',
    label: 'English',
    nativeLabel: 'English',
    description: 'Simple, everyday English',
    promptInstruction:
      'Language: write in plain, simple, everyday English that anyone can understand on the first read. Use short sentences and familiar words. Avoid heavy academic or fancy jargon (never use words like "equanimity", "recalibration", "intellectualize", "paradigm", "modality", "juxtaposition", "visceral", "trajectory", "archetype", or "command a new narrative").',
    tokenMultiplier: 1
  },
  {
    id: 'ta',
    label: 'Tamil',
    nativeLabel: 'தமிழ் (Tamil)',
    description: 'Simple, everyday Tamil (எளிய தமிழ்)',
    promptInstruction:
      'Language: write ALL descriptive prose values in natural, simple, everyday Tamil (எளிய தமிழ், Tamil script) that a regular reader can understand comfortably—avoid stiff literary/Pandita Tamil (செந்தமிழ்). Keep ALL JSON keys and ALL "cardId" values strictly in English. When naming a card inside Tamil prose, you may write the Tamil meaning followed by the English name in brackets if helpful, e.g. "ஐந்து வாள்கள் (Five of Swords)".',
    tokenMultiplier: 1.5
  }
] as const

export function getLanguageInfo(id?: string | null): AiLanguageInfo {
  return AI_LANGUAGES.find((l) => l.id === id) ?? AI_LANGUAGES[0]
}
