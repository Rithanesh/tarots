import type { ReadingState } from '../types'

const ORDER: ReadingState[] = ['created', 'shuffled', 'selecting', 'revealed', 'interpreted', 'saved']

/** Forward-only, one step at a time; interpreted may return to revealed (regenerate), saved may be re-opened as interpreted. */
export function canTransition(from: ReadingState, to: ReadingState): boolean {
  const f = ORDER.indexOf(from), t = ORDER.indexOf(to)
  if (t === f + 1) return true
  if (from === 'interpreted' && to === 'interpreted') return true
  if (from === 'saved' && to === 'interpreted') return true
  return false
}

export function assertTransition(from: ReadingState, to: ReadingState): void {
  if (!canTransition(from, to)) throw new Error(`Invalid reading state change: ${from} -> ${to}`)
}

/** What the UI should show when a closed app resumes a reading. */
export function resumeStep(state: ReadingState): 'shuffle' | 'pick' | 'reveal' | 'result' {
  switch (state) {
    case 'created': return 'shuffle'
    case 'shuffled': case 'selecting': return 'pick'
    case 'revealed': return 'reveal'
    default: return 'result'
  }
}
