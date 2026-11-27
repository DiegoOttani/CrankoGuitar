import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { DownloadProgress, EncoreChart, EncoreSearchResult } from '../shared/types'
import { extractSng, getLibraryRoot, sanitizeName } from './library'

const SEARCH_URL = 'https://api.enchor.us/search'
const FILES_URL = 'https://files.enchor.us'

export async function encoreSearch(query: string, page: number): Promise<EncoreSearchResult> {
  const res = await fetch(SEARCH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      search: query,
      page: Math.max(1, page),
      instrument: 'guitar',
      difficulty: null,
      drumType: null,
      source: 'website'
    })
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
): Promise<void> {
  if (!/^[0-9a-f]{32}$/i.test(chart.md5)) throw new Error('md5 inválido')
  const dir = join(
    getLibraryRoot(),
    'Encore',
    sanitizeName(`${chart.artist} - ${chart.name}${chart.charter ? ` (${chart.charter})` : ''}`)
  )
  try {
    await fs.access(dir)
    onProgress({ md5: chart.md5, received: 1, total: 1, done: true })
    return // já baixada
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
  onProgress({ md5: chart.md5, received, total, done: true })
}
