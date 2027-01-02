import { create } from 'zustand'
import type { Card, DeckInfo, FavoriteCard, ProfileSummary } from '@shared/types'
import { api, errMsg } from '@/lib/api'

export type Page = 'profiles' | 'home' | 'new' | 'reading' | 'readings' | 'journal' | 'library' | 'spreads' | 'settings'

interface AppState {
  page: Page
  params: Record<string, string>
  profile: ProfileSummary | null
  settings: Record<string, string>
  cards: Card[]
  cardById: Map<string, Card>
  decks: DeckInfo[]
  favorites: FavoriteCard[]
  toast: string | null
  ready: boolean
  imageVersion: number
  imageProblem: boolean
  fetching: { done: number; total: number } | null
  bumpImages: () => void
  reportImageProblem: () => void
  fetchImages: (targetDeckId?: string) => Promise<void>
  go: (page: Page, params?: Record<string, string>) => void
  boot: () => Promise<void>
  enterProfile: (p: ProfileSummary) => Promise<void>
  leaveProfile: () => Promise<void>
  loadSettings: () => Promise<void>
  setSetting: (key: string, value: string) => Promise<void>
  refreshFavorites: () => Promise<void>
  refreshDecks: () => Promise<void>
  flash: (msg: string) => void
}

let toastTimer: ReturnType<typeof setTimeout> | undefined

export const useApp = create<AppState>((set, get) => ({
  page: 'profiles', params: {}, profile: null, settings: {}, cards: [], cardById: new Map(), decks: [], favorites: [], toast: null, ready: false, imageVersion: 0, imageProblem: false, fetching: null,
  go: (page, params = {}) => set({ page, params }),
  boot: async () => {
    const decks = await api.catalog.decks()
    set({ decks, ready: true })
  },
  enterProfile: async (p) => {
    const cards = await api.catalog.cards()
    set({ profile: p, cards, cardById: new Map(cards.map((c) => [c.id, c])), page: 'home', params: {} })
    await Promise.all([get().loadSettings(), get().refreshFavorites(), get().refreshDecks()])
  },
  leaveProfile: async () => { await api.profiles.close(); set({ profile: null, settings: {}, favorites: [], imageProblem: false, page: 'profiles', params: {} }) },
  loadSettings: async () => { set({ settings: await api.settings.get() }) },
  setSetting: async (key, value) => {
    try { set({ settings: await api.settings.set({ key: key as never, value }) }) } catch (e) { get().flash(errMsg(e)) }
  },
  refreshFavorites: async () => { set({ favorites: await api.favorites.list() }) },
  refreshDecks: async () => { set({ decks: await api.catalog.decks() }) },
  bumpImages: () => set((st) => ({ imageVersion: st.imageVersion + 1 })),
  reportImageProblem: () => { if (!get().imageProblem) set({ imageProblem: true }) },
  fetchImages: async (targetDeckId?: string) => {
    if (get().fetching) return
    set({ fetching: { done: 0, total: 0 } })
    const off = api.on('decks:progress', (p: { done: number; total: number }) => set({ fetching: { done: p.done, total: p.total } }))
    try {
      const deckId = targetDeckId || deckIdOf(get().settings)
      const r = await api.decks.fetchMissing({ deckId })
      if (!targetDeckId && r.deckId !== deckId) await get().setSetting('deck_id', r.deckId)
      await get().refreshDecks(); get().bumpImages(); set({ imageProblem: false })
      get().flash(r.added.length ? `Added ${r.added.length} card image${r.added.length === 1 ? '' : 's'} from Wikimedia Commons.${r.failed.length ? ` ${r.failed.length} not found.` : ''}` : r.failed.length ? 'No suitable free images were found online.' : 'Nothing was missing.')
    } catch (e) { get().flash(errMsg(e)) } finally { off(); set({ fetching: null }) }
  },
  flash: (msg) => { set({ toast: msg }); clearTimeout(toastTimer); toastTimer = setTimeout(() => set({ toast: null }), 4000) }
}))

export const deckIdOf = (settings: Record<string, string>) => settings.deck_id || 'arcana-original'
