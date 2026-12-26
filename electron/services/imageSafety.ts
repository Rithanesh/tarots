export type ImgExt = 'png' | 'jpg' | 'webp' | 'svg'
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024

/** Identifies an image by its bytes (never by file name) and rejects anything risky. Returns null if unacceptable. */
export function sniffImage(buf: Uint8Array): ImgExt | null {
  if (buf.length < 12 || buf.length > MAX_IMAGE_BYTES) return null
  const b = Buffer.from(buf.subarray(0, 16))
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
  const head = Buffer.from(buf.subarray(0, 512)).toString('utf8').trimStart()
  if (/^(<\?xml|<svg|<!--|<!DOCTYPE svg)/i.test(head) && /<svg[\s>]/i.test(Buffer.from(buf).toString('utf8'))) {
    const text = Buffer.from(buf).toString('utf8')
    // Shown only through <img> (scripts never run), but refuse active content anyway.
    if (/<script|<foreignObject|\son[a-z]+\s*=|javascript:|(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/|file:)/i.test(text)) return null
    return 'svg'
  }
  return null
}
