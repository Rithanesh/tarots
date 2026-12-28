import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpDir } from './helpers'
import { DeckService } from '../electron/services/decks'
import { ImageFetcher } from '../electron/services/imageFetcher'
import { sniffImage } from '../electron/services/imageSafety'
import { bundledContent } from '../electron/services/content'

const cards = bundledContent().cards.map((c) => ({ id: c.id, name: c.name }))
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)])
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)])
const svc = () => new DeckService('assets', tmpDir(), cards)

describe('image safety', () => {
  it('detects by bytes and rejects active or unknown content', () => {
    expect(sniffImage(png)).toBe('png'); expect(sniffImage(jpg)).toBe('jpg')
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>'))).toBe('svg')
    expect(sniffImage(Buffer.from('<svg><script>alert(1)</script></svg>'))).toBeNull()
    expect(sniffImage(Buffer.from('<svg onload="x()"></svg>'))).toBeNull()
    expect(sniffImage(Buffer.from('<svg><image href="https://evil.test/a.png"/></svg>'))).toBeNull()
    expect(sniffImage(Buffer.from('MZ this is an exe renamed to .png ....'))).toBeNull()
    expect(sniffImage(Buffer.alloc(9 * 1024 * 1024, 0xff))).toBeNull()
  })
})

describe('deck studio', () => {
  it('bundled decks are read-only; clone makes an independent editable copy', () => {
    const d = svc()
    expect(() => d.setImage('arcana-original', 'the-sun', png)).toThrow(/read-only/)
    const c = d.clone('arcana-original', 'My Moon Deck')
    expect(c).toMatchObject({ userDeck: true, cloneOf: 'arcana-original', coveredCards: 78, name: 'My Moon Deck' })
    expect(c.id).toMatch(/^my-moon-deck-[0-9a-f]{4}$/)
    expect(d.resolve(c.id, 'back')!.fellBack).toBe(false)
    expect(d.list().filter((x) => !x.userDeck)).toHaveLength(3) // Arcana Original + 2 normal bundled decks (adult ones hidden)
  })
  it('replaces a card with a user image, then resets it to the original', () => {
    const d = svc(); const c = d.clone('arcana-original', 'Mine')
    const original = readFileSync(d.resolve(c.id, 'the-sun')!.path)
    expect(d.setImage(c.id, 'the-sun', png)).toBe('png')
    const r = d.resolve(c.id, 'the-sun')!
    expect(r.path.endsWith('the-sun.png')).toBe(true); expect(r.alt).toMatch(/custom image/)
    expect(d.cardStatus(c.id).find((x) => x.cardId === 'the-sun')).toMatchObject({ customized: true, hasImage: true })
    expect(existsSync(join(r.path, '..', 'the-sun.svg'))).toBe(false) // old file removed
    d.resetCard(c.id, 'the-sun')
    const back = d.resolve(c.id, 'the-sun')!
    expect(readFileSync(back.path).equals(original)).toBe(true)
    expect(d.cardStatus(c.id).find((x) => x.cardId === 'the-sun')!.customized).toBe(false)
  })
  it('rejects unsafe or oversize uploads and unknown cards', () => {
    const d = svc(); const c = d.clone('arcana-original', 'Mine')
    expect(() => d.setImage(c.id, 'the-sun', Buffer.from('<svg><script/></svg>'))).toThrow(/safe image/)
    expect(() => d.setImage(c.id, '../evil', png)).toThrow(/Unknown card/)
    const f = join(tmpDir(), 'x.exe'); writeFileSync(f, png)
    expect(() => d.setImageFromPath(c.id, 'the-sun', f)).toThrow(/PNG, JPEG/)
  })
  it('custom card back, rename, delete', () => {
    const d = svc(); const c = d.clone('arcana-original', 'Mine')
    d.setImage(c.id, 'back', jpg); expect(d.resolve(c.id, 'back')!.path.endsWith('back.jpg')).toBe(true)
    d.rename(c.id, 'Renamed'); expect(d.list().find((x) => x.id === c.id)!.name).toBe('Renamed')
    d.delete(c.id); expect(d.list().some((x) => x.id === c.id)).toBe(false)
    expect(d.resolve(c.id, 'the-sun')!.fellBack).toBe(true)
    expect(() => d.delete('arcana-original')).toThrow(/read-only/)
  })
})

