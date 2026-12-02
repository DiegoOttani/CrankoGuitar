import { describe, expect, it } from 'vitest'
import { readEmbeddedArt } from '../src/main/coverArt'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(7), 0xff, 0xd9])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(40).fill(3)])

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const synchsafe = (n: number) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]

function id3(ver: 3 | 4, frameBody: number[]): Uint8Array {
  const size = ver === 4 ? synchsafe(frameBody.length) : be32(frameBody.length)
  const frame = [...ascii('TIT2'), ...(ver === 4 ? synchsafe(3) : be32(3)), 0, 0, 0, 0x41, 0x42, ...ascii('APIC'), ...size, 0, 0, ...frameBody]
  const tag = [...frame, 0, 0, 0, 0, 0, 0, 0, 0] // padding
  return new Uint8Array([...ascii('ID3'), ver, 0, 0, ...synchsafe(tag.length), ...tag, 0xff, 0xfb, 0x90, 0x00])
}

describe('capa embutida', () => {
  it('lê APIC de ID3v2.3 (latin1)', () => {
    const body = [0, ...ascii('image/jpeg'), 0, 3, ...ascii('capa'), 0, ...JPEG]
    const art = readEmbeddedArt(id3(3, body))
    expect(art?.mime).toBe('image/jpeg')
    expect([...art!.data]).toEqual([...JPEG])
  })

  it('lê APIC de ID3v2.4 com descrição UTF-16', () => {
    const body = [1, ...ascii('image/png'), 0, 3, 0xff, 0xfe, 0x63, 0, 0x61, 0, 0, 0, ...PNG]
    const art = readEmbeddedArt(id3(4, body))
    expect(art?.mime).toBe('image/png')
    expect([...art!.data]).toEqual([...PNG])
  })

  it('lê PICTURE de FLAC', () => {
    const mime = ascii('image/png')
    const pic = [...be32(3), ...be32(mime.length), ...mime, ...be32(0), ...be32(1), ...be32(1), ...be32(24), ...be32(0), ...be32(PNG.length), ...PNG]
    const streaminfo = new Array(34).fill(0)
    const buf = new Uint8Array([
      ...ascii('fLaC'),
      0, 0, 0, streaminfo.length, ...streaminfo,
      0x80 | 6, (pic.length >> 16) & 255, (pic.length >> 8) & 255, pic.length & 255, ...pic
    ])
    const art = readEmbeddedArt(buf)
    expect(art?.mime).toBe('image/png')
    expect([...art!.data]).toEqual([...PNG])
  })

  it('lê covr de MP4', () => {
    const box = (type: string, body: number[]) => [...be32(body.length + 8), ...ascii(type), ...body]
    const data = box('data', [...be32(13), ...be32(0), ...JPEG])
    const meta = box('meta', [0, 0, 0, 0, ...box('hdlr', new Array(25).fill(0)), ...box('ilst', box('covr', data))])
    const buf = new Uint8Array([...box('ftyp', ascii('M4A ')), ...box('moov', box('udta', meta))])
    const art = readEmbeddedArt(buf)
    expect(art?.mime).toBe('image/jpeg')
    expect([...art!.data]).toEqual([...JPEG])
  })

  it('devolve null sem capa', () => {
    expect(readEmbeddedArt(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toBeNull()
    expect(readEmbeddedArt(id3(3, [0, ...ascii('image/jpeg'), 0, 3, 0]))).toBeNull()
  })
})
