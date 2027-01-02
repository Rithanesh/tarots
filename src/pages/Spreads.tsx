import { useEffect, useState } from 'react'
import type { Spread } from '@shared/types'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { Field, InfoTip, Modal, PageHeader } from '@/components/ui'
import { spreadCategoryOf, spreadPurposeOf } from './NewReading'

export function Spreads() {
  const { flash, go } = useApp()
  const [spreads, setSpreads] = useState<Spread[]>([]); const [creating, setCreating] = useState(false)
  const load = () => api.catalog.spreads().then(setSpreads).catch((e) => flash(errMsg(e)))
  useEffect(() => { void load() }, [])
  return (
    <div className="max-w-4xl"><PageHeader title="Spreads"><button className="btn btn-primary" onClick={() => setCreating(true)}>＋ Custom spread</button></PageHeader>
      <ul className="grid md:grid-cols-2 gap-3">{spreads.map((s) => (
        <li key={s.id} className="panel">
          <div className="font-semibold flex items-center gap-1.5 flex-wrap mb-1">
            <span>{s.name}</span>
            <InfoTip text={spreadPurposeOf(s)} label={`About ${s.name}`} />
            <span className="chip">{s.id === 'month-ahead' ? '5–7 cards (by month)' : s.cardCount}</span>
            <span className="chip">{spreadCategoryOf(s)}</span>
            {!s.builtin && <span className="chip">custom</span>}
          </div>
          <p className="muted text-sm mb-2">{s.description}</p>
          <ol className="text-sm list-decimal pl-5 mb-3">{s.positions.map((p, i) => <li key={`${i}-${p.label}`}>{p.label}</li>)}</ol>
          <div className="flex gap-2"><button className="btn btn-primary !py-1" onClick={() => go('new', { spread: s.id })}>Use</button>
            {!s.builtin && <button className="btn btn-danger !py-1" onClick={async () => { try { await api.spreads.removeCustom({ id: s.id }); void load() } catch (e) { flash(errMsg(e)) } }}>Delete</button>}</div></li>))}</ul>
      {creating && <Create onClose={() => setCreating(false)} onDone={() => { setCreating(false); void load() }} />}
    </div>
  )
}

function Create({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const flash = useApp((s) => s.flash)
  const [name, setName] = useState(''); const [desc, setDesc] = useState(''); const [labels, setLabels] = useState<string[]>(['', '', ''])
  const filled = labels.map((l) => l.trim()).filter(Boolean)
  return (
    <Modal title="Custom spread" onClose={onClose}>
      <Field label="Name"><input autoFocus className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Description (optional)"><input className="input" value={desc} maxLength={300} onChange={(e) => setDesc(e.target.value)} /></Field>
      <fieldset className="mb-3"><legend className="text-sm muted mb-1">Positions (1 to 12)</legend>
        {labels.map((l, i) => <div key={i} className="flex gap-2 mb-1"><input className="input" aria-label={`Position ${i + 1} name`} placeholder={`Position ${i + 1}`} value={l} onChange={(e) => setLabels(labels.map((x, j) => (j === i ? e.target.value : x)))} />
          {labels.length > 1 && <button className="btn" aria-label={`Remove position ${i + 1}`} onClick={() => setLabels(labels.filter((_, j) => j !== i))}>✕</button>}</div>)}
        {labels.length < 12 && <button className="btn !py-1 mt-1" onClick={() => setLabels([...labels, ''])}>＋ Add position</button>}</fieldset>
      <div className="flex justify-end gap-2"><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!name.trim() || filled.length === 0} onClick={async () => { try { await api.spreads.createCustom({ name, description: desc, positions: filled.map((label) => ({ label })) }); onDone() } catch (e) { flash(errMsg(e)) } }}>Create</button></div>
    </Modal>
  )
}
