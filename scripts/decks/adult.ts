/**
 * Adult (18+) decks. Stylized and non-explicit: abstract silhouettes of two adults, symbols and ornament.
 * Original procedural art. Shown only when a profile enables adult content.
 */
import { createHash } from 'node:crypto'
import { H, W, circle, crescent, f, g, infinity, line, path, poly, rect, star, starPts, rays, waves, type Pal } from '../generate-deck'
import type { Card } from '../../shared/schemas'
import type { Theme } from './theme'

const rad = (d: number) => (d * Math.PI) / 180
const dir = (a: number): [number, number] => [Math.sin(rad(a)), Math.cos(rad(a))] // 0 = down, 90 = right, 180 = up

interface Fig { x: number; y: number; col: string; lean?: number; tilt?: number; armL?: [number, number]; armR?: [number, number]; legL?: [number, number]; legR?: [number, number]; rot?: number }
interface Joints { head: [number, number]; neck: [number, number]; hip: [number, number]; handL: [number, number]; handR: [number, number] }

function fig(F: Fig): { svg: string; j: Joints } {
  const hip: [number, number] = [F.x, F.y]
  const lean = F.lean ?? 0, tilt = F.tilt ?? 0, T = 44
  const add = (p: [number, number], a: number, len: number): [number, number] => { const d = dir(a); return [p[0] + d[0] * len, p[1] + d[1] * len] }
  const neck = add(hip, 180 + lean, T), head = add(neck, 180 + lean + tilt, 15)
  const aL = F.armL ?? [-15, -8], aR = F.armR ?? [15, 8], lL = F.legL ?? [-6, -2], lR = F.legR ?? [6, 2]
  const eL = add(neck, aL[0], 26), hL = add(eL, aL[1], 24), eR = add(neck, aR[0], 26), hR = add(eR, aR[1], 24)
  const kL = add(hip, lL[0], 30), fL = add(kL, lL[1], 30), kR = add(hip, lR[0], 30), fR = add(kR, lR[1], 30)
  const rot = F.rot ?? 0
  const R = (p: [number, number]): [number, number] => { const dx = p[0] - hip[0], dy = p[1] - hip[1]; return [hip[0] + dx * Math.cos(rad(rot)) - dy * Math.sin(rad(rot)), hip[1] + dx * Math.sin(rad(rot)) + dy * Math.cos(rad(rot))] }
  const P = { neck: R(neck), head: R(head), eL: R(eL), hL: R(hL), eR: R(eR), hR: R(hR), kL: R(kL), fL: R(fL), kR: R(kR), fR: R(fR) }
  const st = `stroke="${F.col}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none"`
  const pl = (pts: [number, number][]) => `<polyline points="${pts.map((q) => `${f(q[0])},${f(q[1])}`).join(' ')}" ${st}/>`
  const svg = pl([hip, P.neck]) + pl([P.neck, P.eL, P.hL]) + pl([P.neck, P.eR, P.hR]) + pl([hip, P.kL, P.fL]) + pl([hip, P.kR, P.fR]) + circle(P.head[0], P.head[1], 10.5, `fill="${F.col}"`)
  return { svg, j: { head: P.head, neck: P.neck, hip, handL: P.hL, handR: P.hR } }
}

