// Geração automática de chart a partir de um arquivo de áudio.
//
// Etapas:
//  1. STFT -> fluxo espectral (novidade) total e por banda
//  2. Estimativa de BPM por autocorrelação da novidade
//  3. Rastreamento de batidas por programação dinâmica (Ellis 2007)
//  4. Detecção de onsets (picos da novidade) e quantização na grade de 1/16
//  5. Para cada dificuldade: seleção das notas mais fortes respeitando densidade,
//     pistas pelo "registro" do som atacado (graves à esquerda, agudos à direita),
//     acordes nos acentos fortes, sustains em espaços longos e frases de energia.
import type { Difficulty } from '../../../shared/types'
import type { BeatLine, Chart, Note, StarPhrase, Track } from '../chart/model'
import { sortNotes } from '../chart/model'
import { downsample, FFT, hann, movingAverage, percentile } from './dsp'

export const AUTOGEN_VERSION = 4

export interface AutoChart extends Chart {
  version: number
  bpm: number
  duration: number
}

export interface Features {
  hop: number // segundos por frame
  /** tempo (s) do centro do frame 0 */
  t0: number
  novelty: Float32Array
  low: Float32Array
  rms: Float32Array
  /** "Registro" (centroide log-frequência do que foi atacado) por frame. */
  register: Float32Array
}

const TARGET_SR = 22050
const FRAME = 1024
const HOP = 256

export function computeFeatures(samples: Float32Array, sampleRate: number): Features {
  const factor = Math.max(1, Math.round(sampleRate / TARGET_SR))
  const x = downsample(samples, factor)
  const sr = sampleRate / factor
  const hop = HOP / sr
  const frames = Math.max(0, Math.floor((x.length - FRAME) / HOP) + 1)
  const win = hann(FRAME)
  const fft = new FFT(FRAME)
  const re = new Float32Array(FRAME)
  const im = new Float32Array(FRAME)
  const bins = FRAME / 2
  let prev = new Float32Array(bins)
  let cur = new Float32Array(bins)

  const binHz = sr / FRAME
  const lowMax = Math.round(200 / binHz)
  const regMin = Math.max(1, Math.round(100 / binHz))
  const regMax = Math.min(bins - 1, Math.round(5000 / binHz))
  const logF = new Float32Array(bins)
  for (let k = 1; k < bins; k++) logF[k] = Math.log2(k * binHz)

  const novelty = new Float32Array(frames)
  const low = new Float32Array(frames)
  const rms = new Float32Array(frames)
  const register = new Float32Array(frames)

  for (let f = 0; f < frames; f++) {
    const off = f * HOP
    let energy = 0
    for (let i = 0; i < FRAME; i++) {
      const v = x[off + i]
      energy += v * v
      re[i] = v * win[i]
      im[i] = 0
    }
    rms[f] = Math.sqrt(energy / FRAME)
    fft.transform(re, im)
    let total = 0
    let lowSum = 0
    let wSum = 0
    let wLog = 0
    for (let k = 1; k < bins; k++) {
      const mag = Math.log1p(100 * Math.hypot(re[k], im[k]))
      cur[k] = mag
      const d = mag - prev[k]
      if (d > 0) {
        total += d
        if (k <= lowMax) lowSum += d
        if (k >= regMin && k <= regMax) {
          wSum += d
          wLog += d * logF[k]
        }
      }
    }
    novelty[f] = f === 0 ? 0 : total
    low[f] = f === 0 ? 0 : lowSum
    register[f] = wSum > 0 ? wLog / wSum : 0
    const t = prev
    prev = cur
    cur = t
  }

  // remove tendência local e normaliza
  const trend = movingAverage(novelty, Math.round(0.4 / hop))
  const maxN = percentile(novelty, 0.99) || 1
  for (let i = 0; i < frames; i++) novelty[i] = Math.max(0, novelty[i] - trend[i]) / maxN
  const lowTrend = movingAverage(low, Math.round(0.4 / hop))
  const maxL = percentile(low, 0.99) || 1
  for (let i = 0; i < frames; i++) low[i] = Math.max(0, low[i] - lowTrend[i]) / maxL

  // t0 = centro do frame + correção empírica do pico de fluxo
  return { hop, t0: FRAME / 2 / sr + 0.01, novelty, low, rms, register }
}

