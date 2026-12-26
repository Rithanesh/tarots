import { useEffect, useMemo, useState } from 'react'
import type { DeckCardStatus } from '@shared/ipc'
import { api, errMsg } from '@/lib/api'
import { useApp, deckIdOf } from '@/stores/app'
import { CardImage } from './CardImage'
import { Field, Modal } from './ui'

/** Customize decks: clone, replace single cards or the back with your own images, find missing art online, reset. */
export function DeckStudio() {
  const { decks, settings, flash, refreshDecks, setSetting, bumpImages, fetchImages, fetching } = useApp()
  const [deckId, setDeckId] = useState(deckIdOf(settings)); const [cards, setCards] = useState<DeckCardStatus[]>([])
  const [open, setOpen] = useState<DeckCardStatus | 'back' | null>(null); const [dlg, setDlg] = useState<'clone' | 'rename' | 'delete' | null>(null); const [name, setName] = useState('')
  const deck = decks.find((d) => d.id === deckId) ?? decks[0]
  const load = async () => { if (!deck) return; try { setCards(await api.decks.cards({ deckId: deck.id })) } catch (e) { flash(errMsg(e)) } }
  useEffect(() => { void load() }, [deck?.id, decks]) // eslint-disable-line react-hooks/exhaustive-deps
  const missing = useMemo(() => cards.filter((c) => !c.hasImage).length, [cards])
  const after = async () => { bumpImages(); await refreshDecks(); await load() }
  const act = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); await after(); if (ok) flash(ok) } catch (e) { flash(errMsg(e)) } }
  if (!deck) return null

  return (
    <div>
      <div className="flex gap-2 flex-wrap items-end mb-3">
        <Field label="Deck to edit"><select className="input" value={deck.id} onChange={(e) => setDeckId(e.target.value)}>{decks.map((d) => <option key={d.id} value={d.id}>{d.name}{d.userDeck ? ' (yours)' : ''}{d.adult ? ' (18+)' : ''}</option>)}</select></Field>
        <div className="flex gap-2 flex-wrap mb-3">
          <button className="btn" onClick={() => { setName(`${deck.name} copy`); setDlg('clone') }}>Clone…</button>
          {deck.userDeck && <><button className="btn" onClick={() => { setName(deck.name); setDlg('rename') }}>Rename</button><button className="btn btn-danger" onClick={() => setDlg('delete')}>Delete</button></>}
          <button className="btn" disabled={!!fetching} onClick={async () => { const id = deck.id; await fetchImages(); setDeckId(useApp.getState().settings.deck_id || id) }}>{missing ? `Find ${missing} missing online` : 'Search online for missing'}</button>
          {deck.userDeck && <button className="btn" onClick={() => setOpen('back')}>Card back…</button>}
        </div>
      </div>
      {!deck.userDeck && <p className="muted text-sm mb-3">“{deck.name}” is built in and read-only. <button className="underline" onClick={() => { setName(`${deck.name} copy`); setDlg('clone') }}>Clone it</button> to customize individual cards.</p>}
      <ul className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(78px, 1fr))' }}>
        {cards.map((c) => (
          <li key={c.cardId}><button className="relative block w-full text-center" onClick={() => setOpen(c)} aria-label={`${c.name}${c.customized ? ', customized' : ''}${c.hasImage ? '' : ', image missing'}`}>
            {c.hasImage ? <CardImage cardId={c.cardId} deckId={deck.id} size={72} label="" className="mx-auto" /> : <div className="mx-auto rounded-xl border-2 border-dashed border-[var(--line)] grid place-items-center text-xs muted" style={{ width: 72, height: 115 }}>missing</div>}
            {c.customized && <span className="absolute top-1 right-2 chip !px-1.5" title="Customized">✎</span>}
          </button></li>))}
      </ul>

      {open && <CardEditor deckId={deck.id} editable={deck.userDeck} card={open} onClose={() => setOpen(null)} act={act} onClone={() => { setOpen(null); setName(`${deck.name} copy`); setDlg('clone') }} />}
      {dlg === 'clone' && <Modal title="Clone deck" onClose={() => setDlg(null)}><Field label="Name for your copy"><input autoFocus className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
        <p className="muted text-xs mb-3">Copies every image into your own deck. The original is never changed.</p>
        <div className="flex justify-end gap-2"><button className="btn" onClick={() => setDlg(null)}>Cancel</button><button className="btn btn-primary" disabled={!name.trim()} onClick={() => act(async () => { const c = await api.decks.clone({ sourceId: deck.id, name }); await refreshDecks(); setDeckId(c.id); setDlg(null) }, 'Deck cloned')}>Clone</button></div></Modal>}
      {dlg === 'rename' && <Modal title="Rename deck" onClose={() => setDlg(null)}><Field label="Name"><input autoFocus className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><button className="btn" onClick={() => setDlg(null)}>Cancel</button><button className="btn btn-primary" disabled={!name.trim()} onClick={() => act(async () => { await api.decks.rename({ id: deck.id, name }); setDlg(null) })}>Save</button></div></Modal>}
      {dlg === 'delete' && <Modal title="Delete deck?" onClose={() => setDlg(null)}><p className="mb-3">“{deck.name}” and its images are removed from this Mac. Past readings will show Arcana Original for these cards.</p>
        <div className="flex justify-end gap-2"><button className="btn" onClick={() => setDlg(null)}>Cancel</button><button className="btn btn-danger" onClick={() => act(async () => { await api.decks.delete({ id: deck.id }); setDlg(null); setDeckId('arcana-original'); await useApp.getState().loadSettings() }, 'Deck deleted')}>Delete</button></div></Modal>}
      {deck.id !== settings.deck_id && deck.available && <button className="btn btn-primary mt-3" onClick={() => setSetting('deck_id', deck.id)}>Use “{deck.name}” as my deck</button>}
    </div>
  )
}

