/**
 * Arcana Original: a deterministic procedural SVG tarot deck (78 cards + back).
 * Original vector designs following traditional symbolism. Not traced from any artwork.
 * Run: npm run gen:deck   (add --raster to also write WebP if `sharp` is installed)
 */
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CardSchema, type Card, type DeckManifest } from '../shared/schemas'

export const W = 300
export const H = 480
export const f = (n: number) => Number(n.toFixed(2))
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export interface Pal { bg1: string; bg2: string; fg: string; accent: string; ink: string; light: string }
export const MAJOR: Pal = { bg1: '#2a1a4a', bg2: '#5a3a8f', fg: '#f5d78e', accent: '#e8a0bf', ink: '#1b1033', light: '#f6efe0' }
const PAL: Record<string, Pal> = {
  wands: { bg1: '#5c1d0a', bg2: '#c2410c', fg: '#fbbf24', accent: '#fde68a', ink: '#2a0d03', light: '#fff4dc' },
  cups: { bg1: '#073b4c', bg2: '#0e7490', fg: '#a5f3fc', accent: '#67e8f9', ink: '#031c25', light: '#ecfeff' },
  swords: { bg1: '#1e1b4b', bg2: '#4f46e5', fg: '#e0e7ff', accent: '#c7d2fe', ink: '#0d0b2a', light: '#f5f7ff' },
  pentacles: { bg1: '#14391f', bg2: '#15803d', fg: '#fde68a', accent: '#bbf7d0', ink: '#07210f', light: '#f4fbe9' }
}

