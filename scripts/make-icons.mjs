// Generates resources/icon.png (1024) and resources/tray.png (32): one glyph, a stream caret bar.
// Pure Node (zlib PNG encoder) so there is no image dependency.
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const c = Buffer.alloc(4)
  c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}

function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x + 0.5, y + 0.5, size)
      const o = y * (size * 4 + 1) + 1 + x * 4
      raw[o] = r
      raw[o + 1] = g
      raw[o + 2] = b
      raw[o + 3] = a
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

const inRoundRect = (x, y, x0, y0, x1, y1, r) => {
  const cx = Math.min(Math.max(x, x0 + r), x1 - r)
  const cy = Math.min(Math.max(y, y0 + r), y1 - r)
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}

// App icon: #111113 square, violet caret bar. The OS applies its own mask.
const icon = png(1024, (x, y, s) => {
  const bar = inRoundRect(x, y, s * 0.44, s * 0.26, s * 0.56, s * 0.74, s * 0.02)
  return bar ? [0x8b, 0x5c, 0xf6, 255] : [0x11, 0x11, 0x13, 255]
})
// Tray: white caret bar on transparent, readable on dark and light taskbars.
const tray = png(32, (x, y, s) => (inRoundRect(x, y, s * 0.4, s * 0.16, s * 0.6, s * 0.84, 1.5) ? [250, 250, 250, 255] : [0, 0, 0, 0]))

// Windows shortcut icon: an .ico holding one 256px PNG (supported since Vista).
const icon256 = png(256, (x, y, s) => {
  const bar = inRoundRect(x, y, s * 0.44, s * 0.26, s * 0.56, s * 0.74, s * 0.02)
  const bg = inRoundRect(x, y, 0, 0, s, s, s * 0.18)
  return bar ? [0x8b, 0x5c, 0xf6, 255] : bg ? [0x11, 0x11, 0x13, 255] : [0, 0, 0, 0]
})
const icoHeader = Buffer.alloc(22)
icoHeader.writeUInt16LE(1, 2) // type: icon
icoHeader.writeUInt16LE(1, 4) // one image
icoHeader.writeUInt16LE(1, 10) // colour planes
icoHeader.writeUInt16LE(32, 12) // bits per pixel (width/height bytes 0 = 256)
icoHeader.writeUInt32LE(icon256.length, 14)
icoHeader.writeUInt32LE(22, 18)

mkdirSync('resources', { recursive: true })
writeFileSync('resources/icon.png', icon)
writeFileSync('resources/tray.png', tray)
writeFileSync('resources/icon.ico', Buffer.concat([icoHeader, icon256]))
console.log('wrote resources/icon.png, resources/tray.png, resources/icon.ico')
