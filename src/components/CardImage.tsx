import { cardUrl } from '@/lib/api'
import { useApp, deckIdOf } from '@/stores/app'

export function CardImage({ cardId, reversed = false, deckId, className = '', size = 120, label }: { cardId: string; reversed?: boolean; deckId?: string; className?: string; size?: number; label?: string }) {
  const settings = useApp((s) => s.settings); const cardById = useApp((s) => s.cardById); const v = useApp((s) => s.imageVersion); const report = useApp((s) => s.reportImageProblem); const decks = useApp((s) => s.decks)
  const deck = deckId ?? deckIdOf(settings)
  const name = cardId === 'back' ? 'Card back' : cardById.get(cardId)?.name ?? cardId
  const alt = label ?? (cardId === 'back' ? 'Face-down card' : `${name}${reversed ? ', reversed (upside down)' : ''}`)
  const caption = cardId !== 'back' && !!decks.find((d) => d.id === deck)?.caption // photo/art decks have no printed title
  const img = <img src={cardUrl(deck, cardId, v)} onError={report} alt={alt} width={size} height={Math.round(size * 1.6)} draggable={false}
    className={`rounded-xl shadow-lg select-none ${caption ? 'object-cover' : ''} ${caption ? '' : className}`} style={{ width: size, height: caption ? Math.round(size * 1.6) : 'auto', transform: reversed && !caption ? 'rotate(180deg)' : undefined }} />
  if (!caption) return img
  return (
    <div className={`relative inline-block ${className}`} style={{ width: size, transform: reversed ? 'rotate(180deg)' : undefined }}>{img}
      {size >= 60 && <div className="absolute bottom-0 inset-x-0 rounded-b-xl bg-black/70 text-center text-white px-1 py-0.5" style={{ fontSize: Math.max(8, size / 10) }}>{name}</div>}</div>
  )
}

/** Reversed is shown by rotation AND a text badge, never by color alone. */
export function ReversedBadge({ reversed }: { reversed: boolean }) {
  return reversed ? <span className="chip" title="Reversed">↺ Reversed</span> : null
}
