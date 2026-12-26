import { useEffect, useState } from 'react'
import type { Depth, Spread } from '@shared/types'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { PageHeader } from '@/components/ui'
import { depthLabel } from '@/lib/strings'

export function NewReading() {
  const { go, flash, settings, params } = useApp()
  const [spreads, setSpreads] = useState<Spread[]>([]); const [sel, setSel] = useState<Spread | null>(null)
  const [question, setQuestion] = useState(''); const [depth, setDepth] = useState<Depth>((settings.default_depth as Depth) || 'standard')
  const [care, setCare] = useState<string | null>(null)
  useEffect(() => { api.catalog.spreads().then((s) => { setSpreads(s); setSel(s.find((x) => x.id === params.spread) ?? s.find((x) => x.id === 'question') ?? s[0]) }).catch((e) => flash(errMsg(e))) }, [flash, params.spread])

  const start = async () => {
    if (!sel) return
    try {
      const r = await api.readings.create({ spreadId: sel.id, question, depth })
      if (!r.ok) { setCare(r.message); return }
      go('reading', { id: r.reading.id })
    } catch (e) { flash(errMsg(e)) }
  }
  return (
    <div className="max-w-4xl">
      <PageHeader title="New reading" />
      <fieldset className="mb-5"><legend className="h2 mb-2">Choose a spread</legend>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" role="radiogroup" aria-label="Spread">
          {spreads.map((s) => (
            <button key={s.id} role="radio" aria-checked={sel?.id === s.id} onClick={() => setSel(s)} className={`panel text-left ${sel?.id === s.id ? 'ring-2 ring-[var(--gold)]' : ''}`}>
              <div className="font-semibold">{s.name} <span className="chip ml-1">{s.cardCount} card{s.cardCount > 1 ? 's' : ''}</span>{s.adult && <span className="chip ml-1">18+</span>}</div><div className="muted text-sm">{s.description}</div>
            </button>))}
        </div>
      </fieldset>
      {sel && <>
        <label className="block mb-2"><span className="h2 block mb-1">Your question <span className="muted text-sm">(optional)</span></span>
          <textarea className="input" rows={3} maxLength={500} value={question} onChange={(e) => { setQuestion(e.target.value); setCare(null) }} placeholder="What would you like to reflect on?" /></label>
        {sel.suggestedQuestions.length > 0 && <div className="flex gap-2 flex-wrap mb-4">{sel.suggestedQuestions.map((q) => <button key={q} className="chip hover:brightness-125" onClick={() => setQuestion(q)}>{q}</button>)}</div>}
        {care && <div role="alert" className="panel mb-4 border-[var(--accent)]"><p>{care}</p></div>}
        <div className="flex items-center gap-3 flex-wrap mb-6"><span className="muted">Depth</span>
          <div role="group" aria-label="Depth" className="flex gap-1">{(['quick', 'standard', 'deep'] as Depth[]).map((d) => <button key={d} className={`btn !py-1 ${depth === d ? 'btn-primary' : ''}`} aria-pressed={depth === d} onClick={() => setDepth(d)}>{depthLabel[d]}</button>)}</div></div>
        <button className="btn btn-primary" onClick={start}>Begin reading ✦</button>
      </>}
    </div>
  )
}