// ---- fake Wikimedia ----
const page = (title: string, o: { license?: string; w?: number; h?: number; mime?: string } = {}) => ({
  title, index: 1, imageinfo: [{ url: `https://upload.wikimedia.org/${encodeURIComponent(title)}`, thumburl: `https://upload.wikimedia.org/t/${encodeURIComponent(title)}`, descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`, mime: o.mime ?? 'image/jpeg', thumbwidth: o.w ?? 400, thumbheight: o.h ?? 700, extmetadata: { LicenseShortName: { value: o.license ?? 'Public domain' }, Artist: { value: '<a>Pamela Colman Smith</a>' } } }]
})
function fakeCommons(pages: Record<string, any[]>, files: Record<string, Buffer> = {}) {
  const calls: string[] = []
  const impl = (async (url: string) => {
    calls.push(url)
    if (url.includes('commons.wikimedia.org/w/api.php')) {
      const gen = url.includes('categorymembers') ? 'cat' : 'search'
      const list = pages[gen] ?? []
      return new Response(JSON.stringify({ query: { pages: Object.fromEntries(list.map((p, i) => [i, p])) } }), { status: 200 })
    }
    const key = decodeURIComponent(url.split('/').pop()!)
    const f = files[key] ?? jpg
    return new Response(new Uint8Array(f), { status: 200, headers: { 'content-length': String(f.length) } })
  }) as unknown as typeof fetch
  return { impl, calls }
}

describe('web image fetcher', () => {
  it('fills missing cards from the category, falls back to search, filters licenses and shapes', async () => {
    const d = svc(); const c = d.clone('arcana-original', 'Mine')
    for (const id of ['the-fool', 'the-sun', 'ace-of-wands', 'the-moon']) d.resetCard(c.id, id) // restored from parent: still present
    // Simulate genuinely missing cards in a bare deck:
    const bare = d.editableCopyOf('arcana-original', 'Bare')
    const dir = join((d as any).userDir, bare); const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    for (const id of ['the-fool', 'the-sun', 'ace-of-wands', 'the-moon', 'death']) delete m.cards[id]
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m))
    expect(d.missingCards(bare).sort()).toEqual(['ace-of-wands', 'death', 'the-fool', 'the-moon', 'the-sun'])
    const { impl } = fakeCommons({
      cat: [page('File:RWS Tarot 00 Fool.jpg'), page('File:Wands01.jpg'), page('File:RWS Tarot 19 Sun.jpg', { license: 'CC BY-NC 4.0' })],
      search: [page('File:Moon tarot landscape.jpg', { w: 900, h: 500 }), page('File:Rider-Waite The Moon card.jpg'), page('File:Death card Rider-Waite.png', { mime: 'image/png' })]
    }, { 'File:Death card Rider-Waite.png': png })
    const prog: number[] = []
    const r = await new ImageFetcher(d, impl, 0).fillMissing(bare, (done) => prog.push(done), new Map(cards.map((x) => [x.id, x.name])))
    expect(r.deckId).toBe(bare)
    expect(r.added.sort()).toEqual(['ace-of-wands', 'death', 'the-fool', 'the-moon'])
    expect(r.failed.map((x) => x.cardId)).toEqual(['the-sun']) // NC license refused, no free alternative
    expect(r.rejected).toBeGreaterThan(0)
    const status = d.cardStatus(bare)
    expect(status.find((x) => x.cardId === 'death')).toMatchObject({ hasImage: true, source: 'Wikimedia Commons', customized: false })
    expect(d.resolve(bare, 'the-sun')!.fellBack).toBe(true)
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    expect(manifest.images.find((i: any) => i.cardId === 'the-fool')).toMatchObject({ license: 'Public domain', author: 'Pamela Colman Smith' })
    expect(prog.at(-1)).toBe(5)
  })
  it('copies a bundled deck first instead of editing it', async () => {
    const d = svc(); const { impl } = fakeCommons({ cat: [], search: [] })
    const r = await new ImageFetcher(d, impl, 0).fillMissing('arcana-original', () => {}, new Map())
    expect(r.deckId).toBe('arcana-original') // nothing missing, nothing copied
    expect(d.list().some((x) => x.userDeck)).toBe(false)
  })
  it('leaves no orphan deck behind when nothing can be fetched', async () => {
    const d = svc(); const offline = (async () => { throw new Error('ENOTFOUND') }) as unknown as typeof fetch
    await expect(new ImageFetcher(d, offline, 0).fetchOne('arcana-original', 'the-sun', 'The Sun')).rejects.toThrow()
    expect(d.list().some((x) => x.userDeck)).toBe(false)
  })
  it('refuses unknown hosts and non-image downloads', async () => {
    const d = svc(); const f = new ImageFetcher(d, (async () => new Response('x')) as unknown as typeof fetch, 0)
    await expect(f.download({ cardId: 'the-sun', imageUrl: 'https://evil.example/a.jpg', pageUrl: '', title: '', license: '', licenseUrl: '', author: '' })).rejects.toThrow(/not allowed/)
    await expect(f.download({ cardId: 'the-sun', imageUrl: 'http://upload.wikimedia.org/a.jpg', pageUrl: '', title: '', license: '', licenseUrl: '', author: '' })).rejects.toThrow(/not allowed/)
    const html = new ImageFetcher(d, (async () => new Response('<html>nope</html>', { headers: { 'content-length': '17' } })) as unknown as typeof fetch, 0)
    await expect(html.download({ cardId: 'the-sun', imageUrl: 'https://upload.wikimedia.org/a.jpg', pageUrl: '', title: '', license: '', licenseUrl: '', author: '' })).rejects.toThrow(/not a safe image/)
    const redir = new ImageFetcher(d, (async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/ssrf' } })) as unknown as typeof fetch, 0)
    await expect(redir.download({ cardId: 'the-sun', imageUrl: 'https://upload.wikimedia.org/a.jpg', pageUrl: '', title: '', license: '', licenseUrl: '', author: '' })).rejects.toThrow(/not allowed/)
  })
  it('reports a friendly error when offline', async () => {
    const d = svc(); const bare = d.editableCopyOf('arcana-original', 'X')
    const dir = join((d as any).userDir, bare); const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')); delete m.cards['the-sun']; writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m))
    const r = await new ImageFetcher(d, (async () => { throw new Error('ENOTFOUND') }) as unknown as typeof fetch, 0).fillMissing(bare, () => {}, new Map([['the-sun', 'The Sun']]))
    expect(r.added).toEqual([]); expect(r.failed[0].reason).toMatch(/Could not reach Wikimedia/)
  })
})