interface Pose { name: string; A: Omit<Fig, 'col'>; B: Omit<Fig, 'col'>; ground?: boolean; pillow?: boolean }
export const POSES: Pose[] = [
  { name: 'standing in a close embrace', A: { x: 128, y: 330, lean: 12, armR: [75, 100], armL: [-30, -40] }, B: { x: 172, y: 330, lean: -12, armL: [-75, -100], armR: [30, 40] }, ground: true },
  { name: 'seated face to face, wrapped in each other’s arms', A: { x: 132, y: 338, lean: 6, legL: [-88, 70], legR: [-70, 60], armR: [70, 100] }, B: { x: 168, y: 338, lean: -6, legR: [88, -70], legL: [70, -60], armL: [-70, -100] }, ground: true },
  { name: 'dancing, one partner leaning back in a gentle dip', A: { x: 128, y: 330, lean: 4, legL: [-10, -6], legR: [14, 8], armR: [90, 115] }, B: { x: 172, y: 330, rot: 38, lean: 0, armL: [-60, -95], armR: [40, 60], legL: [-4, -2], legR: [6, 3] } },
  { name: 'lying close together, side by side', A: { x: 100, y: 322, rot: 90, armR: [20, 40], legL: [-4, -2] }, B: { x: 108, y: 348, rot: 90, armL: [-20, -40], legR: [4, 2] }, pillow: true },
  { name: 'kneeling face to face, foreheads together', A: { x: 130, y: 346, lean: 10, legL: [0, -90], legR: [8, -90], armR: [80, 110] }, B: { x: 170, y: 346, lean: -10, legR: [0, 90], legL: [-8, 90], armL: [-80, -110] }, ground: true },
  { name: 'seated back to back, leaning on each other', A: { x: 138, y: 340, lean: 8, legL: [-80, -5], legR: [-60, 0], armL: [-40, -70], armR: [20, 10] }, B: { x: 162, y: 340, lean: -8, legR: [80, 5], legL: [60, 0], armR: [40, 70], armL: [-20, -10] }, ground: true }
]
const poseOf = (id: string) => createHash('sha256').update(id).digest()[0] % POSES.length

export interface SceneStyle { colA: string; colB: string; halo: string; ground: string; props?: (poseIdx: number, A: Joints, B: Joints, p: Pal) => string; back?: (p: Pal) => string }
function scene(idx: number, s: SceneStyle, p: Pal): string {
  const pose = POSES[idx]
  const B = fig({ ...pose.B, col: s.colB }), A = fig({ ...pose.A, col: s.colA })
  return (s.back?.(p) ?? '') + circle(150, 312, 84, `fill="${s.halo}" opacity=".18"`) + circle(150, 312, 66, `fill="none" stroke="${s.halo}" stroke-width="1.5" opacity=".5"`)
    + (pose.ground ? line(64, 396, 236, 396, `stroke="${s.ground}" stroke-width="3" stroke-linecap="round" opacity=".7"`) : '')
    + (pose.pillow ? `<ellipse cx="86" cy="334" rx="22" ry="12" fill="${s.halo}" opacity=".45"/>` : '')
    + B.svg + A.svg + (s.props?.(idx, A.j, B.j, p) ?? '')
}

