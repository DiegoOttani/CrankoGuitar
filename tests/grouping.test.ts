import { describe, expect, it } from 'vitest'
import { albumKey, artistKey, groupByAlbum, groupByBand } from '../src/shared/grouping'
import type { EncoreChart, SongEntry } from '../src/shared/types'

const chart = (name: string, album: string, year = '2001', art: string | null = null): EncoreChart => ({
  name, album, year, artist: 'X', genre: '', charter: '', md5: name + album, albumArtMd5: art, song_length: null, diff_guitar: null
})
const song = (artist: string, name: string, album = '', albumArt?: string): SongEntry => ({
  id: artist + name, source: 'clonehero', name, artist, album, albumArt, charter: '', year: '', genre: '', dir: '', audioFiles: []
})

describe('agrupamento', () => {
  it('junta grafias diferentes do mesmo nome', () => {
    expect(artistKey('System Of A Down')).toBe(artistKey('System of a Down'))
    expect(artistKey('AC/DC')).toBe(artistKey('ACDC'))
    expect(artistKey('The Beatles')).toBe(artistKey('Beatles'))
    expect(albumKey('Steal This Album!')).toBe(albumKey('Steal This Album'))
    expect(albumKey('System of a Down (Japan)')).toBe(albumKey('System Of A Down (Japanese Edition)'))
    expect(albumKey('…And Justice for All (Remastered Deluxe Box Set)')).toBe(albumKey('...And Justice For All'))
    expect(albumKey('Toxicity II')).not.toBe(albumKey('Toxicity'))
  })

  it('não mistura nomes só de símbolos ou em outros alfabetos', () => {
    expect(albumKey('÷')).not.toBe(albumKey('+'))
    expect(albumKey('÷')).not.toBe('')
    expect(artistKey('バンド')).not.toBe(artistKey('ハント'))
    expect(albumKey('Unknown Album')).toBe('')
  })

  it('álbuns: principais por ano, depois singles, sem álbum no fim', () => {
    const g = groupByAlbum([
      chart('solta', ''),
      chart('demo', 'Demo Tape', '1995'),
      ...['a', 'b', 'c'].map((n) => chart(n, 'Novo', '2005', 'n')),
      ...['c', 'a', 'b'].map((n) => chart(n, 'Velho', '1998', 'v')),
      chart('d', 'velho', '2020', 'z')
    ])
    expect(g.map((a) => a.name)).toEqual(['Velho', 'Novo', 'Demo Tape', 'Sem álbum'])
    expect(g[0]).toMatchObject({ year: '1998', artMd5: 'v', songs: 4, main: true })
    expect(g[0].charts.map((c) => c.name)).toEqual(['a', 'b', 'c', 'd'])
    expect(g[2].main).toBe(false)
  })

  it('versões repetidas da mesma música não viram álbum principal', () => {
    expect(groupByAlbum(['Um', 'um', 'UM!'].map((n) => chart(n, 'Single')))[0].main).toBe(false)
  })

  it('bandas: ordem alfabética, grafia mais comum e uma capa por álbum', () => {
    const g = groupByBand([
      song('System Of A Down', 'Zeta', 'Toxicity', 't.jpg'),
      song('system of a down', 'Beta', 'Toxicity', 't2.jpg'),
      song('System Of A Down', 'Alfa', 'Hypnotize', 'h.jpg'),
      song('AC/DC', 'Rocker')
    ])
    expect(g.map((b) => b.name)).toEqual(['AC/DC', 'System Of A Down'])
    expect(g[1].songs.map((s) => s.name)).toEqual(['Alfa', 'Beta', 'Zeta'])
    expect(g[1].covers).toEqual(['t.jpg', 'h.jpg'])
    expect(g[1].albums).toBe(2)
    expect(g[0]).toMatchObject({ covers: [], albums: 0 })
  })
})