/** Estima o período da batida (em frames) por autocorrelação ponderada. */
export function estimateTempo(novelty: Float32Array, hop: number): { bpm: number; period: number } {
  const minBpm = 60
  const maxBpm = 200
  const minLag = Math.floor(60 / (maxBpm * hop))
  const maxLag = Math.ceil(60 / (minBpm * hop))
  const n = novelty.length
  const scores = new Float32Array(maxLag + 2)
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let s = 0
    for (let i = lag; i < n; i++) s += novelty[i] * novelty[i - lag]
    scores[lag] = s / Math.max(1, n - lag)
  }
  let best = minLag
  let bestScore = -Infinity
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = 60 / (lag * hop)
    const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2))
    // reforça com harmônicos (2x e 0.5x) para estabilidade
    const s2 = lag * 2 <= maxLag + 1 ? scores[lag * 2] : 0
    const sc = (scores[lag] + 0.5 * s2) * w
    if (sc > bestScore) {
      bestScore = sc
      best = lag
    }
  }
  // refinamento parabólico
  const a = scores[best - 1] ?? 0
  const b = scores[best]
  const c = scores[best + 1] ?? 0
  const denom = a - 2 * b + c
  const shift = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0
  const period = best + shift
  return { bpm: 60 / (period * hop), period }
}

/** Rastreamento de batidas por programação dinâmica. Retorna índices de frame. */
export function trackBeats(novelty: Float32Array, period: number, tightness = 100): number[] {
  const n = novelty.length
  if (n === 0) return []
  const cum = new Float32Array(n)
  const back = new Int32Array(n).fill(-1)
  const lo = Math.round(period / 2)
  const hi = Math.round(period * 2)
  for (let t = 0; t < n; t++) {
    let best = 0
    let bestIdx = -1
    for (let p = t - hi; p <= t - lo; p++) {
      if (p < 0) continue
      const ratio = (t - p) / period
      const sc = cum[p] - tightness * Math.pow(Math.log(ratio), 2)
      if (bestIdx < 0 || sc > best) {
        best = sc
        bestIdx = p
      }
    }
    cum[t] = novelty[t] + (bestIdx >= 0 ? Math.max(0, best) : 0)
    back[t] = bestIdx >= 0 && best > 0 ? bestIdx : -1
  }
  // começa do melhor ponto no fim
  let t = n - 1
  let bestEnd = -Infinity
  for (let i = Math.max(0, n - Math.round(period)); i < n; i++) {
    if (cum[i] > bestEnd) {
      bestEnd = cum[i]
      t = i
    }
  }
  const beats: number[] = []
  while (t >= 0) {
    beats.push(t)
    t = back[t]
  }
  beats.reverse()
  return beats
}

/** Estende a grade de batidas até o início e o fim da música. */
function extendBeats(beats: number[], period: number, duration: number): number[] {
  if (beats.length < 2) return beats
  const head: number[] = []
  for (let t = beats[0] - period; t >= 0; t -= period) head.unshift(t)
  const tail: number[] = []
  for (let t = beats[beats.length - 1] + period; t < duration; t += period) tail.push(t)
  return [...head, ...beats, ...tail]
}

interface Candidate {
  time: number
  strength: number
  low: number
  register: number
  level: number // 0 = batida, 1 = colcheia, 2 = semicolcheia
  beatIdx: number
  downbeat: boolean
}

interface GridPoint {
  time: number
  level: number
  beatIdx: number
}

function buildGrid(beatTimes: number[]): GridPoint[] {
  const grid: GridPoint[] = []
  for (let i = 0; i < beatTimes.length; i++) {
    const t0 = beatTimes[i]
    const t1 = i + 1 < beatTimes.length ? beatTimes[i + 1] : t0 + (t0 - (beatTimes[i - 1] ?? t0 - 0.5))
    const d = t1 - t0
    grid.push({ time: t0, level: 0, beatIdx: i })
    grid.push({ time: t0 + d * 0.25, level: 2, beatIdx: i })
    grid.push({ time: t0 + d * 0.5, level: 1, beatIdx: i })
    grid.push({ time: t0 + d * 0.75, level: 2, beatIdx: i })
  }
  return grid
}