// ---------- emblems ----------
const GLYPH_NAMES = ['feather leap', 'infinity', 'crescent', 'Venus sign', 'crown', 'crossed keys', 'linked rings', 'wheel', 'radiant ring', 'lantern', 'turning wheel', 'scales', 'inverted figure', 'rose', 'two cups', 'horned star', 'lightning', 'star', 'moon', 'sun', 'trumpet', 'wreath']
function glyph(n: number, p: Pal): string {
  const S = `stroke="${p.fg}" stroke-width="3" fill="none" stroke-linecap="round"`
  switch (n) {
    case 0: return path('M -34 22 Q -2 -44 34 -12', S) + circle(34, -12, 6, `fill="${p.accent}"`)
    case 1: return infinity(0, 0, 1.4, p.fg)
    case 2: return crescent(0, 0, 30, `fill="${p.fg}"`) + circle(20, -14, 4, `fill="${p.accent}"`)
    case 3: return circle(0, -10, 16, S) + line(0, 6, 0, 36, S) + line(-10, 22, 10, 22, S)
    case 4: return poly([[-30, 16], [-30, -14], [-15, 2], [0, -24], [15, 2], [30, -14], [30, 16]], `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`)
    case 5: return line(-24, -26, 24, 26, S) + line(24, -26, -24, 26, S) + circle(-24, -26, 7, S) + circle(24, -26, 7, S)
    case 6: return circle(-12, 0, 20, S) + circle(12, 0, 20, `stroke="${p.accent}" stroke-width="3" fill="none"`)
    case 7: return circle(0, 0, 26, S) + rays(0, 0, 4, 26, 8, `stroke="${p.fg}" stroke-width="2"`) + poly([[30, -8], [44, 0], [30, 8]], `fill="${p.accent}"`)
    case 8: return circle(0, 0, 16, `fill="${p.fg}"`) + rays(0, 0, 22, 36, 14, `stroke="${p.fg}" stroke-width="3"`)
    case 9: return rect(-14, -8, 28, 36, `fill="none" stroke="${p.fg}" stroke-width="3"`) + poly([[-18, -8], [0, -26], [18, -8]], `fill="${p.fg}"`) + star(0, 10, 8, `fill="${p.accent}"`, 4, 0.5)
    case 10: return circle(0, 0, 30, S) + circle(0, 0, 8, `fill="${p.fg}"`) + rays(0, 0, 8, 30, 8, `stroke="${p.fg}" stroke-width="2"`)
    case 11: return line(0, -30, 0, 30, S) + line(-30, -18, 30, -18, S) + path('M -30 -18 L -40 6 L -20 6 Z', `fill="${p.accent}"`) + path('M 30 -18 L 20 6 L 40 6 Z', `fill="${p.accent}"`)
    case 12: return poly([[-22, -18], [22, -18], [0, 26]], `fill="none" stroke="${p.fg}" stroke-width="3"`) + circle(0, 34, 7, `fill="${p.fg}"`)
    case 13: return [0, 72, 144, 216, 288].map((a) => path('M 0 0 C 14 -8 14 -30 0 -38 C -14 -30 -14 -8 0 0 Z', `transform="rotate(${a}) scale(.9)" fill="${p.accent}" stroke="${p.ink}" stroke-width="1.5"`)).join('') + circle(0, 0, 5, `fill="${p.fg}"`)
    case 14: return poly([[-34, -20], [-14, -20], [-18, 2], [-30, 2]], `fill="${p.fg}"`) + poly([[14, 6], [34, 6], [30, 28], [18, 28]], `fill="${p.fg}"`) + path('M -14 -16 Q 10 -22 22 6', `stroke="${p.accent}" stroke-width="3" fill="none"`)
    case 15: return path('M -26 -24 Q -34 -42 -18 -40 M 26 -24 Q 34 -42 18 -40', S) + poly(starPts(0, 6, 26, 5, 0.4, 90), `fill="none" stroke="${p.fg}" stroke-width="3"`)
    case 16: return poly([[6, -38], [-14, 2], [0, 2], [-8, 38], [18, -8], [4, -8]], `fill="${p.fg}"`)
    case 17: return star(0, 0, 38, `fill="${p.fg}"`, 8, 0.45)
    case 18: return crescent(0, 0, 38, `fill="${p.fg}"`) + [[22, -20], [26, 8], [18, 26]].map(([x, y]) => circle(x, y, 2.5, `fill="${p.light}"`)).join('')
    case 19: return circle(0, 0, 18, `fill="${p.fg}"`) + rays(0, 0, 24, 38, 16, `stroke="${p.fg}" stroke-width="3"`)
    case 20: return poly([[-34, 14], [-34, 4], [30, -20], [30, 38]], `fill="${p.fg}"`) + rays(30, 8, 14, 28, 6, `stroke="${p.accent}" stroke-width="2"`)
    default: return `<ellipse cx="0" cy="0" rx="28" ry="38" fill="none" stroke="${p.fg}" stroke-width="5"/>` + `<ellipse cx="0" cy="0" rx="28" ry="38" fill="none" stroke="${p.accent}" stroke-width="1.5" stroke-dasharray="3 7"/>`
  }
}
const RANK_CROWN: Record<string, number> = { Page: 3, Knight: 4, Queen: 5, King: 7 }
function emblemZone(card: Card, p: Pal, motif: Theme['motif']): { svg: string; name: string } {
  if (card.arcana === 'major') return { svg: g('translate(150 128) scale(1.15)', glyph(card.number, p)), name: GLYPH_NAMES[card.number] }
  const suit = card.suit!
  if (card.number === 1) return { svg: g('translate(150 128) scale(.8)', motif(suit, p)), name: `single ${suit} emblem` }
  if (card.number <= 10) {
    const L: Record<number, [number, number][]> = { 2: [[120, 128], [180, 128]], 3: [[100, 128], [150, 128], [200, 128]], 4: [[110, 106], [190, 106], [110, 150], [190, 150]], 5: [[100, 106], [200, 106], [150, 128], [100, 150], [200, 150]], 6: [[100, 106], [150, 106], [200, 106], [100, 150], [150, 150], [200, 150]], 7: [[90, 106], [130, 106], [170, 106], [210, 106], [105, 150], [150, 150], [195, 150]], 8: [[90, 106], [130, 106], [170, 106], [210, 106], [90, 150], [130, 150], [170, 150], [210, 150]], 9: [[82, 106], [116, 106], [150, 106], [184, 106], [218, 106], [100, 150], [134, 150], [168, 150], [202, 150]], 10: [[82, 106], [116, 106], [150, 106], [184, 106], [218, 106], [82, 150], [116, 150], [150, 150], [184, 150], [218, 150]] }
    const sc = card.number <= 3 ? 0.42 : card.number <= 6 ? 0.34 : 0.27
    return { svg: L[card.number].map(([x, y]) => g(`translate(${x} ${y}) scale(${sc})`, motif(suit, p))).join(''), name: `${card.number} ${suit} emblems` }
  }
  const pts = RANK_CROWN[card.rank!]
  const crown = poly([[-34, 14], ...Array.from({ length: pts }, (_, i) => [-34 + (68 * (i + 0.5)) / pts, i % 2 ? -10 : -26] as [number, number]), [34, 14]], `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`)
  return { svg: g('translate(110 130)', crown) + g('translate(190 128) scale(.6)', motif(suit, p)), name: `${card.rank!.toLowerCase()} crown and ${suit} emblem` }
}

