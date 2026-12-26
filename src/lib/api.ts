import type { TarotBridge } from '@shared/ipc'
/** Resolved lazily so the preload bridge (or a test double) is read at call time. */
export const api = new Proxy({} as TarotBridge, { get: (_t, k) => (window.tarot as unknown as Record<string | symbol, unknown>)[k] })
export const todayLocal = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
export const cardUrl = (deckId: string, cardId: string, v = 0) => `tarot-asset://deck/${deckId}/${cardId}${v ? `?v=${v}` : ''}`
