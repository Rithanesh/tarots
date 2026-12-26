import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { renderArtCredits, type CreditManifest } from '../shared/credits'
export { renderArtCredits }
type Manifest = CreditManifest

export function renderDataCredits(): string {
  return ['# Data Credits', '',
    'Card meanings in `src/data/cards.json` are original draft text written for this project (origin: `original-draft`, review status: `draft`).',
    'No third-party meaning text is bundled. If you later merge text from sources such as `tarot-card-data` (CC BY 4.0), record the origin per field and add attribution here.', ''].join('\n')
}

export function writeCredits(root = '.'): void {
  const dir = join(root, 'assets', 'decks')
  const manifests: Manifest[] = existsSync(dir) ? readdirSync(dir).filter((d) => existsSync(join(dir, d, 'manifest.json'))).map((d) => JSON.parse(readFileSync(join(dir, d, 'manifest.json'), 'utf8'))) : []
  writeFileSync(join(root, 'docs', 'ART_CREDITS.md'), renderArtCredits(manifests))
  writeFileSync(join(root, 'docs', 'DATA_CREDITS.md'), renderDataCredits())
}
if (process.argv[1]?.endsWith('credits.ts')) { writeCredits(); console.log('credits written') }
