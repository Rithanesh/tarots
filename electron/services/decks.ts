import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, extname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { DeckManifestSchema, type DeckManifest } from '@shared/schemas'
import type { DeckInfo } from '@shared/types'
import { DEFAULT_DECK } from './profileSession'
import { sniffImage, type ImgExt } from './imageSafety'

const SAFE = /^[a-z0-9-]+$/
export interface DeckCardStatus { cardId: string; name: string; hasImage: boolean; customized: boolean; source: string }
type Entry = { file: string; alt: string; custom?: boolean; source?: string }

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'deck'

/** Bundled decks are read-only. User decks (cloned, customized, or web-fetched) live in userDecksDir. */
export class DeckService {
  constructor(private bundledDir: string, private userDir: string, private cards: { id: string; name: string }[], private adultAllowed: () => boolean = () => false) { mkdirSync(userDir, { recursive: true }) }
  /** Adult decks are invisible (not listed, not served, not editable) unless the profile has turned adult content on. */
  private hidden(m: DeckManifest | null): boolean { return !!m && !!m.adult && !this.adultAllowed() }
  private get cardIds() { return this.cards.map((c) => c.id) }
  private nameOf = (id: string) => this.cards.find((c) => c.id === id)?.name ?? id

  private dirOf(id: string): { dir: string; user: boolean } | null {
    if (!SAFE.test(id)) return null
    const u = join(this.userDir, id); if (existsSync(join(u, 'manifest.json'))) return { dir: u, user: true }
    const b = join(this.bundledDir, 'decks', id); if (existsSync(join(b, 'manifest.json'))) return { dir: b, user: false }
    return null
  }
  private manifest(id: string): DeckManifest | null {
    const d = this.dirOf(id); if (!d) return null
    try { const m = DeckManifestSchema.parse(JSON.parse(readFileSync(join(d.dir, 'manifest.json'), 'utf8'))); return m.id === id ? m : null } catch { return null }
  }
  private save(id: string, m: DeckManifest) {
    const d = this.dirOf(id); if (!d?.user) throw new Error('Clone this deck first: bundled decks are read-only')
    const tmp = join(d.dir, 'manifest.json.tmp'); writeFileSync(tmp, JSON.stringify(m, null, 1)); renameSync(tmp, join(d.dir, 'manifest.json'))
  }
  private editable(id: string): { dir: string; m: DeckManifest } {
    const d = this.dirOf(id), m = this.manifest(id)
    if (!d || !m || this.hidden(m)) throw new Error('Deck not found')
    if (!d.user) throw new Error('Clone this deck first: bundled decks are read-only')
    return { dir: d.dir, m }
  }

  list(): DeckInfo[] {
    const ids = new Set<string>()
    for (const root of [join(this.bundledDir, 'decks'), this.userDir]) if (existsSync(root)) for (const n of readdirSync(root)) ids.add(n)
    const out: DeckInfo[] = []
    for (const id of ids) {
      const m = this.manifest(id); const d = this.dirOf(id)
      if (!m || !d || this.hidden(m)) continue
      const covered = this.cardIds.filter((c) => m.cards[c] && existsSync(join(d.dir, m.cards[c].file))).length
      out.push({ id, name: m.name, license: m.license, author: m.author, source: m.source, generated: m.generated, partial: m.partial || covered < this.cardIds.length, available: covered > 0, coveredCards: covered, userDeck: d.user, cloneOf: (m as { cloneOf?: string }).cloneOf ?? null, adult: !!m.adult, caption: !!m.caption })
    }
    return out.sort((a, b) => (a.id === DEFAULT_DECK ? -1 : b.id === DEFAULT_DECK ? 1 : a.userDeck !== b.userDeck ? (a.userDeck ? 1 : -1) : a.name.localeCompare(b.name)))
  }

