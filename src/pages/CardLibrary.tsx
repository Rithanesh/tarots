import { useMemo, useState } from 'react'
import type { Card } from '@shared/types'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { CardImage } from '@/components/CardImage'
import { Modal, PageHeader } from '@/components/ui'

const FILTERS = [['all', 'All'], ['major', 'Major'], ['wands', 'Wands'], ['cups', 'Cups'], ['swords', 'Swords'], ['pentacles', 'Pentacles'], ['favorites', '★ Favorites']] as const

export function CardLibrary() {
  const { cards, favorites } = useApp()
  const [filter, setFilter] = useState<string>('all'); const [q, setQ] = useState(''); const [open, setOpen] = useState<Card | null>(null)
  const favSet = useMemo(() => new Set(favorites.filter((f) => f.favorite).map((f) => f.cardId)), [favorites])
  const list = cards.filter((c) => (filter === 'all' || (filter === 'major' ? c.arcana === 'major' : filter === 'favorites' ? favSet.has(c.id) : c.suit === filter)) && (!q || (c.name + ' ' + c.keywords.join(' ')).toLowerCase().includes(q.toLowerCase())))
  return (
    <div className="max-w-6xl"><PageHeader title="Card Library" />
      <div className="flex items-center gap-2 flex-wrap mb-4"><input className="input !w-56" type="search" aria-label="Search cards" placeholder="Search name or keyword…" value={q} onChange={(e) => setQ(e.target.value)} />
        {FILTERS.map(([k, l]) => <button key={k} className={`chip ${filter === k ? 'chip-on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div>
      <ul className="grid gap-3 items-stretch" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))' }}>
        {list.map((c) => <li key={c.id} className="flex"><button className="panel w-full h-full flex flex-col items-center !p-2.5 text-center hover:bg-[var(--panel2)] transition-colors cursor-pointer" onClick={() => setOpen(c)} aria-label={`Open ${c.name}`}><CardImage cardId={c.id} size={110} className="mx-auto shrink-0" label="" /><div className="text-sm mt-2 leading-snug">{favSet.has(c.id) && <span aria-label="favorite">★ </span>}{c.name}</div></button></li>)}
      </ul>
      {list.length === 0 && <p className="muted mt-4">No cards match.</p>}
      {open && <CardDetail card={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function CardDetail({ card, onClose }: { card: Card; onClose: () => void }) {
  const { favorites, refreshFavorites, flash } = useApp()
  const fav = favorites.find((f) => f.cardId === card.id)
  const [note, setNote] = useState(fav?.note ?? ''); const [rev, setRev] = useState(false)
  const m = rev ? card.reversed : card.upright
  const toggle = async () => { try { await api.favorites.toggle({ cardId: card.id }); await refreshFavorites() } catch (e) { flash(errMsg(e)) } }
  const saveNote = async () => { try { await api.favorites.note({ cardId: card.id, note }); await refreshFavorites(); flash('Note saved') } catch (e) { flash(errMsg(e)) } }
  return (
    <Modal title={card.name} onClose={onClose}>
      <div className="flex gap-4 flex-wrap mb-3"><CardImage cardId={card.id} reversed={rev} size={150} />
        <div className="flex-1 min-w-[200px]"><p className="muted text-sm mb-1">{card.arcana === 'major' ? 'Major Arcana' : `${card.rank} of ${card.suit}`} · {card.element}{card.astrology ? ` · ${card.astrology}` : ''}</p>
          <div className="flex gap-1 flex-wrap mb-2">{card.keywords.map((k) => <span key={k} className="chip">{k}</span>)}</div>
          <div className="flex gap-2"><button className={`btn !py-1 ${!rev ? 'btn-primary' : ''}`} aria-pressed={!rev} onClick={() => setRev(false)}>Upright</button><button className={`btn !py-1 ${rev ? 'btn-primary' : ''}`} aria-pressed={rev} onClick={() => setRev(true)}>Reversed</button>
            <button className="btn !py-1" aria-pressed={!!fav?.favorite} onClick={toggle}>{fav?.favorite ? '★ Favorited' : '☆ Favorite'}</button></div></div></div>
      <h3 className="h2">Meaning {rev ? '(reversed)' : '(upright)'}</h3><p className="mb-2">{m.long}</p>
      <h3 className="h2">Love</h3><p className="mb-2">{card.love}</p><h3 className="h2">Career</h3><p className="mb-2">{card.career}</p>
      <h3 className="h2">Growth</h3><p className="mb-2">{card.growth}</p><h3 className="h2">Symbolism</h3><p className="mb-2">{card.symbolism}</p>
      <h3 className="h2">Reflect</h3><ul className="list-disc pl-5 mb-3">{card.reflectionQuestions.map((q) => <li key={q}>{q}</li>)}</ul>
      <label className="block"><span className="h2 block mb-1">My note</span><textarea className="input" rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="flex justify-between items-center mt-2"><span className="muted text-xs">Text status: {card.reviewStatus}</span><button className="btn btn-primary" onClick={saveNote}>Save note</button></div>
    </Modal>
  )
}
