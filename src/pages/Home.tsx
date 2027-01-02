import { useCallback, useEffect, useState } from 'react'
import type { DailyCard, Insights, ReadingRecord } from '@shared/types'
import { api, errMsg, todayLocal } from '@/lib/api'
import {
  buildOfflinePeriodSummary,
  computePendingSummaries,
  purgeMonthDailyStorage,
  type PendingSummary
} from '@/lib/dailySummary'
import { useApp } from '@/stores/app'
import { CardImage, ReversedBadge } from '@/components/CardImage'
import { ArcaneLoader, InfoTip, PageHeader, RichInline } from '@/components/ui'

function splitDailyReflection(text: string): { body: string; reflect: string | null } {
  const m = /\n\s*(?:Reflect|சிந்தனை|சிந்திக்க|பிரதிபலிப்பு)\s*[:：]\s*([\s\S]+)$/i.exec(text.trim())
  if (m) return { body: text.slice(0, m.index).trim(), reflect: m[1].trim() }
  return { body: text.trim(), reflect: null }
}

const BEGIN_ITEMS: { spread?: string; icon: string; label: string; tip: string }[] = [
  { spread: 'question', icon: '✦', label: 'Ask a question (3 cards)', tip: 'A quick 3-card check-in: heart of the situation, challenge, and supportive guidance.' },
  { spread: 'tantric-energy', icon: '❋', label: 'Tantric Energy & Presence', tip: 'Mindful, embodied 5-card reading on grounding, vital flow, heart, witness awareness, and integration.' },
  { spread: 'yes-no', icon: '◐', label: 'Yes / No tendency', tip: 'Single-card leaning with reasoning for straightforward reflective questions.' },
  { spread: 'love', icon: '♡', label: 'Love reading', tip: '5-card spread exploring how you show up, what your heart wants, what helps, what to watch, and next step.' },
  { spread: 'celtic-cross', icon: '✚', label: 'Celtic Cross (10 cards)', tip: 'The classic 10-card deep dive mapping the full inner and outer picture of a situation.' },
  { spread: 'month-ahead', icon: '☽', label: 'Month ahead', tip: 'One overall monthly theme plus a card for each calendar week of the chosen month (4, 5, or 6 weeks).' }
]