// ---------- primitives ----------
export const circle = (cx: number, cy: number, r: number, a = '') => `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" ${a}/>`
export const rect = (x: number, y: number, w: number, h: number, a = '') => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" ${a}/>`
export const path = (d: string, a = '') => `<path d="${d}" ${a}/>`
export const line = (x1: number, y1: number, x2: number, y2: number, a = '') => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ${a}/>`
export const poly = (pts: [number, number][], a = '') => `<polygon points="${pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' ')}" ${a}/>`
export const g = (t: string, inner: string) => `<g transform="${t}">${inner}</g>`
export function starPts(cx: number, cy: number, r: number, n = 5, inner = 0.4, rot = -90): [number, number][] {
  const pts: [number, number][] = []
  for (let i = 0; i < n * 2; i++) {
    const rr = i % 2 === 0 ? r : r * inner, a = ((rot + (i * 180) / n) * Math.PI) / 180
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)])
  }
  return pts
}
export const star = (cx: number, cy: number, r: number, a = '', n = 5, inner = 0.4) => poly(starPts(cx, cy, r, n, inner), a)
export const rays = (cx: number, cy: number, r1: number, r2: number, n: number, a: string) =>
  Array.from({ length: n }, (_, i) => { const t = (i * 2 * Math.PI) / n; return line(cx + r1 * Math.cos(t), cy + r1 * Math.sin(t), cx + r2 * Math.cos(t), cy + r2 * Math.sin(t), a) }).join('')
export const crescent = (cx: number, cy: number, r: number, a: string) =>
  path(`M ${f(cx)} ${f(cy - r)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx)} ${f(cy + r)} A ${f(r * 0.75)} ${f(r * 0.75)} 0 1 1 ${f(cx)} ${f(cy - r)} Z`, a)
export const waves = (x: number, y: number, w: number, n: number, a: string) =>
  Array.from({ length: n }, (_, i) => path(`M ${f(x)} ${f(y + i * 12)} q ${f(w / 8)} -8 ${f(w / 4)} 0 t ${f(w / 4)} 0 t ${f(w / 4)} 0 t ${f(w / 4)} 0`, `fill="none" ${a}`)).join('')
export const mountains = (y: number, a: string) => path(`M 24 ${y} L 90 ${y - 70} L 130 ${y - 30} L 180 ${y - 95} L 276 ${y} Z`, a)
export const pillar = (x: number, y: number, h: number, c: string, w = 20) => rect(x, y, w, h, `fill="${c}"`) + rect(x - 4, y, w + 8, 8, `fill="${c}"`) + rect(x - 4, y + h - 8, w + 8, 8, `fill="${c}"`)
/** Abstract figure: head, robe. No facial features, no skin-tone depiction. */
export const figure = (cx: number, cy: number, s: number, robe: string, head: string) =>
  g(`translate(${f(cx)} ${f(cy)}) scale(${s})`, circle(0, -42, 13, `fill="${head}"`) + path('M -26 40 L -14 -26 L 14 -26 L 26 40 Z', `fill="${robe}"`) + path('M -14 -26 L 14 -26 L 0 -6 Z', 'fill="rgba(255,255,255,.25)"'))
export const infinity = (cx: number, cy: number, s: number, c: string) =>
  path(`M ${f(cx)} ${f(cy)} c ${f(-10 * s)} ${f(-14 * s)} ${f(-30 * s)} ${f(-14 * s)} ${f(-30 * s)} 0 s ${f(20 * s)} ${f(14 * s)} ${f(30 * s)} 0 s ${f(20 * s)} ${f(-14 * s)} ${f(30 * s)} 0 s ${f(-20 * s)} ${f(14 * s)} ${f(-30 * s)} 0`, `fill="none" stroke="${c}" stroke-width="3"`)

// ---------- suit motifs (drawn around origin, ~100 units tall) ----------
function motif(suit: string, p: Pal): string {
  switch (suit) {
    case 'wands': return rect(-4, -50, 8, 100, 'fill="#7c4a1e"') + path('M 0 -50 q -14 -6 -12 -20 q 12 2 12 20 Z M 0 -30 q 14 -6 12 -20 q -12 2 -12 20 Z M 0 -8 q -14 -6 -12 -20 q 12 2 12 20 Z', `fill="${p.accent}"`) + circle(0, -56, 5, `fill="${p.fg}"`)
    case 'cups': return path('M -24 -30 Q -24 8 0 10 Q 24 8 24 -30 Z', `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`) + rect(-3, 10, 6, 26, `fill="${p.fg}"`) + path('M -18 40 Q 0 30 18 40 L 18 46 L -18 46 Z', `fill="${p.fg}"`) + path('M -20 -22 Q 0 -14 20 -22', `fill="none" stroke="${p.ink}" stroke-width="2"`)
    case 'swords': return poly([[0, -58], [7, -42], [7, 24], [-7, 24], [-7, -42]], `fill="${p.fg}" stroke="${p.ink}" stroke-width="1.5"`) + line(0, -56, 0, 22, `stroke="${p.ink}" stroke-width="1" opacity=".4"`) + rect(-22, 24, 44, 7, `fill="${p.accent}"`) + rect(-3.5, 31, 7, 20, `fill="${p.fg}"`) + circle(0, 54, 5, `fill="${p.accent}"`)
    default: return circle(0, 0, 30, `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`) + circle(0, 0, 24, `fill="none" stroke="${p.ink}" stroke-width="1.5"`) + star(0, 1, 21, `fill="${p.accent}" stroke="${p.ink}" stroke-width="1.5"`)
  }
}
export type MotifFn = (suit: string, p: Pal) => string
export const place = (suit: string, p: Pal, x: number, y: number, s: number, rot = 0, m: MotifFn = motif) => g(`translate(${f(x)} ${f(y)}) rotate(${rot}) scale(${s})`, m(suit, p))

export const PIPS: Record<number, [number, number][]> = {
  2: [[150, 150], [150, 298]],
  3: [[150, 135], [150, 224], [150, 313]],
  4: [[105, 160], [195, 160], [105, 288], [195, 288]],
  5: [[105, 160], [195, 160], [150, 224], [105, 288], [195, 288]],
  6: [[105, 150], [195, 150], [105, 224], [195, 224], [105, 298], [195, 298]],
  7: [[105, 150], [195, 150], [105, 224], [195, 224], [105, 298], [195, 298], [150, 187]],
  8: [[105, 150], [195, 150], [105, 224], [195, 224], [105, 298], [195, 298], [150, 187], [150, 261]],
  9: [[105, 140], [195, 140], [105, 197], [195, 197], [105, 254], [195, 254], [105, 311], [195, 311], [150, 224]],
  10: [[105, 140], [195, 140], [105, 197], [195, 197], [105, 254], [195, 254], [105, 311], [195, 311], [150, 168], [150, 282]]
}

export function courtArt(suit: string, rank: string, p: Pal, m: MotifFn = motif): string {
  const robe = p.bg2, trim = p.fg
  let s = path('M 60 392 L 60 200 Q 150 110 240 200 L 240 392 Z', `fill="${p.bg1}" opacity=".55"`)
  if (rank === 'King') s += rect(88, 240, 124, 152, `fill="${p.ink}" opacity=".5"`) + rect(78, 232, 18, 160, `fill="${trim}" opacity=".7"`) + rect(204, 232, 18, 160, `fill="${trim}" opacity=".7"`)
  if (rank === 'Queen') s += path('M 70 392 Q 70 250 150 232 Q 230 250 230 392 Z', `fill="${p.ink}" opacity=".45"`)
  if (rank === 'Knight') s += path('M 40 392 Q 60 300 110 292 Q 120 262 150 262 L 160 240 L 172 262 Q 220 270 262 392 Z', `fill="${p.ink}" opacity=".6"`) + circle(168, 252, 4, `fill="${p.light}"`)
  s += path('M 100 392 L 118 290 L 182 290 L 200 392 Z', `fill="${robe}" stroke="${trim}" stroke-width="2"`)
  s += path('M 118 290 L 150 330 L 182 290', `fill="none" stroke="${trim}" stroke-width="3"`)
  s += circle(150, 262, 24, `fill="${p.light}" stroke="${trim}" stroke-width="2"`)
  const crownY = 238
  if (rank === 'King') s += poly([[122, crownY], [128, crownY - 30], [138, crownY - 12], [150, crownY - 36], [162, crownY - 12], [172, crownY - 30], [178, crownY]], `fill="${trim}"`)
  else if (rank === 'Queen') s += poly([[126, crownY], [132, crownY - 24], [150, crownY - 10], [168, crownY - 24], [174, crownY]], `fill="${trim}"`) + path('M 124 244 Q 100 300 112 340', `fill="none" stroke="${trim}" stroke-width="2" opacity=".7"`)
  else if (rank === 'Knight') s += path(`M 124 ${crownY + 4} Q 130 ${crownY - 22} 150 ${crownY - 24} Q 170 ${crownY - 22} 176 ${crownY + 4} Z`, `fill="${trim}"`) + path(`M 150 ${crownY - 24} q 20 -20 36 -4 q -14 -4 -22 10`, `fill="${p.accent}"`)
  else s += path(`M 126 ${crownY + 2} Q 150 ${crownY - 22} 176 ${crownY - 4} L 170 ${crownY + 4} Z`, `fill="${trim}"`) + circle(176, crownY - 6, 4, `fill="${p.accent}"`)
  const s2 = rank === 'King' || rank === 'Queen' ? 0.62 : 0.5
  s += place(suit, p, rank === 'Page' ? 214 : 222, 314, s2, rank === 'Knight' ? 12 : 0, m)
  return s
}

// ---------- major arcana compositions ----------
export type MajorFn = (p: Pal) => { art: string; alt: string }
const GOLD = (p: Pal) => `fill="${p.fg}"`
export const MAJOR_ART: MajorFn[] = [
  (p) => ({ alt: 'A small traveler at the edge of a cliff beneath a bright sun, with a little dog.',
    art: circle(210, 118, 30, GOLD(p)) + rays(210, 118, 36, 52, 12, `stroke="${p.fg}" stroke-width="3"`) + mountains(330, `fill="${p.bg1}" opacity=".7"`) + path('M 24 330 L 24 300 L 160 300 L 160 392 L 24 392 Z', `fill="${p.light}" opacity=".9"`) + figure(120, 250, 0.9, p.accent, p.light) + circle(70, 285, 9, 'fill="#d6c6a8"') + path('M 60 292 l -10 8 l 24 0 Z', 'fill="#d6c6a8"') }),
  (p) => ({ alt: 'A figure with one arm raised and one pointing down, an infinity sign overhead, and four suit symbols on a table.',
    art: infinity(150, 112, 1, p.fg) + figure(150, 240, 1.1, p.light, p.fg) + line(150, 150, 150, 104, `stroke="${p.fg}" stroke-width="4"`) + rect(70, 330, 160, 14, `fill="${p.fg}"`) + circle(92, 322, 8, `fill="${p.accent}"`) + rect(124, 314, 14, 14, `fill="${p.accent}"`) + poly([[168, 328], [180, 312], [192, 328]], `fill="${p.accent}"`) + star(212, 321, 9, `fill="${p.accent}"`, 4, 0.5) }),
  (p) => ({ alt: 'A veiled figure seated between a dark and a light pillar, a crescent moon at her feet.',
    art: pillar(50, 120, 270, p.ink) + pillar(230, 120, 270, p.light) + path('M 70 160 Q 150 100 230 160 L 230 340 L 70 340 Z', 'fill="rgba(255,255,255,.12)"') + figure(150, 250, 1.1, p.bg1, p.light) + crescent(150, 348, 22, GOLD(p)) + circle(150, 200, 5, `fill="${p.accent}"`) }),
  (p) => ({ alt: 'A crowned figure among wheat and flowing water, with a heart-shaped symbol of Venus.',
    art: Array.from({ length: 12 }, (_, i) => star(150 + 34 * Math.cos((i / 12) * 2 * Math.PI), 176 + 22 * Math.sin((i / 12) * 2 * Math.PI), 5, GOLD(p))).join('') + figure(150, 250, 1.15, p.accent, p.light) + Array.from({ length: 6 }, (_, i) => line(50 + i * 12, 392, 50 + i * 12 + 4, 330, `stroke="${p.fg}" stroke-width="3"`)).join('') + waves(160, 360, 100, 2, `stroke="${p.accent}" stroke-width="3"`) + circle(220, 300, 14, `fill="none" stroke="${p.accent}" stroke-width="3"`) + line(220, 314, 220, 336, `stroke="${p.accent}" stroke-width="3"`) + line(210, 326, 230, 326, `stroke="${p.accent}" stroke-width="3"`) }),
  (p) => ({ alt: 'A figure on a square stone throne, with ram-horn spirals on either side, before a bare mountain.',
    art: mountains(300, `fill="${p.bg1}" opacity=".7"`) + rect(90, 190, 120, 200, `fill="${p.ink}" opacity=".6"`) + figure(150, 262, 1.15, '#b23a3a', p.light) + path('M 96 230 q -26 -8 -20 -34 q 14 12 20 18 Z', `fill="${p.fg}"`) + path('M 204 230 q 26 -8 20 -34 q -14 12 -20 18 Z', `fill="${p.fg}"`) + rect(112, 330, 76, 10, `fill="${p.fg}"`) }),
  (p) => ({ alt: 'A robed teacher between two pillars holding a three-tiered staff, with two small students kneeling below.',
    art: pillar(54, 130, 260, p.fg) + pillar(226, 130, 260, p.fg) + figure(150, 236, 1.1, p.bg1, p.light) + line(196, 150, 196, 350, `stroke="${p.fg}" stroke-width="4"`) + line(184, 168, 208, 168, `stroke="${p.fg}" stroke-width="4"`) + line(180, 184, 212, 184, `stroke="${p.fg}" stroke-width="4"`) + line(176, 200, 216, 200, `stroke="${p.fg}" stroke-width="4"`) + figure(110, 360, 0.4, p.accent, p.light) + figure(150, 366, 0.4, p.accent, p.light) }),
  (p) => ({ alt: 'Two figures standing beneath a winged angel and a bright sun, with a tree on either side.',
    art: circle(150, 112, 26, GOLD(p)) + rays(150, 112, 30, 44, 16, `stroke="${p.fg}" stroke-width="2"`) + path('M 90 190 Q 150 120 210 190 Q 150 160 90 190 Z', `fill="${p.light}"`) + figure(150, 160, 0.55, p.accent, p.light) + figure(102, 290, 0.85, p.bg1, p.light) + figure(198, 290, 0.85, p.accent, p.light) + path('M 40 392 L 40 300 q -20 -30 0 -60 q 20 30 0 60', `fill="${p.accent}"`) + path('M 260 392 L 260 300 q -20 -30 0 -60 q 20 30 0 60', 'fill="#e8743b"') + mountains(392, `fill="${p.bg1}" opacity=".5"`) }),
  (p) => ({ alt: 'A figure in a chariot beneath a canopy of stars, drawn by one dark and one light sphinx.',
    art: Array.from({ length: 7 }, (_, i) => star(88 + i * 21, 130 + (i % 2) * 8, 5, GOLD(p))).join('') + rect(80, 140, 140, 6, `fill="${p.fg}"`) + figure(150, 230, 0.95, p.bg1, p.light) + rect(90, 270, 120, 60, `fill="${p.fg}" opacity=".9"`) + circle(100, 345, 24, `fill="${p.ink}"`) + circle(200, 345, 24, `fill="${p.light}"`) + circle(100, 345, 14, `fill="${p.light}"`) + circle(200, 345, 14, `fill="${p.ink}"`) + waves(24, 368, 252, 2, `stroke="${p.accent}" stroke-width="3"`) }),
  (p) => ({ alt: 'A calm figure gently holding a lion, an infinity sign glowing above her head.',
    art: infinity(150, 118, 1.1, p.fg) + figure(120, 250, 1.05, p.light, p.fg) + circle(210, 320, 30, `fill="${p.fg}"`) + rays(210, 320, 32, 46, 16, `stroke="${p.fg}" stroke-width="4"`) + circle(210, 320, 18, 'fill="#e0a33a"') + path('M 140 300 Q 170 310 192 318', `fill="none" stroke="${p.light}" stroke-width="5"`) + mountains(392, `fill="${p.bg1}" opacity=".5"`) }),
  (p) => ({ alt: 'A cloaked figure on a snowy peak holding a lantern that holds a six-pointed star.',
    art: Array.from({ length: 14 }, (_, i) => circle(40 + ((i * 37) % 220), 100 + ((i * 53) % 120), 1.8, `fill="${p.light}"`)).join('') + path('M 24 392 L 150 190 L 276 392 Z', `fill="${p.light}" opacity=".85"`) + figure(150, 252, 0.9, '#6b7280', p.light) + line(190, 232, 190, 262, `stroke="${p.fg}" stroke-width="3"`) + rect(180, 262, 20, 26, `fill="${p.ink}" stroke="${p.fg}" stroke-width="2"`) + star(190, 275, 8, GOLD(p), 6, 0.5) + circle(190, 275, 30, `fill="${p.fg}" opacity=".18"`) }),
  (p) => ({ alt: 'A great wheel marked with symbols, circled by four small emblems in the corners.',
    art: circle(150, 224, 100, `fill="none" stroke="${p.fg}" stroke-width="6"`) + circle(150, 224, 70, `fill="none" stroke="${p.fg}" stroke-width="3"`) + circle(150, 224, 18, GOLD(p)) + Array.from({ length: 8 }, (_, i) => { const t = (i * Math.PI) / 4; return line(150 + 18 * Math.cos(t), 224 + 18 * Math.sin(t), 150 + 100 * Math.cos(t), 224 + 100 * Math.sin(t), `stroke="${p.fg}" stroke-width="3"`) + circle(150 + 85 * Math.cos(t), 224 + 85 * Math.sin(t), 6, `fill="${p.accent}"`) }).join('') + circle(56, 98, 14, `fill="${p.accent}"`) + circle(244, 98, 14, `fill="${p.light}"`) + circle(56, 350, 14, `fill="${p.light}"`) + circle(244, 350, 14, `fill="${p.accent}"`) }),
  (p) => ({ alt: 'A figure seated between two pillars holding a pair of scales and an upright sword.',
    art: pillar(54, 120, 270, p.fg) + pillar(226, 120, 270, p.fg) + figure(150, 250, 1.1, '#9b2c2c', p.light) + line(150, 120, 150, 330, `stroke="${p.light}" stroke-width="5"`) + poly([[144, 120], [156, 120], [150, 104]], `fill="${p.light}"`) + line(60, 200, 130, 200, `stroke="${p.fg}" stroke-width="3"`) + path('M 60 200 L 50 238 L 90 238 Z', `fill="${p.accent}"`) + path('M 130 200 L 120 238 L 160 238 Z', `fill="${p.accent}"`) }),
  (p) => ({ alt: 'A calm figure hanging upside down from a living tree, a glowing halo around the head.',
    art: rect(60, 130, 180, 12, 'fill="#7c4a1e"') + rect(70, 140, 12, 252, 'fill="#7c4a1e"') + rect(218, 140, 12, 252, 'fill="#7c4a1e"') + line(150, 142, 150, 192, `stroke="${p.light}" stroke-width="3"`) + g('translate(150 296) rotate(180)', figure(0, 0, 1, p.bg2, p.light)) + circle(150, 330, 28, `fill="${p.fg}" opacity=".35"`) + circle(150, 330, 18, `fill="none" stroke="${p.fg}" stroke-width="3"`) }),
  (p) => ({ alt: 'A sun rising between two towers over a river, a flowering branch in the foreground.',
    art: rect(60, 180, 40, 200, `fill="${p.ink}" opacity=".7"`) + rect(200, 180, 40, 200, `fill="${p.ink}" opacity=".7"`) + circle(150, 262, 46, GOLD(p)) + rect(24, 262, 252, 130, `fill="${p.bg1}"`) + rays(150, 262, 52, 78, 14, `stroke="${p.fg}" stroke-width="3"`) + waves(110, 330, 80, 3, `stroke="${p.accent}" stroke-width="3"`) + path('M 20 392 Q 60 340 110 350', `fill="none" stroke="${p.accent}" stroke-width="4"`) + circle(110, 350, 9, `fill="${p.light}"`) + circle(110, 350, 4, GOLD(p)) }),
  (p) => ({ alt: 'An angel pouring water between two cups, one foot on land and one in a pool, a path leading toward a distant sun.',
    art: path('M 70 170 Q 150 70 230 170 Z', `fill="${p.light}" opacity=".8"`) + figure(150, 240, 1.05, p.light, p.fg) + rect(90, 270, 24, 24, `fill="${p.fg}"`) + rect(186, 290, 24, 24, `fill="${p.fg}"`) + path('M 114 276 Q 150 250 186 294', `fill="none" stroke="${p.accent}" stroke-width="4"`) + path('M 40 392 Q 120 350 200 392', `fill="${p.bg1}"`) + waves(40, 372, 100, 2, `stroke="${p.accent}" stroke-width="3"`) + circle(240, 116, 18, GOLD(p)) + rays(240, 116, 22, 32, 10, `stroke="${p.fg}" stroke-width="2"`) }),
  (p) => ({ alt: 'A horned figure on a pedestal above two loosely chained companions, an inverted star overhead.',
    art: star(150, 112, 28, `fill="none" stroke="${p.fg}" stroke-width="3"`) + path('M 120 160 q -22 -34 -4 -52 q 4 28 24 44 Z M 180 160 q 22 -34 4 -52 q -4 28 -24 44 Z', `fill="${p.fg}"`) + figure(150, 238, 1.1, p.ink, '#9b6a6a') + rect(90, 300, 120, 50, `fill="${p.bg1}" stroke="${p.fg}" stroke-width="2"`) + figure(110, 372, 0.4, p.accent, p.light) + figure(190, 372, 0.4, p.accent, p.light) + path('M 126 360 Q 150 332 174 360', `fill="none" stroke="${p.fg}" stroke-width="2" stroke-dasharray="4 4"`) }),
  (p) => ({ alt: 'A tall tower struck by lightning, its crown falling away amid sparks, two small figures tumbling.',
    art: rect(116, 180, 68, 190, `fill="${p.light}" stroke="${p.ink}" stroke-width="2"`) + rect(116, 232, 68, 4, `fill="${p.ink}"`) + rect(116, 292, 68, 4, `fill="${p.ink}"`) + rect(132, 210, 14, 18, `fill="${p.ink}"`) + rect(156, 262, 14, 18, `fill="${p.ink}"`) + g('translate(150 140) rotate(-18)', poly([[-40, 40], [-30, 0], [-15, 22], [0, -6], [15, 22], [30, 0], [40, 40]], `fill="${p.fg}"`)) + poly([[208, 70], [184, 150], [202, 150], [178, 224], [226, 128], [206, 128], [224, 70]], `fill="${p.fg}"`) + Array.from({ length: 9 }, (_, i) => circle(60 + ((i * 53) % 180), 260 + ((i * 37) % 100), 3, `fill="${p.accent}"`)).join('') + figure(72, 260, 0.35, p.accent, p.light) + figure(236, 290, 0.35, p.accent, p.light) + mountains(392, `fill="${p.bg1}" opacity=".7"`) }),
  (p) => ({ alt: 'A large eight-pointed star with seven smaller stars above a kneeling figure pouring water onto land and into a pool.',
    art: star(150, 130, 46, GOLD(p), 8, 0.45) + [[70, 100], [100, 70], [200, 70], [232, 104], [64, 160], [236, 160], [150, 60]].map(([x, y]) => star(x, y, 9, `fill="${p.light}"`)).join('') + figure(120, 290, 0.8, p.bg1, p.light) + path('M 138 300 q 22 20 46 40', `fill="none" stroke="${p.accent}" stroke-width="5"`) + waves(150, 350, 110, 3, `stroke="${p.accent}" stroke-width="3"`) + path('M 24 340 Q 90 320 150 350 L 24 392 Z', `fill="${p.bg1}" opacity=".7"`) }),
  (p) => ({ alt: 'A large moon above a winding path between two towers, a dog and a wolf howling, a crayfish rising from a pool.',
    art: circle(150, 130, 52, GOLD(p)) + crescent(150, 130, 40, `fill="${p.bg1}" opacity=".4"`) + rays(150, 130, 58, 76, 20, `stroke="${p.fg}" stroke-width="2" opacity=".6"`) + rect(40, 230, 36, 130, `fill="${p.ink}"`) + rect(224, 230, 36, 130, `fill="${p.ink}"`) + path('M 150 392 Q 190 340 150 300 Q 120 270 150 240', `fill="none" stroke="${p.light}" stroke-width="10" opacity=".8"`) + poly([[96, 340], [110, 308], [124, 340]], `fill="${p.light}" opacity=".85"`) + poly([[176, 340], [190, 308], [204, 340]], `fill="${p.accent}"`) + waves(90, 372, 120, 1, `stroke="${p.accent}" stroke-width="3"`) + circle(150, 362, 8, 'fill="#c4574a"') }),
  (p) => ({ alt: 'A large radiant sun with alternating straight and wavy rays, sunflowers along a wall below.',
    art: circle(150, 150, 56, GOLD(p)) + circle(150, 150, 42, 'fill="#ffe27a"') + rays(150, 150, 62, 96, 16, `stroke="${p.fg}" stroke-width="4"`) + rect(24, 310, 252, 82, `fill="${p.bg1}" opacity=".7"`) + [50, 100, 150, 200, 250].map((x) => circle(x, 306, 14, 'fill="#f5b21b"') + circle(x, 306, 6, 'fill="#5a3a1a"') + line(x, 320, x, 392, 'stroke="#3d7a3a" stroke-width="3"')).join('') + circle(150, 262, 10, `fill="${p.light}"`) + path('M 120 292 L 150 262 L 180 292 Z', `fill="${p.light}"`) }),
  (p) => ({ alt: 'An angel sounding a long trumpet above clouds, with figures below raising their arms toward it.',
    art: path('M 40 150 Q 60 110 100 130 Q 130 90 170 120 Q 220 100 250 150 Z', `fill="${p.light}" opacity=".9"`) + figure(150, 170, 0.65, p.light, p.fg) + path('M 150 150 L 230 120 L 240 140 Z', `fill="${p.fg}"`) + rays(230, 130, 14, 34, 10, `stroke="${p.fg}" stroke-width="2"`) + [70, 120, 180, 230].map((x) => rect(x - 22, 330, 44, 26, `fill="${p.light}" opacity=".8"`) + figure(x, 308, 0.4, p.accent, p.light) + line(x - 10, 290, x - 18, 266, `stroke="${p.light}" stroke-width="3"`) + line(x + 10, 290, x + 18, 266, `stroke="${p.light}" stroke-width="3"`)).join('') + mountains(392, `fill="${p.bg1}" opacity=".6"`) }),
  (p) => ({ alt: 'A dancing figure within a large laurel wreath, with four small emblems in the corners.',
    art: `<ellipse cx="150" cy="224" rx="84" ry="124" fill="none" stroke="#6fbf73" stroke-width="12"/>` + `<ellipse cx="150" cy="224" rx="84" ry="124" fill="none" stroke="${p.fg}" stroke-width="2" stroke-dasharray="3 9"/>` + figure(150, 226, 1.05, p.accent, p.light) + path('M 120 280 Q 150 250 180 200', `fill="none" stroke="${p.fg}" stroke-width="5"`) + circle(52, 100, 14, `fill="${p.fg}"`) + circle(248, 100, 14, `fill="${p.accent}"`) + circle(52, 350, 14, `fill="${p.light}"`) + circle(248, 350, 14, `fill="${p.fg}"`) + path('M 90 360 Q 150 380 210 360', `fill="none" stroke="${p.fg}" stroke-width="4"`) })]
export const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI']

export function starfield(id: string, p: Pal): string {
  let s = parseInt(createHash('sha256').update(id).digest('hex').slice(0, 8), 16)
  const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x100000000 }
  return Array.from({ length: 16 }, () => circle(30 + next() * 240, 70 + next() * 320, 0.8 + next() * 1.4, `fill="${p.light}" opacity="${f(0.25 + next() * 0.45)}"`)).join('')
}

export function frame(id: string, p: Pal, top: string, title: string, subtitle: string, art: string, alt: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(alt)}">
<title>${esc(alt)}</title>
<defs><linearGradient id="bg-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.bg2}"/><stop offset="1" stop-color="${p.bg1}"/></linearGradient></defs>
${rect(0, 0, W, H, 'rx="16" fill="#f3ead7"')}
${rect(8, 8, W - 16, H - 16, `rx="12" fill="${p.ink}"`)}
${rect(14, 14, W - 28, H - 28, `rx="9" fill="url(#bg-${id})" stroke="${p.fg}" stroke-width="2"`)}
${starfield(id, p)}
<text x="150" y="46" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="22" letter-spacing="4" fill="${p.fg}">${esc(top)}</text>
${line(40, 56, 260, 56, `stroke="${p.fg}" stroke-width="1" opacity=".7"`)}
${art}
${rect(24, 408, 252, 50, `rx="6" fill="${p.ink}" opacity=".85"`)}
<text x="150" y="434" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${title.length > 20 ? 16 : 19}" fill="${p.fg}">${esc(title)}</text>
<text x="150" y="450" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="10" letter-spacing="2" fill="${p.light}" opacity=".8">${esc(subtitle.toUpperCase())}</text>
</svg>
`
}

