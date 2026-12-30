import { describe, expect, it } from 'vitest'
import { nameSimilarity, rankArtists } from '../src/shared/similarity'

// candidatos (e fãs) como vieram de buscas reais no Deezer
const first = (typed: string, c: [string, number][]) => rankArtists(typed, c.map(([name, fans]) => ({ name, fans })))[0]

describe('nome da banda digitado errado', () => {
  it('escolhe a banda certa entre as parecidas', () => {
    expect(first('metalica', [['Metalica', 2888], ['Metalican', 438], ['Metallica', 8210824]])).toBe('Metallica')
    expect(first('red hot chilli pepers', [['Red Hot Chilli Pipers', 36435], ['Red Hot Chili Peppers', 7777006]])).toBe('Red Hot Chili Peppers')
    expect(first('slipnot', [['Slipnot', 5654], ['Slipknot', 4170820]])).toBe('Slipknot')
    expect(first('nirvna', [['Nirvan', 14], ['Nirvana', 10145904]])).toBe('Nirvana')
    expect(first('guns and roses', [["Guns N' Roses", 8663471], ['AC/DC', 10011452]])).toBe("Guns N' Roses")
    expect(first('sistem of a dow', [['System of a Down', 5844048]])).toBe('System of a Down')
  })
  it('entende siglas e pontuação', () => {
    expect(first('soad', [['SOAD', 35], ['Slade', 57843], ['System of a Down', 5844048]])).toBe('System of a Down')
    expect(nameSimilarity('acdc', 'AC/DC')).toBe(1)
  })
  it('não força nomes diferentes', () => {
    expect(first('enter sandman', [['Metallica', 8210824], ['Sandra', 90000]])).toBeUndefined()
    expect(first('queen', [['Queensrÿche', 200000], ['Queen', 11000000]])).toBe('Queen')
  })
})
