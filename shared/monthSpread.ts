import type { Spread } from './schemas'

export interface MonthWeek {
  index: number
  startDay: number
  endDay: number
  rangeLabel: string
}

const YM_RE = /^(\d{4})-(\d{2})$/

export function isValidYm(ym: string): boolean {
  const m = YM_RE.exec(ym)
  if (!m) return false
  const month = Number(m[2])
  return month >= 1 && month <= 12
}

export function monthLabelOf(ym: string): string {
  const m = YM_RE.exec(ym)
  if (!m) return ym
  const y = Number(m[1])
  const mo = Number(m[2])
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  })
}

/**
 * Splits a calendar month (`YYYY-MM`) into Monday–Sunday weeks, matching `isoWeekOf()` in daily summaries.
 * Yields 4 weeks for a Monday-starting 28-day February, 5 weeks for most months (e.g., Jan 2027), or 6 weeks when a month spans 6 calendar rows (e.g., May/Aug 2027).
 */
export function getMonthWeeks(ym: string): MonthWeek[] {
  const m = YM_RE.exec(ym)
  if (!m || !isValidYm(ym)) throw new Error(`Invalid month key: ${ym}`)
  const year = Number(m[1])
  const month = Number(m[2]) // 1..12
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const shortMonth = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-US', {
    month: 'short',
    timeZone: 'UTC'
  })

  const weeks: MonthWeek[] = []
  let start = 1
  while (start <= daysInMonth) {
    // UTC day of week: 0=Sun, 1=Mon..6=Sat -> convert to days remaining until Sunday (0..6).
    const dow = new Date(Date.UTC(year, month - 1, start)).getUTCDay()
    const daysUntilSunday = dow === 0 ? 0 : 7 - dow
    const end = Math.min(daysInMonth, start + daysUntilSunday)
    weeks.push({
      index: weeks.length + 1,
      startDay: start,
      endDay: end,
      rangeLabel: start === end ? `${shortMonth} ${start}` : `${shortMonth} ${start}–${end}`
    })
    start = end + 1
  }
  return weeks
}

/** Returns a concrete Month Ahead spread snapshot tailored to the exact number of calendar weeks in `ym`. */
export function buildMonthAheadSpread(base: Spread, ym: string): Spread {
  const weeks = getMonthWeeks(ym)
  const label = monthLabelOf(ym)

  const layout = (n: number): { x: number; y: number }[] => {
    if (n <= 4) {
      return [
        { x: 15, y: 65 },
        { x: 38, y: 65 },
        { x: 62, y: 65 },
        { x: 85, y: 65 }
      ].slice(0, n)
    }
    if (n === 5) {
      return [
        { x: 20, y: 50 },
        { x: 50, y: 50 },
        { x: 80, y: 50 },
        { x: 34, y: 82 },
        { x: 66, y: 82 }
      ]
    }
    return [
      { x: 20, y: 50 },
      { x: 50, y: 50 },
      { x: 80, y: 50 },
      { x: 20, y: 82 },
      { x: 50, y: 82 },
      { x: 80, y: 82 }
    ].slice(0, n)
  }

  const coords = layout(weeks.length)
  const hints = [
    'How could you begin this month gently?',
    'What energy might build or take shape?',
    'What theme sits near the heart of the month?',
    'What deserves steady attention or pacing?',
    'What could you complete or carry forward?',
    'How can you close this month with intention?'
  ]

  const positions: Spread['positions'] = [
    {
      label: 'Month theme',
      description: `The overall tone and guiding thread of ${label}.`,
      hint: 'What thread could connect the weeks?',
      x: 50,
      y: weeks.length <= 4 ? 15 : 16
    },
    ...weeks.map((w, i) => ({
      label: `Week ${w.index} (${w.rangeLabel})`,
      description: `The theme for calendar week ${w.index} of ${label} (${w.rangeLabel}).`,
      hint: hints[i] ?? 'What feels most present during this week?',
      x: coords[i].x,
      y: coords[i].y
    }))
  ]

  return {
    ...base,
    name: `Month Ahead — ${label}`,
    description: `An overall theme plus one card for each of the ${weeks.length} calendar weeks in ${label} (Mon–Sun).`,
    cardCount: positions.length,
    positions
  }
}
