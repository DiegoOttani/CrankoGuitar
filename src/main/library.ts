import { promises as fs, createReadStream, createWriteStream } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { shell } from 'electron'
import { SngStream } from 'parse-sng'
import type { ImportResult, SongEntry } from '../shared/types'

export const AUDIO_EXT = ['.mp3', '.ogg', '.opus', '.wav', '.flac', '.m4a', '.aac', '.webm']
export const AUTOCHART_SUFFIX = '.cranko.json'
/** Arquivo gravado nas pastas baixadas do Encore com o md5 do chart. */
export const ENCORE_MARKER = 'cranko-encore.json'
const CHART_FILES = ['notes.chart', 'notes.mid', 'notes.midi']
const ART_FILES = ['album.png', 'album.jpg', 'album.jpeg']

let libraryRoot = ''

export function setLibraryRoot(root: string): void {
  libraryRoot = resolve(root)
}
export function getLibraryRoot(): string {
  return libraryRoot
}

/** Garante que `p` esteja dentro da biblioteca. Lança erro se não estiver. */
export function assertInLibrary(p: string): string {
  const abs = resolve(p)
  if (abs !== libraryRoot && !abs.startsWith(libraryRoot + sep)) {
    throw new Error('Caminho fora da biblioteca: ' + p)
  }
  return abs
}

export function sanitizeName(s: string): string {
  return s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Sem nome'
}

export function parseSongIni(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('[') || line.startsWith(';') || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq < 0) continue
    out[line.slice(0, eq).trim().toLowerCase()] = line.slice(eq + 1).trim()
  }
  return out
}

function num(v: string | undefined): number | undefined {
  if (v === undefined || v === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

/** Remove tags de formatação do Clone Hero (<color=...>, <b> ...). */
function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, '').trim()
}

function splitArtistTitle(name: string): { artist: string; title: string } {
  const m = name.match(/^(.+?)\s+-\s+(.+)$/)
  if (m) return { artist: m[1].trim(), title: m[2].trim() }
  return { artist: 'Desconhecido', title: name.trim() }
}

