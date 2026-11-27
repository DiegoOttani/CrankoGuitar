import { describe, expect, it } from 'vitest'
import { generateChart } from '../src/renderer/src/autogen/analyze'

/** Faixa sintética: batidas a 120 BPM com tons alternando grave/agudo + contra-tempos. */
function synth(seconds: number, sr = 44100, bpm = 120): { samples: Float32Array; clicks: number[] } {
  const samples = new Float32Array(Math.floor(seconds * sr))
  const clicks: number[] = []
  const beat = 60 / bpm
  let k = 0
  for (let t = 0.5; t < seconds - 0.5; t += beat / 2, k++) {
    clicks.push(t)
    const freq = [110, 220, 440, 880][k % 4]
    const amp = k % 2 === 0 ? 0.8 : 0.45
    const start = Math.floor(t * sr)
    for (let i = 0; i < sr * 0.3 && start + i < samples.length; i++) {
      const env = Math.exp((-i / sr) * 30)
      samples[start + i] += amp * env * Math.sin((2 * Math.PI * freq * i) / sr)
    }
  }
  return { samples, clicks }
}

describe('generateChart', () => {
  const { samples, clicks } = synth(30)
  const chart = generateChart(samples, 44100)

  it('estima o BPM', () => {
    const ratio = chart.bpm / 120
    // aceita o próprio andamento ou o dobro/metade
    expect([0.5, 1, 2].some((r) => Math.abs(ratio - r) < 0.03)).toBe(true)
  })

  it('coloca notas sobre os ataques reais', () => {
    const ex = chart.tracks.expert!
    expect(ex.notes.length).toBeGreaterThan(30)
    for (const n of ex.notes) {
      const d = Math.min(...clicks.map((c) => Math.abs(c - n.time)))
      expect(d).toBeLessThan(0.02)
    }
  })

  it('dificuldades crescem em densidade e usam pistas válidas', () => {
    const count = (d: 'easy' | 'medium' | 'hard' | 'expert') => chart.tracks[d]!.notes.length
    expect(count('easy')).toBeLessThan(count('medium'))
    expect(count('medium')).toBeLessThanOrEqual(count('hard'))
    expect(count('hard')).toBeLessThanOrEqual(count('expert'))
    expect(chart.tracks.easy!.notes.every((n) => n.lane >= 0 && n.lane <= 2)).toBe(true)
    expect(chart.tracks.expert!.notes.every((n) => n.lane >= 0 && n.lane <= 4)).toBe(true)
    const lanesUsed = new Set(chart.tracks.expert!.notes.map((n) => n.lane))
    expect(lanesUsed.size).toBeGreaterThanOrEqual(3)
  })
})
