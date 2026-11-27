// Teste de integração com um .sng real do Chorus Encore (opcional: defina CRANKO_SAMPLE_SNG).
import { existsSync, mkdtempSync, readdirSync, readFileSync, createReadStream } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { extractSng, parseSongIni } from '../src/main/library'
import { parseChartText } from '../src/renderer/src/chart/parseChart'
import { parseMidiBytes } from '../src/renderer/src/chart/parseMidi'

const sample = process.env.CRANKO_SAMPLE_SNG

describe.skipIf(!sample || !existsSync(sample))('.sng real', () => {
  it('extrai e lê o chart', async () => {
    const out = mkdtempSync(join(tmpdir(), 'cranko-sng-'))
    await extractSng(Readable.toWeb(createReadStream(sample!)) as unknown as ReadableStream<Uint8Array>, out)
    const files = readdirSync(out)
    expect(files).toContain('song.ini')
    const ini = parseSongIni(readFileSync(join(out, 'song.ini'), 'utf8'))
    expect(ini.name).toBeTruthy()
    const chartFile = files.find((f) => /^notes\.(chart|mid)$/i.test(f))!
    const chart = chartFile.endsWith('.chart')
      ? parseChartText(readFileSync(join(out, chartFile), 'utf8'))
      : parseMidiBytes(new Uint8Array(readFileSync(join(out, chartFile))))
    console.log('arquivos:', files.join(', '))
    console.log(
      'dificuldades:',
      Object.entries(chart.tracks).map(([k, t]) => `${k}=${t!.notes.length}`).join(' ')
    )
    expect(Object.keys(chart.tracks).length).toBeGreaterThan(0)
    expect(chart.beats.length).toBeGreaterThan(10)
  })
})