async function readDirSafe(dir: string) {
  try {
    return await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

/** Extrai um arquivo .sng (stream) para uma pasta. */
export async function extractSng(stream: ReadableStream<Uint8Array>, outDir: string): Promise<void> {
  await fs.mkdir(outDir, { recursive: true })
  await new Promise<void>((res, rej) => {
    const sng = new SngStream(stream, { generateSongIni: true })
    sng.on('file', (fileName, fileStream, nextFile) => {
      const target = join(outDir, sanitizeName(basename(fileName)))
      pipeline(Readable.fromWeb(fileStream as never), createWriteStream(target))
        .then(() => (nextFile ? nextFile() : res()))
        .catch(rej)
    })
    sng.on('error', rej)
    sng.start()
  })
}

async function extractSngFile(file: string, outDir: string): Promise<void> {
  const web = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream<Uint8Array>
  await extractSng(web, outDir)
}

async function uniqueDir(base: string): Promise<string> {
  let p = base
  for (let i = 2; ; i++) {
    try {
      await fs.access(p)
      p = `${base} (${i})`
    } catch {
      return p
    }
  }
}

async function makeCloneHeroEntry(dir: string, files: string[]): Promise<SongEntry | null> {
  const lower = new Map(files.map((f) => [f.toLowerCase(), f]))
  const chartName = CHART_FILES.map((c) => lower.get(c)).find(Boolean)
  if (!chartName) return null
  let ini: Record<string, string> = {}
  const iniName = lower.get('song.ini')
  if (iniName) {
    try {
      ini = parseSongIni(await fs.readFile(join(dir, iniName), 'utf8'))
    } catch {
      /* ignora */
    }
  }
  const audioFiles = files
    .filter((f) => AUDIO_EXT.includes(extname(f).toLowerCase()))
    .filter((f) => !/^(preview|crowd)/i.test(f))
    .map((f) => join(dir, f))
  if (audioFiles.length === 0) return null
  const art = ART_FILES.map((a) => lower.get(a)).find(Boolean)
  let encoreMd5: string | undefined
  if (lower.has(ENCORE_MARKER)) {
    try {
      const m = JSON.parse(await fs.readFile(join(dir, lower.get(ENCORE_MARKER)!), 'utf8')) as { md5?: unknown }
      if (typeof m.md5 === 'string') encoreMd5 = m.md5
    } catch {
      /* ignora */
    }
  }
  const fallback = splitArtistTitle(basename(dir))
  return {
    id: relative(libraryRoot, dir),
    source: 'clonehero',
    name: stripTags(ini.name || fallback.title),
    artist: stripTags(ini.artist || fallback.artist),
    album: stripTags(ini.album || ''),
    charter: stripTags(ini.charter || ini.frets || ''),
    year: ini.year || '',
    genre: ini.genre || '',
    dir,
    chartFile: join(dir, chartName),
    audioFiles,
    albumArt: art ? join(dir, art) : undefined,
    lengthMs: num(ini.song_length),
    delayMs: num(ini.delay),
    previewStartMs: num(ini.preview_start_time),
    diffGuitar: num(ini.diff_guitar),
    encoreMd5
  }
}

async function walk(dir: string, out: SongEntry[], depth: number): Promise<void> {
  if (depth > 8) return
  let entries = await readDirSafe(dir)

  // .sng soltos na biblioteca são extraídos para pastas (uma vez só).
  const sngs = entries.filter((e) => e.isFile() && extname(e.name).toLowerCase() === '.sng')
  if (sngs.length) {
    for (const s of sngs) {
      const file = join(dir, s.name)
      try {
        await extractSngFile(file, await uniqueDir(join(dir, basename(s.name, extname(s.name)))))
        await fs.unlink(file)
      } catch (e) {
        console.error('Falha ao extrair', file, e)
      }
    }
    entries = await readDirSafe(dir)
  }

  const files = entries.filter((e) => e.isFile()).map((e) => e.name)
  const ch = await makeCloneHeroEntry(dir, files)
  if (ch) {
    out.push(ch)
    return
  }
  for (const f of files) {
    const ext = extname(f).toLowerCase()
    if (!AUDIO_EXT.includes(ext)) continue
    const full = join(dir, f)
    const { artist, title } = splitArtistTitle(basename(f, ext))
    const autoChartFile = full + AUTOCHART_SUFFIX
    let hasAutoChart = false
    try {
      await fs.access(autoChartFile)
      hasAutoChart = true
    } catch {
      /* sem cache */
    }
    out.push({
      id: relative(libraryRoot, full),
      source: 'audio',
      name: title,
      artist,
      album: '',
      charter: 'Auto (CrankoGuitar)',
      year: '',
      genre: '',
      dir,
      audioFiles: [full],
      hasAutoChart,
      autoChartFile
    })
  }
  for (const e of entries) {
    if (e.isDirectory() && !e.name.startsWith('.')) await walk(join(dir, e.name), out, depth + 1)
  }
}

export async function scanLibrary(): Promise<SongEntry[]> {
  await fs.mkdir(libraryRoot, { recursive: true })
  const out: SongEntry[] = []
  await walk(libraryRoot, out, 0)
  out.sort((a, b) => a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name))
  return out
}

/**
 * Exclui uma música da biblioteca, mandando para a Lixeira (dá para recuperar).
 * Músicas Clone Hero: a pasta inteira. Áudio solto: o arquivo e o chart gerado em cache.
 */
export async function deleteSong(songId: string): Promise<void> {
  const target = assertInLibrary(join(libraryRoot, songId))
  if (target === libraryRoot) throw new Error('Caminho inválido')
  const st = await fs.stat(target)
  if (st.isDirectory()) {
    await shell.trashItem(target)
  } else {
    await shell.trashItem(target)
    const cache = target + AUTOCHART_SUFFIX
    try {
      await fs.access(cache)
      await shell.trashItem(cache)
    } catch {
      /* sem cache */
    }
  }
  // remove pastas que ficaram vazias (exceto a raiz da biblioteca)
  let dir = dirname(target)
  while (dir !== libraryRoot && dir.startsWith(libraryRoot + sep)) {
    const rest = await readDirSafe(dir)
    if (rest.length) break
    await fs.rmdir(dir).catch(() => undefined)
    dir = dirname(dir)
  }
}

export async function writeAutoChart(songId: string, json: string): Promise<string> {
  const audio = assertInLibrary(join(libraryRoot, songId))
  const target = audio + AUTOCHART_SUFFIX
  await fs.writeFile(target, json, 'utf8')
  return target
}

/** Importa arquivos/pastas escolhidos pelo usuário para dentro da biblioteca. */
export async function importPaths(paths: string[]): Promise<ImportResult> {
  const result: ImportResult = { imported: 0, errors: [] }
  const myMusic = join(libraryRoot, 'Minhas Músicas')
  const imported = join(libraryRoot, 'Importadas')
  for (const p of paths) {
    try {
      const st = await fs.stat(p)
      const name = basename(p)
      const ext = extname(p).toLowerCase()
      if (st.isDirectory()) {
        await fs.cp(p, await uniqueDir(join(imported, sanitizeName(name))), { recursive: true })
        result.imported++
      } else if (ext === '.sng') {
        await extractSngFile(p, await uniqueDir(join(imported, sanitizeName(basename(p, ext)))))
        result.imported++
      } else if (AUDIO_EXT.includes(ext)) {
        await fs.mkdir(myMusic, { recursive: true })
        const target = join(myMusic, sanitizeName(name))
        await fs.copyFile(p, target)
        result.imported++
      } else if (CHART_FILES.includes(name.toLowerCase()) || name.toLowerCase() === 'song.ini') {
        // Arquivo de dentro de uma pasta de música: importa a pasta inteira.
        const dir = dirname(p)
        await fs.cp(dir, await uniqueDir(join(imported, sanitizeName(basename(dir)))), { recursive: true })
        result.imported++
      } else {
        result.errors.push(`${name}: formato não suportado`)
      }
    } catch (e) {
      result.errors.push(`${basename(p)}: ${(e as Error).message}`)
    }
  }
  return result
}
