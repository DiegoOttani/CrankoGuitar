import type { BeatLine } from './model'

export interface TempoEvent {
  tick: number
  bpm: number
}

export interface TimeSigEvent {
  tick: number
  numerator: number
  denominator: number
}

/** Converte ticks em segundos considerando mudanças de BPM. */
export class TempoMap {
  private readonly events: { tick: number; bpm: number; sec: number }[] = []

  constructor(
    readonly resolution: number,
    tempos: TempoEvent[]
  ) {
    const sorted = [...tempos].filter((t) => t.bpm > 0).sort((a, b) => a.tick - b.tick)
    if (sorted.length === 0 || sorted[0].tick > 0) sorted.unshift({ tick: 0, bpm: sorted[0]?.bpm ?? 120 })
    let sec = 0
    for (let i = 0; i < sorted.length; i++) {
      const e = sorted[i]
      if (i > 0) {
        const p = this.events[i - 1]
        sec = p.sec + ((e.tick - p.tick) / resolution) * (60 / p.bpm)
      }
      this.events.push({ tick: e.tick, bpm: e.bpm, sec })
    }
  }

  private findByTick(tick: number) {
    let lo = 0
    let hi = this.events.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.events[mid].tick <= tick) lo = mid
      else hi = mid - 1
    }
    return this.events[lo]
  }

  tickToSec(tick: number): number {
    const e = this.findByTick(tick)
    return e.sec + ((tick - e.tick) / this.resolution) * (60 / e.bpm)
  }

  secToTick(sec: number): number {
    let e = this.events[0]
    for (const ev of this.events) {
      if (ev.sec <= sec) e = ev
      else break
    }
    return e.tick + ((sec - e.sec) * e.bpm * this.resolution) / 60
  }

  bpmAt(tick: number): number {
    return this.findByTick(tick).bpm
  }

  /** Gera as linhas de batida (compassos destacados) até `endSec`. */
  beats(timeSigs: TimeSigEvent[], endSec: number): BeatLine[] {
    const sigs = [...timeSigs].sort((a, b) => a.tick - b.tick)
    if (sigs.length === 0 || sigs[0].tick > 0) sigs.unshift({ tick: 0, numerator: 4, denominator: 4 })
    const endTick = this.secToTick(endSec)
    const out: BeatLine[] = []
    for (let s = 0; s < sigs.length; s++) {
      const sig = sigs[s]
      const nextTick = s + 1 < sigs.length ? sigs[s + 1].tick : endTick
      const beatTicks = (this.resolution * 4) / (sig.denominator || 4)
      const num = Math.max(1, sig.numerator || 4)
      let i = 0
      const last = s + 1 === sigs.length
      for (let t = sig.tick; (last || t < nextTick) && t <= endTick + 1e-6; t += beatTicks, i++) {
        out.push({ time: this.tickToSec(t), strong: i % num === 0 })
        if (out.length > 200000) return out
      }
    }
    return out
  }
}