function adultArt(style: SceneStyle, motif: Theme['motif'], label: string) {
  return (card: Card, p: Pal) => {
    const pose = poseOf(card.id); const e = emblemZone(card, p, motif)
    return { art: e.svg + scene(pose, style, p), alt: `${card.name}: stylized silhouettes of two adults ${POSES[pose].name}, with ${e.name} above. ${label}, 18+.` }
  }
}
const SERIF = "Georgia, 'Times New Roman', serif"
const lattice = (p: Pal, step = 26, o = 0.07) => Array.from({ length: 16 }, (_, i) => line(0, 60 + i * step, 300, 60 + i * step - 120, `stroke="${p.fg}" stroke-width="1" opacity="${o}"`) + line(0, 60 + i * step - 120, 300, 60 + i * step, `stroke="${p.fg}" stroke-width="1" opacity="${o}"`)).join('')
const back = (p: Pal, inner: string, label: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}"><title>${label}</title>${rect(0, 0, W, H, 'rx="16" fill="#efe6d2"')}${rect(8, 8, W - 16, H - 16, `rx="12" fill="${p.ink}"`)}${rect(14, 14, W - 28, H - 28, `rx="9" fill="${p.bg1}" stroke="${p.fg}" stroke-width="2"`)}${inner}</svg>\n`
const mk = (p: Pal, suits: Record<string, Pal>) => ({ major: p, suits })
const uniform = (p: Pal, bgs: [string, string][]): Record<string, Pal> => Object.fromEntries(['wands', 'cups', 'swords', 'pentacles'].map((s, i) => [s, { ...p, bg1: bgs[i][0], bg2: bgs[i][1] }]))

