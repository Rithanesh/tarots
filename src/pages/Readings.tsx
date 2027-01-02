import { useEffect, useMemo, useState } from 'react'
import type { ReadingRecord, Spread } from '@shared/types'
import type { ReadingListItem } from '@shared/ipc'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { PageHeader, Modal } from '@/components/ui'
import { ReadingResult } from '@/components/ReadingResult'

export function Readings() {
  const { flash, cardById } = useApp()
  const [items, setItems] = useState<ReadingListItem[]>([])
  const [open, setOpen] = useState<{ r: ReadingRecord; s: Spread } | null>(null)
  const [confirm, setConfirm] = useState<ReadingListItem | null>(null)
  const [q, setQ] = useState('')
  const [srcFilter, setSrcFilter] = useState<'all' | 'ai' | 'rules'>('all')
  const [spreadFilter, setSpreadFilter] = useState('all')

  const load = () => api.readings.list().then(setItems).catch((e) => flash(errMsg(e)))
  useEffect(() => { void load() }, [])

  const spreadNames = useMemo(() => [...new Set(items.map((it) => it.spreadName))].sort(), [items])

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase()
    return items.filter((it) => {
      if (srcFilter !== 'all') {
        const src = it.interpretation?.source === 'ai' ? 'ai' : 'rules'
        if (src !== srcFilter) return false
      }
      if (spreadFilter !== 'all' && it.spreadName !== spreadFilter) return false
      if (!query) return true
      const cardNames = it.cards.map((c) => cardById.get(c.cardId)?.name ?? c.cardId).join(' ')
      return `${it.spreadName} ${it.question} ${cardNames}`.toLowerCase().includes(query)
    })
  }, [items, q, srcFilter, spreadFilter, cardById])

  const view = async (it: ReadingListItem) => {
    try {
      const [r, s] = await Promise.all([api.readings.get({ id: it.id }), api.readings.spread({ id: it.id })])
      if (r) setOpen({ r, s })
    } catch (e) { flash(errMsg(e)) }
  }

  if (open) {
    return (
      <div className="max-w-5xl">
        <button className="btn mb-3" onClick={() => { setOpen(null); void load() }}>← All readings</button>
        <h1 className="h1 mb-1">{open.s.name}</h1>
        <p className="muted mb-3">{new Date(open.r.createdAt).toLocaleString()}{open.r.question && ` · “${open.r.question}”`}</p>
        <ReadingResult reading={open.r} spread={open.s} onChange={(r) => setOpen({ r, s: open.s })} />
      </div>
    )
  }

  return (
    <div className="max-w-4xl">
      <PageHeader title="Readings" />

      {items.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap mb-4">
          <input
            className="input !w-60"
            type="search"
            aria-label="Search readings"
            placeholder="Search question or card…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {([['all', 'All'], ['ai', '✦ AI'], ['rules', 'Rules']] as const).map(([k, l]) => (
            <button key={k} className={`chip ${srcFilter === k ? 'chip-on' : ''}`} aria-pressed={srcFilter === k} onClick={() => setSrcFilter(k)}>
              {l}
            </button>
          ))}
          {spreadNames.length > 1 && (
            <select className="input !w-auto text-sm py-1.5" aria-label="Filter by spread" value={spreadFilter} onChange={(e) => setSpreadFilter(e.target.value)}>
              <option value="all">All spreads</option>
              {spreadNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <p className="muted">No readings yet. Your finished readings will appear here.</p>
      ) : filtered.length === 0 ? (
        <p className="muted">No readings match your filters.</p>
      ) : (
        <ul className="space-y-2">
          {filtered.map((it) => (
            <li key={it.id} className="panel flex items-center justify-between gap-3">
              <button className="text-left flex-1 cursor-pointer" onClick={() => view(it)}>
                <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                  {it.spreadName}
                  <span className="chip">{it.interpretation?.source === 'ai' ? '✦ AI' : 'Rules'}</span>
                  {it.state === 'saved' && <span className="chip">saved</span>}
                </div>
                <div className="muted text-sm">{new Date(it.createdAt).toLocaleString()} · {it.cards.map((c) => (cardById.get(c.cardId)?.name ?? c.cardId) + (c.isReversed ? ' ↺' : '')).join(', ')}</div>
                {it.question && <div className="text-sm truncate">“{it.question}”</div>}
              </button>
              <button className="btn btn-danger !py-1" onClick={() => setConfirm(it)} aria-label={`Delete ${it.spreadName} reading`}>Delete</button>
            </li>
          ))}
        </ul>
      )}

      {confirm && (
        <Modal title="Delete reading?" onClose={() => setConfirm(null)}>
          <p className="mb-3">This permanently deletes the reading. Journal entries linked to it are kept.</p>
          <div className="flex justify-end gap-2">
            <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                try { await api.readings.remove({ id: confirm.id }); setConfirm(null); void load() } catch (e) { flash(errMsg(e)) }
              }}
            >
              Delete
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
