import { cardIdFromTitle, licenseRejection } from '@shared/commons'
import { sniffImage, MAX_IMAGE_BYTES } from './imageSafety'
import type { DeckService } from './decks'

const API = 'https://commons.wikimedia.org/w/api.php'
const ALLOWED_HOSTS = new Set(['commons.wikimedia.org', 'upload.wikimedia.org'])
const UA = 'tarot-desktop-hobby/0.1 (personal, offline-first app; user-initiated image lookup)'

export interface Candidate { cardId: string; imageUrl: string; pageUrl: string; title: string; license: string; licenseUrl: string; author: string }
/** Refuse anything whose title, description or categories hint at minors or non-consensual / violent content. Applied to every pooled search result. */
export const SAFETY_BLOCK = /\b(child|children|boy|boys|girl|girls|minor|minors|teen|teens|teenager|underage|infant|kid|kids|baby|toddler|young (?:girl|boy)|loli|lolita|shota|pedo\w*|incest|rape|rapist|non-?consensual|abuse|bestiality|zoophilia|violence|torture|corpse)\b/i

export interface PoolSpec { name: string; queries: string[]; adult: boolean; caption: boolean }
export interface FetchSummary { deckId: string; added: string[]; failed: { cardId: string; reason: string }[]; rejected: number }

const STOP = new Set(['of', 'the'])
const tokens = (name: string) => name.toLowerCase().split(/\s+/).filter((t) => !STOP.has(t))

/** Looks cards up on Wikimedia Commons (public domain / CC only) and stores them in a user deck. Always user-initiated. */
export class ImageFetcher {
  constructor(private decks: DeckService, private fetchImpl: typeof fetch = fetch, private delayMs = 500) {}