// ---------- 1. Kama Sutra miniatures ----------
const ks: Pal = { bg1: '#3a0d1a', bg2: '#b8452a', fg: '#f4c95d', accent: '#7fd1c7', ink: '#1d0610', light: '#fff1d6' }
const ksStyle: SceneStyle = { colA: '#f4c95d', colB: '#7fd1c7', halo: '#ffe9a8', ground: '#f4c95d' }
const ksMotif: Theme['motif'] = (suit, p) => {
  if (suit === 'wands') return path('M 0 56 Q 14 10 0 -30', `stroke="#3a7a3a" stroke-width="4" fill="none"`) + `<ellipse cx="0" cy="-38" rx="16" ry="26" fill="${p.accent}" stroke="${p.ink}" stroke-width="2"/>` + `<ellipse cx="0" cy="-38" rx="9" ry="14" fill="#2a4aa0"/>` + circle(0, -38, 5, `fill="${p.fg}"`)
  if (suit === 'cups') return [-50, -25, 0, 25, 50].map((a) => path('M 0 0 C 12 -8 12 -28 0 -42 C -12 -28 -12 -8 0 0 Z', `transform="translate(0 20) rotate(${a})" fill="${p.light}" stroke="${p.ink}" stroke-width="1.5"`)).join('') + rect(-16, 18, 32, 8, `rx="4" fill="${p.fg}"`)
  if (suit === 'swords') return poly([[0, -58], [8, -24], [0, 30], [-8, -24]], `fill="${p.light}" stroke="${p.ink}" stroke-width="1.5"`) + rect(-20, 30, 40, 6, `fill="${p.fg}"`) + rect(-3, 36, 6, 20, `fill="${p.fg}"`)
  return circle(0, 0, 30, `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`) + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => path('M 0 0 C 6 -6 6 -18 0 -24 C -6 -18 -6 -6 0 0 Z', `transform="rotate(${a}) translate(0 -4)" fill="${p.accent}" stroke="${p.ink}" stroke-width="1"`)).join('') + circle(0, 0, 6, `fill="${p.ink}"`)
}
export const kamaSutra: Theme = {
  id: 'kama-sutra-miniatures', name: 'Kama Sutra Miniatures', adult: true, font: SERIF, summary: 'Indian-miniature palette, arches and lotus; stylized couples.',
  ...mk(ks, uniform(ks, [['#4a1005', '#c8561a'], ['#0e1a4a', '#3a52b8'], ['#04303a', '#1a8a94'], ['#10331a', '#3a8a4a']])), motif: ksMotif,
  bg: (_i, p) => lattice(p), footer: (c) => `${c.arcana === 'major' ? 'Major' : 'Minor'} Arcana · Kama Sutra · 18+`,
  ornament: (p) => path('M 40 398 V 250 C 40 200 70 190 90 180 C 110 170 120 150 150 140 C 180 150 190 170 210 180 C 230 190 260 200 260 250 V 398', `fill="none" stroke="${p.fg}" stroke-width="2" opacity=".75"`) + Array.from({ length: 9 }, (_, i) => circle(48 + i * 25.5, 398, 2.5, `fill="${p.fg}" opacity=".8"`)).join(''),
  customArt: adultArt(ksStyle, ksMotif, 'Kama Sutra Miniatures deck'),
  back: () => back(ks, Array.from({ length: 8 }, (_, i) => path('M 0 0 C 18 -12 18 -48 0 -64 C -18 -48 -18 -12 0 0 Z', `transform="translate(150 240) rotate(${i * 45})" fill="${i % 2 ? ks.accent : ks.fg}" opacity=".85" stroke="${ks.ink}" stroke-width="1.5"`)).join('') + circle(150, 240, 14, `fill="${ks.ink}" stroke="${ks.fg}" stroke-width="2"`) + circle(150, 240, 100, `fill="none" stroke="${ks.fg}" stroke-width="1.5" stroke-dasharray="4 8"`), 'Card back: a gold and teal lotus mandala on deep red')
}

