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
      'Language: write ALL descriptive prose values in plain, simple, everyday English letters only. Use short sentences and familiar words. Do NOT include Tamil, Hindi, Arabic, or any other non-English script. Avoid heavy academic or fancy jargon (never use words like "equanimity", "recalibration", "intellectualize", "paradigm", "modality", "juxtaposition", "visceral", "trajectory", "archetype", or "command a new narrative").',
    tokenMultiplier: 1
  },
  {
    id: 'ta',
    label: 'Tamil',
    nativeLabel: 'தமிழ் (Tamil)',
    description: 'Simple, everyday Tamil (எளிய தமிழ்)',
    promptInstruction:
      'Language: write ALL descriptive prose values in natural, clear, meaningful, everyday Tamil (எளிய, இயல்பான தமிழ்) using Tamil letters (தமிழ்), numbers, and standard punctuation. English tarot card names (e.g. "Five of Swords", "The Hermit", "The Chariot") and occasional familiar English words or dates are allowed when natural. STRICTLY FORBIDDEN inside prose values: Arabic/Urdu letters, Hindi/Devanagari letters, and Bengali/Malayalam/Telugu/Kannada/Chinese/Cyrillic letters. Write sentences that actually make natural, human sense in spoken/readable Tamil, not robotic word-for-word translation. Keep JSON keys and "cardId" values strictly in English.',
    tokenMultiplier: 1.5
  }
] as const

export function getLanguageInfo(id?: string | null): AiLanguageInfo {
  return AI_LANGUAGES.find((l) => l.id === id) ?? AI_LANGUAGES[0]
}