export function cardSvg(card: Card): { svg: string; alt: string } {
  if (card.arcana === 'major') {
    const p = MAJOR
    const { art, alt } = MAJOR_ART[card.number](p)
    const full = `${card.name}, Major Arcana ${ROMAN[card.number]}. ${alt}`
    return { svg: frame(card.id, p, ROMAN[card.number], card.name, 'Major Arcana', art, full), alt: full }
  }
  const p = PAL[card.suit!]
  const suit = card.suit!
  let art: string, alt: string
  if (card.number === 1) {
    art = path('M 40 150 Q 60 110 100 128 Q 130 92 170 120 Q 220 100 250 150 Q 150 176 40 150 Z', `fill="${p.light}" opacity=".9"`) + rect(140, 134, 20, 60, `fill="${p.light}" opacity=".95"`) + place(suit, p, 150, 270, 1.7)
    alt = `${card.name}: a hand emerging from a cloud offering a single large ${suit.replace(/s$/, '')} symbol.`
  } else if (card.number <= 10) {
    const s = card.number <= 6 ? 0.6 : 0.46
    art = PIPS[card.number].map(([x, y]) => place(suit, p, x, y, s)).join('')
    alt = `${card.name}: ${card.number} ${suit} arranged on a ${suit === 'wands' ? 'warm orange' : suit === 'cups' ? 'teal' : suit === 'swords' ? 'indigo' : 'green'} field.`
  } else {
    art = courtArt(suit, card.rank!, p)
    alt = `${card.name}: a stylized ${card.rank!.toLowerCase()} figure wearing a crown or cap and holding the emblem of ${suit}.`
  }
  const top = card.number <= 10 ? String(card.number === 1 ? 'A' : card.number) : card.rank!.slice(0, 2).toUpperCase()
  return { svg: frame(card.id, p, top, card.name, `Minor Arcana · ${suit}`, art, alt), alt }
}

