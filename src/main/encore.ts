import { promises as fs } from 'node:fs'
import { join, relative } from 'node:path'
import {
  countEncoreFilters,
  type DownloadProgress,
  type EncoreChart,
  type EncoreFilters,
  type EncoreSearchResult
} from '../shared/types'
import { ENCORE_MARKER, extractSng, getLibraryRoot, sanitizeName } from './library'

const SEARCH_URL = 'https://api.enchor.us/search'
const ADVANCED_URL = 'https://api.enchor.us/search/advanced'
const FILES_URL = 'https://files.enchor.us'

/** Texto para a busca avançada: `exact` = igual (sem diferenciar maiúsculas), `exclude` = não contém. */
const textField = (value = '', exact = false) => ({ value: value.trim().slice(0, 200), exact, exclude: false })

/** Número dentro de [min, max] ou null. */
function num(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'number' ? v : v == null || v === '' ? NaN : Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null
}

function advancedBody(query: string, page: number, f: EncoreFilters, perPage?: number): Record<string, unknown> {
  return {
    instrument: 'guitar',
    difficulty: null,
    drumType: null,
    source: 'website',
    // na busca avançada o texto livre vira "nome da música contém"
    name: textField(query),
    artist: textField(f.artist, f.artistExact),
    album: textField(f.album),
    genre: textField(f.genre),
    year: textField(),
    charter: textField(f.charter),
    minLength: num(f.minLength, 0, 600),
    maxLength: num(f.maxLength, 0, 600),
    minIntensity: num(f.minDiff, 0, 6),
    maxIntensity: num(f.maxDiff, 0, 6),
    minAverageNPS: null,
    maxAverageNPS: null,
    minMaxNPS: null,
    maxMaxNPS: null,
    minYear: num(f.minYear, 1900, 2100),
    maxYear: num(f.maxYear, 1900, 2100),
    modifiedAfter: null,
    hash: '',
    trackHash: '',
    hasSoloSections: f.onlySolos ? true : null,
    hasForcedNotes: null,
    hasOpenNotes: null,
    hasTapNotes: null,
    hasLyrics: null,
    hasVocals: null,
    hasRollLanes: null,
    has2xKick: null,
    hasIssues: f.noIssues ? false : null,
    hasVideoBackground: null,
    modchart: null,
    page: Math.max(1, page),
    ...(perPage ? { per_page: num(perPage, 1, 250) } : {})
  }
}

export async function encoreSearch(
  query: string,
  page: number,
  filters?: EncoreFilters,
  perPage?: number
): Promise<EncoreSearchResult> {
  const advanced = filters && countEncoreFilters(filters) > 0
  const res = await fetch(advanced ? ADVANCED_URL : SEARCH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      advanced
        ? advancedBody(query, page, filters, perPage)
        : {
            search: query,
            page: Math.max(1, page),
            instrument: 'guitar',
            difficulty: null,
            drumType: null,
            source: 'website'
          }
    )
  })
  if (!res.ok) throw new Error(`Encore respondeu ${res.status}`)
  const j = (await res.json()) as { found: number; page: number; data: Record<string, unknown>[] }
  const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))
  return {
    found: j.found ?? 0,
    page: j.page ?? page,
    data: (j.data ?? []).map((d) => ({
      name: str(d.name),
      artist: str(d.artist),
      album: str(d.album),
      genre: str(d.genre),
      year: str(d.year),
      charter: str(d.charter),
      md5: str(d.md5),
      albumArtMd5: d.albumArtMd5 ? str(d.albumArtMd5) : null,
      song_length: typeof d.song_length === 'number' ? d.song_length : null,
      diff_guitar: typeof d.diff_guitar === 'number' ? d.diff_guitar : null,
      hasVideoBackground: Boolean(d.hasVideoBackground)
    }))
  }
}

export async function encoreDownload(
  chart: EncoreChart,
  onProgress: (p: DownloadProgress) => void
): Promise<string> {
  if (!/^[0-9a-f]{32}$/i.test(chart.md5)) throw new Error('md5 inválido')
  const dir = join(
    getLibraryRoot(),
    'Encore',
    sanitizeName(`${chart.artist} - ${chart.name}${chart.charter ? ` (${chart.charter})` : ''}`)
  )
  try {
    await fs.access(dir)
    await writeEncoreMarker(dir, chart.md5)
    onProgress({ md5: chart.md5, received: 1, total: 1, done: true })
    return relative(getLibraryRoot(), dir) // já baixada
  } catch {
    /* segue */
  }
  const res = await fetch(`${FILES_URL}/${chart.md5}.sng`)
  if (!res.ok || !res.body) throw new Error(`Download falhou (${res.status})`)
  const total = Number(res.headers.get('content-length') ?? 0)
  let received = 0
  let last = 0
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctrl) {
      received += chunk.byteLength
      const now = Date.now()
      if (now - last > 100) {
        last = now
        onProgress({ md5: chart.md5, received, total, done: false })
      }
      ctrl.enqueue(chunk)
    }
  })
  try {
    await extractSng(res.body.pipeThrough(counter), dir)
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true })
    throw e
  }
  await writeEncoreMarker(dir, chart.md5)
  onProgress({ md5: chart.md5, received, total, done: true })
  return relative(getLibraryRoot(), dir)
}

/** Guarda o md5 do Encore na pasta, para reconhecer a música como já baixada. */
async function writeEncoreMarker(dir: string, md5: string): Promise<void> {
  try {
    await fs.writeFile(join(dir, ENCORE_MARKER), JSON.stringify({ md5 }))
  } catch {
    /* sem marcador, ainda dá para reconhecer por artista/música/charter */
  }
}
