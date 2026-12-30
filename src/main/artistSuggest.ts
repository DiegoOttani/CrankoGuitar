// Corrige o nome da banda digitado: o Deezer sugere (busca pública, sem chave) e o Encore confirma.
import { EMPTY_ENCORE_FILTERS } from '../shared/types'
import { artistKey } from '../shared/grouping'
import { rankArtists, type ArtistCandidate } from '../shared/similarity'
import { encoreSearch } from './encore'

const MAX_CHECKS = 3
const cache = new Map<string, string | null>()

async function deezerArtists(query: string): Promise<ArtistCandidate[]> {
  try {
    const res = await fetch(`https://api.deezer.com/search/artist?limit=10&q=${encodeURIComponent(query)}`, {
      signal: AbortSignal.timeout(5000)
    })
    const j = (await res.json()) as { data?: { name?: unknown; nb_fan?: unknown }[] }
    return (j.data ?? []).flatMap((a) =>
      typeof a.name === 'string' ? [{ name: a.name, fans: typeof a.nb_fan === 'number' ? a.nb_fan : 0 }] : []
    )
  } catch {
    return [] // sem Deezer, ainda valem os nomes vindos do Encore
  }
}

/** Como o Encore escreve o nome dessa banda ("Charlie Brown Jr." lá é sem ponto), ou null se não tem músicas dela. */
async function encoreSpelling(name: string): Promise<string | null> {
  const exact = await encoreSearch('', 1, { ...EMPTY_ENCORE_FILTERS, artist: name, artistExact: true }, 1)
  if (exact.data[0]) return exact.data[0].artist
  const loose = name.replace(/[^\p{L}\p{N}]+$/u, '')
  if (!loose || loose === name) return null
  const res = await encoreSearch('', 1, { ...EMPTY_ENCORE_FILTERS, artist: loose, artistExact: false }, 50)
  return res.data.find((c) => artistKey(c.artist) === artistKey(name))?.artist ?? null
}

/** Nome da banda como está no Encore, ou null se nada parecido tiver músicas lá. */
export async function suggestArtist(typed: string, known: string[] = []): Promise<string | null> {
  const query = typed.trim().slice(0, 100)
  if (!query) return null
  const key = query.toLowerCase()
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const candidates = [
    { name: query, fans: 0 },
    ...known.map((name) => ({ name, fans: 1000 })),
    ...(await deezerArtists(query))
  ]
  for (const name of rankArtists(query, candidates).slice(0, MAX_CHECKS)) {
    const found = await encoreSpelling(name)
    if (found) {
      cache.set(key, found)
      return found
    }
  }
  cache.set(key, null)
  return null
}