  /** Absolute file path, always falling back to Arcana Original so a card is never blank. */
  resolve(deckId: string, cardId: string): { path: string; fellBack: boolean; alt: string } | null {
    const tryDeck = (id: string) => {
      const m = this.manifest(id), d = this.dirOf(id)
      if (!m || !d || !SAFE.test(cardId) || this.hidden(m)) return null
      const entry = cardId === 'back' ? m.back : m.cards[cardId]
      if (!entry?.file || !/^(\.\.\/arcana-original\/)?[a-z0-9-]+\.(svg|webp|png|jpg)$/.test(entry.file)) return null
      const p = join(d.dir, entry.file)
      return existsSync(p) ? { path: p, alt: entry.alt } : null
    }
    const hit = tryDeck(deckId)
    if (hit) return { ...hit, fellBack: false }
    const fb = tryDeck(DEFAULT_DECK)
    return fb ? { ...fb, fellBack: deckId !== DEFAULT_DECK } : null
  }
  alt(deckId: string, cardId: string): string { return this.resolve(deckId, cardId)?.alt ?? '' }

  cardStatus(deckId: string): DeckCardStatus[] {
    const m = this.manifest(deckId), d = this.dirOf(deckId)
    if (!m || !d || this.hidden(m)) throw new Error('Deck not found')
    return this.cards.map((c) => {
      const e = m.cards[c.id] as Entry | undefined
      return { cardId: c.id, name: c.name, hasImage: !!e && existsSync(join(d.dir, e.file)), customized: !!e?.custom, source: e?.source ?? '' }
    })
  }

