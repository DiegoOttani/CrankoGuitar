import type { Difficulty } from '../../../shared/types'

/** Uma nota (gema). Tempos em segundos no relógio da música. */
export interface Note {
  time: number
  lane: number // 0..4 (verde, vermelho, amarelo, azul, laranja)
  sustain: number // duração do sustain em segundos (0 = nota simples)
}

/** Frase de energia (Modo Especial): acertar todas as notas dentro dela dá energia. */
export interface StarPhrase {
  start: number
  end: number
}

export interface Track {
  notes: Note[]
  starPhrases: StarPhrase[]
}

export interface BeatLine {
  time: number
  strong: boolean // início de compasso
}

export interface Chart {
  tracks: Partial<Record<Difficulty, Track>>
  beats: BeatLine[]
}

export const LANES = 5

export function sortNotes(notes: Note[]): Note[] {
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane)
  // remove duplicadas (mesmo tempo e pista)
  const out: Note[] = []
  for (const n of notes) {
    const prev = out[out.length - 1]
    if (prev && prev.lane === n.lane && Math.abs(prev.time - n.time) < 1e-4) {
      prev.sustain = Math.max(prev.sustain, n.sustain)
      continue
    }
    out.push(n)
  }
  return out
}

export function shiftChart(chart: Chart, seconds: number): Chart {
  if (!seconds) return chart
  const tracks: Chart['tracks'] = {}
  for (const [k, t] of Object.entries(chart.tracks) as [Difficulty, Track][]) {
    tracks[k] = {
      notes: t.notes.map((n) => ({ ...n, time: n.time + seconds })),
      starPhrases: t.starPhrases.map((p) => ({ start: p.start + seconds, end: p.end + seconds }))
    }
  }
  return { tracks, beats: chart.beats.map((b) => ({ ...b, time: b.time + seconds })) }
}

export function trackEnd(track: Track): number {
  let end = 0
  for (const n of track.notes) end = Math.max(end, n.time + n.sustain)
  return end
}
