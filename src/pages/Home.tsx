import { useCallback, useEffect, useState } from 'react'
import type { DailyCard, Insights, ReadingRecord } from '@shared/types'
import { api, errMsg, todayLocal } from '@/lib/api'
import {
  buildOfflinePeriodSummary,
  getPendingSummaries,
  markSummaryDone,
  purgeMonthDailyStorage,
  saveDailyDrawn,
  type PendingSummary
} from '@/lib/dailySummary'
import { useApp } from '@/stores/app'
import { CardImage, ReversedBadge } from '@/components/CardImage'
import { PageHeader } from '@/components/ui'

function splitDailyReflection(text: string): { body: string; reflect: string | null } {
  const m = /\n\s*Reflect:\s*([\s\S]+)$/i.exec(text.trim())
  if (m) return { body: text.slice(0, m.index).trim(), reflect: m[1].trim() }
  return { body: text.trim(), reflect: null }
}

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
  const [pending, setPending] = useState<PendingSummary[]>([])
  const [summaryBusy, setSummaryBusy] = useState<string | null>(null)

  const profileId = profile?.id ?? 'default'
  const today = todayLocal()
  const drawnKey = `daily-drawn:${profileId}:${today}`
  const cacheKey = (d: DailyCard) => `daily-ai:${profileId}:${today}:${d.cardId}:${d.isReversed}`

  const refreshPending = useCallback(() => {
    setPending(getPendingSummaries(profileId, today))
  }, [profileId, today])

  const readDailyWithAi = useCallback(async (d: DailyCard) => {
    setAiBusy(true)
    setAiNote(null)
    try {
      const res = await api.ai.daily({ cardId: d.cardId, isReversed: d.isReversed, date: today })
      if (res.ok) {
        setAiText(res.text)
        try { localStorage.setItem(cacheKey(d), res.text) } catch { /* ignore quota */ }
      } else {
        setAiNote(`AI unavailable (${res.reason}). Showing the offline meaning.`)
      }
    } catch (e) {
      setAiNote(`AI unavailable (${errMsg(e)}). Showing the offline meaning.`)
    } finally {
      setAiBusy(false)
    }
  }, [today, profileId]) // eslint-disable-line react-hooks/exhaustive-deps

  const revealDaily = useCallback(async (autoAi: boolean) => {
    const d = await api.daily.get({ date: today })
    saveDailyDrawn(profileId, { date: today, cardId: d.cardId, isReversed: d.isReversed })
    setDaily(d)
    setShown(true)
    setAiNote(null)
    let cached: string | null = null
    try { cached = localStorage.getItem(cacheKey(d)) } catch { cached = null }
    if (cached) {
      setAiText(cached)
      return
    }
    setAiText(null)
    const status = await api.ai.status().catch(() => ({ ready: false }))
    setModelReady(status.ready)
    if (autoAi && status.ready && settings.ai_enabled !== 'false') {
      void readDailyWithAi(d)
    }
  }, [today, profileId, settings.ai_enabled, readDailyWithAi]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.readings.unfinished().then(setUnfinished).catch(() => undefined)
    api.insights.get({ today }).then(setInsights).catch(() => undefined)
    api.ai.status().then((s) => setModelReady(s.ready)).catch(() => undefined)
    refreshPending()
    let alreadyDrawn = false
    try { alreadyDrawn = !!localStorage.getItem(drawnKey) } catch { alreadyDrawn = false }
    if (alreadyDrawn) {
      void revealDaily(false).catch(() => undefined)
    }
  }, [today, drawnKey, revealDaily, refreshPending])

  const draw = async () => {
    try {
      await revealDaily(true)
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

      markSummaryDone(profileId, s)
      // Only delete raw daily cache entries after a COMPLETED MONTH's summary is safely saved.
      if (s.period === 'monthly') purgeMonthDailyStorage(profileId, s.key)
      refreshPending()
      flash(
        s.period === 'monthly'
          ? `Saved ${s.label} summary to Journal and cleared raw daily cache.`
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
                    ? ' Save the report to your Journal to archive it and clear that month’s temporary daily cache.'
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
                <p role="status" className="muted my-3 text-sm">✦ Consulting the arcana for today…</p>
              ) : parsed ? (
                <>
                  <p className="my-2 text-left leading-relaxed">{parsed.body}</p>
                  {parsed.reflect && (
                    <p className="text-sm text-left">
                      <span className="muted">Reflect: </span>{parsed.reflect}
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
            <button className="btn justify-start" onClick={() => go('new', { spread: 'question' })}>✦ Ask a question (3 cards)</button>
            <button className="btn justify-start" onClick={() => go('new', { spread: 'yes-no' })}>◐ Yes / No tendency</button>
            <button className="btn justify-start" onClick={() => go('new', { spread: 'love' })}>♡ Love reading</button>
            <button className="btn justify-start" onClick={() => go('new', { spread: 'month-ahead' })}>☽ Month ahead</button>
            <button className="btn justify-start" onClick={() => go('new')}>All spreads…</button>
          </div>
        </section>
      </div>
      {insights && insights.totalReadings > 0 && (
        <section className="panel" aria-label="Insights">
          <h2 className="h2 mb-2">Your reading patterns</h2>
          <p className="muted text-sm mb-2">Just a look at what has shown up. These are descriptions, not predictions.</p>
          <div className="flex gap-6 flex-wrap text-sm">
            <div><strong>{insights.totalReadings}</strong> readings</div>
            {settings.streak_enabled === 'true' && <div><strong>{insights.streak}</strong> day streak</div>}
            <div>Major Arcana: <strong>{Math.round(insights.majorRatio * 100)}%</strong></div>
            <div>Reversed: <strong>{Math.round(insights.reversedRatio * 100)}%</strong></div>
            <div>Most frequent: {insights.topCards.slice(0, 3).map((t) => `${cardById.get(t.cardId)?.name} (${t.count})`).join(', ')}</div>
          </div>
        </section>
      )}
    </div>
  )
}
