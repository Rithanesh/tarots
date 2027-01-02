import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import type { ReadingRecord, Spread } from '@shared/types'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { CardImage } from '@/components/CardImage'
import { SpreadBoard } from '@/components/SpreadBoard'
import { ReadingResult } from '@/components/ReadingResult'

type Phase = 'shuffle' | 'pick' | 'reveal' | 'result'
type PickLayout = 'fan' | 'arch' | 'grid'

const phaseOf = (r: ReadingRecord, s: Spread): Phase =>
  r.state === 'created' ? 'shuffle' : r.state === 'shuffled' || (r.state === 'selecting' && r.pickCount < s.cardCount) ? 'pick' : r.state === 'selecting' ? 'reveal' : 'result'

const SHUFFLE_STACK = [0, 1, 2, 3, 4]

export function ReadingFlow() {
  const { params, go, flash } = useApp()
  const [reading, setReading] = useState<ReadingRecord | null>(null)
  const [spread, setSpread] = useState<Spread | null>(null)
  const [layout, setLayout] = useState<PickLayout>('fan')
  const [holding, setHolding] = useState(false)
  const [shuffling, setShuffling] = useState(false)
  const [holdMs, setHoldMs] = useState(0)
  const [autoAi, setAutoAi] = useState(false)
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const holdStart = useRef(0)
  const holdTimer = useRef<number | null>(null)
  const interpreting = useRef(false)
  const fail = useCallback((e: unknown) => flash(errMsg(e)), [flash])

  useEffect(() => {
    setAutoAi(false)
    setHoveredIdx(null)
    setHolding(false)
    setShuffling(false)
    interpreting.current = false
    ;(async () => {
      try {
        const id = params.id
        const [r, s] = await Promise.all([api.readings.get({ id }), api.readings.spread({ id })])
        if (!r) { go('new'); return }
        setReading(r)
        setSpread(s)
      } catch (e) { fail(e) }
    })()
  }, [params.id, go, fail])

  // Clean up hold timer on unmount.
  useEffect(() => () => { if (holdTimer.current) window.clearInterval(holdTimer.current) }, [])

  // Once everything is revealed, build the reading and hand off to ReadingResult to run the connected AI model.
  useEffect(() => {
    if (!reading || reading.state !== 'revealed' || interpreting.current) return
    interpreting.current = true
    ;(async () => {
      try {
        const interpreted = await api.readings.interpret({ id: reading.id })
        const saved = await api.readings.save({ id: interpreted.id }).catch(() => interpreted)
        setAutoAi(true)
        setReading(saved)
      } catch (e) { fail(e) } finally { interpreting.current = false }
    })()
  }, [reading, fail])

  if (!reading || !spread) return <p className="muted">Loading…</p>
  const phase = phaseOf(reading, spread)
  const isAnimating = holding || shuffling

  const startHold = () => {
    if (shuffling || holding) return
    holdStart.current = Date.now()
    setHoldMs(0)
    setHolding(true)
    if (holdTimer.current) window.clearInterval(holdTimer.current)
    holdTimer.current = window.setInterval(() => setHoldMs(Date.now() - holdStart.current), 40)
  }

  const endHold = async () => {
    if (!holdStart.current) return
    const held = Date.now() - holdStart.current
    holdStart.current = 0
    if (holdTimer.current) { window.clearInterval(holdTimer.current); holdTimer.current = null }
    setHolding(false)
    setShuffling(true)
    try {
      const [r] = await Promise.all([
        api.readings.shuffle({ id: reading.id }),
        new Promise((res) => setTimeout(res, Math.max(250, 950 - held)))
      ])
      setReading(r)
    } catch (e) {
      fail(e)
    } finally {
      setShuffling(false)
      setHoldMs(0)
    }
  }

  const cancelHold = () => {
    if (!holdStart.current) return
    holdStart.current = 0
    if (holdTimer.current) { window.clearInterval(holdTimer.current); holdTimer.current = null }
    setHolding(false)
    setHoldMs(0)
  }

  const doQuickShuffle = async () => {
    setShuffling(true)
    try {
      const [r] = await Promise.all([
        api.readings.shuffle({ id: reading.id }),
        new Promise((res) => setTimeout(res, 750))
      ])
      setReading(r)
    } catch (e) {
      fail(e)
    } finally {
      setShuffling(false)
    }
  }

  const pick = async (i: number) => {
    try { setReading(await api.readings.pick({ id: reading.id, index: i })) } catch (e) { fail(e) }
  }

  const pickRandom = async () => {
    if (!reading || !spread) return
    const left = spread.cardCount - reading.pickCount
    if (left <= 0) return
    const taken = new Set(reading.picks)
    const avail = Array.from({ length: reading.deckSize }, (_, i) => i).filter((i) => !taken.has(i))
    if (avail.length === 0) return
    const arr = new Uint32Array(1)
    crypto.getRandomValues(arr)
    const chosen = avail[arr[0] % avail.length]
    if (chosen !== undefined) await pick(chosen)
  }

  const reveal = async () => { try { setReading(await api.readings.reveal({ id: reading.id })) } catch (e) { fail(e) } }
  const revealAll = async () => { try { setReading(await api.readings.revealAll({ id: reading.id })) } catch (e) { fail(e) } }
  const remaining = spread.cardCount - reading.pickCount
  const chargePct = Math.min(100, Math.round((holdMs / 1000) * 100))

  return (
    <div className="max-w-5xl">
      <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
        <h1 className="h1">{spread.name}</h1>
        {phase !== 'result' && <button className="btn" onClick={() => go('home')}>Pause and continue later</button>}
      </div>
      {reading.question && <p className="muted mb-4">“{reading.question}”</p>}

      {phase === 'shuffle' && (
        <div className="grid place-items-center py-8 text-center">
          <div className="relative flex items-center justify-center mb-6" style={{ width: 260, height: 270 }} aria-hidden>
            {isAnimating && (
              <motion.div
                className="absolute inset-0 rounded-full"
                style={{ background: 'radial-gradient(circle, rgba(245,215,142,0.22) 0%, transparent 70%)' }}
                animate={{ scale: [0.95, 1.18, 0.95], opacity: [0.55, 1, 0.55] }}
                transition={{ duration: 0.7, repeat: Infinity, ease: 'easeInOut' }}
              />
            )}
            {SHUFFLE_STACK.map((idx) => {
              const offset = idx - 2
              const dir = idx % 2 === 0 ? -1 : 1
              return (
                <motion.div
                  key={idx}
                  className="absolute"
                  initial={{ x: offset * 3, y: offset * -2, rotate: offset * 2 }}
                  animate={
                    isAnimating
                      ? {
                          x: [offset * 3, dir * (58 + idx * 8), offset * 2, -dir * (48 + idx * 6), offset * 3],
                          y: [0, -14 + idx * 4, 4, -10 + idx * 3, 0],
                          rotate: [offset * 2, dir * (16 + idx * 2), offset, -dir * (14 + idx * 2), offset * 2],
                          scale: [1, 1.03, 0.99, 1.02, 1]
                        }
                      : { x: offset * 3, y: offset * -2, rotate: offset * 2, scale: 1 }
                  }
                  transition={
                    isAnimating
                      ? { duration: 0.58 + idx * 0.04, repeat: Infinity, ease: 'easeInOut', delay: idx * 0.04 }
                      : { duration: 0.25 }
                  }
                  style={{ zIndex: SHUFFLE_STACK.length - idx }}
                >
                  <CardImage cardId="back" size={146} />
                </motion.div>
              )
            })}
          </div>

          <p className="mb-3 max-w-md">
            {holding ? 'Shuffling… keep holding as long as you like, then release.' : shuffling ? 'Finalizing your shuffle…' : 'Take a breath and hold a thought or question in mind.'}
          </p>

          {isAnimating && (
            <div className="w-56 h-1.5 rounded-full bg-[var(--panel2)] overflow-hidden mb-3" aria-hidden>
              <motion.div
                className="h-full rounded-full bg-[var(--gold)]"
                animate={{ width: holding ? `${Math.max(12, chargePct)}%` : '100%' }}
                transition={{ duration: 0.08 }}
              />
            </div>
          )}

          <button
            className={`btn btn-primary text-lg px-7 py-2.5 select-none ${holding ? 'scale-95 ring-4 ring-[var(--gold)]/35' : ''}`}
            disabled={shuffling}
            onPointerDown={startHold}
            onPointerUp={() => void endHold()}
            onPointerLeave={cancelHold}
            onPointerCancel={cancelHold}
            onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startHold() } }}
            onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); void endHold() } }}
          >
            {holding ? 'Shuffling… release to cut' : shuffling ? 'Shuffling…' : 'Hold to shuffle'}
          </button>
          <p className="muted text-xs mt-2">Press and hold, then release. With a keyboard, hold Space.</p>
        </div>
      )}

      {phase === 'pick' && (
        <div>
          <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
            <div className="flex items-center gap-2 flex-wrap">
              <p role="status">
                Choose <strong>{remaining}</strong> card{remaining === 1 ? '' : 's'} that call to you.
              </p>
              <span className="chip chip-on">{reading.pickCount} of {spread.cardCount} chosen</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <div role="group" aria-label="Deck layout" className="flex items-center gap-1 bg-[var(--panel)] border border-[var(--line)] rounded-full p-0.5">
                {([['fan', 'Fan'], ['arch', 'Arch'], ['grid', 'Grid']] as const).map(([k, l]) => (
                  <button
                    key={k}
                    className={`btn !py-1 !px-3 !border-0 text-sm ${layout === k ? 'btn-primary' : 'bg-transparent'}`}
                    aria-pressed={layout === k}
                    onClick={() => setLayout(k)}
                  >
                    {l}
                  </button>
                ))}
              </div>
              {remaining > 0 && (
                <button className="btn !py-1 text-sm" onClick={() => void pickRandom()}>
                  ✦ Pick random
                </button>
              )}
              {reading.pickCount === 0 && (
                <button className="btn !py-1 text-sm" disabled={shuffling} onClick={() => void doQuickShuffle()}>
                  {shuffling ? 'Shuffling…' : 'Shuffle again'}
                </button>
              )}
            </div>
          </div>

          {layout === 'fan' && (
            <div className="panel !p-3 mb-4 overflow-x-auto">
              <ul className="flex items-end pb-6 pt-10 px-6 min-w-max">
                {Array.from({ length: reading.deckSize }, (_, i) => {
                  const order = reading.picks.indexOf(i)
                  const taken = order >= 0
                  const active = hoveredIdx === i && !taken
                  return (
                    <li
                      key={i}
                      className="-ml-14 first:ml-0 shrink-0 relative transition-all duration-150"
                      style={{ zIndex: active ? 60 : i }}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    >
                      <button
                        disabled={taken || remaining === 0}
                        onClick={() => void pick(i)}
                        aria-label={taken ? `Card ${i + 1}, chosen as number ${order + 1}` : `Choose card ${i + 1}`}
                        className={`relative block rounded-xl transition-all duration-150 ${taken ? 'opacity-30 translate-y-2' : active ? '-translate-y-6 scale-105 ring-2 ring-[var(--gold)] shadow-[0_12px_28px_rgba(0,0,0,0.5)] cursor-pointer' : 'hover:-translate-y-4 cursor-pointer'}`}
                      >
                        <CardImage cardId="back" size={96} label="" />
                        {taken && <span className="absolute inset-0 grid place-items-center text-2xl font-bold text-[var(--gold)]">{order + 1}</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
              <p className="muted text-xs text-center mt-1">Scroll sideways across the ribbon and hover to inspect any card.</p>
            </div>
          )}

          {layout === 'arch' && (
            <div className="panel !p-3 mb-4 overflow-x-auto">
              <ul className="flex items-end justify-start pb-16 pt-12 px-10 min-w-max" style={{ minHeight: 290 }}>
                {Array.from({ length: reading.deckSize }, (_, i) => {
                  const order = reading.picks.indexOf(i)
                  const taken = order >= 0
                  const mid = (reading.deckSize - 1) / 2
                  const norm = (i - mid) / Math.max(1, mid) // -1 .. +1
                  const angle = norm * 22
                  const drop = Math.abs(norm) * Math.abs(norm) * 52
                  const active = hoveredIdx === i && !taken
                  return (
                    <li
                      key={i}
                      className="-ml-14 first:ml-0 shrink-0 relative"
                      style={{ zIndex: active ? 60 : i }}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    >
                      <button
                        disabled={taken || remaining === 0}
                        onClick={() => void pick(i)}
                        aria-label={taken ? `Card ${i + 1}, chosen as number ${order + 1}` : `Choose card ${i + 1}`}
                        style={{
                          transform: `translateY(${active ? drop - 28 : drop}px) rotate(${active ? 0 : angle}deg) scale(${active ? 1.08 : 1})`
                        }}
                        className={`relative block rounded-xl transition-all duration-150 origin-bottom ${taken ? 'opacity-25' : active ? 'ring-2 ring-[var(--gold)] shadow-[0_14px_30px_rgba(0,0,0,0.55)] cursor-pointer' : 'cursor-pointer'}`}
                      >
                        <CardImage cardId="back" size={92} label="" />
                        {taken && <span className="absolute inset-0 grid place-items-center text-2xl font-bold text-[var(--gold)]">{order + 1}</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
              <p className="muted text-xs text-center mt-1">A curved arc fan — hover to straighten and lift a card before choosing.</p>
            </div>
          )}

          {layout === 'grid' && (
            <div className="panel !p-3 mb-4">
              <ul className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(66px, 1fr))' }}>
                {Array.from({ length: reading.deckSize }, (_, i) => {
                  const order = reading.picks.indexOf(i)
                  const taken = order >= 0
                  return (
                    <li key={i} className="flex justify-center">
                      <button
                        disabled={taken || remaining === 0}
                        onClick={() => void pick(i)}
                        aria-label={taken ? `Card ${i + 1}, chosen as number ${order + 1}` : `Choose card ${i + 1}`}
                        className={`relative block rounded-xl transition-all duration-150 ${taken ? 'opacity-30 scale-95' : 'hover:-translate-y-1.5 hover:scale-105 hover:ring-2 hover:ring-[var(--gold)] focus-visible:-translate-y-1.5 cursor-pointer'}`}
                      >
                        <CardImage cardId="back" size={64} label="" />
                        {taken && (
                          <span className="absolute inset-0 grid place-items-center text-xl font-bold text-[var(--gold)] drop-shadow">
                            {order + 1}
                          </span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          <div className="mt-6">
            <SpreadBoard spread={spread} reading={reading} />
          </div>
        </div>
      )}

      {phase === 'reveal' && (
        <div>
          <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
            <p role="status">Your cards are chosen. Reveal them one at a time, in order.</p>
            <div className="flex gap-2">
              <button className="btn btn-primary" onClick={reveal}>Reveal next card</button>
              <button className="btn" onClick={revealAll}>Reveal all</button>
            </div>
          </div>
          <SpreadBoard spread={spread} reading={reading} onSlot={() => reveal()} />
        </div>
      )}

      {phase === 'result' && <ReadingResult reading={reading} spread={spread} onChange={setReading} autoAi={autoAi} />}
      {phase !== 'result' && reading.state === 'revealed' && <p className="muted" role="status">Writing your reading…</p>}
    </div>
  )
}
