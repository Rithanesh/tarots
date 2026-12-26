/**
 * Optional decks: fetches public-domain Rider-Waite-Smith (1909) scans from Wikimedia Commons with license checks.
 * Arcana Original ships in the bundle, so the app works even if this never runs. Needs network (run on your machine).
 * Usage: npm run fetch:assets
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { writeCredits } from './credits'

import { licenseRejection, cardIdFromTitle } from '../shared/commons'
export { licenseRejection, cardIdFromTitle }
export type { LicenseInfo } from '../shared/commons'

const API = 'https://commons.wikimedia.org/w/api.php'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function getJson(url: string, tries = 4): Promise<any> {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'tarot-desktop-hobby/0.1 (personal project)' } }); if (r.ok) return await r.json(); } catch { /* retry */ }
    await sleep(1000 * 2 ** i)
  }
  throw new Error(`failed: ${url}`)
}
async function getBuf(url: string, tries = 4): Promise<Buffer> {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'tarot-desktop-hobby/0.1 (personal project)' } }); if (r.ok) return Buffer.from(await r.arrayBuffer()) } catch { /* retry */ }
    await sleep(1000 * 2 ** i)
  }
  throw new Error(`failed: ${url}`)
}

async function main() {
  if (!url_https_ok(API)) throw new Error('HTTPS only')
  const sharp = (await import('sharp' as string)).default
  const dir = 'assets/decks/rws-1909'
  mkdirSync(dir, { recursive: true }); mkdirSync('docs', { recursive: true })
  const rejects = 'docs/ASSET_REJECTS.md'
  if (!existsSync(rejects)) writeFileSync(rejects, '# Asset Rejects\n\nFiles refused by the license check.\n\n')
  const q = `${API}?action=query&generator=categorymembers&gcmtitle=${encodeURIComponent('Category:Rider-Waite tarot deck')}&gcmtype=file&gcmlimit=200&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=700&format=json&origin=*`
  const data = await getJson(q)
  const pages = Object.values<any>(data.query?.pages ?? {})
  const images: any[] = []; const cards: Record<string, { file: string; alt: string }> = {}
  for (const p of pages) {
    const id = cardIdFromTitle(p.title)
    if (!id || cards[id]) continue
    const info = p.imageinfo?.[0]; const em = info?.extmetadata ?? {}
    const reason = licenseRejection({ name: em.LicenseShortName?.value, url: em.LicenseUrl?.value, restrictions: em.Restrictions?.value, copyrighted: em.Copyrighted?.value })
    if (reason) { appendFileSync(rejects, `- ${p.title}: ${reason}\n`); continue }
    await sleep(600)
    const buf = await getBuf(info.thumburl ?? info.url)
    await sharp(buf).resize({ width: 600 }).webp({ quality: 86 }).toFile(join(dir, `${id}.webp`))
    await sharp(buf).resize({ width: 150 }).webp({ quality: 80 }).toFile(join(dir, `${id}.thumb.webp`))
    cards[id] = { file: `${id}.webp`, alt: `${id.replace(/-/g, ' ')} from the 1909 Rider-Waite-Smith deck` }
    images.push({ cardId: id, sourceUrl: info.descriptionurl, license: em.LicenseShortName?.value, licenseUrl: em.LicenseUrl?.value, author: (em.Artist?.value ?? 'Pamela Colman Smith').replace(/<[^>]+>/g, ''), retrieved: new Date().toISOString().slice(0, 10), sha256: createHash('sha256').update(buf).digest('hex') })
  }
  const count = Object.keys(cards).length
  const manifest = { id: 'rws-1909', name: 'Traditional (RWS 1909)', license: 'Public domain (US), per-file license recorded in images[]', author: 'Pamela Colman Smith', source: 'Wikimedia Commons', generated: false, partial: count < 78, ext: 'webp', cards, back: { file: '../arcana-original/back.svg', alt: 'Card back' }, images }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n')
  writeCredits()
  console.log(`rws-1909: ${count}/78 cards accepted. See docs/ASSET_REJECTS.md.`)
}
const url_https_ok = (u: string) => u.startsWith('https://')
if (process.argv[1]?.endsWith('fetch-assets.ts')) main().catch((e) => { console.error(e); process.exit(1) })
