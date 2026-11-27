// Parser do formato notes.mid (Rock Band / Clone Hero).
import { Midi } from '@tonejs/midi'
import type { Difficulty } from '../../../shared/types'
import { sortNotes, type Chart, type Note, type StarPhrase } from './model'
import { TempoMap } from './tempoMap'

const TRACK_PRIORITY = ['PART GUITAR', 'T1 GEMS', 'PART GUITAR COOP', 'PART RHYTHM', 'PART BASS', 'PART KEYS']
/** Nota MIDI da pista verde por dificuldade. */
const BASE_NOTE: Record<Difficulty, number> = { easy: 60, medium: 72, hard: 84, expert: 96 }
const STAR_POWER_NOTE = 116

export function parseMidiBytes(bytes: Uint8Array, endSec?: number): Chart {
  const midi = new Midi(bytes)
  const ppq = midi.header.ppq || 480
  const tm = new TempoMap(
    ppq,
    midi.header.tempos.map((t) => ({ tick: t.ticks, bpm: t.bpm }))
  )
  const sigs = midi.header.timeSignatures.map((s) => ({
    tick: s.ticks,
    numerator: s.timeSignature[0],
    denominator: s.timeSignature[1]
  }))

  const byName = (n: string) => midi.tracks.find((t) => t.name.trim().toUpperCase() === n)
  let track = TRACK_PRIORITY.map(byName).find((t) => t && t.notes.length > 0)
  if (!track) {
    // fallback: primeira trilha com notas na faixa de gemas
    track = midi.tracks.find((t) => t.notes.some((n) => n.midi >= 60 && n.midi <= 100))
  }

  const tracks: Chart['tracks'] = {}
  let lastSec = 0
  if (track) {
    const starPhrases: StarPhrase[] = track.notes
      .filter((n) => n.midi === STAR_POWER_NOTE)
      .map((n) => ({ start: tm.tickToSec(n.ticks), end: tm.tickToSec(n.ticks + n.durationTicks) }))
    const sustainMin = ppq / 3
    for (const diff of Object.keys(BASE_NOTE) as Difficulty[]) {
      const base = BASE_NOTE[diff]
      const notes: Note[] = []
      for (const n of track.notes) {
        const lane = n.midi - base
        if (lane < 0 || lane > 4) continue
        const time = tm.tickToSec(n.ticks)
        const sustain = n.durationTicks > sustainMin ? tm.tickToSec(n.ticks + n.durationTicks) - time : 0
        notes.push({ time, lane, sustain })
      }
      if (notes.length === 0) continue
      tracks[diff] = { notes: sortNotes(notes), starPhrases }
      for (const n of tracks[diff]!.notes) lastSec = Math.max(lastSec, n.time + n.sustain)
    }
  }
  return { tracks, beats: tm.beats(sigs, endSec ?? lastSec + 4) }
}