function pickOnsets(feat: Features): { frame: number; strength: number }[] {
  const { novelty, hop } = feat
  const mean = movingAverage(novelty, Math.round(1.0 / hop))
  const radius = Math.max(2, Math.round(0.045 / hop))
  const floor = percentile(novelty, 0.6) * 0.5 + 0.02
  const out: { frame: number; strength: number }[] = []
  for (let i = 1; i < novelty.length - 1; i++) {
    const v = novelty[i]
    if (v < floor || v < mean[i] * 1.25) continue
    let isMax = true
    for (let k = Math.max(0, i - radius); k <= Math.min(novelty.length - 1, i + radius); k++) {
      if (novelty[k] > v || (novelty[k] === v && k < i)) {
        isMax = false
        break
      }
    }
    if (isMax) out.push({ frame: i, strength: v })
  }
  return out
}

interface DiffSpec {
  lanes: number
  maxLevel: number
  minGap: number
  nps: number // densidade média máxima (notas por segundo)
  chordPct: number // fração dos mais fortes que viram acorde
  tripleChordPct: number
  maxJump: number
}

const SPECS: Record<Difficulty, DiffSpec> = {
  easy: { lanes: 3, maxLevel: 0, minGap: 0.42, nps: 1.1, chordPct: 0, tripleChordPct: 0, maxJump: 2 },
  medium: { lanes: 4, maxLevel: 1, minGap: 0.24, nps: 2.0, chordPct: 0.03, tripleChordPct: 0, maxJump: 2 },
  hard: { lanes: 5, maxLevel: 1, minGap: 0.14, nps: 3.2, chordPct: 0.07, tripleChordPct: 0, maxJump: 3 },
  expert: { lanes: 5, maxLevel: 2, minGap: 0.075, nps: 5.0, chordPct: 0.1, tripleChordPct: 0.025, maxJump: 4 }
}

const LEVEL_WEIGHT = [1.0, 0.82, 0.62]

function selectNotes(cands: Candidate[], spec: DiffSpec, activeDuration: number): Candidate[] {
  const pool = cands.filter((c) => c.level <= spec.maxLevel)
  const target = Math.max(8, Math.round(spec.nps * activeDuration))
  const ranked = [...pool].sort(
    (a, b) =>
      b.strength * LEVEL_WEIGHT[b.level] * (b.downbeat ? 1.1 : 1) -
      a.strength * LEVEL_WEIGHT[a.level] * (a.downbeat ? 1.1 : 1)
  )
  const accepted: Candidate[] = []
  const times: number[] = [] // ordenado
  const near = (t: number) => {
    let lo = 0
    let hi = times.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (times[mid] < t) lo = mid + 1
      else hi = mid
    }
    const a = times[lo - 1]
    const b = times[lo]
    return (a !== undefined && t - a < spec.minGap) || (b !== undefined && b - t < spec.minGap)
  }
  for (const c of ranked) {
    if (accepted.length >= target) break
    if (near(c.time)) continue
    accepted.push(c)
    let lo = 0
    let hi = times.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (times[mid] < c.time) lo = mid + 1
      else hi = mid
    }
    times.splice(lo, 0, c.time)
  }
  return accepted.sort((a, b) => a.time - b.time)
}

