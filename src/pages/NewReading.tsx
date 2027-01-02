import { useEffect, useMemo, useState } from 'react'
import type { Depth, Spread } from '@shared/types'
import { getMonthWeeks, monthLabelOf } from '@shared/monthSpread'
import { api, errMsg, todayLocal } from '@/lib/api'
import { useApp } from '@/stores/app'
import { InfoTip, PageHeader } from '@/components/ui'
import { depthLabel } from '@/lib/strings'

export function spreadCategoryOf(s: Spread): string {
  if (s.category) return s.category
  if (!s.builtin) return 'Custom'
  if (s.mode === 'love' || s.mode === 'relationship' || s.mode === 'adult') return 'Love'
  if (s.mode === 'tantric') return 'Tantric'
  if (s.mode === 'career') return 'Career'
  if (s.mode === 'mind-body-spirit' || s.mode === 'healing') return 'Wellness'
  if (s.mode === 'celtic-cross' || s.mode === 'shadow-work' || s.mode === 'year-ahead' || s.mode === 'month-ahead') return 'Deep'
  return 'Guidance'
}

export function spreadPurposeOf(s: Spread): string {
  if (s.purpose) return s.purpose
  return `${s.description} Positions: ${s.positions.map((p) => p.label).join(', ')}.`
}

const CAT_ORDER = ['All', 'Guidance', 'Tantric', 'Love', 'Career', 'Wellness', 'Deep', 'Custom']

export function NewReading() {
  const { go, flash, settings, params } = useApp()
  const [spreads, setSpreads] = useState<Spread[]>([])
  const [sel, setSel] = useState<Spread | null>(null)
  const [cat, setCat] = useState<string>('All')
  const [question, setQuestion] = useState('')
  const [targetMonth, setTargetMonth] = useState(() => todayLocal().slice(0, 7))
  const [depth, setDepth] = useState<Depth>((settings.default_depth as Depth) || 'standard')
  const [care, setCare] = useState<string | null>(null)
  const monthWeeks = useMemo(() => {
    try { return getMonthWeeks(targetMonth) } catch { return [] }
  }, [targetMonth])

  useEffect(() => {
    api.catalog.spreads().then((s) => {
      setSpreads(s)
      setSel(s.find((x) => x.id === params.spread) ?? s.find((x) => x.id === 'question') ?? s[0])
    }).catch((e) => flash(errMsg(e)))
  }, [flash, params.spread])

  const categories = useMemo(() => {
    const present = new Set(spreads.map(spreadCategoryOf))
    return CAT_ORDER.filter((c) => c === 'All' || present.has(c))
  }, [spreads])

  const visible = useMemo(
    () => cat === 'All' ? spreads : spreads.filter((s) => spreadCategoryOf(s) === cat),
    [spreads, cat]
  )

  const start = async () => {
    if (!sel) return
    try {
      const r = await api.readings.create({
        spreadId: sel.id,
        question,
        depth,
        month: sel.id === 'month-ahead' ? targetMonth : undefined
      })
      if (!r.ok) { setCare(r.message); return }
      go('reading', { id: r.reading.id })
    } catch (e) { flash(errMsg(e)) }
  }

  return (
    <div className="max-w-4xl">
      <PageHeader title="New reading" />
      <fieldset className="mb-5">
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <legend className="h2">Choose a spread</legend>
          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter spreads by category">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                className={`chip ${cat === c ? 'chip-on' : ''}`}
                aria-pressed={cat === c}
                onClick={() => setCat(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" role="radiogroup" aria-label="Spread">
          {visible.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={sel?.id === s.id}
              onClick={() => setSel(s)}
              className={`panel text-left cursor-pointer transition-all hover:bg-[var(--panel2)] ${sel?.id === s.id ? 'ring-2 ring-[var(--gold)]' : ''}`}
            >
              <div className="font-semibold flex items-center gap-1.5 flex-wrap mb-1">
                <span>{s.name}</span>
                <InfoTip text={spreadPurposeOf(s)} label={`About ${s.name}`} />
                <span className="chip">{s.id === 'month-ahead' && monthWeeks.length ? `${monthWeeks.length + 1} cards (${monthWeeks.length} wks)` : `${s.cardCount} card${s.cardCount > 1 ? 's' : ''}`}</span>
                <span className="chip">{spreadCategoryOf(s)}</span>
              </div>
              <div className="muted text-sm">{s.description}</div>
            </button>
          ))}
        </div>
      </fieldset>
      {sel && (
        <>
          <label className="block mb-2">
            <span className="h2 block mb-1">Your question <span className="muted text-sm">(optional)</span></span>
            <textarea
              className="input"
              rows={3}
              maxLength={500}
              value={question}
              onChange={(e) => { setQuestion(e.target.value); setCare(null) }}
              placeholder="What would you like to reflect on?"
            />
          </label>
          {sel.suggestedQuestions.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap mb-4">
              {sel.suggestedQuestions.map((q) => (
                <button key={q} type="button" className="chip" onClick={() => setQuestion(q)}>{q}</button>
              ))}
            </div>
          )}
          {sel.id === 'month-ahead' && (
            <div className="panel mb-4 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div className="font-semibold text-sm">Month to read</div>
                {monthWeeks.length > 0 && (
                  <p className="muted text-xs mt-0.5">
                    {monthLabelOf(targetMonth)} has <strong>{monthWeeks.length} calendar weeks</strong> (Mon–Sun) → <strong>{monthWeeks.length + 1} cards</strong>:{' '}
                    {monthWeeks.map((w) => w.rangeLabel).join(' · ')}
                  </p>
                )}
              </div>
              <input
                type="month"
                className="input !w-auto text-sm py-1"
                aria-label="Month for reading"
                value={targetMonth}
                onChange={(e) => setTargetMonth(e.target.value)}
              />
            </div>
          )}
          {care && <div role="alert" className="panel mb-4 border-[var(--accent)]"><p>{care}</p></div>}
          <div className="flex items-center gap-3 flex-wrap mb-6">
            <span className="muted">Depth</span>
            <div role="group" aria-label="Depth" className="flex gap-1">
              {(['quick', 'standard', 'deep'] as Depth[]).map((d) => (
                <button key={d} type="button" className={`btn !py-1 ${depth === d ? 'btn-primary' : ''}`} aria-pressed={depth === d} onClick={() => setDepth(d)}>
                  {depthLabel[d]}
                </button>
              ))}
            </div>
          </div>
          <button type="button" className="btn btn-primary" onClick={start}>Begin reading ✦</button>
        </>
      )}
    </div>
  )
}
