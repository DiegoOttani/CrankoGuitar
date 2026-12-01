import { describe, expect, it } from 'vitest'
import { GameSession, ratingFor, WINDOWS } from '../src/renderer/src/core/session'
import type { Track } from '../src/renderer/src/chart/model'

const track = (): Track => ({
  notes: [
    { time: 1, lane: 0, sustain: 0 },
    { time: 1.5, lane: 1, sustain: 0 },
    { time: 2, lane: 2, sustain: 1 },
    { time: 4, lane: 3, sustain: 0 },
    { time: 4, lane: 4, sustain: 0 }
  ],
  starPhrases: [{ start: 0.9, end: 1.6 }]
})

describe('ratingFor', () => {
  it('classifica pelas janelas', () => {
    expect(ratingFor(0.01)).toBe('perfect')
    expect(ratingFor(-0.05)).toBe('great')
    expect(ratingFor(0.1)).toBe('good')
    expect(ratingFor(WINDOWS.good + 0.001)).toBeNull()
  })
})

describe('GameSession', () => {
  it('acerta notas, conta combo e completa frase de energia', () => {
    let phrases = 0
    const s = new GameSession(track(), { onPhraseComplete: () => phrases++ })
    expect(s.press(0, 1.01)?.rating).toBe('perfect')
    expect(s.press(1, 1.45)?.rating).toBe('great')
    expect(s.combo).toBe(2)
    expect(phrases).toBe(1)
    expect(s.energy).toBeCloseTo(0.25)
  })

  it('marca erro quando a nota passa e quebra o combo', () => {
    const misses: number[] = []
    const s = new GameSession(track(), { onMiss: (n) => misses.push(n.index) })
    s.press(0, 1)
    s.update(1.7)
    expect(misses).toEqual([1])
    expect(s.combo).toBe(0)
    expect(s.energy).toBe(0) // frase quebrada
  })

  it('modo rígido: tecla errada perto de uma nota quebra o combo e tira vida; longe não', () => {
    let wrong = 0
    const s = new GameSession(track(), { onWrongPress: () => wrong++ }, false, 'full')
    s.press(0, 1)
    s.press(4, 1.25) // longe de qualquer nota
    expect(s.combo).toBe(1)
    const rock = s.rock
    s.press(4, 1.5) // nota está na pista 1
    expect(wrong).toBe(1)
    expect(s.combo).toBe(0)
    expect(s.rock).toBeLessThan(rock)
  })

  it('padrão: apertar antes da hora ou na pista errada não tira vida nem combo', () => {
    let wrong = 0
    const s = new GameSession(track(), { onWrongPress: () => wrong++ })
    s.press(0, 1)
    const rock = s.rock
    s.press(4, 1.5) // pista errada, nota na pista 1
    s.press(1, 1.3) // cedo demais para a nota em 1.5
    expect(wrong).toBe(0)
    expect(s.combo).toBe(1)
    expect(s.rock).toBe(rock)
    expect(s.press(1, 1.5)).not.toBeNull() // ainda dá para acertar
  })

  it('pontua sustain enquanto segura', () => {
    const s = new GameSession(track())
    s.press(2, 2)
    const after = s.score
    s.update(2.5)
    expect(s.isHolding(2)).not.toBeNull()
    s.release(2, 2.5)
    expect(s.isHolding(2)).toBeNull()
    expect(s.score).toBeGreaterThan(after)
  })

  it('acordes são julgados por pista', () => {
    const s = new GameSession(track())
    expect(s.press(3, 4.02)).not.toBeNull()
    expect(s.press(4, 4.03)).not.toBeNull()
  })

  it('multiplicador sobe a cada 10 notas e falha com medidor zerado', () => {
    const notes = Array.from({ length: 40 }, (_, i) => ({ time: i * 0.5 + 1, lane: i % 5, sustain: 0 }))
    const s = new GameSession({ notes, starPhrases: [] })
    for (let i = 0; i < 25; i++) s.press(notes[i].lane, notes[i].time)
    expect(s.multiplier).toBe(3)
    let failed = false
    const f = new GameSession({ notes, starPhrases: [] }, { onFail: () => (failed = true) })
    f.update(100)
    expect(failed).toBe(true)
  })

  it('sem assistência: só Perfeito/Ótimo, e apertar cedo demais é erro', () => {
    let early = 0
    const s = new GameSession(track(), { onEarly: () => early++ }, false, 'ignore', false)
    expect(s.press(0, 1 - 0.13)).toBeNull() // 130 ms cedo: erro
    expect(early).toBe(1)
    expect(s.stats.miss).toBe(1)
    expect(s.press(1, 1.5 + 0.09)?.rating).toBe('great') // 90 ms: ainda vale
    expect(s.press(2, 2 - 0.4)).toBeNull() // muito longe: ignorado
    expect(s.stats.miss).toBe(1)
    s.update(2 + 0.11) // 110 ms atrasado já passou
    expect(s.stats.miss).toBe(2)
  })

  it('com assistência: 120 ms cedo ainda é Bom', () => {
    const s = new GameSession(track(), {}, false, 'ignore', true)
    expect(s.press(0, 1 - 0.12)?.rating).toBe('good')
  })
})