  private assertHost(url: string) {
    const u = new URL(url)
    if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname)) throw new Error('Image host not allowed')
  }
  private async fetchSafe(url: string, init: RequestInit = {}, maxRedirects = 3): Promise<Response> {
    let cur = url
    for (let hop = 0; hop <= maxRedirects; hop++) {
      this.assertHost(cur)
      const r = await this.fetchImpl(cur, { ...init, redirect: 'manual' })
      if (r.status >= 300 && r.status < 400) {
        const loc = r.headers.get('location')
        if (!loc || hop === maxRedirects) throw new Error('Too many or invalid redirects')
        cur = new URL(loc, cur).toString()
        continue
      }
      if (r.url) this.assertHost(r.url)
      return r
    }
    throw new Error('Too many redirects')
  }
  private async json(url: string): Promise<any> {
    this.assertHost(url)
    let last: unknown
    for (let i = 0; i < 3; i++) {
      try { const r = await this.fetchSafe(url, { headers: { 'User-Agent': UA } }); if (r.ok) return await r.json(); last = new Error(`HTTP ${r.status}`) } catch (e) { last = e }
      await new Promise((r) => setTimeout(r, this.delayMs * 2 ** i))
    }
    throw new Error(`Could not reach Wikimedia Commons (${last instanceof Error ? last.message : 'network error'}). Check your connection.`)
  }
  private toCandidate(cardId: string, p: any): { c: Candidate | null; rejected: boolean } {
    const info = p.imageinfo?.[0]; if (!info) return { c: null, rejected: false }
    if (!/^image\/(jpeg|png|webp)$/.test(info.mime ?? '')) return { c: null, rejected: false }
    if (info.thumbwidth && info.thumbheight && info.thumbheight < info.thumbwidth) return { c: null, rejected: false } // tarot cards are portrait
    const em = info.extmetadata ?? {}
    const reason = licenseRejection({ name: em.LicenseShortName?.value, url: em.LicenseUrl?.value, restrictions: em.Restrictions?.value, copyrighted: em.Copyrighted?.value })
    if (reason) return { c: null, rejected: true }
    return { c: { cardId, imageUrl: info.thumburl ?? info.url, pageUrl: info.descriptionurl, title: p.title, license: em.LicenseShortName?.value ?? '', licenseUrl: em.LicenseUrl?.value ?? '', author: String(em.Artist?.value ?? 'unknown').replace(/<[^>]+>/g, '').slice(0, 120) }, rejected: false }
  }
  private qs = (extra: string) => `${API}?action=query&format=json&origin=*&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=600&${extra}`

  /** One request covers the whole Rider-Waite-Smith category. */
  async fromCategory(): Promise<{ found: Map<string, Candidate>; rejected: number }> {
    const data = await this.json(this.qs(`generator=categorymembers&gcmtitle=${encodeURIComponent('Category:Rider-Waite tarot deck')}&gcmtype=file&gcmlimit=200`))
    const found = new Map<string, Candidate>(); let rejected = 0
    for (const p of Object.values<any>(data.query?.pages ?? {})) {
      const id = cardIdFromTitle(p.title); if (!id || found.has(id)) continue
      const r = this.toCandidate(id, p); if (r.c) found.set(id, r.c); else if (r.rejected) rejected++
    }
    return { found, rejected }
  }

  /** Web search fallback for one card. All name tokens must appear in the file title (or the file maps to this card). */
  async search(cardId: string, cardName: string): Promise<{ c: Candidate | null; rejected: number }> {
    const q = `Rider-Waite ${cardName} tarot`
    const data = await this.json(this.qs(`generator=search&gsrsearch=${encodeURIComponent(q)}&gsrnamespace=6&gsrlimit=12`))
    const need = tokens(cardName); let rejected = 0
    const pages = Object.values<any>(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    for (const p of pages) {
      const title = String(p.title).toLowerCase()
      if (!(cardIdFromTitle(p.title) === cardId || need.every((t) => title.includes(t)))) continue
      const r = this.toCandidate(cardId, p); if (r.c) return { c: r.c, rejected }; if (r.rejected) rejected++
    }
    return { c: null, rejected }
  }

  /** Search results usable as general card art: free license, real image, big enough, and passing the safety block. */
  private poolCandidate(p: any): { c: Candidate | null; rejected: boolean } {
    const info = p.imageinfo?.[0]; if (!info || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? '')) return { c: null, rejected: false }
    if ((info.width ?? 0) < 500 || (info.height ?? 0) < 500) return { c: null, rejected: false }
    const em = info.extmetadata ?? {}
    const hay = `${p.title} ${em.ImageDescription?.value ?? ''} ${em.Categories?.value ?? ''} ${em.ObjectName?.value ?? ''}`
    if (SAFETY_BLOCK.test(hay)) return { c: null, rejected: true }
    const r = this.toCandidate('', { ...p, imageinfo: [{ ...info, thumbwidth: 1, thumbheight: 1 }] }) // portrait check skipped
    return r
  }

  /** Builds a new user deck from free-licensed web images (all 78 cards if enough are found). Used for photo or art "themed" decks. */
  async buildPooledDeck(spec: PoolSpec, cardOrder: { id: string; name: string }[], onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<FetchSummary & { name: string }> {
    const pool = new Map<string, Candidate>(); let rejected = 0
    for (const q of spec.queries) {
      if (signal?.aborted) break
      const data = await this.json(this.qs(`generator=search&gsrsearch=${encodeURIComponent(q)}&gsrnamespace=6&gsrlimit=50`))
      for (const p of Object.values<any>(data.query?.pages ?? {})) {
        if (pool.has(p.title)) continue
        const r = this.poolCandidate(p); if (r.c) pool.set(p.title, r.c); else if (r.rejected) rejected++
      }
      await new Promise((r) => setTimeout(r, this.delayMs))
    }
    const items = [...pool.values()].sort((a, b) => hashStr(a.title) - hashStr(b.title)).slice(0, cardOrder.length) // stable pseudo-shuffle
    if (!items.length) throw new Error('No free-licensed images were found. You can still add your own images in Deck studio.')
    const deckId = this.decks.createDeck({ name: spec.name, adult: spec.adult, caption: spec.caption, license: 'Per-image public domain / Creative Commons (see credits)', source: 'Wikimedia Commons search' })
    const summary: FetchSummary & { name: string } = { deckId, name: spec.name, added: [], failed: [], rejected }
    for (let i = 0; i < items.length; i++) {
      if (signal?.aborted) break
      onProgress(i, items.length)
      const card = cardOrder[i], c = { ...items[i], cardId: card.id }
      try {
        this.decks.setImage(deckId, card.id, await this.download(c), { custom: false, source: 'Wikimedia Commons', alt: `${card.name}: ${c.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '')}`,
          provenance: { sourceUrl: c.pageUrl, license: c.license, licenseUrl: c.licenseUrl, author: c.author, retrieved: new Date().toISOString().slice(0, 10) } })
        summary.added.push(card.id)
      } catch (e) { summary.failed.push({ cardId: card.id, reason: e instanceof Error ? e.message : 'failed' }) }
      await new Promise((r) => setTimeout(r, this.delayMs))
    }
    onProgress(items.length, items.length)
    return summary
  }

  async download(c: Candidate): Promise<Uint8Array> {
    const r = await this.fetchSafe(c.imageUrl, { headers: { 'User-Agent': UA } })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const len = Number(r.headers.get('content-length') ?? 0)
    if (len > MAX_IMAGE_BYTES) throw new Error('Image too large')
    let buf: Uint8Array
    if (r.body && typeof r.body.getReader === 'function') {
      const reader = r.body.getReader()
      const chunks: Uint8Array[] = []
      let total = 0
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > MAX_IMAGE_BYTES) {
          await reader.cancel().catch(() => undefined)
          throw new Error('Image too large')
        }
        chunks.push(value)
      }
      buf = Buffer.concat(chunks)
    } else {
      buf = new Uint8Array(await r.arrayBuffer())
      if (buf.byteLength > MAX_IMAGE_BYTES) throw new Error('Image too large')
    }
    if (!sniffImage(buf)) throw new Error('Downloaded file is not a safe image')
    return buf
  }

  private store(deckId: string, c: Candidate, buf: Uint8Array, name: string) {
    this.decks.setImage(deckId, c.cardId, buf, { custom: false, source: 'Wikimedia Commons', alt: `${name} (Rider-Waite-Smith, public domain scan)`,
      provenance: { sourceUrl: c.pageUrl, license: c.license, licenseUrl: c.licenseUrl, author: c.author, retrieved: new Date().toISOString().slice(0, 10) } })
  }

  /** Fills every missing card. A bundled deck is first copied into an editable user deck. */
  async fillMissing(deckId: string, onProgress: (done: number, total: number, cardId: string) => void, names: Map<string, string>, signal?: AbortSignal): Promise<FetchSummary> {
    if (!this.decks.missingCards(deckId).length) return { deckId, added: [], failed: [], rejected: 0 } // nothing to do: do not copy a bundled deck needlessly
    const target = this.decks.editableCopyOf(deckId, `${this.decks.list().find((d) => d.id === deckId)?.name ?? 'Deck'} (web)`)
    const missing = this.decks.missingCards(target)
    const summary: FetchSummary = { deckId: target, added: [], failed: [], rejected: 0 }
    let cat = new Map<string, Candidate>()
    try { const r = await this.fromCategory(); cat = r.found; summary.rejected += r.rejected } catch (e) { if (!missing.length) throw e }
    let done = 0
    for (const id of missing) {
      if (signal?.aborted) break
      onProgress(done++, missing.length, id)
      try {
        let c = cat.get(id) ?? null
        if (!c) { const s = await this.search(id, names.get(id) ?? id); c = s.c; summary.rejected += s.rejected }
        if (!c) { summary.failed.push({ cardId: id, reason: 'no suitable free image found' }); continue }
        this.store(target, c, await this.download(c), names.get(id) ?? id); summary.added.push(id)
      } catch (e) { summary.failed.push({ cardId: id, reason: e instanceof Error ? e.message : 'failed' }) }
      await new Promise((r) => setTimeout(r, this.delayMs))
    }
    onProgress(missing.length, missing.length, '')
    if (target !== deckId && !summary.added.length) { try { this.decks.delete(target) } catch { /* ignore */ } summary.deckId = deckId } // no orphan copies
    return summary
  }

  async fetchOne(deckId: string, cardId: string, name: string): Promise<{ deckId: string; candidate: Candidate }> {
    let c: Candidate | null = null
    try { c = (await this.fromCategory()).found.get(cardId) ?? null } catch { /* fall through to search */ }
    if (!c) c = (await this.search(cardId, name)).c
    if (!c) throw new Error('No suitable free image found for this card')
    const buf = await this.download(c) // only copy a bundled deck once we know there is something to add
    const target = this.decks.editableCopyOf(deckId, 'Custom deck')
    this.store(target, c, buf, name)
    return { deckId: target, candidate: c }
  }
}

function hashStr(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
