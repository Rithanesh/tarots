import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { CardSchema, SpreadSchema } from '../shared/schemas'
import { generateDeck } from './generate-deck'
import { buildThemeDeck } from './decks/theme'
import { artDeco, botanical } from './decks/normal'
import { ADULT_THEMES } from './decks/adult'

const lf = (s: string) => s.replace(/\r\n/g, '\n')

let bad = 0
const fail = (m: string) => { console.error('FAIL', m); bad++ }
const cards = (JSON.parse(readFileSync('src/data/cards.json', 'utf8')) as unknown[]).map((c) => CardSchema.parse(c))
if (cards.length !== 78 || new Set(cards.map((c) => c.id)).size !== 78) fail('need 78 unique cards')
const cardIds = new Set(cards.map((c) => c.id))
const spreadIds = new Set<string>()
for (const f of readdirSync('src/data/spreads')) {
  const r = SpreadSchema.safeParse(JSON.parse(readFileSync(`src/data/spreads/${f}`, 'utf8')))
  if (!r.success) fail(`spread ${f}`)
  else if (spreadIds.has(r.data.id)) fail(`duplicate spread id: ${r.data.id}`)
  else spreadIds.add(r.data.id)
}
const combos = JSON.parse(readFileSync('src/data/combinations.json', 'utf8')) as { cards: [string, string]; text: string }[]
for (const co of combos) for (const id of co.cards) if (!cardIds.has(id)) fail(`unknown card id in combinations.json: ${id}`)
const { files } = generateDeck(cards)
if (Object.keys(files).length !== 79) fail('deck needs 78 cards + back')
for (const c of cards) if (lf(readFileSync(`assets/decks/arcana-original/${c.id}.svg`, 'utf8')) !== lf(files[`${c.id}.svg`])) fail(`stale deck art: ${c.id} (run npm run gen:deck)`)
const presentAdult = ADULT_THEMES.filter((t) => existsSync(`assets/decks/${t.id}/manifest.json`))
for (const t of [botanical, artDeco, ...presentAdult]) {
  const { files: themeFiles } = buildThemeDeck(t, cards)
  for (const [n, svg] of Object.entries(themeFiles)) {
    const p = `assets/decks/${t.id}/${n}`
    if (!existsSync(p) || lf(readFileSync(p, 'utf8')) !== lf(svg)) { fail(`stale ${t.id}/${n} (run npm run gen:decks)`); break }
  }
}
const draft = cards.filter((c) => c.reviewStatus === 'draft').length
const skipped = ADULT_THEMES.length - presentAdult.length
console.log(`cards ok: 78 (${draft} draft, ${78 - draft} reviewed); spreads ok; deck art up to date${skipped ? ` (${skipped} optional deck${skipped === 1 ? '' : 's'} not present)` : ''}`)
process.exit(bad ? 1 : 0)
