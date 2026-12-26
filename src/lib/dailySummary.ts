import type { Card } from '@shared/types'

export interface StoredDailyDraw {
  date: string
  cardId: string
  isReversed: boolean
}

export interface PendingSummary {
  period: 'weekly' | 'monthly'
  key: string
  label: string
  cards: StoredDailyDraw[]
}

const drawnPrefix = (profileId: string) => `daily-drawn:${profileId}:`
const aiPrefix = (profileId: string) => `daily-ai:${profileId}:`
const doneKey = (profileId: string, period: 'weekly' | 'monthly', key: string) =>
  `daily-summary-done:${profileId}:${period}:${key}`

export function saveDailyDrawn(profileId: string, d: StoredDailyDraw) {
  try {
    localStorage.setItem(`${drawnPrefix(profileId)}${d.date}`, JSON.stringify({ cardId: d.cardId, isReversed: d.isReversed }))
  } catch { /* ignore quota */ }
}

/** ISO week key (YYYY-Www) and Monday-Sunday bounds for a YYYY-MM-DD date string. */
function isoWeekOf(dateStr: string): { key: string; start: string; end: string } {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay() || 7 // 1..7 (Mon..Sun)
  const monday = new Date(dt)
  monday.setUTCDate(dt.getUTCDate() - (day - 1))
  const sunday = new Date(monday)
  sunday.setUTCDate(monday.getUTCDate() + 6)
  // ISO week number from Thursday of that week
  const thursday = new Date(monday)
  thursday.setUTCDate(monday.getUTCDate() + 3)
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  const fmt = (x: Date) => x.toISOString().slice(0, 10)
  return {
    key: `${thursday.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`,
    start: fmt(monday),
    end: fmt(sunday)
  }
}

function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** Reads stored daily draws for a profile (supports both JSON entries and legacy "1" marker entries). */
export function listStoredDailyDraws(profileId: string): StoredDailyDraw[] {
  const prefix = drawnPrefix(profileId)
  const out: StoredDailyDraw[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(prefix)) continue
      const date = k.slice(prefix.length)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
      const raw = localStorage.getItem(k)
      if (!raw || raw === '1') continue
      try {
        const parsed = JSON.parse(raw) as { cardId?: string; isReversed?: boolean }
        if (typeof parsed.cardId === 'string') {
          out.push({ date, cardId: parsed.cardId, isReversed: !!parsed.isReversed })
        }
      } catch { /* ignore malformed */ }
    }
  } catch { /* ignore storage errors */ }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** Finds completed past weeks and completed past months ready to summarize and archive. */
export function getPendingSummaries(profileId: string, todayIso: string): PendingSummary[] {
  const draws = listStoredDailyDraws(profileId)
  if (draws.length === 0) return []
  const currentMonth = todayIso.slice(0, 7)

  const byMonth = new Map<string, StoredDailyDraw[]>()
  const byWeek = new Map<string, { start: string; end: string; cards: StoredDailyDraw[] }>()

  for (const d of draws) {
    const ym = d.date.slice(0, 7)
    if (ym < currentMonth) {
      const list = byMonth.get(ym) ?? []
      list.push(d)
      byMonth.set(ym, list)
    }
    const wk = isoWeekOf(d.date)
    if (wk.end < todayIso) {
      const entry = byWeek.get(wk.key) ?? { start: wk.start, end: wk.end, cards: [] }
      entry.cards.push(d)
      byWeek.set(wk.key, entry)
    }
  }

  const out: PendingSummary[] = []
  for (const [ym, cards] of [...byMonth.entries()].sort()) {
    try { if (localStorage.getItem(doneKey(profileId, 'monthly', ym))) continue } catch { /* ignore */ }
    out.push({ period: 'monthly', key: ym, label: monthLabel(ym), cards })
  }
  for (const [wkKey, info] of [...byWeek.entries()].sort()) {
    try { if (localStorage.getItem(doneKey(profileId, 'weekly', wkKey))) continue } catch { /* ignore */ }
    out.push({ period: 'weekly', key: wkKey, label: `Week of ${info.start} – ${info.end}`, cards: info.cards })
  }
  return out
}

export function markSummaryDone(profileId: string, s: PendingSummary) {
  try {
    localStorage.setItem(doneKey(profileId, s.period, s.key), '1')
  } catch { /* ignore */ }
}

/** Deletes raw daily-drawn and daily-ai entries for a completed month ONLY after its report is safely saved. */
export function purgeMonthDailyStorage(profileId: string, ym: string) {
  const dp = `${drawnPrefix(profileId)}${ym}-`
  const ap = `${aiPrefix(profileId)}${ym}-`
  try {
    const remove: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && (k.startsWith(dp) || k.startsWith(ap))) remove.push(k)
    }
    for (const k of remove) localStorage.removeItem(k)
  } catch { /* ignore */ }
}

/** Builds a clean offline Markdown summary when no AI model is connected (or as a fallback). */
export function buildOfflinePeriodSummary(s: PendingSummary, cardById: Map<string, Card>): string {
  const total = s.cards.length
  const rev = s.cards.filter((c) => c.isReversed).length
  const majors = s.cards.filter((c) => cardById.get(c.cardId)?.arcana === 'major').length
  const suitCounts = new Map<string, number>()
  const cardCounts = new Map<string, number>()
  for (const d of s.cards) {
    const card = cardById.get(d.cardId)
    if (card?.suit) suitCounts.set(card.suit, (suitCounts.get(card.suit) ?? 0) + 1)
    cardCounts.set(d.cardId, (cardCounts.get(d.cardId) ?? 0) + 1)
  }
  const topSuits = [...suitCounts.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} (${v})`).join(', ') || 'None'
  const topCards = [...cardCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, n]) => `${cardById.get(id)?.name ?? id}${n > 1 ? ` ×${n}` : ''}`)
    .join(', ')

  return [
    `## Overview`,
    `Over **${s.label}**, you drew **${total}** daily card${total === 1 ? '' : 's'}. **${majors}** were Major Arcana and **${rev}** (${Math.round((rev / total) * 100)}%) appeared reversed.`,
    '',
    `## Patterns & Threads`,
    `- **Suits present:** ${topSuits}`,
    `- **Most frequent:** ${topCards}`,
    '',
    `## Cards Drawn`,
    ...s.cards.map((d) => `- **${d.date}:** ${cardById.get(d.cardId)?.name ?? d.cardId}${d.isReversed ? ' (reversed)' : ''}`),
    '',
    `## Reflect`,
    `- Which recurring theme felt most alive during ${s.label}?`,
    `- What single lesson or intention do you want to carry forward?`
  ].join('\n')
}