/** Converte o registro em pistas pelo percentil local (janela de ±5s). */
function assignLanes(sel: Candidate[], spec: DiffSpec): number[] {
  const lanes: number[] = []
  let j0 = 0
  let j1 = 0
  for (let i = 0; i < sel.length; i++) {
    const t = sel[i].time
    while (sel[j0].time < t - 5) j0++
    while (j1 < sel.length && sel[j1].time <= t + 5) j1++
    let below = 0
    let equal = 0
    for (let j = j0; j < j1; j++) {
      if (sel[j].register < sel[i].register) below++
      else if (sel[j].register === sel[i].register) equal++
    }
    const q = (below + equal * 0.5) / Math.max(1, j1 - j0)
    let lane = Math.min(spec.lanes - 1, Math.floor(q * spec.lanes))
    // movimento relativo: se o registro mudou, garante que a pista também mude
    if (i > 0) {
      const prevLane = lanes[i - 1]
      const dReg = sel[i].register - sel[i - 1].register
      if (lane === prevLane && Math.abs(dReg) > 0.35) {
        lane = Math.max(0, Math.min(spec.lanes - 1, lane + (dReg > 0 ? 1 : -1)))
      }
      const gap = t - sel[i - 1].time
      const maxJump = gap < 0.16 ? 2 : spec.maxJump
      if (Math.abs(lane - prevLane) > maxJump) lane = prevLane + Math.sign(lane - prevLane) * maxJump
    }
    lanes.push(lane)
  }
  return lanes
}

function rmsAt(feat: Features, t: number): number {
  const i = Math.max(0, Math.min(feat.rms.length - 1, Math.round((t - feat.t0) / feat.hop)))
  return feat.rms[i]
}

function buildTrack(
  cands: Candidate[],
  spec: DiffSpec,
  feat: Features,
  activeDuration: number,
  beatPeriod: number
): Track {
  const sel = selectNotes(cands, spec, activeDuration)
  const lanes = assignLanes(sel, spec)
  const strongCut = percentile(
    sel.map((c) => c.strength + c.low),
    1 - spec.chordPct
  )
  const tripleCut = percentile(
    sel.map((c) => c.strength + c.low),
    1 - spec.tripleChordPct
  )
  // sustains: espaço longo depois da nota e o som continua presente.
  // Só os mais longos/fortes viram sustain (no máximo ~22% das notas).
  const sustainCandidates: { i: number; len: number; score: number }[] = []
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i]
    const next = sel[i + 1]?.time ?? c.time + 4
    if (next - c.time <= Math.max(0.6, beatPeriod * 2)) continue
    const ref = rmsAt(feat, c.time + 0.05)
    let end = c.time + 0.1
    let sum = 0
    let count = 0
    for (let t = c.time + 0.1; t < next - Math.max(0.18, beatPeriod * 0.5); t += feat.hop) {
      const r = rmsAt(feat, t)
      if (r < ref * 0.6) break
      sum += r / (ref || 1)
      count++
      end = t
    }
    const len = Math.min(4, end - c.time)
    if (len >= 0.4) sustainCandidates.push({ i, len, score: len * (count ? sum / count : 0) })
  }
  const maxSustains = Math.round(sel.length * 0.22)
  const sustains: number[] = []
  sustainCandidates
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSustains)
    .forEach((s) => (sustains[s.i] = s.len))

  const notes: Note[] = []
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i]
    const lane = lanes[i]
    const next = sel[i + 1]?.time ?? c.time + 4
    const gap = next - c.time
    const sustain = sustains[i] ?? 0

    notes.push({ time: c.time, lane, sustain })
    const score = c.strength + c.low
    const quickNeighbor = gap < 0.2 || (i > 0 && c.time - sel[i - 1].time < 0.2)
    if (spec.chordPct > 0 && c.level === 0 && score >= strongCut && !quickNeighbor) {
      const second = lane + 2 < spec.lanes ? lane + 2 : lane - 2
      if (second >= 0) notes.push({ time: c.time, lane: second, sustain })
      if (spec.tripleChordPct > 0 && score >= tripleCut) {
        const third = Math.min(lane, second) + 1
        if (third !== lane && third !== second) notes.push({ time: c.time, lane: third, sustain })
      }
    }
  }
  const sorted = sortNotes(notes)
  return { notes: sorted, starPhrases: makePhrases(sorted) }
}

