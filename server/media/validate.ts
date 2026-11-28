import { crc32 } from 'node:zlib'
import { HttpError } from '../http/boundary.ts'

export const mediaMimes = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'] as const
export type MediaMime = (typeof mediaMimes)[number]

export function isMediaMime(value: unknown): value is MediaMime {
  return mediaMimes.some(item => item === value)
}

export const mediaLimit = (mime: MediaMime) => mime === 'application/pdf' ? 10_000_000 : 5_000_000

export function validateMedia(bytes: Buffer, mime: MediaMime) {
  const reject = () => { throw new HttpError('INVALID_REQUEST') }
  if (bytes.length < 12 || bytes.length > mediaLimit(mime)) return reject()
  if (mime === 'application/pdf') {
    const header = bytes.subarray(0, 12).toString('ascii')
    const trailer = bytes.subarray(-2048).toString('latin1')
    const xref = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(trailer)
    if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(header) || !xref) return reject()
    const offset = Number(xref[1])
    if (!Number.isSafeInteger(offset) || offset < 9 || offset >= bytes.length) return reject()
    const target = bytes.subarray(offset, offset + 64).toString('ascii')
    if (!/^(?:xref\s|\d+\s+\d+\s+obj\b)/.test(target)) return reject()
    return { width: null, height: null }
  }
  let width = 0
  let height = 0
  if (mime === 'image/png') {
    if (bytes.length < 45 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
        bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') return reject()
    width = bytes.readUInt32BE(16)
    height = bytes.readUInt32BE(20)
    let data = false
    let ended = false
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = bytes.readUInt32BE(offset)
      const type = bytes.toString('ascii', offset + 4, offset + 8)
      const crcEnd = offset + 8 + length
      if (crcEnd + 4 > bytes.length || crc32(bytes.subarray(offset + 4, crcEnd)) !== bytes.readUInt32BE(crcEnd)) return reject()
      offset = crcEnd + 4
      if (['acTL', 'fcTL', 'fdAT'].includes(type)) return reject()
      if (type === 'IDAT' && length > 0) data = true
      if (type === 'IEND') { ended = length === 0 && offset === bytes.length; break }
    }
    if (!data || !ended) return reject()
  } else if (mime === 'image/jpeg') {
    if (bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return reject()
    let scan = false
    for (let offset = 2; offset + 4 < bytes.length;) {
      if (bytes[offset++] !== 0xff) return reject()
      while (bytes[offset] === 0xff) offset++
      const marker = bytes[offset++]
      if (offset + 2 > bytes.length) return reject()
      const size = bytes.readUInt16BE(offset)
      if (size < 2 || offset + size > bytes.length - 2) return reject()
      if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8) {
        if (width || height) return reject()
        height = bytes.readUInt16BE(offset + 3)
        width = bytes.readUInt16BE(offset + 5)
      }
      if (marker === 0xda) { scan = offset + size < bytes.length - 2; break }
      offset += size
    }
    if (!scan) return reject()
  } else {
    if (bytes.length < 26 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
        bytes.toString('ascii', 8, 12) !== 'WEBP' || bytes.readUInt32LE(4) !== bytes.length - 8) return reject()
    let image = false
    let canvas: { width: number; height: number } | undefined
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const type = bytes.toString('ascii', offset, offset + 4)
      const size = bytes.readUInt32LE(offset + 4)
      const start = offset + 8
      offset = start + size + (size % 2)
      if (offset > bytes.length) return reject()
      if (type === 'ANIM' || type === 'ANMF') return reject()
      if (type === 'VP8X') {
        if (size !== 10 || canvas || (bytes[start] & 2)) return reject()
        canvas = { width: 1 + bytes.readUIntLE(start + 4, 3), height: 1 + bytes.readUIntLE(start + 7, 3) }
      }
      if (type === 'VP8L' && size >= 5 && bytes[start] === 0x2f) {
        if (image) return reject()
        const bits = bytes.readUInt32LE(start + 1)
        width = 1 + (bits & 0x3fff)
        height = 1 + ((bits >>> 14) & 0x3fff)
        image = true
      } else if (type === 'VP8 ' && size >= 10 && bytes.subarray(start + 3, start + 6).toString('hex') === '9d012a') {
        if (image) return reject()
        width = bytes.readUInt16LE(start + 6) & 0x3fff
        height = bytes.readUInt16LE(start + 8) & 0x3fff
        image = true
      }
    }
    if (!image || (canvas && (canvas.width !== width || canvas.height !== height))) return reject()
  }
  if (width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 25_000_000) return reject()
  return { width, height }
}
