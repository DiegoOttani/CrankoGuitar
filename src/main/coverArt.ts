// Lê a capa embutida em arquivos de áudio: ID3v2 (MP3), FLAC e MP4/M4A.
// Parser mínimo, sem dependências: só o suficiente para achar a imagem.
import type { EmbeddedArt } from '../shared/types'

const MAX_TAG = 64 * 1024 * 1024

function sniffMime(data: Uint8Array, fallback: string): string {
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png'
  if (data[0] === 0xff && data[1] === 0xd8) return 'image/jpeg'
  if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46) return 'image/gif'
  if (data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46) return 'image/webp'
  return fallback || 'image/jpeg'
}

function result(data: Uint8Array, mime: string): EmbeddedArt | null {
  if (data.length < 16) return null
  return { mime: sniffMime(data, mime), data: new Uint8Array(data) }
}

const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const syncsafe = (b: Uint8Array, o: number) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f)

/** Remove a "dessincronização" do ID3 (FF 00 -> FF). */
function unsync(b: Uint8Array): Uint8Array {
  const out = new Uint8Array(b.length)
  let n = 0
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i]
    if (b[i] === 0xff && b[i + 1] === 0x00) i++
  }
  return out.subarray(0, n)
}

/** Pula um texto terminado em zero (1 byte para latin1/utf8, 2 para utf16). */
function skipText(b: Uint8Array, o: number, encoding: number): number {
  if (encoding === 1 || encoding === 2) {
    while (o + 1 < b.length && !(b[o] === 0 && b[o + 1] === 0)) o += 2
    return o + 2
  }
  while (o < b.length && b[o] !== 0) o++
  return o + 1
}

function readId3(buf: Uint8Array): EmbeddedArt | null {
  if (buf.length < 10 || buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) return null
  const ver = buf[3]
  const flags = buf[5]
  const size = syncsafe(buf, 6)
  if (size > MAX_TAG) return null
  let tag = buf.subarray(10, Math.min(buf.length, 10 + size))
  if (flags & 0x80) tag = unsync(tag)
  let o = 0
  // cabeçalho estendido (v2.3: tamanho sem ele mesmo; v2.4: syncsafe incluindo ele)
  if (flags & 0x40 && ver >= 3) o = ver === 4 ? syncsafe(tag, 0) : u32(tag, 0) + 4

  const idLen = ver === 2 ? 3 : 4
  const hdrLen = ver === 2 ? 6 : 10
  while (o + hdrLen <= tag.length) {
    const id = String.fromCharCode(...tag.subarray(o, o + idLen))
    if (!/^[A-Z0-9]+$/.test(id)) break // padding
    const fsize =
      ver === 2 ? (tag[o + 3] << 16) | (tag[o + 4] << 8) | tag[o + 5] : ver === 4 ? syncsafe(tag, o + 4) : u32(tag, o + 4)
    const start = o + hdrLen
    const end = start + fsize
    if (fsize <= 0 || end > tag.length) break
    if (id === 'APIC' || id === 'PIC') {
      let f = tag.subarray(start, end)
      if (ver === 4 && tag[o + 9] & 0x02) f = unsync(f)
      const enc = f[0]
      let p = 1
      let mime: string
      if (id === 'PIC') {
        const fmt = String.fromCharCode(f[1], f[2], f[3]).toLowerCase()
        mime = fmt === 'png' ? 'image/png' : 'image/jpeg'
        p = 4
      } else {
        const m0 = p
        while (p < f.length && f[p] !== 0) p++
        mime = String.fromCharCode(...f.subarray(m0, p)).toLowerCase()
        p++
      }
      p++ // tipo da imagem
      p = skipText(f, p, enc)
      return result(f.subarray(p), mime.includes('/') ? mime : `image/${mime || 'jpeg'}`)
    }
    o = end
  }
  return null
}

function readFlac(buf: Uint8Array): EmbeddedArt | null {
  if (buf.length < 8 || String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) !== 'fLaC') return null
  let o = 4
  while (o + 4 <= buf.length) {
    const head = buf[o]
    const last = head & 0x80
    const type = head & 0x7f
    const len = (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]
    const start = o + 4
    if (start + len > buf.length) break
    if (type === 6) {
      const b = buf.subarray(start, start + len)
      let p = 4
      const mimeLen = u32(b, p)
      p += 4
      const mime = String.fromCharCode(...b.subarray(p, p + mimeLen))
      p += mimeLen
      p += 4 + u32(b, p) // descrição
      p += 16 // largura, altura, profundidade, cores
      const dataLen = u32(b, p)
      p += 4
      return result(b.subarray(p, p + dataLen), mime)
    }
    if (last) break
    o = start + len
  }
  return null
}

/** Procura moov > udta > meta > ilst > covr > data em arquivos MP4/M4A. */
function readMp4(buf: Uint8Array): EmbeddedArt | null {
  if (buf.length < 12 || String.fromCharCode(buf[4], buf[5], buf[6], buf[7]) !== 'ftyp') return null
  const path = ['moov', 'udta', 'meta', 'ilst', 'covr', 'data']
  const find = (from: number, to: number, depth: number): EmbeddedArt | null => {
    let o = from
    while (o + 8 <= to) {
      let size = u32(buf, o)
      const type = String.fromCharCode(buf[o + 4], buf[o + 5], buf[o + 6], buf[o + 7])
      let hdr = 8
      if (size === 1) {
        // tamanho de 64 bits (só a parte baixa importa aqui)
        size = u32(buf, o + 12)
        hdr = 16
      } else if (size === 0) size = to - o
      if (size < hdr || o + size > to) return null
      if (type === path[depth]) {
        if (depth === path.length - 1) {
          // data: tipo (4) + locale (4) + imagem
          const kind = u32(buf, o + hdr) & 0xffffff
          return result(buf.subarray(o + hdr + 8, o + size), kind === 14 ? 'image/png' : 'image/jpeg')
        }
        // meta é um "full box": 4 bytes de versão/flags antes dos filhos
        const childStart = o + hdr + (type === 'meta' ? 4 : 0)
        return find(childStart, o + size, depth + 1)
      }
      o += size
    }
    return null
  }
  return find(0, buf.length, 0)
}

export function readEmbeddedArt(buf: Uint8Array): EmbeddedArt | null {
  try {
    return readId3(buf) ?? readFlac(buf) ?? readMp4(buf)
  } catch {
    return null
  }
}