  clone(sourceId: string, name: string): DeckInfo {
    const src = this.dirOf(sourceId), m = this.manifest(sourceId)
    if (!src || !m || this.hidden(m)) throw new Error('Deck not found')
    const clean = name.trim().slice(0, 60); if (!clean) throw new Error('Name the new deck')
    const id = `${slug(clean)}-${randomBytes(2).toString('hex')}`
    const dir = join(this.userDir, id); mkdirSync(dir, { recursive: true })
    const files = new Set<string>([m.back.file, ...Object.values(m.cards).map((c) => c.file)])
    const cards: DeckManifest['cards'] = {}
    const keep = (file: string) => {
      if (file.includes('/') || !existsSync(join(src.dir, file))) {
        // Cross-deck reference (e.g. ../arcana-original/back.svg): copy the real file in.
        const real = join(src.dir, file); if (!existsSync(real)) return null
        const flat = file.split('/').pop()!; copyFileSync(real, join(dir, flat)); return flat
      }
      copyFileSync(join(src.dir, file), join(dir, file)); return file
    }
    void files
    for (const [cid, e] of Object.entries(m.cards)) { const f = keep(e.file); if (f) cards[cid] = { ...e, file: f, custom: false } as DeckManifest['cards'][string] }
    const back = keep(m.back.file) ?? m.back.file
    const clone: DeckManifest = { ...m, id, name: clean, cards, back: { ...m.back, file: back }, generated: false, license: `${m.license} (personal copy)`, cloneOf: sourceId } as DeckManifest
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(clone, null, 1))
    return this.list().find((x) => x.id === id)!
  }
  /** Empty user deck (card back copied from Arcana Original). Cards not filled fall back to Arcana Original. */
  createDeck(a: { name: string; adult?: boolean; caption?: boolean; license: string; source: string }): string {
    const id = `${slug(a.name)}-${randomBytes(2).toString('hex')}`; const dir = join(this.userDir, id); mkdirSync(dir, { recursive: true })
    const base = this.manifest(DEFAULT_DECK), baseDir = this.dirOf(DEFAULT_DECK)
    let back = { file: 'back.svg', alt: 'Card back' }
    if (base && baseDir && existsSync(join(baseDir.dir, base.back.file))) { copyFileSync(join(baseDir.dir, base.back.file), join(dir, 'back.svg')); back = { file: 'back.svg', alt: base.back.alt } }
    const m = { id, name: a.name.slice(0, 60), license: a.license, author: 'Free-licensed web images (see credits)', source: a.source, generated: false, partial: true, ext: 'jpg', cards: {}, back, adult: !!a.adult, caption: !!a.caption, images: [] } as unknown as DeckManifest
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m, null, 1))
    return id
  }
  rename(id: string, name: string): void { const { m } = this.editable(id); const n = name.trim().slice(0, 60); if (!n) throw new Error('Name the deck'); this.save(id, { ...m, name: n }) }
  delete(id: string): void { const { dir } = this.editable(id); rmSync(dir, { recursive: true, force: true }) }

  /** Replaces one card (or the back) with image bytes. The type is detected from the bytes, never the file name. */
  setImage(deckId: string, cardId: string, bytes: Uint8Array, opts: { source?: string; alt?: string; custom?: boolean; provenance?: Record<string, unknown> } = {}): ImgExt {
    const { dir, m } = this.editable(deckId)
    if (cardId !== 'back' && !this.cardIds.includes(cardId)) throw new Error('Unknown card')
    const ext = sniffImage(bytes); if (!ext) throw new Error('Not a safe image. Use PNG, JPEG, WebP or a plain SVG under 8 MB.')
    const file = `${cardId}.${ext}`
    const old = cardId === 'back' ? m.back.file : m.cards[cardId]?.file
    writeFileSync(join(dir, file), bytes)
    if (old && old !== file && !old.includes('/') && existsSync(join(dir, old))) rmSync(join(dir, old), { force: true })
    const alt = opts.alt ?? (cardId === 'back' ? 'Card back (custom image)' : `${this.nameOf(cardId)} (custom image)`)
    if (cardId === 'back') m.back = { file, alt }
    else m.cards[cardId] = { file, alt, custom: opts.custom ?? true, source: opts.source ?? 'user file' } as DeckManifest['cards'][string]
    if (opts.provenance) {
      m.images = (m.images ?? []).filter((entry) => entry.cardId !== cardId)
      m.images.push({ cardId, ...opts.provenance })
    }
    this.save(deckId, m)
    return ext
  }
  setImageFromPath(deckId: string, cardId: string, path: string): ImgExt {
    if (!['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(extname(path).toLowerCase())) throw new Error('Choose a PNG, JPEG, WebP or SVG file')
    return this.setImage(deckId, cardId, readFileSync(path))
  }

  /** Restores a card to what the source deck had (or removes it so the Arcana Original fallback shows). */
  resetCard(deckId: string, cardId: string): void {
    const { dir, m } = this.editable(deckId)
    const cloneOf = (m as { cloneOf?: string }).cloneOf
    const srcM = cloneOf ? this.manifest(cloneOf) : null, srcD = cloneOf ? this.dirOf(cloneOf) : null
    const entry = cardId === 'back' ? m.back : m.cards[cardId]
    if (entry?.file && !entry.file.includes('/') && existsSync(join(dir, entry.file))) rmSync(join(dir, entry.file), { force: true })
    const orig = cardId === 'back' ? srcM?.back : srcM?.cards[cardId]
    if (orig && srcD && existsSync(join(srcD.dir, orig.file))) {
      const flat = orig.file.split('/').pop()!; copyFileSync(join(srcD.dir, orig.file), join(dir, flat))
      if (cardId === 'back') m.back = { ...orig, file: flat }; else m.cards[cardId] = { ...orig, file: flat, custom: false } as DeckManifest['cards'][string]
    } else if (cardId !== 'back') delete m.cards[cardId]
    this.save(deckId, m)
  }

  manifestForCredits(id: string) {
    const m = this.manifest(id); if (!m || this.hidden(m)) throw new Error('Deck not found')
    return { id: m.id, name: m.name, license: m.license, author: m.author, source: m.source, generated: m.generated, partial: m.partial, images: (m.images ?? []) as never[] }
  }
  isBundled(id: string): boolean { return this.dirOf(id)?.user === false }
  missingCards(deckId: string): string[] { return this.cardStatus(deckId).filter((c) => !c.hasImage).map((c) => c.cardId) }
  /** Writes into a user deck; if given a bundled deck, makes an editable copy first and returns its id. */
  editableCopyOf(deckId: string, label: string): string { return this.dirOf(deckId)?.user ? deckId : this.clone(deckId, label).id }
}

export const MIME: Record<string, string> = { svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' }
