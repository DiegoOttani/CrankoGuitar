// Lógica de julgamento e pontuação (sem renderização), testável isoladamente.
import type { WrongPressMode } from '../../../shared/types'
import { LANES, type Note, type Track } from '../chart/model'

export type Rating = 'perfect' | 'great' | 'good'

export interface Windows {
  perfect: number
  great: number
  good: number
}
/** Janelas de acerto com assistência (segundos, para cada lado). */
export const WINDOWS: Windows = { perfect: 0.045, great: 0.09, good: 0.14 }
/** Sem assistência: só Perfeito/Ótimo; fora de ±100 ms é erro (próximo do Guitar Flash). */
export const STRICT_WINDOWS: Windows = { perfect: 0.045, great: 0.1, good: 0.1 }
/** Sem assistência, apertar a pista certa até este tempo antes da nota conta como erro ("cedo"). */
export const EARLY_MISS = 0.16
const POINTS: Record<Rating, number> = { perfect: 50, great: 40, good: 30 }
const SUSTAIN_POINTS_PER_SEC = 60
const STAR_DRAIN_PER_SEC = 1 / 28
const PHRASE_ENERGY = 0.25

export interface NoteState extends Note {
  index: number
  judged: boolean
  hit: boolean
  rating?: Rating
  /** Tempo em que o sustain terminou (soltou ou acabou). */
  sustainDoneAt?: number
  phrase: number // índice da frase de energia ou -1
}

export interface SessionEvents {
  onHit?(n: NoteState, rating: Rating, delta: number): void
  onMiss?(n: NoteState): void
  onWrongPress?(lane: number): void
  /** Apertou cedo demais a pista da próxima nota (sem assistência): a nota conta como erro. */
  onEarly?(n: NoteState): void
  onPhraseComplete?(): void
  onStarActivate?(): void
  onStarEnd?(): void
  onFail?(): void
  onComboBreak?(previous: number): void
}

export interface SessionStats {
  perfect: number
  great: number
  good: number
  miss: number
  total: number
}

export function ratingFor(delta: number, w: Windows = WINDOWS): Rating | null {
  const a = Math.abs(delta)
  if (a <= w.perfect) return 'perfect'
  if (a <= w.great) return 'great'
  if (a <= w.good) return 'good'
  return null
}

export function starsFor(accuracy: number): number {
  if (accuracy >= 0.95) return 5
  if (accuracy >= 0.85) return 4
  if (accuracy >= 0.7) return 3
  if (accuracy >= 0.5) return 2
  return 1
}

export class GameSession {
  readonly notes: NoteState[]
  private readonly byLane: number[][] = Array.from({ length: LANES }, () => [])
  private readonly laneNext = new Array<number>(LANES).fill(0)
  private readonly holding: (NoteState | null)[] = new Array(LANES).fill(null)
  /** Frases de energia já quebradas (as notas voltam ao normal). */
  readonly phraseBroken: boolean[]
  private readonly win: Windows
  private readonly phraseRemaining: number[]
  private lastUpdate = -Infinity

  score = 0
  combo = 0
  maxCombo = 0
  energy = 0
  starActive = false
  rock = 0.5
  failed = false
  readonly stats: SessionStats

  constructor(
    track: Track,
    private readonly events: SessionEvents = {},
    private readonly noFail = false,
    private readonly wrongPress: WrongPressMode = 'ignore',
    /** Assistência de tempo (janela maior, sem erro por apertar cedo). */
    private readonly assist = true
  ) {
    this.win = assist ? WINDOWS : STRICT_WINDOWS
    const phrases = track.starPhrases
    this.phraseBroken = phrases.map(() => false)
    this.phraseRemaining = phrases.map(() => 0)
    this.notes = track.notes.map((n, index) => {
      const phrase = phrases.findIndex((p) => n.time >= p.start - 1e-4 && n.time < p.end)
      if (phrase >= 0) this.phraseRemaining[phrase]++
      return { ...n, index, judged: false, hit: false, phrase }
    })
    for (const n of this.notes) this.byLane[n.lane].push(n.index)
    this.stats = { perfect: 0, great: 0, good: 0, miss: 0, total: this.notes.length }
  }

  get multiplier(): number {
    const base = Math.min(4, 1 + Math.floor(this.combo / 10))
    return this.starActive ? base * 2 : base
  }

  /** Progresso até o próximo multiplicador (0..1). */
  get multiplierProgress(): number {
    if (this.combo >= 30) return 1
    return (this.combo % 10) / 10
  }

  get accuracy(): number {
    const judged = this.stats.perfect + this.stats.great + this.stats.good + this.stats.miss
    if (judged === 0) return 1
    return (this.stats.perfect + this.stats.great + this.stats.good) / judged
  }

  get finalAccuracy(): number {
    if (this.stats.total === 0) return 1
    return (this.stats.perfect + this.stats.great + this.stats.good) / this.stats.total
  }

  isHolding(lane: number): NoteState | null {
    return this.holding[lane]
  }

