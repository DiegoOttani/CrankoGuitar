import { describe, expect, it } from 'vitest'
import { Midi } from '@tonejs/midi'
import { TempoMap } from '../src/renderer/src/chart/tempoMap'
import { parseChartText } from '../src/renderer/src/chart/parseChart'
import { parseMidiBytes } from '../src/renderer/src/chart/parseMidi'

describe('TempoMap', () => {
  it('converte ticks em segundos com mudança de BPM', () => {
    const tm = new TempoMap(192, [
      { tick: 0, bpm: 120 },
      { tick: 768, bpm: 60 }
    ])
    expect(tm.tickToSec(192)).toBeCloseTo(0.5)
    expect(tm.tickToSec(768)).toBeCloseTo(2)
    expect(tm.tickToSec(768 + 192)).toBeCloseTo(3)
    expect(tm.secToTick(3)).toBeCloseTo(960)
  })

  it('gera linhas de compasso', () => {
    const tm = new TempoMap(192, [{ tick: 0, bpm: 120 }])
    const beats = tm.beats([{ tick: 0, numerator: 3, denominator: 4 }], 3)
    expect(beats.length).toBe(7)
    expect(beats.filter((b) => b.strong).map((b) => b.time)).toEqual([0, 1.5, 3])
  })
})

const CHART = `[Song]
{
  Name = "Teste"
  Resolution = 192
  Offset = 0
}
[SyncTrack]
{
  0 = TS 4
  0 = B 120000
  768 = B 240000
}
[Events]
{
  0 = E "section Intro"
}
[ExpertSingle]
{
  0 = N 0 0
  192 = N 1 0
  192 = N 3 0
  384 = N 2 384
  768 = N 4 0
  768 = N 7 0
  768 = S 2 192
  960 = N 5 0
}
[EasySingle]
{
  0 = N 0 0
}
`

describe('parseChartText', () => {
  const chart = parseChartText(CHART)
  it('lê notas, acordes e sustains', () => {
    const ex = chart.tracks.expert!
    expect(ex.notes.map((n) => [n.time, n.lane])).toEqual([
      [0, 0],
      [0.5, 1],
      [0.5, 3],
      [1, 2],
      [2, 4]
    ])
    expect(ex.notes[3].sustain).toBeCloseTo(1)
    expect(ex.starPhrases[0].start).toBeCloseTo(2)
    expect(ex.starPhrases[0].end).toBeCloseTo(2.25)
  })
  it('lê dificuldades presentes', () => {
    expect(chart.tracks.easy?.notes.length).toBe(1)
    expect(chart.tracks.hard).toBeUndefined()
  })
})

describe('parseMidiBytes', () => {
  it('lê PART GUITAR com dificuldades e star power', () => {
    const midi = new Midi()
    midi.header.setTempo(120)
    const t = midi.addTrack()
    t.name = 'PART GUITAR'
    const ppq = midi.header.ppq
    t.addNote({ midi: 96, ticks: 0, durationTicks: ppq / 8 })
    t.addNote({ midi: 98, ticks: ppq, durationTicks: ppq * 2 })
    t.addNote({ midi: 100, ticks: ppq, durationTicks: ppq * 2 })
    t.addNote({ midi: 61, ticks: ppq * 2, durationTicks: 10 })
    t.addNote({ midi: 116, ticks: 0, durationTicks: ppq * 2 })
    const chart = parseMidiBytes(midi.toArray())
    const ex = chart.tracks.expert!
    expect(ex.notes.map((n) => n.lane)).toEqual([0, 2, 4])
    expect(ex.notes[0].sustain).toBe(0)
    expect(ex.notes[1].time).toBeCloseTo(0.5)
    expect(ex.notes[1].sustain).toBeCloseTo(1)
    expect(ex.starPhrases).toHaveLength(1)
    expect(chart.tracks.easy!.notes[0]).toMatchObject({ lane: 1 })
    expect(chart.tracks.easy!.notes[0].time).toBeCloseTo(1)
  })
})
