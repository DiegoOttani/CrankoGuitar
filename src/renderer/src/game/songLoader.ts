import type { Difficulty, SongEntry } from '../../../shared/types'
import { AUTOGEN_VERSION, type AutoChart } from '../autogen/analyze'
import type { AutogenMessage } from '../autogen/worker'
import { shiftChart, type Chart } from '../chart/model'
import { parseChartText } from '../chart/parseChart'
import { parseMidiBytes } from '../chart/parseMidi'
import type { AudioEngine, Stem } from '../core/audioEngine'

export interface LoadedSong {
  entry: SongEntry
  chart: Chart
  stems: Stem[]
  duration: number
}

export type Status = (text: string, progress?: number) => void

const api = () => window.cranko

/** Lê só o chart (rápido) para saber quais dificuldades existem. */
export async function peekChart(entry: SongEntry): Promise<Chart | null> {
  if (entry.source === 'audio') {
    if (!entry.hasAutoChart || !entry.autoChartFile) return null
    try {
      const json = JSON.parse(new TextDecoder().decode(await api().readFile(entry.autoChartFile))) as AutoChart
      return json.version === AUTOGEN_VERSION ? json : null
    } catch {
      return null
    }
  }
  return parseCloneHero(entry)
}

async function parseCloneHero(entry: SongEntry, endSec?: number): Promise<Chart> {
  const bytes = await api().readFile(entry.chartFile!)
  const chart = entry.chartFile!.toLowerCase().endsWith('.chart')
    ? parseChartText(new TextDecoder().decode(bytes), endSec)
    : parseMidiBytes(bytes, endSec)
  return shiftChart(chart, (entry.delayMs ?? 0) / 1000)
}

function mixdown(buffers: AudioBuffer[]): { samples: Float32Array; sampleRate: number } {
  const sr = buffers[0].sampleRate
  const len = Math.max(...buffers.map((b) => b.length))
  const out = new Float32Array(len)
  for (const b of buffers) {
    for (let c = 0; c < b.numberOfChannels; c++) {
      const d = b.getChannelData(c)
      const g = 1 / (b.numberOfChannels * buffers.length)
      for (let i = 0; i < d.length; i++) out[i] += d[i] * g
    }
  }
  return { samples: out, sampleRate: sr }
}

export function generateInWorker(buffers: AudioBuffer[], onProgress: (p: number) => void): Promise<AutoChart> {
  const { samples, sampleRate } = mixdown(buffers)
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../autogen/worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<AutogenMessage>) => {
      const m = e.data
      if (m.type === 'progress') onProgress(m.value)
      else {
        worker.terminate()
        if (m.type === 'done') resolve(m.chart)
        else reject(new Error(m.message))
      }
    }
    worker.onerror = (e) => {
      worker.terminate()
      reject(new Error(e.message))
    }
    worker.postMessage({ samples, sampleRate }, [samples.buffer])
  })
}

export async function loadSong(
  entry: SongEntry,
  engine: AudioEngine,
  status: Status,
  opts: { regenerate?: boolean } = {}
): Promise<LoadedSong> {
  status('Carregando áudio…', 0)
  const stems: Stem[] = []
  for (let i = 0; i < entry.audioFiles.length; i++) {
    const file = entry.audioFiles[i]
    const bytes = await api().readFile(file)
    status('Decodificando áudio…', (i + 0.5) / entry.audioFiles.length)
    try {
      const buffer = await engine.decode(bytes)
      const name = file.split(/[\\/]/).pop()!.toLowerCase()
      stems.push({ buffer, isGuitar: /^guitar\./.test(name) })
    } catch (e) {
      console.warn('Falha ao decodificar', file, e)
    }
  }
  if (stems.length === 0) throw new Error('Não foi possível decodificar o áudio desta música.')
  const duration = Math.max(...stems.map((s) => s.buffer.duration))

  let chart: Chart | null = null
  if (entry.source === 'clonehero') {
    status('Lendo chart…')
    chart = await parseCloneHero(entry, duration)
  } else {
    if (!opts.regenerate) chart = await peekChart(entry)
    if (!chart) {
      status('Gerando notas automaticamente…', 0)
      const auto = await generateInWorker(
        stems.map((s) => s.buffer),
        (p) => status('Gerando notas automaticamente…', p)
      )
      entry.autoChartFile = await api().writeAutoChart(entry.id, JSON.stringify(auto))
      entry.hasAutoChart = true
      chart = auto
    }
  }
  if (Object.keys(chart.tracks).length === 0) throw new Error('Este chart não tem notas de guitarra.')
  return { entry, chart, stems, duration }
}

export function availableDifficulties(chart: Chart | null, entry: SongEntry): Difficulty[] {
  if (!chart) return entry.source === 'audio' ? ['easy', 'medium', 'hard', 'expert'] : []
  return (['easy', 'medium', 'hard', 'expert'] as Difficulty[]).filter((d) => (chart.tracks[d]?.notes.length ?? 0) > 0)
}
