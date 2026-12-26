import { createHash } from 'node:crypto'
import { H, W, MAJOR_ART, PIPS, ROMAN, circle, courtArt, esc, f, g, line, path, poly, rect, star, starfield, type MotifFn, type Pal } from '../generate-deck'
import type { Card, DeckManifest } from '../../shared/schemas'

export interface Theme {
  id: string; name: string; adult: boolean; summary: string
  major: Pal; suits: Record<string, Pal>
  motif: MotifFn
  font: string
  /** Pattern drawn on the card face behind the art. */
  bg: (id: string, p: Pal) => string
  /** Ornaments drawn over the panel edge and under the art. */
  ornament: (p: Pal) => string
  /** Footer text shown under the title (adult decks use it for consent reminders). */
  footer?: (card: Card) => string
  /** Replaces the default minor/major art entirely (adult decks). */
  customArt?: (card: Card, p: Pal) => { art: string; alt: string }
  back: () => string
}

export function themedFrame(t: Theme, id: string, p: Pal, top: string, title: string, sub: string, art: string, alt: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(alt)}">
<title>${esc(alt)}</title>
<defs><linearGradient id="bg-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.bg2}"/><stop offset="1" stop-color="${p.bg1}"/></linearGradient></defs>
${rect(0, 0, W, H, 'rx="16" fill="#efe6d2"')}${rect(8, 8, W - 16, H - 16, `rx="12" fill="${p.ink}"`)}${rect(14, 14, W - 28, H - 28, `rx="9" fill="url(#bg-${id})" stroke="${p.fg}" stroke-width="2"`)}
${t.bg(id, p)}${starfield(id, p)}
<text x="150" y="46" text-anchor="middle" font-family="${t.font}" font-size="22" letter-spacing="4" fill="${p.fg}">${esc(top)}</text>
${line(40, 56, 260, 56, `stroke="${p.fg}" stroke-width="1" opacity=".7"`)}
${t.ornament(p)}
${art}
${rect(24, 408, 252, 50, `rx="6" fill="${p.ink}" opacity=".88"`)}
<text x="150" y="434" text-anchor="middle" font-family="${t.font}" font-size="${title.length > 20 ? 16 : 19}" fill="${p.fg}">${esc(title)}</text>
<text x="150" y="450" text-anchor="middle" font-family="${t.font}" font-size="9" letter-spacing="2" fill="${p.light}" opacity=".85">${esc(sub.toUpperCase())}</text>
</svg>
`
}

const NUM = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10']
export function themedCard(t: Theme, card: Card): { svg: string; alt: string } {
  const major = card.arcana === 'major'
  const p = major ? t.major : t.suits[card.suit!]
  let art: string, alt: string
  if (t.customArt) ({ art, alt } = t.customArt(card, p))
  else if (major) { const r = MAJOR_ART[card.number](p); art = r.art; alt = `${card.name}, Major Arcana ${ROMAN[card.number]}. ${r.alt}` }
  else if (card.number === 1) { art = path('M 40 150 Q 60 110 100 128 Q 130 92 170 120 Q 220 100 250 150 Q 150 176 40 150 Z', `fill="${p.light}" opacity=".9"`) + rect(140, 134, 20, 60, `fill="${p.light}" opacity=".95"`) + g('translate(150 270) scale(1.7)', t.motif(card.suit!, p)); alt = `${card.name}: a hand from a cloud offering one large ${card.suit} emblem.` }
  else if (card.number <= 10) { const s = card.number <= 6 ? 0.6 : 0.46; art = PIPS[card.number].map(([x, y]) => g(`translate(${f(x)} ${f(y)}) scale(${s})`, t.motif(card.suit!, p))).join(''); alt = `${card.name}: ${card.number} ${card.suit} emblems.` }
  else { art = courtArt(card.suit!, card.rank!, p, t.motif); alt = `${card.name}: a stylized ${card.rank!.toLowerCase()} holding the emblem of ${card.suit}.` }
  const top = major ? ROMAN[card.number] : card.number <= 10 ? NUM[card.number] : card.rank!.slice(0, 2).toUpperCase()
  const sub = t.footer ? t.footer(card) : major ? 'Major Arcana' : `Minor Arcana · ${card.suit}`
  return { svg: themedFrame(t, card.id, p, top, card.name, sub, art, `${alt} (${t.name} deck)`), alt: `${alt} (${t.name} deck)` }
}

export function buildThemeDeck(t: Theme, cards: Card[]): { files: Record<string, string>; manifest: DeckManifest & { sha256?: Record<string, string> } } {
  const files: Record<string, string> = {}
  const manifest = { id: t.id, name: t.name, license: 'Original design, personal use', author: 'Generated procedurally for Tarot Desktop', source: 'scripts/generate-extra-decks.ts', generated: true, partial: false, ext: 'svg' as const, adult: t.adult || undefined, caption: false, cards: {} as DeckManifest['cards'], back: { file: 'back.svg', alt: `Card back of the ${t.name} deck` } } as DeckManifest
  for (const c of cards) { const { svg, alt } = themedCard(t, c); files[`${c.id}.svg`] = svg; manifest.cards[c.id] = { file: `${c.id}.svg`, alt } }
  files['back.svg'] = t.back()
  return { files, manifest }
}
export const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export { circle, poly, star, line, path, rect, g }