  /** Tecla de pista pressionada no tempo `t` (segundos da música). */
  press(lane: number, t: number): NoteState | null {
    if (this.failed) return null
    this.update(t)
    const list = this.byLane[lane]
    for (let i = this.laneNext[lane]; i < list.length; i++) {
      const n = this.notes[list[i]]
      if (n.judged) continue
      const delta = t - n.time
      if (delta < -this.win.good) {
        // sem assistência: apertar cedo demais a pista da nota que vem aí é erro
        if (!this.assist && delta >= -EARLY_MISS) {
          this.registerMiss(n)
          this.events.onEarly?.(n)
          return null
        }
        break
      }
      const rating = ratingFor(delta, this.win)
      if (rating) {
        this.registerHit(n, rating, delta, t)
        return n
      }
    }
    // Nenhuma nota nessa pista. Por padrão é ignorado (sem perder vida/combo);
    // nos modos mais rígidos, apertar errado perto de uma nota de outra pista é punido.
    if (this.wrongPress !== 'ignore' && this.anyNoteNear(t)) {
      this.breakCombo()
      if (this.wrongPress === 'full') this.rock = Math.max(0, this.rock - 0.02)
      this.events.onWrongPress?.(lane)
      this.checkFail()
    }
    return null
  }

  release(lane: number, t: number): void {
    const n = this.holding[lane]
    if (!n) return
    this.update(t)
    if (this.holding[lane] === n) {
      n.sustainDoneAt = t
      this.holding[lane] = null
    }
  }

  activateStar(): boolean {
    if (this.starActive || this.energy < 0.5 || this.failed) return false
    this.starActive = true
    this.events.onStarActivate?.()
    return true
  }

  /** Avança o estado até o tempo `t`: marca notas perdidas, pontua sustains, consome energia. */
  update(t: number): void {
    if (this.failed) return
    const dt = this.lastUpdate === -Infinity ? 0 : Math.max(0, t - this.lastUpdate)
    const prev = this.lastUpdate
    this.lastUpdate = Math.max(this.lastUpdate, t)

    // notas que passaram da janela
    for (let lane = 0; lane < LANES; lane++) {
      const list = this.byLane[lane]
      let i = this.laneNext[lane]
      while (i < list.length) {
        const n = this.notes[list[i]]
        if (n.judged) {
          i++
          continue
        }
        if (t - n.time > this.win.good) {
          this.registerMiss(n)
          i++
          continue
        }
        break
      }
      this.laneNext[lane] = i
    }

    // sustains
    for (let lane = 0; lane < LANES; lane++) {
      const n = this.holding[lane]
      if (!n) continue
      const end = n.time + n.sustain
      const from = Math.max(n.time, prev === -Infinity ? n.time : prev)
      const to = Math.min(end, t)
      if (to > from) this.score += Math.round((to - from) * SUSTAIN_POINTS_PER_SEC * this.multiplier)
      if (t >= end) {
        n.sustainDoneAt = end
        this.holding[lane] = null
      }
    }

    // energia do Modo Especial
    if (this.starActive && dt > 0) {
      this.energy -= STAR_DRAIN_PER_SEC * dt
      if (this.energy <= 0) {
        this.energy = 0
        this.starActive = false
        this.events.onStarEnd?.()
      }
    }
  }

  private anyNoteNear(t: number): boolean {
    for (let lane = 0; lane < LANES; lane++) {
      const list = this.byLane[lane]
      for (let i = this.laneNext[lane]; i < list.length; i++) {
        const n = this.notes[list[i]]
        if (n.judged) continue
        if (n.time - t > this.win.good) break
        if (Math.abs(n.time - t) <= this.win.good) return true
      }
    }
    return false
  }

  private registerHit(n: NoteState, rating: Rating, delta: number, t: number): void {
    n.judged = true
    n.hit = true
    n.rating = rating
    this.stats[rating]++
    this.combo++
    this.maxCombo = Math.max(this.maxCombo, this.combo)
    this.score += POINTS[rating] * this.multiplier
    this.rock = Math.min(1, this.rock + (this.starActive ? 0.03 : 0.018))
    if (n.sustain > 0) {
      this.holding[n.lane] = n
      n.sustainDoneAt = undefined
    } else n.sustainDoneAt = t
    this.events.onHit?.(n, rating, delta)
    this.resolvePhrase(n)
  }

  private registerMiss(n: NoteState): void {
    n.judged = true
    n.hit = false
    this.stats.miss++
    if (n.phrase >= 0) this.phraseBroken[n.phrase] = true
    this.breakCombo()
    this.rock = Math.max(0, this.rock - 0.034)
    this.events.onMiss?.(n)
    this.resolvePhrase(n)
    this.checkFail()
  }

  private resolvePhrase(n: NoteState): void {
    if (n.phrase < 0) return
    this.phraseRemaining[n.phrase]--
    if (this.phraseRemaining[n.phrase] === 0 && !this.phraseBroken[n.phrase]) {
      this.energy = Math.min(1, this.energy + PHRASE_ENERGY)
      this.events.onPhraseComplete?.()
    }
  }

  private breakCombo(): void {
    if (this.combo > 0) this.events.onComboBreak?.(this.combo)
    this.combo = 0
  }

  private checkFail(): void {
    if (!this.noFail && this.rock <= 0 && !this.failed) {
      this.failed = true
      this.events.onFail?.()
    }
  }
}