// ---------- 2. Rope & Key (BDSM, consent-centered) ----------
const bd: Pal = { bg1: '#0b0b0e', bg2: '#2a0a12', fg: '#d8d8e0', accent: '#c0152f', ink: '#050507', light: '#f2f2f5' }
const bdStyle: SceneStyle = {
  colA: '#d8d8e0', colB: '#c0152f', halo: '#c0152f', ground: '#d8d8e0',
  props: (idx, A, B, p) => {
    const collar = path(`M ${f(B.neck[0] - 8)} ${f(B.neck[1] - 1)} Q ${f(B.neck[0])} ${f(B.neck[1] + 7)} ${f(B.neck[0] + 8)} ${f(B.neck[1] - 1)}`, `stroke="${p.light}" stroke-width="3" fill="none"`) + circle(B.neck[0], B.neck[1] + 5, 2.6, `fill="none" stroke="${p.light}" stroke-width="1.5"`)
    const leash = path(`M ${f(A.handR[0])} ${f(A.handR[1])} Q ${f((A.handR[0] + B.neck[0]) / 2)} ${f(Math.max(A.handR[1], B.neck[1]) + 22)} ${f(B.neck[0])} ${f(B.neck[1] + 5)}`, `stroke="${p.light}" stroke-width="1.8" fill="none" stroke-dasharray="5 3"`)
    const band = idx % 2 === 0 ? rect(B.head[0] - 11, B.head[1] - 4, 22, 6, `rx="2" fill="${p.ink}" stroke="${p.light}" stroke-width="1"`) : ''
    const rope = idx % 2 ? [B.handL, B.handR].map((h) => circle(h[0], h[1], 6, `fill="none" stroke="${p.light}" stroke-width="2.5" stroke-dasharray="3 2"`)).join('') : ''
    return collar + leash + band + rope
  },
  back: (p) => rect(30, 66, 240, 332, `rx="6" fill="none" stroke="${p.fg}" stroke-width="1.5" stroke-dasharray="6 5" opacity=".35"`)
}
const bdMotif: Theme['motif'] = (suit, p) => {
  if (suit === 'wands') return path('M 0 52 L 0 -30', `stroke="${p.fg}" stroke-width="5" stroke-linecap="round"`) + path('M 0 -30 Q 14 -50 0 -60 Q -14 -50 0 -30', `fill="${p.accent}" stroke="${p.ink}" stroke-width="1.5"`) + rect(-5, 36, 10, 20, `rx="3" fill="${p.ink}" stroke="${p.fg}" stroke-width="1.5"`)
  if (suit === 'cups') return `<ellipse cx="0" cy="0" rx="32" ry="14" fill="none" stroke="${p.fg}" stroke-width="9"/>` + [-24, -12, 0, 12, 24].map((x) => circle(x, x * x > 400 ? 3 : 8, 2.6, `fill="${p.accent}"`)).join('') + circle(0, 22, 9, `fill="none" stroke="${p.fg}" stroke-width="4"`)
  if (suit === 'swords') return circle(-16, 0, 18, `fill="none" stroke="${p.fg}" stroke-width="6"`) + circle(16, 0, 18, `fill="none" stroke="${p.fg}" stroke-width="6"`) + rect(-6, -4, 12, 8, `fill="${p.accent}"`) + rect(-24, -34, 8, 16, `rx="3" fill="${p.fg}"`) + rect(16, -34, 8, 16, `rx="3" fill="${p.fg}"`)
  return [0, 120, 240].map((a) => `<ellipse cx="0" cy="-16" rx="14" ry="26" transform="rotate(${a})" fill="none" stroke="${p.fg}" stroke-width="5"/>`).join('') + circle(0, 0, 7, `fill="${p.accent}"`)
}
export const ropeAndKey: Theme = {
  id: 'rope-and-key', name: 'Rope and Key', adult: true, font: "'Futura', 'Helvetica Neue', Arial, sans-serif", summary: 'Leather, rope and steel in black and crimson. Trust, negotiation and consent.',
  ...mk(bd, uniform(bd, [['#1a0508', '#5a0f1e'], ['#14081c', '#40185a'], ['#0a1016', '#2a3a4a'], ['#180c08', '#4a2418']])), motif: bdMotif,
  bg: (_i, p) => lattice(p, 18, 0.05), footer: () => 'SAFE · SANE · CONSENSUAL · 18+',
  ornament: (p) => rect(22, 22, 256, 436, `rx="6" fill="none" stroke="${p.fg}" stroke-width="1.5" stroke-dasharray="7 5" opacity=".7"`) + [[24, 24], [276, 24], [24, 456], [276, 456]].map(([x, y]) => circle(x, y, 4, `fill="${p.fg}"`)).join(''),
  customArt: adultArt(bdStyle, bdMotif, 'Rope and Key deck, consensual power exchange'),
  back: () => back(bd, [0, 1, 2, 3].map((i) => `<ellipse cx="150" cy="240" rx="${30 + i * 18}" ry="${12 + i * 7}" transform="rotate(${i * 45 - 20} 150 240)" fill="none" stroke="${i % 2 ? bd.accent : bd.fg}" stroke-width="4" opacity=".85"/>`).join('') + circle(150, 240, 8, `fill="${bd.accent}"`) + `<text x="150" y="420" text-anchor="middle" font-family="Arial" font-size="10" letter-spacing="3" fill="${bd.fg}">SAFE · SANE · CONSENSUAL</text>`, 'Card back: interlocking crimson and silver rope loops on black')
}

