import { describe, expect, it } from 'vitest'
import { licenseRejection, cardIdFromTitle } from '../scripts/fetch-assets'
import { generateDeck } from '../scripts/generate-deck'
import { renderArtCredits } from '../scripts/credits'
import { bundledContent } from '../electron/services/content'

describe('asset license filter', () => {
  it('accepts public domain and permissive licenses', () => {
    for (const name of ['Public domain', 'PD-US', 'CC0', 'CC BY 4.0', 'CC BY-SA 3.0']) expect(licenseRejection({ name }), name).toBeNull()
  })
  it('rejects missing, NC, ND and unknown licenses', () => {
    expect(licenseRejection({})).toMatch(/missing/)
    expect(licenseRejection({ name: 'CC BY-NC 4.0' })).toMatch(/NC\/ND/)
    expect(licenseRejection({ name: 'CC BY-ND 2.0' })).toMatch(/NC\/ND/)
    expect(licenseRejection({ name: 'All rights reserved' })).toMatch(/unrecognized/)
    expect(licenseRejection({ name: 'Fair use', copyrighted: 'True' })).toMatch(/copyrighted/)
  })
  it('maps Commons file names to card ids', () => {
    expect(cardIdFromTitle('File:RWS Tarot 00 Fool.jpg')).toBe('the-fool')
    expect(cardIdFromTitle('File:RWS Tarot 21 World.jpg')).toBe('the-world')
    expect(cardIdFromTitle('File:Wands01.jpg')).toBe('ace-of-wands')
    expect(cardIdFromTitle('File:Pents14.jpg')).toBe('king-of-pentacles')
    expect(cardIdFromTitle('File:Something else.jpg')).toBeNull()
  })
})

describe('Arcana Original deck generator', () => {
  const { cards } = bundledContent()
  const a = generateDeck(cards), b = generateDeck(cards)
  it('is deterministic and covers 78 cards plus a back', () => {
    expect(a.files).toEqual(b.files)
    expect(Object.keys(a.files)).toHaveLength(79); expect(Object.keys(a.manifest.cards)).toHaveLength(78)
  })
  it('every SVG is well formed, accessible and free of NaN', () => {
    for (const [name, svg] of Object.entries(a.files)) {
      expect(svg.startsWith('<svg'), name).toBe(true); expect(svg.trimEnd().endsWith('</svg>'), name).toBe(true)
      expect(svg, name).not.toMatch(/NaN|undefined/); expect(svg, name).toMatch(/role="img" aria-label="[^"]{10,}"/)
      expect(svg, name).not.toMatch(/<script|onload=|href="http/i)
    }
  })
  it('credits are generated from manifests', () => { expect(renderArtCredits([a.manifest])).toContain('Arcana Original') })
})