function CardEditor({ deckId, editable, card, onClose, act, onClone }: { deckId: string; editable: boolean; card: DeckCardStatus | 'back'; onClose: () => void; act: (fn: () => Promise<unknown>, ok?: string) => Promise<void>; onClone: () => void }) {
  const cardId = card === 'back' ? 'back' : card.cardId; const title = card === 'back' ? 'Card back' : card.name
  return (
    <Modal title={title} onClose={onClose}>
      <div className="flex gap-4 flex-wrap items-start"><CardImage cardId={cardId} deckId={deckId} size={150} label={`${title} in this deck`} />
        <div className="flex-1 min-w-[200px] grid gap-2">
          {card !== 'back' && <p className="muted text-sm">{card.hasImage ? (card.customized ? 'Your own image.' : card.source ? `Source: ${card.source}.` : 'Original deck image.') : 'No image in this deck yet (Arcana Original shows instead).'}</p>}
          {!editable ? <><p className="text-sm">This deck is read-only.</p><button className="btn btn-primary" onClick={onClone}>Clone to customize</button></> : <>
            <button className="btn btn-primary" onClick={() => act(async () => { if (await api.decks.setImage({ deckId, cardId })) onClose() }, 'Image replaced')}>Replace with my image…</button>
            {card !== 'back' && <button className="btn" onClick={() => act(async () => { await api.decks.fetchCard({ deckId, cardId }); onClose() }, 'Image found online')}>Search the web for this card</button>}
            <button className="btn" onClick={() => act(async () => { await api.decks.reset({ deckId, cardId }); onClose() }, 'Reset')}>Reset to original</button>
            <p className="muted text-xs">PNG, JPEG, WebP or plain SVG up to 8 MB. Portrait images (about 5:8) look best. Web images come only from Wikimedia Commons and only if public domain or Creative Commons.</p></>}
        </div></div>
    </Modal>
  )
}