// ---------- 3. Sacred Union (Tantra) ----------
const tn: Pal = { bg1: '#1b0a3a', bg2: '#5b2a9a', fg: '#ffd27a', accent: '#ff8fd0', ink: '#0d0420', light: '#fff0ff' }
const CHAKRA = ['#e53935', '#fb8c00', '#fdd835', '#43a047', '#29b6f6', '#5c6bc0', '#ab47bc']
const tnStyle: SceneStyle = { colA: '#ffd27a', colB: '#ff8fd0', halo: '#c9a0ff', ground: '#ffd27a', back: (p) => [96, 80, 64].map((r, i) => circle(150, 312, r, `fill="none" stroke="${CHAKRA[(i * 2) % 7]}" stroke-width="2" opacity=".45"`)).join('') }
const tnMotif: Theme['motif'] = (suit, p) => {
  if (suit === 'wands') return path('M 0 40 C -30 10 10 -10 -4 -40 C 20 -20 30 10 0 40 Z', `fill="${p.accent}" stroke="${p.ink}" stroke-width="1.5"`) + path('M 0 36 C -12 14 6 4 0 -14 C 10 0 14 16 0 36 Z', `fill="${p.fg}"`)
  if (suit === 'cups') return [0, 40, -40, 80, -80].map((a) => path('M 0 0 C 8 -10 8 -32 0 -44 C -8 -32 -8 -10 0 0 Z', `transform="translate(0 16) rotate(${a})" fill="${p.light}" stroke="${p.ink}" stroke-width="1.5"`)).join('') + circle(0, 16, 6, `fill="${p.fg}"`)
  if (suit === 'swords') return poly([[0, -58], [8, -30], [0, -8], [-8, -30]], `fill="${p.fg}"`) + rect(-4, -8, 8, 22, `fill="${p.light}"`) + poly([[0, 58], [8, 30], [0, 8], [-8, 30]], `fill="${p.fg}"`) + circle(0, 0, 9, `fill="none" stroke="${p.accent}" stroke-width="3"`)
  return circle(0, 0, 30, `fill="${p.light}" stroke="${p.ink}" stroke-width="2"`) + path('M 0 -30 A 30 30 0 0 1 0 30 A 15 15 0 0 1 0 0 A 15 15 0 0 0 0 -30', `fill="${p.ink}"`) + circle(0, -15, 4, `fill="${p.light}"`) + circle(0, 15, 4, `fill="${p.ink}"`)
}
export const sacredUnion: Theme = {
  id: 'sacred-union', name: 'Sacred Union', adult: true, font: SERIF, summary: 'Tantra-inspired: chakra colors, auras and lotus; couples in quiet union.',
  ...mk(tn, uniform(tn, [['#3a0a2a', '#9a2a6a'], ['#0a1a4a', '#2a4ab0'], ['#12123a', '#5a4ab8'], ['#0a2a2a', '#1a7a6a']])), motif: tnMotif,
  bg: (_i, p) => Array.from({ length: 5 }, (_, i) => circle(150, 312, 40 + i * 34, `fill="none" stroke="${p.fg}" stroke-width="1" opacity="${0.12 - i * 0.015}"`)).join(''),
  footer: (c) => `${c.arcana === 'major' ? 'Major' : 'Minor'} Arcana · Sacred Union · 18+`,
  ornament: () => CHAKRA.map((c, i) => circle(27, 380 - i * 44, 5, `fill="${c}" opacity=".9"`)).join('') + CHAKRA.map((c, i) => circle(273, 380 - i * 44, 5, `fill="${c}" opacity=".9"`)).join(''),
  customArt: adultArt(tnStyle, tnMotif, 'Sacred Union deck'),
  back: () => back(tn, [0, 1, 2, 3, 4, 5, 6].map((i) => circle(150, 240, 20 + i * 14, `fill="none" stroke="${CHAKRA[i]}" stroke-width="3" opacity=".9"`)).join('') + Array.from({ length: 12 }, (_, i) => path('M 0 0 C 8 -10 8 -28 0 -38 C -8 -28 -8 -10 0 0 Z', `transform="translate(150 240) rotate(${i * 30}) translate(0 -126)" fill="${tn.fg}" opacity=".85"`)).join('') + circle(150, 240, 8, `fill="${tn.fg}"`), 'Card back: seven chakra-colored rings around a gold lotus')
}

