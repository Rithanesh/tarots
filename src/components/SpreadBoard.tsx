import { useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import type { Card, ReadingRecord, Spread } from '@shared/types'
import { CardImage, ReversedBadge } from './CardImage'
import { Modal } from './ui'
import { useApp } from '@/stores/app'

/** Shows a spread's positions. Face-down until revealed. Clicking a revealed card opens its full meaning. */
export function SpreadBoard({ spread, reading, onSlot, picked }: { spread: Spread; reading: ReadingRecord; onSlot?: (i: number) => void; picked?: number }) {
  const systemReduce = useReducedMotion()
  const { cardById, favorites } = useApp()
  const [inspect, setInspect] = useState<{ card: Card; reversed: boolean; position: string } | null>(null)
  const reduce = systemReduce || document.documentElement.dataset.motion === 'reduce'

  // Adaptive board geometry so 3-row crosses, 6-card Tantric Union, 10-card Celtic Cross, and 12-card Year Ahead never overlap.
  const ys = spread.positions.map((p) => p.y)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const singleRow = maxY - minY <= 25
  const isDense = spread.cardCount >= 10
  const hasThreeRows = !singleRow && spread.positions.some((p) => Math.abs(p.y - minY) > 15 && Math.abs(p.y - maxY) > 15)

  const size =
    spread.cardCount === 1 ? 142
    : isDense ? 70
    : spread.cardCount >= 6 ? 80
    : hasThreeRows ? 88
    : 100

  const height =
    spread.cardCount === 1 ? 300
    : singleRow ? 310
    : spread.id === 'celtic-cross' ? 760
    : isDense ? 660
    : hasThreeRows ? 640
    : 490

  const maxWidth = isDense ? 920 : 820

  const mapY = (y: number) => {
    if (spread.cardCount === 1 || singleRow) return y
    if (spread.id === 'celtic-cross') return y
    const span = Math.max(1, maxY - minY)
    return 15 + ((y - minY) / span) * 70
  }

  const nextToReveal = reading.revealedCount

  return (
    <>
      <div
        className="relative w-full mx-auto my-2"
        style={{ height, maxWidth }}
        role="group"
        aria-label={`${spread.name} layout`}
      >
        {spread.positions.map((pos, i) => {
          const drawn = reading.cards.find((c) => c.positionIndex === i)
          const card = drawn ? cardById.get(drawn.cardId) : undefined
          const isPicked = (picked ?? reading.pickCount) > i
          const canReveal = !!onSlot && isPicked && !drawn && i === nextToReveal
          const canInspect = !!drawn && !!card
          const clickable = canReveal || canInspect
          const y = mapY(pos.y)
          return (
            <div
              key={i}
              className="absolute flex flex-col items-center text-center"
              style={{ left: `${pos.x}%`, top: `${y}%`, transform: 'translate(-50%,-50%)', width: size + 44 }}
            >
              <motion.button
                type="button"
                disabled={!clickable}
                onClick={() => {
                  if (canReveal) onSlot?.(i)
                  else if (canInspect && card && drawn) setInspect({ card, reversed: drawn.isReversed, position: pos.label })
                }}
                aria-label={drawn ? `${pos.label}: ${card?.name}${drawn.isReversed ? ', reversed' : ''}. Click to view meaning` : isPicked ? `Reveal card for ${pos.label}` : `${pos.label}: empty`}
                className={`block mx-auto rounded-xl transition-transform ${
                  canReveal
                    ? 'ring-2 ring-[var(--gold)] shadow-[0_0_20px_rgba(245,215,142,0.35)] cursor-pointer hover:scale-105'
                    : canInspect
                      ? 'cursor-pointer hover:scale-105 hover:ring-2 hover:ring-[var(--gold)]/70'
                      : ''
                }`}
                initial={false}
                animate={reduce ? {} : { rotateY: drawn ? [90, 0] : 0, opacity: isPicked ? 1 : 0.35 }}
                transition={{ duration: 0.45 }}
              >
                {drawn ? (
                  <CardImage cardId={drawn.cardId} reversed={drawn.isReversed} size={size} />
                ) : isPicked ? (
                  <CardImage cardId="back" size={size} />
                ) : (
                  <div className="rounded-xl border-2 border-dashed border-[var(--line)]" style={{ width: size, height: size * 1.6 }} aria-hidden />
                )}
              </motion.button>
              <div className={`${isDense ? 'text-[10px]' : 'text-xs'} mt-1 muted leading-tight px-1.5 py-0.5 rounded-full bg-[var(--bg)]/85`}>{pos.label}</div>
              {drawn && (
                <div className={`${isDense ? 'text-[11px]' : 'text-sm'} mt-0.5 leading-tight flex flex-col items-center gap-0.5`}>
                  <span>{card?.name}</span>
                  {drawn.isReversed && <ReversedBadge reversed={drawn.isReversed} />}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {inspect && (
        <Modal title={`${inspect.card.name}${inspect.reversed ? ' (Reversed)' : ''}`} onClose={() => setInspect(null)}>
          <div className="flex gap-4 flex-wrap mb-3">
            <CardImage cardId={inspect.card.id} reversed={inspect.reversed} size={130} />
            <div className="flex-1 min-w-[200px]">
              <p className="text-sm text-[var(--gold)] mb-1">Position: {inspect.position}</p>
              <p className="muted text-xs mb-2">
                {inspect.card.arcana === 'major' ? 'Major Arcana' : `${inspect.card.rank} of ${inspect.card.suit}`} · {inspect.card.element}
                {inspect.card.astrology ? ` · ${inspect.card.astrology}` : ''}
              </p>
              <div className="flex gap-1 flex-wrap mb-2">
                {inspect.card.keywords.map((k) => <span key={k} className="chip">{k}</span>)}
              </div>
            </div>
          </div>
          <h3 className="h2">Meaning {inspect.reversed ? '(reversed)' : '(upright)'}</h3>
          <p className="mb-2 leading-relaxed">{inspect.reversed ? inspect.card.reversed.long : inspect.card.upright.long}</p>
          <h3 className="h2">Symbolism</h3>
          <p className="mb-2 leading-relaxed">{inspect.card.symbolism}</p>
          <h3 className="h2">Reflect</h3>
          <ul className="list-disc pl-5 mb-2">
            {inspect.card.reflectionQuestions.map((q) => <li key={q}>{q}</li>)}
          </ul>
          {favorites.find((f) => f.cardId === inspect.card.id)?.note && (
            <>
              <h3 className="h2">Your note</h3>
              <p className="muted text-sm">{favorites.find((f) => f.cardId === inspect.card.id)?.note}</p>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