export function makePhrases(notes: Note[]): StarPhrase[] {
  const out: StarPhrase[] = []
  if (notes.length < 20) return out
  let nextAt = notes[0].time + 12
  for (let i = 0; i < notes.length; i++) {
    if (notes[i].time < nextAt) continue
    // frase de ~8 notas (contando acordes como uma) começando aqui
    let count = 0
    let j = i
    let lastT = -1
    while (j < notes.length && count < 8) {
      if (notes[j].time !== lastT) {
        count++
        lastT = notes[j].time
      }
      j++
    }
    while (j < notes.length && notes[j].time === lastT) j++
    if (count < 6) break
    const end = notes[j - 1].time + 0.001
    if (end - notes[i].time > 10) {
      nextAt = notes[i].time + 2
      continue
    }
    out.push({ start: notes[i].time - 0.001, end })
    nextAt = end + 22
  }
  return out
}

export function generateChart(samples: Float32Array, sampleRate: number, onProgress?: (p: number) => void): AutoChart {
  const duration = samples.length / sampleRate
  onProgress?.(0.05)
  const feat = computeFeatures(samples, sampleRate)
  onProgress?.(0.45)
  const { bpm, period } = estimateTempo(feat.novelty, feat.hop)
  onProgress?.(0.55)
  const beatFrames = trackBeats(feat.novelty, period)
  onProgress?.(0.75)
  const beatPeriod = period * feat.hop
  let beatTimes = extendBeats(beatFrames.map((f) => f * feat.hop + feat.t0), beatPeriod, duration)
  if (beatTimes.length < 2) {
    beatTimes = []
    for (let t = 0; t < duration; t += beatPeriod) beatTimes.push(t)
  }

  // fase do compasso: posição (mod 4) com mais energia de grave
  const phaseScore = [0, 0, 0, 0]
  beatTimes.forEach((bt, i) => (phaseScore[i % 4] += feat.low[Math.round((bt - feat.t0) / feat.hop)] ?? 0))
  const phase = phaseScore.indexOf(Math.max(...phaseScore))
  const beats: BeatLine[] = beatTimes.map((time, i) => ({ time, strong: (i - phase) % 4 === 0 }))

  // onsets quantizados na grade
  const grid = buildGrid(beatTimes)
  const onsets = pickOnsets(feat)
  const byGrid = new Map<number, Candidate>()
  let gi = 0
  for (const o of onsets) {
    const t = o.frame * feat.hop + feat.t0
    while (gi + 1 < grid.length && Math.abs(grid[gi + 1].time - t) <= Math.abs(grid[gi].time - t)) gi++
    const g = grid[gi]
    if (!g) continue
    const tolerance = beatPeriod * 0.2
    if (Math.abs(g.time - t) > tolerance) continue
    const prev = byGrid.get(gi)
    if (prev && prev.strength >= o.strength) continue
    const regFrame = Math.min(feat.register.length - 1, o.frame + 1)
    byGrid.set(gi, {
      // grade só classifica (batida/colcheia/semicolcheia); o tempo vem do ataque real
      time: Math.abs(g.time - t) < 0.012 ? g.time : t,
      strength: o.strength,
      low: feat.low[o.frame] ?? 0,
      register: feat.register[regFrame] || feat.register[o.frame],
      level: g.level,
      beatIdx: g.beatIdx,
      downbeat: g.level === 0 && (g.beatIdx - phase) % 4 === 0
    })
  }
  const cands = [...byGrid.values()].filter((c) => c.time > 0.2).sort((a, b) => a.time - b.time)
  // duração "ativa": soma dos trechos com onsets (ignora silêncios longos)
  let active = 0
  for (let i = 1; i < cands.length; i++) active += Math.min(2, cands[i].time - cands[i - 1].time)
  active = Math.max(active, 10)

  const tracks: Chart['tracks'] = {}
  for (const diff of ['easy', 'medium', 'hard', 'expert'] as Difficulty[]) {
    tracks[diff] = buildTrack(cands, SPECS[diff], feat, active, beatPeriod)
  }
  onProgress?.(1)
  return { version: AUTOGEN_VERSION, bpm: Math.round(bpm * 10) / 10, duration, tracks, beats }
}
