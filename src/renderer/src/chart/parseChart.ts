// Parser do formato .chart (Clone Hero / Moonscraper).
import type { Difficulty } from '../../../shared/types'
import { sortNotes, type Chart, type Note, type StarPhrase, type Track } from './model'
import { TempoMap, type TempoEvent, type TimeSigEvent } from './tempoMap'

const TRACK_NAMES: Record<Difficulty, string[]> = {
  expert: ['ExpertSingle', 'ExpertDoubleGuitar', 'ExpertDoubleRhythm', 'ExpertDoubleBass'],
  hard: ['HardSingle', 'HardDoubleGuitar', 'HardDoubleRhythm', 'HardDoubleBass'],
  medium: ['MediumSingle', 'MediumDoubleGuitar', 'MediumDoubleRhythm', 'MediumDoubleBass'],
  easy: ['EasySingle', 'EasyDoubleGuitar', 'EasyDoubleRhythm', 'EasyDoubleBass']
}

type Line = { tick: number; type: string; args: string[] }

function parseSections(text: string): Map<string, string[]> {
  const sections = new Map<string, string[]>()
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  let current: string | null = null
  let body: string[] = []
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (current === null) {
      const m = line.match(/^\[(.+)\]$/)
      if (m) {
        current = m[1].trim()
        body = []
      }
      continue
    }
    if (line === '{') continue
    if (line === '}') {
      sections.set(current, body)
      current = null
      continue
    }
    body.push(line)
  }
  return sections
}

function parseLines(body: string[]): Line[] {
  const out: Line[] = []
  for (const l of body) {
    const m = l.match(/^(\d+)\s*=\s*(\S+)\s*(.*)$/)
    if (!m) continue
    out.push({ tick: Number(m[1]), type: m[2], args: m[3].split(/\s+/).filter(Boolean) })
  }
  return out
}

function kv(body: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const l of body) {
    const eq = l.indexOf('=')
    if (eq < 0) continue
    out[l.slice(0, eq).trim().toLowerCase()] = l
      .slice(eq + 1)
      .trim()
      .replace(/^"|"$/g, '')
  }
  return out
}

export function parseChartText(text: string, endSec?: number): Chart {
  const sections = parseSections(text)
  const song = kv(sections.get('Song') ?? [])
  const resolution = Number(song.resolution) || 192
  const offset = Number(song.offset) || 0

  const tempos: TempoEvent[] = []
  const sigs: TimeSigEvent[] = []
  for (const l of parseLines(sections.get('SyncTrack') ?? [])) {
    if (l.type === 'B') tempos.push({ tick: l.tick, bpm: Number(l.args[0]) / 1000 })
    else if (l.type === 'TS') {
      const exp = l.args[1] !== undefined ? Number(l.args[1]) : 2
      sigs.push({ tick: l.tick, numerator: Number(l.args[0]) || 4, denominator: Math.pow(2, exp) })
    }
  }
  const tm = new TempoMap(resolution, tempos)
  const sustainMin = resolution / 4

  const tracks: Chart['tracks'] = {}
  let lastSec = 0
  for (const diff of Object.keys(TRACK_NAMES) as Difficulty[]) {
    const name = TRACK_NAMES[diff].find((n) => sections.has(n))
    if (!name) continue
    const notes: Note[] = []
    const starPhrases: StarPhrase[] = []
    for (const l of parseLines(sections.get(name)!)) {
      if (l.type === 'N') {
        const fret = Number(l.args[0])
        if (fret < 0 || fret > 4) continue // 5=forçada, 6=tap, 7=aberta
        const len = Number(l.args[1]) || 0
        const time = tm.tickToSec(l.tick) + offset
        const sustain = len > sustainMin ? tm.tickToSec(l.tick + len) + offset - time : 0
        notes.push({ time, lane: fret, sustain })
      } else if (l.type === 'S' && Number(l.args[0]) === 2) {
        const len = Number(l.args[1]) || 0
        starPhrases.push({ start: tm.tickToSec(l.tick) + offset, end: tm.tickToSec(l.tick + len) + offset })
      }
    }
    if (notes.length === 0) continue
    const track: Track = { notes: sortNotes(notes), starPhrases }
    for (const n of track.notes) lastSec = Math.max(lastSec, n.time + n.sustain)
    tracks[diff] = track
  }

  const beats = tm.beats(sigs, endSec ?? lastSec + 4).map((b) => ({ ...b, time: b.time + offset }))
  return { tracks, beats }
}
