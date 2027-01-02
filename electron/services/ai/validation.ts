import { InterpretationSchema, type Card, type InterpretationContent } from '@shared/schemas'
import type { AiLanguage } from '@shared/languages'

export type ValidationResult = { ok: true; content: InterpretationContent } | { ok: false; reason: string }

/** Strips reasoning tags, code fences, brief commentary, and common trailing commas from model JSON output. */
function extractJson(raw: string): string {
  const noThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(noThink)
  let candidate = fenced ? fenced[1].trim() : noThink
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start >= 0 && end > start) candidate = candidate.slice(start, end + 1)
  return candidate.replace(/,\s*([}\]])/g, '$1')
}

/** Checks whether raw model output was cut off inside a <think> block or before the outer JSON object closed. */
function isJsonTruncated(raw: string): boolean {
  if (/<think>/i.test(raw) && !/<\/think>/i.test(raw)) return true
  const noThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '')
  const start = noThink.indexOf('{')
  if (start < 0) return false
  let depth = 0, inStr = false, esc = false
  for (let i = start; i < noThink.length; i++) {
    const ch = noThink[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
    } else if (ch === '"') {
      inStr = true
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) return false
    }
  }
  return depth > 0 || inStr
}

/** Tries JSON.parse, then falls back to escaping stray literal newlines/tabs inside JSON strings. */
function parseJsonLoose(raw: string): { ok: true; value: unknown } | { ok: false; truncated: boolean } {
  const text = extractJson(raw)
  if (!text) return { ok: false, truncated: isJsonTruncated(raw) }
  try { return { ok: true, value: JSON.parse(text) } } catch { /* retry with control-char repair */ }
  try {
    let inStr = false, esc = false, repaired = ''
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]
      if (inStr) {
        if (esc) { repaired += ch; esc = false }
        else if (ch === '\\') { repaired += ch; esc = true }
        else if (ch === '"') { repaired += ch; inStr = false }
        else if (ch === '\n') repaired += '\\n'
        else if (ch === '\r') repaired += '\\r'
        else if (ch === '\t') repaired += '\\t'
        else repaired += ch
      } else {
        if (ch === '"') inStr = true
        repaired += ch
      }
    }
    return { ok: true, value: JSON.parse(repaired) }
  } catch {
    return { ok: false, truncated: isJsonTruncated(raw) }
  }
}

const toStrList = (v: unknown): string[] => {
  if (Array.isArray(v)) {
    return v
      .map((item) => {
        if (typeof item === 'string') return item.trim()
        if (item && typeof item === 'object') {
          const o = item as Record<string, unknown>
          const s = o.text ?? o.description ?? o.insight ?? o.message
          return typeof s === 'string' ? s.trim() : ''
        }
        return ''
      })
      .filter(Boolean)
  }
  if (typeof v === 'string' && v.trim()) return [v.trim()]
  return []
}

/** Normalizes harmless model shape quirks (null/string arrays, snake_case card_id) before strict Zod validation. */
function normalizeInterpretation(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const o = raw as Record<string, unknown>
  const perCard = Array.isArray(o.perCard)
    ? o.perCard.map((entry) => {
        if (!entry || typeof entry !== 'object') return entry
        const e = entry as Record<string, unknown>
        return {
          position: typeof e.position === 'string' ? e.position : typeof e.slot === 'string' ? e.slot : '',
          cardId: typeof e.cardId === 'string' ? e.cardId : typeof e.card_id === 'string' ? e.card_id : '',
          text:
            typeof e.text === 'string'
              ? e.text
              : typeof e.meaning === 'string'
                ? e.meaning
                : typeof e.interpretation === 'string'
                  ? e.interpretation
                  : ''
        }
      })
    : o.perCard
  return {
    overall: typeof o.overall === 'string' ? o.overall : typeof o.summary === 'string' ? o.summary : '',
    perCard,
    relationships: toStrList(o.relationships),
    opportunities: toStrList(o.opportunities),
    challenges: toStrList(o.challenges),
    actions: toStrList(o.actions),
    reflectionQuestions: toStrList(o.reflectionQuestions ?? o.reflection_questions),
    ...(o.tendency !== undefined ? { tendency: o.tendency } : {}),
    ...(o.notice !== undefined ? { notice: o.notice } : {})
  }
}

export const BANNED_PREDICTIVE_RE = /\b(you will die|will be diagnosed|you are pregnant|will win your case|guaranteed)\b/i

export function hasBannedPredictiveLanguage(text: string): boolean {
  return BANNED_PREDICTIVE_RE.test(text)
}

