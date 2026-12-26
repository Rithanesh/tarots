// Wikimedia Commons helpers shared by the build script and the in-app image fetcher.
export interface LicenseInfo { name?: string; url?: string; restrictions?: string; copyrighted?: string; artist?: string }

/** Pure, unit-tested. Returns null when acceptable, otherwise the reason for rejection. */
export function licenseRejection(l: LicenseInfo): string | null {
  const name = (l.name ?? '').trim()
  if (!name) return 'missing license'
  if (/\b(NC|ND)\b|non-?commercial|no-?deriv/i.test(name)) return `NC/ND license: ${name}`
  if (/colori[sz]ed|restored/i.test(`${l.restrictions ?? ''} ${name}`) && !/public domain|pd-|cc0/i.test(name)) return 'colorized/restored with copyright'
  if (/^true$/i.test(l.copyrighted ?? '') && !/cc[- ]by|cc0|public domain/i.test(name)) return 'copyrighted, non-free'
  if (/public domain|^pd\b|pd-|cc0|cc[- ]by(-sa)?[- ]?\d/i.test(name)) return null
  return `unrecognized license: ${name}`
}

const SUITS_MAP: Record<string, string> = { wands: 'wands', cups: 'cups', swords: 'swords', pents: 'pentacles' }
const RANK = ['', 'ace', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'page', 'knight', 'queen', 'king']
const MAJOR_IDS = ['the-fool', 'the-magician', 'the-high-priestess', 'the-empress', 'the-emperor', 'the-hierophant', 'the-lovers', 'the-chariot', 'strength', 'the-hermit', 'the-wheel-of-fortune', 'justice', 'the-hanged-man', 'death', 'temperance', 'the-devil', 'the-tower', 'the-star', 'the-moon', 'the-sun', 'judgement', 'the-world']

/** Maps Commons RWS file titles like "RWS Tarot 00 Fool.jpg" / "Wands01.jpg" / "Pents12.jpg" to card ids. */
export function cardIdFromTitle(title: string): string | null {
  const t = title.replace(/^File:/, '')
  let m = /^RWS[ _]Tarot[ _](\d{2})/i.exec(t)
  if (m) return MAJOR_IDS[Number(m[1])] ?? null
  m = /^(Wands|Cups|Swords|Pents)(\d{2})\.jpg$/i.exec(t)
  if (m) { const n = Number(m[2]); const suit = SUITS_MAP[m[1].toLowerCase()]; return n >= 1 && n <= 14 ? `${RANK[n]}-of-${suit}` : null }
  return null
}

