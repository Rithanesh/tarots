import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpDir } from './helpers'
import { DeckService } from '../electron/services/decks'
import { bundledContent } from '../electron/services/content'
import { buildThemeDeck } from '../scripts/decks/theme'
import { artDeco, botanical } from '../scripts/decks/normal'
import { ADULT_THEMES } from '../scripts/decks/adult'
import { DeckManifestSchema } from '@shared/schemas'

const { cards } = bundledContent()
const NORMAL = ['botanical-garden', 'art-deco-gilt'], ADULT = ['kama-sutra-miniatures', 'rope-and-key', 'sacred-union', 'velvet-noir']
const PRESENT_ADULT = ADULT.filter((id) => existsSync(join('assets/decks', id, 'manifest.json')))
const PRESENT_ADULT_THEMES = ADULT_THEMES.filter((t) => existsSync(join('assets/decks', t.id, 'manifest.json')))
const lf = (s: string) => s.replace(/\r\n/g, '\n')
const names = cards.map((c) => ({ id: c.id, name: c.name }))

describe('bundled extra decks', () => {
  it('all present extra decks exist with 78 cards + back and valid manifests', () => {
    for (const id of [...NORMAL, ...PRESENT_ADULT]) {
      const m = DeckManifestSchema.parse(JSON.parse(readFileSync(`assets/decks/${id}/manifest.json`, 'utf8')))
      expect(m.id).toBe(id); expect(Object.keys(m.cards)).toHaveLength(78); expect(m.generated).toBe(true)
      expect(!!m.adult).toBe(ADULT.includes(id))
      for (const c of cards) expect(existsSync(join('assets/decks', id, `${c.id}.svg`)), `${id}/${c.id}`).toBe(true)
      expect(existsSync(join('assets/decks', id, 'back.svg'))).toBe(true)
    }
  })
  it('generated files are up to date and every SVG is well-formed, accessible and inert', () => {
    for (const t of [botanical, artDeco, ...PRESENT_ADULT_THEMES]) {
      const { files } = buildThemeDeck(t, cards)
      for (const [n, svg] of Object.entries(files)) {
        expect(lf(readFileSync(`assets/decks/${t.id}/${n}`, 'utf8')), `${t.id}/${n} stale: run npm run gen:decks`).toBe(lf(svg))
        expect(svg.startsWith('<svg') && svg.trimEnd().endsWith('</svg>'), n).toBe(true)
        expect(svg, n).not.toMatch(/NaN|undefined|<script|onload=|href="http/)
        expect(svg, n).toMatch(/role="img" aria-label="[^"]{10,}"/)
      }
    }
  })
  it('card art differs between decks and between cards', () => {
    const a = buildThemeDeck(botanical, cards).files, b = buildThemeDeck(artDeco, cards).files, k = buildThemeDeck(ADULT_THEMES[0], cards).files
    expect(a['the-sun.svg']).not.toBe(b['the-sun.svg']); expect(a['the-sun.svg']).not.toBe(k['the-sun.svg'])
    expect(new Set(Object.values(k)).size).toBe(79)
  })
  it('adult decks are hidden, unserved and uneditable until adult content is on; normal decks always show', () => {
    let on = false
    const d = new DeckService('assets', tmpDir(), names, () => on)
    expect(d.list().map((x) => x.id).sort()).toEqual(['arcana-original', ...NORMAL].sort())
    for (const id of PRESENT_ADULT) { expect(d.resolve(id, 'the-sun')!.fellBack).toBe(true); expect(() => d.cardStatus(id)).toThrow(/not found/); expect(() => d.clone(id, 'x')).toThrow(/not found/) }
    on = true
    const all = d.list(); expect(all.map((x) => x.id).sort()).toEqual(['arcana-original', ...NORMAL, ...PRESENT_ADULT].sort())
    for (const id of PRESENT_ADULT) { expect(all.find((x) => x.id === id)).toMatchObject({ adult: true, coveredCards: 78, partial: false, userDeck: false }); expect(d.resolve(id, 'the-sun')!.fellBack).toBe(false) }
    for (const id of NORMAL) expect(all.find((x) => x.id === id)!.adult).toBe(false)
  })
  it('adult art stays non-explicit: pictogram silhouettes and symbols only', () => {
    const { files } = buildThemeDeck(ADULT_THEMES[1], cards)
    for (const svg of Object.values(files)) expect(svg).not.toMatch(/<image|data:image|xlink:href/)
    expect(files['the-fool.svg']).toContain('SAFE · SANE · CONSENSUAL')
    for (const t of ADULT_THEMES) expect(buildThemeDeck(t, cards).manifest.cards['the-fool'].alt).toMatch(/18\+|adults/)
  })
})