export function backSvg(): string {
  const p = MAJOR
  const motifs = Array.from({ length: 12 }, (_, i) => { const t = (i * Math.PI) / 6; return line(150 + 30 * Math.cos(t), 240 + 30 * Math.sin(t), 150 + 96 * Math.cos(t), 240 + 96 * Math.sin(t), `stroke="${p.fg}" stroke-width="1.5" opacity=".7"`) }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Card back: a golden star burst on deep violet">
<title>Card back: a golden star burst on deep violet</title>
<defs><radialGradient id="bk" cx=".5" cy=".5" r=".7"><stop offset="0" stop-color="${p.bg2}"/><stop offset="1" stop-color="${p.bg1}"/></radialGradient></defs>
${rect(0, 0, W, H, 'rx="16" fill="#f3ead7"')}${rect(8, 8, W - 16, H - 16, `rx="12" fill="${p.ink}"`)}${rect(14, 14, W - 28, H - 28, `rx="9" fill="url(#bk)" stroke="${p.fg}" stroke-width="2"`)}
${rect(30, 30, W - 60, H - 60, `rx="6" fill="none" stroke="${p.fg}" stroke-width="1" opacity=".6"`)}
${motifsRing()}${motifs}${circle(150, 240, 26, `fill="none" stroke="${p.fg}" stroke-width="2"`)}${star(150, 240, 22, `fill="${p.fg}"`, 8, 0.45)}${crescent(150, 120, 12, `fill="${p.fg}"`)}${crescent(150, 360, 12, `fill="${p.fg}" transform="rotate(180 150 360)"`)}
</svg>
`
}
const motifsRing = () => circle(150, 240, 96, `fill="none" stroke="${MAJOR.fg}" stroke-width="1.5" opacity=".7"`) + circle(150, 240, 80, `fill="none" stroke="${MAJOR.fg}" stroke-width="1" opacity=".5" stroke-dasharray="3 6"`)

export function generateDeck(cards: Card[]): { files: Record<string, string>; manifest: DeckManifest } {
  const files: Record<string, string> = {}
  const manifest: DeckManifest = {
    id: 'arcana-original', name: 'Arcana Original', license: 'original, personal use', author: 'Generated procedurally for Tarot Desktop',
    source: 'scripts/generate-deck.ts', generated: true, partial: false, ext: 'svg', cards: {}, back: { file: 'back.svg', alt: '' }
  }
  for (const c of cards) {
    const { svg, alt } = cardSvg(c)
    files[`${c.id}.svg`] = svg
    manifest.cards[c.id] = { file: `${c.id}.svg`, alt }
  }
  files['back.svg'] = backSvg()
  manifest.back.alt = 'Card back: a golden star burst on deep violet'
  return { files, manifest }
}

async function main() {
  const cards = (JSON.parse(readFileSync('src/data/cards.json', 'utf8')) as unknown[]).map((c) => CardSchema.parse(c))
  const { files, manifest } = generateDeck(cards)
  const dir = 'assets/decks/arcana-original'
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true })
  const sums: Record<string, string> = {}
  for (const [name, svg] of Object.entries(files)) { writeFileSync(join(dir, name), svg); sums[name] = createHash('sha256').update(svg).digest('hex') }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, sha256: sums }, null, 1) + '\n')
  console.log(`Arcana Original: ${Object.keys(files).length} SVG files -> ${dir}`)
  if (process.argv.includes('--raster')) {
    try {
      const sharp = (await import('sharp' as string)).default
      for (const [name, svg] of Object.entries(files)) await sharp(Buffer.from(svg), { density: 192 }).webp({ quality: 88 }).toFile(join(dir, name.replace(/\.svg$/, '.webp')))
      console.log('WebP exports written')
    } catch { console.warn('sharp not installed; skipped raster export (npm i -D sharp)') }
  }
}
if (process.argv[1]?.endsWith('generate-deck.ts')) main()
