import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const buildDir = path.resolve('build')
const srcPng = path.join(buildDir, 'icon.png')
const sidebarPng = path.resolve('src/assets/app-icon.png')

/** Writes a standard PNG-in-ICO container (supported on Windows Vista/7/8/10/11 and Electron). */
function buildIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(entries.length, 4)

  const dirEntries = []
  let offset = 6 + entries.length * 16
  for (const { size, data } of entries) {
    const e = Buffer.alloc(16)
    e.writeUInt8(size >= 256 ? 0 : size, 0)
    e.writeUInt8(size >= 256 ? 0 : size, 1)
    e.writeUInt8(0, 2) // palette
    e.writeUInt8(0, 3) // reserved
    e.writeUInt16LE(1, 4) // color planes
    e.writeUInt16LE(32, 6) // bpp
    e.writeUInt32LE(data.length, 8)
    e.writeUInt32LE(offset, 12)
    dirEntries.push(e)
    offset += data.length
  }
  return Buffer.concat([header, ...dirEntries, ...entries.map((x) => x.data)])
}

/** Writes a standard Apple ICNS container from PNG chunks (16px to 1024px). */
function buildIcns(entries) {
  const chunks = []
  let bodyLen = 0
  for (const { type, data } of entries) {
    const hdr = Buffer.alloc(8)
    hdr.write(type, 0, 4, 'ascii')
    hdr.writeUInt32BE(data.length + 8, 4)
    chunks.push(hdr, data)
    bodyLen += data.length + 8
  }
  const root = Buffer.alloc(8)
  root.write('icns', 0, 4, 'ascii')
  root.writeUInt32BE(bodyLen + 8, 4)
  return Buffer.concat([root, ...chunks])
}

async function main() {
  if (!fs.existsSync(srcPng)) {
    throw new Error(`Missing source icon: ${srcPng}`)
  }

  const resizePng = (size) => sharp(srcPng).resize(size, size).png().toBuffer()

  // Windows multi-resolution icon (.ico)
  const icoSizes = [16, 24, 32, 48, 64, 128, 256]
  const icoEntries = []
  for (const size of icoSizes) {
    icoEntries.push({ size, data: await resizePng(size) })
  }
  fs.writeFileSync(path.join(buildDir, 'icon.ico'), buildIco(icoEntries))

  // macOS multi-resolution icon (.icns)
  const [p16, p32, p64, p128, p256, p512, p1024] = await Promise.all(
    [16, 32, 64, 128, 256, 512, 1024].map(resizePng)
  )
  const icnsEntries = [
    { type: 'icp4', data: p16 },
    { type: 'icp5', data: p32 },
    { type: 'icp6', data: p64 },
    { type: 'ic07', data: p128 },
    { type: 'ic08', data: p256 },
    { type: 'ic09', data: p512 },
    { type: 'ic10', data: p1024 },
    { type: 'ic11', data: p32 },
    { type: 'ic12', data: p64 },
    { type: 'ic13', data: p256 },
    { type: 'ic14', data: p512 }
  ]
  fs.writeFileSync(path.join(buildDir, 'icon.icns'), buildIcns(icnsEntries))

  // Renderer sidebar thumbnail
  fs.mkdirSync(path.dirname(sidebarPng), { recursive: true })
  fs.writeFileSync(sidebarPng, p128)

  console.log('Generated build/icon.ico, build/icon.icns, and src/assets/app-icon.png')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
