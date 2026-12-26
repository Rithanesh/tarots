/** Generates the extra bundled decks (2 normal, 4 adult). Original procedural art, personal use. Run: npm run gen:decks */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CardSchema } from '../shared/schemas'
import { artDeco, botanical } from './decks/normal'
import { buildThemeDeck, sha, type Theme } from './decks/theme'

export const THEMES: Theme[] = [botanical, artDeco]
export async function loadAdult(): Promise<Theme[]> { try { return (await import('./decks/adult')).ADULT_THEMES } catch { return [] } }

async function main() {
  const cards = (JSON.parse(readFileSync('src/data/cards.json', 'utf8')) as unknown[]).map((c) => CardSchema.parse(c))
  for (const t of [...THEMES, ...(await loadAdult())]) {
    const { files, manifest } = buildThemeDeck(t, cards)
    const dir = join('assets/decks', t.id); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true })
    const sums: Record<string, string> = {}
    for (const [n, svg] of Object.entries(files)) { writeFileSync(join(dir, n), svg); sums[n] = sha(svg) }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, sha256: sums }, null, 1) + '\n')
    console.log(`${t.name}${t.adult ? ' (18+)' : ''}: ${Object.keys(files).length} files -> ${dir}`)
  }
}
if (process.argv[1]?.endsWith('generate-extra-decks.ts')) main()
