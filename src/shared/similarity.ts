// Descobre qual banda a pessoa quis escrever, comparando nomes parecidos.
import { artistKey } from './grouping'

/** Distância de edição (letras trocadas, a mais ou a menos). */
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

/** De 0 a 1. Siglas ("soad") e começos de nome ("red hot") também contam. */
export function nameSimilarity(typed: string, name: string): number {
  const a = artistKey(typed)
  const b = artistKey(name)
  if (!a || !b) return 0
  if (a === b) return 1
  const sim = 1 - distance(a, b) / Math.max(a.length, b.length)
  const initials = name.split(/[\s/-]+/).map((w) => w[0] ?? '').join('').toLowerCase()
  if (a.length >= 3 && a === initials) return Math.max(sim, 0.9)
  if (a.length >= 4 && b.startsWith(a)) return Math.max(sim, 0.75)
  return sim
}

export interface ArtistCandidate {
  name: string
  fans: number
}

const MIN_SIMILARITY = 0.7

/** Nomes parecidos com o digitado, do mais provável para o menos. Bandas conhecidas levam vantagem. */
export function rankArtists(typed: string, candidates: ArtistCandidate[]): string[] {
  const best = new Map<string, { name: string; score: number }>()
  for (const c of candidates) {
    const sim = nameSimilarity(typed, c.name)
    if (sim < MIN_SIMILARITY) continue
    const score = sim + 0.05 * Math.log10(c.fans + 1)
    const key = artistKey(c.name)
    if (score > (best.get(key)?.score ?? 0)) best.set(key, { name: c.name, score })
  }
  return [...best.values()].sort((a, b) => b.score - a.score).map((c) => c.name)
}
