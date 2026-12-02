// Carrega a capa de uma música: album.png/jpg (Clone Hero) ou a capa embutida no áudio.
// Lê os bytes e usa um blob local: imagem de outra origem "suja" o canvas e o WebGL recusa.
import type { SongEntry } from '../../../shared/types'

async function imageFromBytes(data: Uint8Array, mime: string): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function loadSongArt(entry: SongEntry): Promise<HTMLImageElement | null> {
  try {
    if (entry.albumArt) {
      const bytes = await window.cranko.readFile(entry.albumArt)
      const mime = /\.png$/i.test(entry.albumArt) ? 'image/png' : 'image/jpeg'
      const img = await imageFromBytes(bytes, mime)
      if (img) return img
    }
    for (const file of entry.audioFiles) {
      const art = await window.cranko.embeddedArt(file)
      if (art) return imageFromBytes(art.data, art.mime)
    }
  } catch (e) {
    console.warn('Capa indisponível', e)
  }
  return null
}
