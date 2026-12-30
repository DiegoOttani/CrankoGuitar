// Agrupa músicas por banda (biblioteca) e por álbum (Encore), juntando grafias diferentes do mesmo nome.
import type { EncoreChart, SongEntry } from './types'

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** Só letras e números, sem acento nem maiúsculas: "AC/DC" = "ACDC", "ReLoad" = "Reload". */
export function nameKey(s: string): string {
  const base = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase()
  return base.replace(/&/g, 'and').replace(/[^\p{L}\p{N}]/gu, '') || base.trim()
}

export function artistKey(artist: string): string {
  return nameKey(artist.trim().replace(/^the\s+(?=\S)/i, ''))
}

const EDITION = /\s*[([][^)\]]*\b(remaster(ed)?|deluxe|edition|version|japan(ese)?|expanded|anniversary|bonus|box set|explicit)\b[^)\]]*[)\]]/gi

/** '' = sem álbum. Edições (deluxe, remaster…) contam como o mesmo álbum. */
export function albumKey(album: string): string {
  const s = album.trim()
  if (/^(unknown( album)?|none|n\/a|-)?$/i.test(s)) return ''
  return nameKey(s.replace(EDITION, '') || s)
}

/** Valor mais frequente (no empate, o primeiro que apareceu). */
function mostCommon(values: string[]): string {
  const n = new Map<string, number>()
  for (const v of values) if (v) n.set(v, (n.get(v) ?? 0) + 1)
  let best = ''
  for (const [v, c] of n) if (c > (n.get(best) ?? 0)) best = v
  return best
}

function groupBy<T>(items: T[], keyOf: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const it of items) {
    const k = keyOf(it)
    const g = out.get(k)
    if (g) g.push(it)
    else out.set(k, [it])
  }
  return out
}

export interface BandGroup {
  key: string
  name: string
  songs: SongEntry[]
  /** Capas (caminhos), uma por álbum, dos álbuns com mais músicas para os com menos. */
  covers: string[]
  /** Quantidade de álbuns diferentes (sem contar músicas sem álbum). */
  albums: number
}

export function groupByBand(songs: SongEntry[]): BandGroup[] {
  return [...groupBy(songs, (s) => artistKey(s.artist))]
    .map(([key, list]) => {
      const albums = [...groupBy(list, (s) => albumKey(s.album))].sort((a, b) => b[1].length - a[1].length)
      return {
        key,
        name: mostCommon(list.map((s) => s.artist)) || 'Desconhecido',
        songs: [...list].sort((a, b) => collator.compare(a.name, b.name)),
        covers: albums.map(([, l]) => l.find((s) => s.albumArt)?.albumArt).filter((a): a is string => !!a),
        albums: albums.filter(([k]) => k).length
      }
    })
    .sort((a, b) => collator.compare(a.name, b.name))
}

export interface AlbumGroup {
  key: string
  name: string
  year: string
  artMd5: string | null
  charts: EncoreChart[]
  /** Músicas diferentes (`charts` pode ter várias versões da mesma). */
  songs: number
  /** Álbum "de verdade": tem ao menos 3 músicas diferentes. Os outros são singles, demos, coletâneas… */
  main: boolean
}

export const countSongs = (charts: EncoreChart[]): number => new Set(charts.map((c) => nameKey(c.name))).size

/** Álbuns em ordem de lançamento: primeiro os principais, depois singles/demos e, no fim, as sem álbum. */
export function groupByAlbum(charts: EncoreChart[]): AlbumGroup[] {
  const rank = (g: AlbumGroup) => (g.key === '' ? 2 : g.main ? 0 : 1)
  return [...groupBy(charts, (c) => albumKey(c.album))]
    .map(([key, list]) => ({
      key,
      name: key ? mostCommon(list.map((c) => c.album.trim())) : 'Sem álbum',
      year: key ? mostCommon(list.map((c) => c.year.match(/\d{4}/)?.[0] ?? '')) : '',
      artMd5: mostCommon(list.map((c) => c.albumArtMd5 ?? '')) || null,
      charts: [...list].sort((a, b) => collator.compare(a.name, b.name)),
      songs: countSongs(list),
      main: key !== '' && countSongs(list) >= 3
    }))
    .sort((a, b) => rank(a) - rank(b) || (a.year || '9999').localeCompare(b.year || '9999') || collator.compare(a.name, b.name))
}
