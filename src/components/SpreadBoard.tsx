import { motion, useReducedMotion } from 'framer-motion'
import type { ReadingRecord, Spread } from '@shared/types'
import { CardImage, ReversedBadge } from './CardImage'
import { useApp } from '@/stores/app'

/** Shows a spread's positions. Face-down until revealed. Visual slot position is separate from card identity. */
export function SpreadBoard({ spread, reading, onSlot, picked }: { spread: Spread; reading: ReadingRecord; onSlot?: (i: number) => void; picked?: number }) {
  const systemReduce = useReducedMotion()
  const cardById = useApp((s) => s.cardById)
  const reduce = systemReduce || document.documentElement.dataset.motion === 'reduce'

  // Determine spread vertical geometry so stacked cross spreads never overlap.
  const ys = spread.positions.map((p) => p.y)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const singleRow = maxY - minY <= 25
  const hasThreeRows = !singleRow && spread.positions.some((p) => Math.abs(p.y - minY) > 15 && Math.abs(p.y - maxY) > 15)

  const size = spread.cardCount === 1 ? 142 : hasThreeRows ? 88 : spread.cardCount > 5 ? 82 : 100
  const height = spread.cardCount === 1 ? 300 : singleRow ? 310 : hasThreeRows ? 640 : 470

  // Map raw y values gently to avoid crowding near top/bottom edges on multi-row spreads.
  const mapY = (y: number) => {
    if (spread.cardCount === 1 || singleRow) return y
    const span = Math.max(1, maxY - minY)
    return 16 + ((y - minY) / span) * 68
  }

  const nextToReveal = reading.revealedCount

  return (
    <div
      className="relative w-full mx-auto my-2"
      style={{ height, maxWidth: 820 }}
      role="group"
      aria-label={`${spread.name} layout`}
    >
      {spread.positions.map((pos, i) => {
        const drawn = reading.cards.find((c) => c.positionIndex === i)
        const isPicked = (picked ?? reading.pickCount) > i
        const clickable = !!onSlot && isPicked && !drawn && i === nextToReveal
        const y = mapY(pos.y)
        return (
          <div
            key={i}
            className="absolute flex flex-col items-center text-center"
            style={{ left: `${pos.x}%`, top: `${y}%`, transform: 'translate(-50%,-50%)', width: size + 48 }}
          >
            <motion.button
              type="button"
              disabled={!clickable}
              onClick={() => onSlot?.(i)}
              aria-label={drawn ? `${pos.label}: ${cardById.get(drawn.cardId)?.name}${drawn.isReversed ? ', reversed' : ''}` : isPicked ? `Reveal card for ${pos.label}` : `${pos.label}: empty`}
              className={`block mx-auto rounded-xl transition-transform ${clickable ? 'ring-2 ring-[var(--gold)] shadow-[0_0_20px_rgba(245,215,142,0.35)] cursor-pointer hover:scale-105' : ''}`}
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
            <div className="text-xs mt-1.5 muted leading-tight px-1.5 py-0.5 rounded-full bg-[var(--bg)]/80">{pos.label}</div>
            {drawn && (
              <div className="text-sm mt-0.5 leading-tight flex flex-col items-center gap-0.5">
                <span>{cardById.get(drawn.cardId)?.name}</span>
                {drawn.isReversed && <ReversedBadge reversed={drawn.isReversed} />}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
