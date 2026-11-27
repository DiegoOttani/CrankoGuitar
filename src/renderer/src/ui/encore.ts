import type { EncoreChart } from '../../../shared/types'
import { app, type Screen } from './app'
import { formatTime, h, toast } from './dom'

export function encoreScreen(): Screen {
  let query = ''
  let page = 1
  let found = 0
  let loading = false
  const rows = new Map<string, HTMLElement>()
  const downloaded = new Set<string>()

  const input = h('input', { class: 'search', type: 'search', placeholder: 'Buscar no Chorus Encore (música, artista, charter)…' }) as HTMLInputElement
  const results = h('div', { class: 'encore-list' })
  const status = h('div', { class: 'song-count' })
  const more = h('button', { class: 'btn ghost hidden', onclick: () => void search(false) }, 'Carregar mais')

  const el = h(
    'div',
    { class: 'screen encore' },
    h(
      'div',
      { class: 'toolbar' },
      h('button', { class: 'btn ghost', onclick: back }, '← Voltar'),
      h('h2', { class: 'toolbar-title' }, 'Baixar músicas'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn', onclick: () => void import('./songSelect').then((m) => app.show(m.songSelectScreen())) }, 'Ir para biblioteca →')
    ),
    h(
      'form',
      {
        class: 'encore-search',
        onsubmit: (e: Event) => {
          e.preventDefault()
          void search(true)
        }
      },
      input,
      h('button', { class: 'btn primary', type: 'submit' }, 'Buscar')
    ),
    h('p', { class: 'dim small' }, 'Charts feitos à mão pela comunidade do Clone Hero, servidos pelo Chorus Encore (enchor.us). Baixam direto para a sua biblioteca.'),
    status,
    results,
    more
  )

  function back() {
    void import('./menu').then((m) => app.show(m.menuScreen()))
  }

  async function search(reset: boolean) {
    if (loading) return
    if (reset) {
      query = input.value.trim()
      page = 1
      results.innerHTML = ''
      rows.clear()
    } else page++
    loading = true
    status.textContent = 'Buscando…'
    try {
      const res = await window.cranko.encoreSearch(query, page)
      found = res.found
      for (const c of res.data) results.append(row(c))
      status.textContent = `${found.toLocaleString('pt-BR')} resultado(s)`
      more.classList.toggle('hidden', rows.size >= found || res.data.length === 0)
    } catch (e) {
      status.textContent = 'Erro na busca: ' + (e as Error).message
    } finally {
      loading = false
    }
  }

  function diffDots(n: number | null) {
    if (n === null || n < 0) return h('span', { class: 'dots dim' }, '—')
    return h('span', { class: 'dots', title: `Dificuldade ${n}/6` }, '●'.repeat(Math.min(6, n)) + '○'.repeat(Math.max(0, 6 - n)))
  }

  function row(c: EncoreChart) {
    const btn = h('button', { class: 'btn primary small' }, downloaded.has(c.md5) ? '✓ Na biblioteca' : '⇩ Baixar') as HTMLButtonElement
    const bar = h('div', { class: 'dl-bar hidden' }, h('div', { class: 'dl-fill' }))
    btn.disabled = downloaded.has(c.md5)
    btn.onclick = async () => {
      btn.disabled = true
      btn.textContent = 'Baixando…'
      bar.classList.remove('hidden')
      const res = await window.cranko.encoreDownload(c)
      if (res.ok) {
        downloaded.add(c.md5)
        btn.textContent = '✓ Na biblioteca'
        app.songs = null // força nova leitura da biblioteca
        toast(`"${c.name}" baixada!`)
      } else {
        btn.disabled = false
        btn.textContent = 'Tentar de novo'
        toast(res.error ?? 'Falha no download', 'error')
      }
      bar.classList.add('hidden')
    }
    const art = c.albumArtMd5
      ? h('img', { class: 'encore-art', src: `https://files.enchor.us/${c.albumArtMd5}.jpg`, loading: 'lazy', alt: '' })
      : h('div', { class: 'encore-art placeholder' })
    const r = h(
      'div',
      { class: 'encore-row' },
      art,
      h(
        'div',
        { class: 'encore-info' },
        h('b', {}, c.name),
        h('span', {}, c.artist),
        h('small', { class: 'dim' }, [c.album, c.year, c.charter ? `chart: ${c.charter}` : ''].filter(Boolean).join(' · '))
      ),
      h('div', { class: 'encore-meta' }, h('span', {}, formatTime(c.song_length)), diffDots(c.diff_guitar)),
      h('div', { class: 'encore-action' }, btn, bar)
    )
    rows.set(c.md5, r)
    return r
  }

  const offProgress = window.cranko.onDownloadProgress((p) => {
    const r = rows.get(p.md5)
    if (!r) return
    const fill = r.querySelector('.dl-fill') as HTMLElement
    if (fill) fill.style.width = p.total ? `${Math.round((p.received / p.total) * 100)}%` : '50%'
  })
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Escape' && document.activeElement !== input) back()
  }
  window.addEventListener('keydown', onKey)
  setTimeout(() => input.focus(), 0)
  void search(true)

  return {
    el,
    dispose: () => {
      offProgress()
      window.removeEventListener('keydown', onKey)
    }
  }
}