export function Home() {
  const { profile, go, flash, cardById, settings } = useApp()
  const [daily, setDaily] = useState<DailyCard | null>(null)
  const [shown, setShown] = useState(false)
  const [aiText, setAiText] = useState<string | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiNote, setAiNote] = useState<string | null>(null)
  const [modelReady, setModelReady] = useState(false)
  const [unfinished, setUnfinished] = useState<ReadingRecord | null>(null)
  const [insights, setInsights] = useState<Insights | null>(null)
  const [insightsScope, setInsightsScope] = useState<'month' | 'all'>('month')
  const [pending, setPending] = useState<PendingSummary[]>([])
  const [summaryBusy, setSummaryBusy] = useState<string | null>(null)
  const [bookletYm, setBookletYm] = useState(() => todayLocal().slice(0, 7))
  const [bookletBusy, setBookletBusy] = useState(false)

  const profileId = profile?.id ?? 'default'
  const today = todayLocal()
  const drawnKey = `daily-drawn:${profileId}:${today}`

  const refreshPending = useCallback(async () => {
    try {
      const [draws, done] = await Promise.all([api.daily.list(), api.daily.doneSummaries()])
      setPending(computePendingSummaries(draws, done, today))
    } catch { /* ignore */ }
  }, [today])

  const readDailyWithAi = useCallback(async (d: DailyCard) => {
    setAiBusy(true)
    setAiNote(null)
    try {
      const res = await api.ai.daily({ cardId: d.cardId, isReversed: d.isReversed, date: today })
      if (res.ok) {
        setAiText(res.text)
        await api.daily.saveReflection({ date: today, cardId: d.cardId, isReversed: d.isReversed, text: res.text, source: 'ai' }).catch(() => undefined)
      } else {
        setAiNote(`AI unavailable (${res.reason}). Showing the offline meaning.`)
      }
    } catch (e) {
      setAiNote(`AI unavailable (${errMsg(e)}). Showing the offline meaning.`)
    } finally {
      setAiBusy(false)
    }
  }, [today])

  const revealDaily = useCallback(async (autoAi: boolean) => {
    const d = await api.daily.get({ date: today })
    try { localStorage.setItem(drawnKey, '1') } catch { /* ignore */ }
    setDaily(d)
    setShown(true)
    setAiNote(null)
    const saved = await api.daily.getReflection({ date: today }).catch(() => null)
    if (saved?.text) {
      setAiText(saved.text)
      return
    }
    // One-time seamless check for any legacy localStorage reflection.
    const legacyKey = `daily-ai:${profileId}:${today}:${d.cardId}:${d.isReversed}`
    let legacy: string | null = null
    try { legacy = localStorage.getItem(legacyKey) } catch { legacy = null }
    if (legacy) {
      setAiText(legacy)
      void api.daily.saveReflection({ date: today, cardId: d.cardId, isReversed: d.isReversed, text: legacy, source: 'ai' })
        .then(() => { try { localStorage.removeItem(legacyKey) } catch { /* ignore */ } })
        .catch(() => undefined)
      return
    }
    setAiText(null)
    const status = await api.ai.status().catch(() => ({ ready: false }))
    setModelReady(status.ready)
    if (autoAi && status.ready && settings.ai_enabled !== 'false') {
      void readDailyWithAi(d)
    }
  }, [today, drawnKey, profileId, settings.ai_enabled, readDailyWithAi])

  useEffect(() => {
    api.readings.unfinished().then(setUnfinished).catch(() => undefined)
    api.ai.status().then((s) => setModelReady(s.ready)).catch(() => undefined)
    void refreshPending()
    // Automatically show today's card if already persisted in SQLite or localStorage.
    void api.daily.list().then((draws) => {
      const hasToday = draws.some((d) => d.date === today)
      let localDrawn = false
      try { localDrawn = !!localStorage.getItem(drawnKey) } catch { localDrawn = false }
      if (hasToday || localDrawn) void revealDaily(false).catch(() => undefined)
    }).catch(() => undefined)
  }, [today, drawnKey, revealDaily, refreshPending])

  useEffect(() => {
    const ym = insightsScope === 'month' && /^\d{4}-\d{2}$/.test(bookletYm) ? bookletYm : undefined
    api.insights.get({ today, ym }).then(setInsights).catch(() => undefined)
  }, [today, bookletYm, insightsScope])

  const draw = async () => {
    try {
      await revealDaily(true)
      void refreshPending()
    } catch (e) {
      flash(errMsg(e))
    }
  }

  const runSummary = async (s: PendingSummary, useAi: boolean) => {
    setSummaryBusy(s.key)
    try {
      let body: string
      let badge = 'Offline'
      if (useAi) {
        const res = await api.ai.periodSummary({ period: s.period, label: s.label, cards: s.cards })
        if (res.ok) {
          body = res.text
          badge = 'AI'
        } else {
          flash(`AI unavailable (${res.reason}) — saved offline summary instead.`)
          body = buildOfflinePeriodSummary(s, cardById)
        }
      } else {
        body = buildOfflinePeriodSummary(s, cardById)
      }

      const title = `${s.period === 'monthly' ? 'Monthly' : 'Weekly'} Tarot Summary — ${s.label}`
      const entry = await api.journal.create({
        title,
        body: `*${badge} summary · ${s.cards.length} daily draw${s.cards.length === 1 ? '' : 's'}*\n\n${body}`,
        tags: [`${s.period}-summary`, 'daily-cards', s.key]
      })

      await api.daily.markSummaryDone({ period: s.period, key: s.key, journalId: entry.id })
      if (s.period === 'monthly') {
        await api.daily.purgeMonth({ ym: s.key })
        purgeMonthDailyStorage(profileId, s.key)
      }
      await refreshPending()
      flash(
        s.period === 'monthly'
          ? `Saved ${s.label} summary to Journal and cleared raw daily reflections.`
          : `Saved ${s.label} summary to Journal.`
      )
      go('journal', { open: String(entry.id) })
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setSummaryBusy(null)
    }
  }

  const card = daily ? cardById.get(daily.cardId) : null
  const hour = new Date().getHours()
  const parsed = aiText ? splitDailyReflection(aiText) : null

  return (
    <div className="max-w-5xl">
      <PageHeader title={`${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, ${profile?.name}`} />

      {unfinished && (
        <div className="panel mb-4 flex items-center justify-between gap-3 flex-wrap" role="status">
          <span>You have an unfinished reading. Pick up where you left off.</span>
          <button className="btn btn-primary" onClick={() => go('reading', { id: unfinished.id })}>Continue reading</button>
        </div>
      )}

      {pending.length > 0 && (
        <div className="space-y-3 mb-4">
          {pending.map((s) => (
            <div key={`${s.period}:${s.key}`} className="panel border-[var(--gold)] flex items-center justify-between gap-3 flex-wrap" role="status">
              <div>
                <div className="font-semibold">
                  ✦ {s.period === 'monthly' ? 'Monthly' : 'Weekly'} summary ready: {s.label}
                </div>
                <p className="muted text-xs mt-0.5">
                  {s.cards.length} daily draw{s.cards.length === 1 ? '' : 's'} logged.
                  {s.period === 'monthly'
                    ? ' Save the report to your Journal to archive it and clear that month’s raw daily reflections.'
                    : ' Save a weekly reflection to your Journal (daily data stays until the month ends).'}
                </p>
              </div>
              <div className="flex gap-2 flex-wrap">
                {modelReady && (
                  <button
                    className="btn btn-primary !py-1 text-sm"
                    disabled={summaryBusy === s.key}
                    onClick={() => void runSummary(s, true)}
                  >
                    {summaryBusy === s.key ? 'Weaving summary…' : '✦ Generate AI summary'}
                  </button>
                )}
                <button
                  className={`btn !py-1 text-sm ${!modelReady ? 'btn-primary' : ''}`}
                  disabled={summaryBusy === s.key}
                  onClick={() => void runSummary(s, false)}
                >
                  Save offline summary
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4 mb-4">
        <section className="panel text-center" aria-label="Card of the day">
          <h2 className="h2 mb-3">Card of the day</h2>
          {!shown ? (
            <>
              <CardImage cardId="back" size={130} className="mx-auto mb-3" />
              <button className="btn btn-primary" onClick={draw}>Draw today’s card</button>
            </>
          ) : daily && card && (
            <div>
              <CardImage cardId={card.id} reversed={daily.isReversed} size={150} className="mx-auto mb-2" />
              <div className="text-lg flex items-center justify-center gap-1.5 flex-wrap">
                <span>{card.name}</span>
                <ReversedBadge reversed={daily.isReversed} />
                {parsed && <span className="chip chip-on">✦ AI</span>}
              </div>

              {aiBusy ? (
                <ArcaneLoader
                  compact
                  className="my-3"
                  phrases={[
                    'Consulting the arcana for today…',
                    'Reading the card’s quiet message…',
                    'Distilling a reflection for your day…'
                  ]}
                />
              ) : parsed ? (
                <>
                  <p className="my-2 text-left leading-relaxed"><RichInline text={parsed.body} /></p>
                  {parsed.reflect && (
                    <p className="text-sm text-left">
                      <span className="muted">Reflect: </span><RichInline text={parsed.reflect} />
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="muted my-2 text-left">{daily.isReversed ? card.reversed.medium : card.upright.medium}</p>
                  <p className="text-sm text-left">
                    <span className="muted">Reflect: </span>{card.reflectionQuestions[daily.isReversed ? 1 : 0]}
                  </p>
                </>
              )}

              {aiNote && <p role="status" className="muted text-xs text-left mt-2">{aiNote}</p>}

              <div className="mt-3 flex justify-center gap-2 flex-wrap">
                {modelReady ? (
                  <button
                    className={`btn !py-1 text-sm ${!parsed ? 'btn-primary' : ''}`}
                    disabled={aiBusy}
                    onClick={() => readDailyWithAi(daily)}
                  >
                    {aiBusy ? 'Reading…' : parsed ? '✦ Re-read with AI' : '✦ Read with AI'}
                  </button>
                ) : (
                  <button className="btn !py-1 text-xs muted" onClick={() => go('settings')}>
                    Connect AI in Settings for daily readings
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
        <section className="panel">
          <h2 className="h2 mb-3">Begin</h2>
          <div className="grid gap-2">
            {BEGIN_ITEMS.map((item) => (
              <button key={item.spread} className="btn justify-between gap-2 min-w-0" onClick={() => go('new', { spread: item.spread! })}>
                <span className="flex items-center gap-2 min-w-0"><span className="shrink-0">{item.icon}</span><span className="truncate">{item.label}</span></span>
                <InfoTip text={item.tip} label={`About ${item.label}`} align="right" />
              </button>
            ))}
            <button className="btn justify-start" onClick={() => go('new')}>All spreads…</button>
          </div>
        </section>
      </div>
      {insights && (insights.allTimeReadings ?? insights.totalReadings) > 0 && (() => {
        const suits: [string, string, string, string][] = [
          ['wands', 'Wands', 'Fire', '#e89b6b'],
          ['cups', 'Cups', 'Water', '#6bb8e8'],
          ['swords', 'Swords', 'Air', '#b4a7f5'],
          ['pentacles', 'Pentacles', 'Earth', '#8fe3b0']
        ]
        const suitTotal = Math.max(1, suits.reduce((acc, [k]) => acc + (insights.suitCounts[k] ?? 0), 0))
        const monthLabel = /^\d{4}-\d{2}$/.test(bookletYm)
          ? new Date(`${bookletYm}-01T12:00:00`).toLocaleString(undefined, { month: 'long', year: 'numeric' })
          : bookletYm
        const exportBooklet = async () => {
          setBookletBusy(true)
          try {
            if (await api.export.booklet({ ym: bookletYm })) flash(`Exported monthly booklet (${bookletYm})`)
          } catch (e) {
            flash(errMsg(e))
          } finally {
            setBookletBusy(false)
          }
        }
        return (
          <section className="panel" aria-label="Insights">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="h2">Your reading patterns</h2>
                <div role="group" aria-label="Reading patterns timeframe" className="flex items-center gap-1">
                  <button
                    type="button"
                    className={`chip ${insightsScope === 'month' ? 'chip-on' : ''}`}
                    aria-pressed={insightsScope === 'month'}
                    onClick={() => setInsightsScope('month')}
                  >
                    This month
                  </button>
                  <button
                    type="button"
                    className={`chip ${insightsScope === 'all' ? 'chip-on' : ''}`}
                    aria-pressed={insightsScope === 'all'}
                    onClick={() => setInsightsScope('all')}
                  >
                    All time
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  type="month"
                  className="input !w-auto !py-1 text-xs"
                  aria-label="Booklet month"
                  value={bookletYm}
                  onChange={(e) => setBookletYm(e.target.value)}
                />
                <button type="button" className="btn !py-1 text-xs" disabled={bookletBusy || !bookletYm} onClick={() => void exportBooklet()}>
                  {bookletBusy ? 'Exporting…' : 'Export monthly PDF booklet'}
                </button>
              </div>
            </div>
            <p className="muted text-sm mb-3">
              {insightsScope === 'month' ? monthLabel : 'All time'} · Just a look at what has shown up. These are descriptions, not predictions.
            </p>
            {insights.totalReadings === 0 ? (
              <p className="muted text-sm">
                No finished readings recorded in {monthLabel} yet.
                {settings.streak_enabled === 'true' && insights.streak > 0 ? ` Current streak: ${insights.streak} day${insights.streak === 1 ? '' : 's'}.` : ''}
                {' '}Pick another month or switch to <strong>All time</strong> ({insights.allTimeReadings ?? 0} total).
              </p>
            ) : (
              <>
                <div className="flex gap-6 flex-wrap text-sm mb-3">
                  <div><strong>{insights.totalReadings}</strong> reading{insights.totalReadings === 1 ? '' : 's'}</div>
                  {settings.streak_enabled === 'true' && <div><strong>{insights.streak}</strong> day streak</div>}
                  <div>Major Arcana: <strong>{Math.round(insights.majorRatio * 100)}%</strong></div>
                  <div>Reversed: <strong>{Math.round(insights.reversedRatio * 100)}%</strong></div>
                  <div>Most frequent: {insights.topCards.slice(0, 3).map((t) => `${cardById.get(t.cardId)?.name ?? t.cardId} (${t.count})`).join(', ')}</div>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {suits.map(([key, label, elem, color]) => {
                    const count = insights.suitCounts[key] ?? 0
                    const pct = Math.round((count / suitTotal) * 100)
                    return (
                      <div key={key} className="text-xs">
                        <div className="flex justify-between mb-1">
                          <span><strong>{label}</strong> <span className="muted">({elem})</span></span>
                          <span className="muted tabular-nums">{count} ({pct}%)</span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--bg)] overflow-hidden border border-[var(--line)]">
                          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </section>
        )
      })()}
    </div>
  )
}