// ---------- 4. Velvet Noir (burlesque) ----------
const vn: Pal = { bg1: '#1a0508', bg2: '#5a0f1e', fg: '#e8cf9b', accent: '#ff4d6d', ink: '#0a0204', light: '#fff3e6' }
const vnStyle: SceneStyle = { colA: '#e8cf9b', colB: '#ff4d6d', halo: '#ffe9c0', ground: '#e8cf9b', back: () => poly([[150, 66], [60, 396], [240, 396]], `fill="#ffe9c0" opacity=".08"`) }
const vnMotif: Theme['motif'] = (suit, p) => {
  if (suit === 'wands') return Array.from({ length: 7 }, (_, i) => path(`M 0 44 Q ${(i - 3) * 14} 0 ${(i - 3) * 20} -44`, `stroke="${i % 2 ? p.accent : p.fg}" stroke-width="5" fill="none" stroke-linecap="round"`)).join('') + rect(-4, 40, 8, 18, `rx="3" fill="${p.light}"`)
  if (suit === 'cups') return path('M -30 -30 L 30 -30 Q 28 4 0 6 Q -28 4 -30 -30 Z', `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`) + rect(-2.5, 6, 5, 28, `fill="${p.fg}"`) + rect(-18, 34, 36, 5, `rx="2" fill="${p.fg}"`) + [-14, 0, 14].map((x, i) => circle(x, -40 - (i % 2) * 8, 4, `fill="${p.light}" opacity=".8"`)).join('')
  if (suit === 'swords') return path('M -40 -6 Q -40 -26 -14 -22 Q 0 -18 14 -22 Q 40 -26 40 -6 Q 40 14 16 12 Q 8 10 0 14 Q -8 10 -16 12 Q -40 14 -40 -6 Z', `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`) + `<ellipse cx="-20" cy="-4" rx="9" ry="6" fill="${p.ink}"/><ellipse cx="20" cy="-4" rx="9" ry="6" fill="${p.ink}"/>` + line(-40, -6, -54, -14, `stroke="${p.accent}" stroke-width="3"`) + line(40, -6, 54, -14, `stroke="${p.accent}" stroke-width="3"`)
  return circle(0, 0, 32, `fill="none" stroke="${p.fg}" stroke-width="3" stroke-dasharray="1 0"`) + Array.from({ length: 12 }, (_, i) => circle(32 * Math.cos((i / 12) * 6.283), 32 * Math.sin((i / 12) * 6.283), 6, `fill="${p.light}" stroke="${p.fg}" stroke-width="1"`)).join('') + circle(0, 32, 9, `fill="${p.accent}" stroke="${p.fg}" stroke-width="2"`)
}
export const velvetNoir: Theme = {
  id: 'velvet-noir', name: 'Velvet Noir', adult: true, font: "'Didot', Georgia, serif", summary: 'Burlesque cabaret: curtains, spotlight, feathers and champagne gold.',
  ...mk(vn, uniform(vn, [['#240808', '#7a1a1a'], ['#2a1a05', '#8a5a14'], ['#0a0a10', '#2a2a3a'], ['#2a0a18', '#8a2a50']])), motif: vnMotif,
  bg: () => '', footer: (c) => `${c.arcana === 'major' ? 'Major' : 'Minor'} Arcana · Velvet Noir · 18+`,
  ornament: (p) => path('M 14 14 Q 60 40 50 120 Q 40 60 14 60 Z', `fill="${p.accent}" opacity=".55"`) + path('M 286 14 Q 240 40 250 120 Q 260 60 286 60 Z', `fill="${p.accent}" opacity=".55"`) + path('M 14 14 H 286', `stroke="${p.fg}" stroke-width="3"`) + Array.from({ length: 13 }, (_, i) => circle(26 + i * 20.5, 18, 2, `fill="${p.fg}"`)).join(''),
  customArt: adultArt(vnStyle, vnMotif, 'Velvet Noir burlesque deck'),
  back: () => back(vn, path('M 14 14 Q 80 70 70 200 Q 60 90 14 90 Z', `fill="${vn.accent}" opacity=".6"`) + path('M 286 14 Q 220 70 230 200 Q 240 90 286 90 Z', `fill="${vn.accent}" opacity=".6"`) + poly([[150, 60], [70, 440], [230, 440]], `fill="#ffe9c0" opacity=".08"`) + g("translate(150 250) scale(1.4)", vnMotif("swords", vn)), 'Card back: a gold domino mask under a spotlight between red curtains')
}
export const ADULT_THEMES: Theme[] = [kamaSutra, ropeAndKey, sacredUnion, velvetNoir]
export { waves }
