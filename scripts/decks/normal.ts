import { circle, g, line, path, poly, rect, star, H, W } from '../generate-deck'
import type { Pal } from '../generate-deck'
import type { Theme } from './theme'

const SERIF = "Georgia, 'Times New Roman', serif"
const leaf = (x: number, y: number, r: number, rot: number, c: string, o = 0.7) => path('M 0 0 C 6 -8 6 -20 0 -28 C -6 -20 -6 -8 0 0 Z', `transform="translate(${x} ${y}) rotate(${rot}) scale(${r})" fill="${c}" opacity="${o}"`)

// ---------- Botanical Garden ----------
const bot: Pal = { bg1: '#0f2a1d', bg2: '#2f6b4a', fg: '#f2e7c9', accent: '#e9a6a6', ink: '#07140d', light: '#fbf6e6' }
export const botanical: Theme = {
  id: 'botanical-garden', name: 'Botanical Garden', adult: false, font: SERIF, summary: 'Leaves, blooms and thistle on deep green.',
  major: bot,
  suits: {
    wands: { bg1: '#2a2a0c', bg2: '#6f7a24', fg: '#f6efc0', accent: '#d6e58a', ink: '#12130a', light: '#fbf8e2' },
    cups: { bg1: '#3a1230', bg2: '#9a3f78', fg: '#ffe3ef', accent: '#ffb3d0', ink: '#1c0816', light: '#fff0f6' },
    swords: { bg1: '#1a2a3a', bg2: '#4f7f9f', fg: '#e8f3fa', accent: '#bfd9ea', ink: '#0b141c', light: '#f4fafe' },
    pentacles: { bg1: '#3a2410', bg2: '#8a5a22', fg: '#fde9b8', accent: '#f2c26b', ink: '#1c1006', light: '#fff6e2' }
  },
  motif: (suit, p) => {
    if (suit === 'wands') return path('M 0 56 L 0 -50', `stroke="#5a3a1a" stroke-width="5" fill="none"`) + [-36, -18, 0, 18, 36].map((y, i) => leaf(0, y, 0.9, i % 2 ? 60 : -60, p.accent, 0.95)).join('') + leaf(0, -58, 1, 0, p.fg, 1)
    if (suit === 'cups') return path('M 0 40 L 0 6', `stroke="${p.accent}" stroke-width="5"`) + [0, 72, 144, 216, 288].map((a) => path('M 0 0 C 14 -10 14 -34 0 -46 C -14 -34 -14 -10 0 0 Z', `transform="translate(0 6) rotate(${a}) scale(.8)" fill="${p.fg}" stroke="${p.ink}" stroke-width="1.5"`)).join('').replace(/rotate\((\d+)\)/g, (_m, a) => `rotate(${Number(a) - 0})`) + leaf(-18, 34, 0.9, -50, '#7fbf7a', 1) + leaf(18, 34, 0.9, 50, '#7fbf7a', 1)
    if (suit === 'swords') return path('M 0 -58 C 12 -30 12 10 0 36 C -12 10 -12 -30 0 -58 Z', `fill="${p.fg}" stroke="${p.ink}" stroke-width="1.5"`) + line(0, -52, 0, 30, `stroke="${p.ink}" stroke-width="1" opacity=".4"`) + rect(-16, 36, 32, 5, `fill="${p.accent}"`) + rect(-3, 41, 6, 16, `fill="#6b4a2a"`) + [-12, 0, 12].map((x) => circle(x, 50, 0, '')).join('') + leaf(-14, 12, 0.6, -35, '#7fbf7a', 1) + leaf(14, 12, 0.6, 35, '#7fbf7a', 1)
    return circle(0, 0, 30, `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`) + [0, 60, 120, 180, 240, 300].map((a) => circle(14 * Math.cos((a * Math.PI) / 180), 14 * Math.sin((a * Math.PI) / 180), 14, `fill="none" stroke="${p.ink}" stroke-width="1.5"`)).join('') + circle(0, 0, 14, `fill="none" stroke="${p.ink}" stroke-width="1.5"`) + circle(0, 0, 5, `fill="${p.accent}"`)
  },
  bg: (_id, p) => Array.from({ length: 18 }, (_, i) => leaf(34 + ((i * 53) % 232), 90 + ((i * 97) % 300), 0.5, (i * 47) % 360, p.accent, 0.12)).join(''),
  ornament: (p) => [0, 1].map((side) => Array.from({ length: 9 }, (_, i) => leaf(side ? 270 : 30, 70 + i * 38, 0.8, side ? -70 + (i % 2) * 40 : 70 - (i % 2) * 40, p.accent, 0.55)).join('') + path(`M ${side ? 270 : 30} 64 L ${side ? 270 : 30} 396`, `stroke="${p.accent}" stroke-width="1.5" opacity=".5" fill="none"`)).join(''),
  back: () => {
    const p = bot
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Card back: a ring of leaves and a bloom on deep green"><title>Card back: a ring of leaves and a bloom on deep green</title>
${rect(0, 0, W, H, 'rx="16" fill="#efe6d2"')}${rect(8, 8, W - 16, H - 16, `rx="12" fill="${p.ink}"`)}${rect(14, 14, W - 28, H - 28, `rx="9" fill="${p.bg1}" stroke="${p.fg}" stroke-width="2"`)}
${Array.from({ length: 16 }, (_, i) => leaf(150 + 88 * Math.cos((i / 16) * 6.283), 240 + 88 * Math.sin((i / 16) * 6.283), 1.1, (i / 16) * 360 + 90, p.accent, 0.8)).join('')}
${Array.from({ length: 8 }, (_, i) => path('M 0 0 C 12 -10 12 -34 0 -46 C -12 -34 -12 -10 0 0 Z', `transform="translate(150 240) rotate(${i * 45}) scale(.9)" fill="${p.fg}" stroke="${p.ink}"`)).join('')}${circle(150, 240, 10, `fill="${p.accent}"`)}</svg>\n`
  }
}

// ---------- Art Deco Gilt ----------
const deco: Pal = { bg1: '#08080f', bg2: '#25253f', fg: '#d9b45a', accent: '#f2dc9b', ink: '#04040a', light: '#f7efd9' }
export const artDeco: Theme = {
  id: 'art-deco-gilt', name: 'Art Deco Gilt', adult: false, font: "'Didot', Georgia, serif", summary: 'Geometric gold, sunbursts and stepped frames on midnight.',
  major: deco,
  suits: {
    wands: { bg1: '#2a0e05', bg2: '#8a3a12', fg: '#f0c070', accent: '#ffd9a0', ink: '#120602', light: '#fff1dc' },
    cups: { bg1: '#04282c', bg2: '#127480', fg: '#a6f0e8', accent: '#d6fff9', ink: '#021416', light: '#eafffc' },
    swords: { bg1: '#10142a', bg2: '#3a4a9a', fg: '#dfe6ff', accent: '#f3f6ff', ink: '#070916', light: '#f8faff' },
    pentacles: { bg1: '#06261a', bg2: '#17794a', fg: '#f4de8c', accent: '#fff0b8', ink: '#03130c', light: '#f6fff0' }
  },
  motif: (suit, p) => {
    if (suit === 'wands') return rect(-4, -52, 8, 104, `fill="${p.fg}"`) + [-38, -22, -6, 10, 26].map((y) => poly([[-16, y + 10], [0, y], [16, y + 10], [16, y + 15], [0, y + 5], [-16, y + 15]], `fill="${p.accent}" stroke="${p.ink}" stroke-width="1"`)).join('') + poly([[0, -66], [8, -52], [-8, -52]], `fill="${p.fg}"`)
    if (suit === 'cups') return poly([[-26, -30], [26, -30], [14, 8], [-14, 8]], `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`) + [-18, -9, 0, 9, 18].map((x) => line(x, -28, x * 0.55, 6, `stroke="${p.ink}" stroke-width="1" opacity=".5"`)).join('') + rect(-3, 8, 6, 24, `fill="${p.fg}"`) + poly([[-20, 40], [20, 40], [14, 32], [-14, 32]], `fill="${p.accent}"`)
    if (suit === 'swords') return poly([[0, -60], [10, -10], [0, 28], [-10, -10]], `fill="${p.fg}" stroke="${p.ink}" stroke-width="1.5"`) + poly([[-24, 28], [24, 28], [18, 36], [-18, 36]], `fill="${p.accent}"`) + rect(-3, 36, 6, 18, `fill="${p.fg}"`) + poly([[0, 54], [6, 62], [0, 70], [-6, 62]], `fill="${p.accent}"`)
    return poly([[-14, -34], [14, -34], [34, -14], [34, 14], [14, 34], [-14, 34], [-34, 14], [-34, -14]], `fill="${p.fg}" stroke="${p.ink}" stroke-width="2"`) + poly([[-14, -22], [14, -22], [22, -14], [22, 14], [14, 22], [-14, 22], [-22, 14], [-22, -14]], `fill="none" stroke="${p.ink}" stroke-width="1.5"`) + star(0, 0, 14, `fill="${p.accent}" stroke="${p.ink}" stroke-width="1"`, 8, 0.5)
  },
  bg: (_id, p) => Array.from({ length: 24 }, (_, i) => { const a = Math.PI + (i / 23) * Math.PI; return line(150, 400, 150 + 380 * Math.cos(a), 400 + 380 * Math.sin(a), `stroke="${p.fg}" stroke-width="1" opacity=".10"`) }).join(''),
  ornament: (p) => [[20, 20, 1, 1], [280, 20, -1, 1], [20, 400, 1, -1], [280, 400, -1, -1]].map(([x, y, sx, sy]) => path(`M ${x} ${y + sy * 40} L ${x} ${y} L ${x + sx * 40} ${y} M ${x + sx * 8} ${y + sy * 30} L ${x + sx * 8} ${y + sy * 8} L ${x + sx * 30} ${y + sy * 8}`, `stroke="${p.fg}" stroke-width="1.5" fill="none"`)).join('') + circle(150, 62, 3, `fill="${p.fg}"`),
  back: () => {
    const p = deco
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Card back: a gold sunburst on midnight blue"><title>Card back: a gold sunburst on midnight blue</title>
${rect(0, 0, W, H, 'rx="16" fill="#efe6d2"')}${rect(8, 8, W - 16, H - 16, `rx="12" fill="${p.ink}"`)}${rect(14, 14, W - 28, H - 28, `rx="9" fill="${p.bg1}" stroke="${p.fg}" stroke-width="2"`)}
${Array.from({ length: 36 }, (_, i) => { const a = (i / 36) * 6.283; return line(150 + 24 * Math.cos(a), 240 + 24 * Math.sin(a), 150 + (i % 2 ? 90 : 120) * Math.cos(a), 240 + (i % 2 ? 90 : 120) * Math.sin(a), `stroke="${p.fg}" stroke-width="1.5" opacity=".8"`) }).join('')}
${circle(150, 240, 22, `fill="none" stroke="${p.fg}" stroke-width="2"`)}${star(150, 240, 16, `fill="${p.fg}"`, 8, 0.45)}${rect(34, 34, 232, 412, `rx="4" fill="none" stroke="${p.fg}" stroke-width="1" opacity=".6"`)}</svg>\n`
  }
}