const slugId = (s: string) =>
  s.toLowerCase()
    .replace(/\b(reversed|upright|rx)\b/gi, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** Resolves harmless model cardId variations against drawn cards without overwriting foreign undrawn card IDs. */
function matchDrawnCardId(rawId: string, position: string, idx: number, drawn: { cardId: string; position: string }[], allCards: Card[]): string {
  const exact = drawn.find((d) => d.cardId === rawId)
  if (exact) return exact.cardId
  const s = slugId(rawId)
  if (s) {
    const bySlug = drawn.find((d) => d.cardId === s || d.cardId === `the-${s}` || `the-${d.cardId}` === s)
    if (bySlug) return bySlug.cardId
    const cardHit = allCards.find((c) => c.id === s || slugId(c.name) === s || c.id === `the-${s}`)
    if (cardHit) {
      return drawn.some((d) => d.cardId === cardHit.id) ? cardHit.id : rawId
    }
  }
  if (!rawId.trim()) {
    const posLower = position.trim().toLowerCase()
    if (posLower) {
      const byPos = drawn.find((d) => d.position.trim().toLowerCase() === posLower)
      if (byPos) return byPos.cardId
    }
    if (drawn[idx]) return drawn[idx].cardId
  }
  return rawId
}

/** Detects disallowed unrelated scripts inside localized prose.
 *  English/Latin words (such as tarot card names, dates, or familiar loanwords) are allowed in Tamil output. */
export function findForeignScriptIssue(texts: string[], language: AiLanguage = 'en', _allowedCardNames: string[] = []): string | null {
  const joined = texts.join('\n')
  const sample = (re: RegExp, src = joined) => {
    const m = re.exec(src)
    return m ? m[0].slice(0, 24) : ''
  }
  const issues: string[] = []
  const arabicRe = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]+/
  const devanagariRe = /[\u0900-\u097F]+/
  const otherScriptsRe = /[\u0980-\u0B7F\u0C00-\u0E7F\u3040-\u9FFF\uAC00-\uD7AF\u0400-\u04FF]+/

  if (language === 'ta') {
    if (arabicRe.test(joined)) issues.push(`Arabic ("${sample(arabicRe)}")`)
    if (devanagariRe.test(joined)) issues.push(`Hindi/Devanagari ("${sample(devanagariRe)}")`)
    if (otherScriptsRe.test(joined)) issues.push(`other non-Tamil script ("${sample(otherScriptsRe)}")`)
    if (issues.length) return `contains forbidden script in Tamil output: ${issues.join(', ')}`
    return null
  }

  const tamilRe = /[\u0B80-\u0BFF]+/
  if (arabicRe.test(joined)) issues.push(`Arabic ("${sample(arabicRe)}")`)
  if (devanagariRe.test(joined)) issues.push(`Hindi/Devanagari ("${sample(devanagariRe)}")`)
  if (tamilRe.test(joined)) issues.push(`Tamil ("${sample(tamilRe)}")`)
  if (otherScriptsRe.test(joined)) issues.push(`non-English script ("${sample(otherScriptsRe)}")`)
  return issues.length ? `contains forbidden script in English output: ${issues.join(', ')}` : null
}

/** Accepts AI output only if it parses, covers every drawn card, uses only the requested language script, and mentions no undrawn card. */
export function validateAiOutput(raw: string, drawn: { cardId: string; position: string }[], allCards: Card[], language: AiLanguage = 'en'): ValidationResult {
  const parsedJson = parseJsonLoose(raw)
  if (!parsedJson.ok) {
    return { ok: false, reason: parsedJson.truncated ? 'response was cut off before finishing — try a shorter depth or higher max length' : 'not valid JSON' }
  }
  const normalized = normalizeInterpretation(parsedJson.value)
  const parsed = InterpretationSchema.safeParse(normalized)
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.') || 'root').slice(0, 4).join(', ')
    return { ok: false, reason: `schema mismatch (${fields})` }
  }
  const c = parsed.data
  const mapped = c.perCard.map((entry, idx) => ({
    ...entry,
    cardId: matchDrawnCardId(entry.cardId, entry.position, idx, drawn, allCards)
  }))
  const deduped = new Map<string, (typeof mapped)[number]>()
  for (const entry of mapped) {
    const prev = deduped.get(entry.cardId)
    if (!prev || entry.text.trim().length > prev.text.trim().length) {
      deduped.set(entry.cardId, entry)
    }
  }
  const ids = new Set(drawn.map((d) => d.cardId))
  if (mapped.length !== drawn.length) {
    const allCardSlugs = new Set(allCards.flatMap((card) => [card.id, slugId(card.name), card.id.replace(/^the-/, '')]))
    const coversAll = drawn.every((d) => deduped.has(d.cardId))
    const extraKeys = [...deduped.keys()].filter((k) => !ids.has(k))
    const extraIsRealUndrawnCard = extraKeys.some((k) => allCardSlugs.has(k) || allCardSlugs.has(slugId(k)))
    if (!coversAll || extraIsRealUndrawnCard) {
      return { ok: false, reason: `wrong number of card entries (got ${mapped.length}, expected ${drawn.length})` }
    }
    c.perCard = drawn.map((d) => deduped.get(d.cardId)!)
  } else {
    c.perCard = mapped
  }
  for (const d of drawn) if (!c.perCard.some((x) => x.cardId === d.cardId)) return { ok: false, reason: `missing card ${d.cardId}` }
  if (c.perCard.some((x) => !ids.has(x.cardId))) return { ok: false, reason: 'unknown card id' }
  if (!c.overall.trim()) return { ok: false, reason: 'empty overall' }
  const raw2 = [c.overall, ...c.perCard.map((x) => x.text), ...c.relationships, ...c.opportunities, ...c.challenges, ...c.actions, ...c.reflectionQuestions].join(' \n ')
  const text = raw2.toLowerCase()
  const esc = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const card of allCards) {
    if (ids.has(card.id)) continue
    const hit = card.arcana === 'minor'
      ? new RegExp(`\\b${esc(card.name.toLowerCase())}\\b`).test(text)
      : (card.name.startsWith('The ') || card.name === 'Wheel of Fortune') && new RegExp(`\\b${esc(card.name)}\\b`).test(raw2)
    if (hit) return { ok: false, reason: `mentions undrawn card ${card.name}` }
  }
  if (hasBannedPredictiveLanguage(text)) return { ok: false, reason: 'predictive language' }
  const drawnNames = drawn.map((d) => allCards.find((card) => card.id === d.cardId)?.name).filter((n): n is string => !!n)
  const scriptIssue = findForeignScriptIssue(
    [c.overall, ...c.perCard.map((x) => x.text), ...c.relationships, ...c.opportunities, ...c.challenges, ...c.actions, ...c.reflectionQuestions],
    language,
    drawnNames
  )
  if (scriptIssue) return { ok: false, reason: scriptIssue }
  return { ok: true, content: c }
}
