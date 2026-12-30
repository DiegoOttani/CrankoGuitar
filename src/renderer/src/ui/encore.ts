import { countEncoreFilters, EMPTY_ENCORE_FILTERS, type EncoreChart, type EncoreFilters, type SongEntry } from '../../../shared/types'
import { countSongs, groupByAlbum, nameKey, type AlbumGroup } from '../../../shared/grouping'
import { app, type Screen } from './app'
import { formatTime, h, toast } from './dom'
import { groupBlock } from './group'

/** Charts por página ao carregar a discografia de uma banda (o máximo do Encore). */
const BAND_PAGE = 250
const BAND_MAX_PAGES = 8

export function encoreScreen(): Screen {
  let query = ''
  let page = 1
  let found = 0
  let loading = false
  /** Resultados recebidos da API (inclui repetidos escondidos). */
  let loaded = 0
  const rows = new Map<string, HTMLElement>()
  /** Baixadas nesta tela: md5 → id na biblioteca. */
  const downloaded = new Map<string, string>()
  /** Músicas da biblioteca, indexadas pelo md5 do Encore e por artista|música|charter. */
  const byMd5 = new Map<string, string>()
  const byKey = new Map<string, string>()
  /** Atualizam o botão de cada linha (quando a biblioteca termina de carregar). */
  const renderers = new Set<() => void>()
  const songKey = (artist: string, name: string, charter: string) =>
    [artist, name, charter].map((s) => s.trim().toLowerCase()).join('|')
  function indexLibrary(songs: SongEntry[]) {
    byMd5.clear()
    byKey.clear()
    for (const s of songs) {
      if (s.encoreMd5) byMd5.set(s.encoreMd5, s.id)
      const key = songKey(s.artist, s.name, s.charter)
      if (!byKey.has(key)) byKey.set(key, s.id)
    }
    for (const r of renderers) r()
  }
  if (app.songs) indexLibrary(app.songs)
  else void app.refreshSongs().then(indexLibrary, () => {})
  /** Versões repetidas (mesmo artista, música e charter) já mostradas. */
  const seen = new Set<string>()
  let hiddenDupes = 0
  /** O que a pessoa digitou, quando o app trocou pelo nome certo da banda. */
  let correctedFrom = ''
  let filters: EncoreFilters = { ...EMPTY_ENCORE_FILTERS }

  const input = h('input', { class: 'search', type: 'search', placeholder: 'Buscar no Chorus Encore (música, artista, charter)…' }) as HTMLInputElement
  const PLACEHOLDER_SIMPLE = input.placeholder
  const PLACEHOLDER_FILTERED = 'Nome da música (opcional)…'

  // ---------- painel de filtros ----------
  const text = (placeholder: string) => h('input', { class: 'search small', type: 'text', placeholder }) as HTMLInputElement
  const number = (placeholder: string, min: number, max: number) =>
    h('input', { class: 'search small num', type: 'number', placeholder, min, max }) as HTMLInputElement
  const diffSelect = (label: string) => {
    const sel = h('select', { class: 'search small' }, h('option', { value: '' }, label)) as HTMLSelectElement
    for (let i = 0; i <= 6; i++) sel.append(h('option', { value: String(i) }, `${i} ${'●'.repeat(i)}`))
    return sel
  }
  const fArtist = text('Ex.: KISS')
  const fExact = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement
  const fAlbum = text('Álbum')
  const fGenre = text('Ex.: Rock, Metal')
  const fCharter = text('Quem fez o chart')
  const fMinDiff = diffSelect('mín.')
  const fMaxDiff = diffSelect('máx.')
  const fMinYear = number('de', 1900, 2100)
  const fMaxYear = number('até', 1900, 2100)
  const fMinLen = number('de', 0, 600)
  const fMaxLen = number('até', 0, 600)
  const fSolos = h('input', { type: 'checkbox' }) as HTMLInputElement
  const fNoIssues = h('input', { type: 'checkbox' }) as HTMLInputElement
  const fHideDupes = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement

  const field = (label: string, ...ctrl: HTMLElement[]) =>
    h('label', { class: 'filter-field' }, h('span', {}, label), h('div', { class: 'filter-ctrl' }, ...ctrl))
  const check = (box: HTMLInputElement, label: string, title?: string) =>
    h('label', { class: 'filter-check', title }, box, label)

  const filterBadge = h('span', { class: 'filter-badge hidden' })
  const filterToggle = h('button', { class: 'btn', type: 'button', onclick: () => togglePanel() }, 'Filtros ', filterBadge)
  const panel = h(
    'div',
    { class: 'encore-filters hidden' },
    field(
      'Banda / artista',
      fArtist,
      check(fExact, 'só esse nome', 'Exatamente esse artista: tira covers, parcerias e músicas com esse nome')
    ),
    field('Álbum', fAlbum),
    field('Gênero', fGenre),
    field('Charter', fCharter),
    field('Dificuldade', fMinDiff, h('span', { class: 'dim' }, 'a'), fMaxDiff),
    field('Ano', fMinYear, h('span', { class: 'dim' }, 'a'), fMaxYear),
    field('Duração (min)', fMinLen, h('span', { class: 'dim' }, 'a'), fMaxLen),
    h(
      'div',
      { class: 'filter-field' },
      h('span', {}, 'Outros'),
      h(
        'div',
        { class: 'filter-ctrl wrap' },
        check(fSolos, 'com solos'),
        check(fNoIssues, 'sem problemas', 'Só charts sem problemas reportados pelo Encore'),
        check(fHideDupes, 'esconder repetidas', 'Mostra só uma versão de cada música do mesmo charter')
      )
    ),
    h(
      'div',
      { class: 'filter-actions' },
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => clearFilters() }, 'Limpar filtros'),
      h('button', { class: 'btn primary small', type: 'submit' }, 'Aplicar')
    )
  )
  const quickArtist = h('button', { class: 'btn small chip hidden', type: 'button' })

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
      h('div', { class: 'encore-search-row' }, input, filterToggle, h('button', { class: 'btn primary', type: 'submit' }, 'Buscar')),
      panel
    ),
    h('p', { class: 'dim small' }, 'Charts feitos à mão pela comunidade do Clone Hero, servidos pelo Chorus Encore (enchor.us). Baixam direto para a sua biblioteca.'),
    h('div', { class: 'encore-status' }, status, quickArtist),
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
      filters = readFilters()
      page = 1
      results.innerHTML = ''
      rows.clear()
      renderers.clear()
      loaded = 0
      seen.clear()
      hiddenDupes = 0
      updateFilterUi()
    } else page++
    loading = true
    status.textContent = 'Buscando…'
    // só uma banda: traz tudo de uma vez, separado por álbum
    if (filters.artist && filters.artistExact) {
      more.classList.add('hidden')
      try {
        await loadBand()
      } catch (e) {
        status.textContent = 'Erro na busca: ' + (e as Error).message
      } finally {
        loading = false
      }
      return
    }
    try {
      const res = await window.cranko.encoreSearch(query, page, filters)
      found = res.found
      for (const c of res.data) if (!isDupe(c)) results.append(row(c))
      loaded += res.data.length
      status.textContent =
        `${found.toLocaleString('pt-BR')} resultado(s)` +
        (hiddenDupes ? ` · ${hiddenDupes} versão(ões) repetida(s) escondida(s)` : '')
      if (found === 0 && countEncoreFilters(filters) > 0) status.textContent += ' — tente afrouxar os filtros'
      more.classList.toggle('hidden', loaded >= found || res.data.length === 0)
      if (reset && query && !filters.artist) void suggestBand(query, res.data)
    } catch (e) {
      status.textContent = 'Erro na busca: ' + (e as Error).message
    } finally {
      loading = false
    }
  }

  /** Oferece (ou aplica, se a busca não achou nada) a banda com o nome certo. */
  async function suggestBand(typed: string, data: EncoreChart[]) {
    const simple = countEncoreFilters(filters) === 0
    const name = await window.cranko.suggestArtist(typed, [...new Set(data.map((c) => c.artist))]).catch(() => null)
    // a pessoa já buscou outra coisa ou saiu da tela
    if (!name || !el.isConnected || loading || query !== typed || filters.artist) return
    const same = nameKey(name) === nameKey(typed)
    // o texto é o nome de uma música: não insiste numa banda parecida
    if (!same && data.some((c) => nameKey(c.name) === nameKey(typed))) return
    quickArtist.textContent = same ? `Só da banda “${name}”` : `Você quis dizer “${name}”? Ver só essa banda`
    quickArtist.onclick = () => filterByArtist(name)
    if (!data.length && simple && input.value.trim() === typed) filterByArtist(name, typed)
  }

  /** Versão repetida que deve ficar escondida? (conta e lembra as já vistas) */
  function isDupe(c: EncoreChart): boolean {
    const key = songKey(c.artist, c.name, c.charter)
    if (fHideDupes.checked && seen.has(key)) {
      hiddenDupes++
      return true
    }
    seen.add(key)
    return false
  }

  const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

  /** "14 músicas · 48 versões" (versões só quando há repetidas de outros charters). */
  const songsLabel = (songs: number, versions: number) =>
    plural(songs, 'música', 'músicas') + (versions > songs ? ` · ${plural(versions, 'versão', 'versões')}` : '')

  /** Todas as músicas da banda filtrada, em blocos fechados por álbum. */
  async function loadBand(typed = correctedFrom) {
    correctedFrom = ''
    const charts: EncoreChart[] = []
    for (let p = 1; p <= BAND_MAX_PAGES; p++) {
      const res = await window.cranko.encoreSearch(query, p, filters, BAND_PAGE)
      charts.push(...res.data.filter((c) => !isDupe(c)))
      if (!res.data.length || p * BAND_PAGE >= res.found) break
    }
    if (!charts.length && !typed) {
      // nome escrito errado: troca pelo certo e tenta de novo
      const wrong = filters.artist
      const name = await window.cranko.suggestArtist(wrong).catch(() => null)
      if (name && name.toLowerCase() !== wrong.toLowerCase()) {
        fArtist.value = name
        filters.artist = name
        return loadBand(wrong)
      }
    }
    if (!charts.length) {
      status.textContent = 'Nenhuma música encontrada — confira o nome da banda ou afrouxe os filtros'
      return
    }
    status.textContent = [
      typed ? `Você escreveu “${typed}”; mostrando ${charts[0].artist}` : '',
      hiddenDupes ? plural(hiddenDupes, 'versão repetida escondida', 'versões repetidas escondidas') : ''
    ]
      .filter(Boolean)
      .join(' · ')
    const albums = groupByAlbum(charts)
    const named = albums.filter((a) => a.main).length
    results.append(
      h(
        'div',
        { class: 'band-head' },
        h(
          'div',
          { class: 'band-head-text' },
          h('h3', {}, charts[0].artist),
          h('span', { class: 'dim' }, [named ? plural(named, 'álbum', 'álbuns') : '', songsLabel(countSongs(charts), charts.length)].filter(Boolean).join(' · '))
        ),
        h('button', { class: 'btn ghost small', type: 'button', onclick: () => clearFilters() }, '✕ Todas as bandas')
      )
    )
    const hasMain = albums.some((a) => a.main)
    let divided = false
    for (const a of albums) {
      if (hasMain && !a.main && !divided) {
        divided = true
        results.append(h('h4', { class: 'group-divider' }, 'Singles, demos e outros'))
      }
      results.append(albumBlock(a))
    }
    results.scrollTop = 0
  }

  function albumBlock(a: AlbumGroup): HTMLElement {
    const owned = h('span', { class: 'group-owned' })
    const renderOwned = () => {
      const n = a.charts.filter(libraryIdFor).length
      owned.textContent = n ? `✓ ${n} na biblioteca` : ''
    }
    renderOwned()
    renderers.add(renderOwned)
    let open = false
    const block = groupBlock({
      covers: a.artMd5 ? [artUrl(a.artMd5)] : [],
      name: a.name,
      sub: [a.year, songsLabel(a.songs, a.charts.length)].filter(Boolean).join(' · '),
      side: owned,
      rows: () => a.charts.map(row),
      onToggle: () => block.setOpen((open = !open))
    })
    return block.el
  }

  function readFilters(): EncoreFilters {
    const n = (i: HTMLInputElement | HTMLSelectElement) => (i.value.trim() === '' ? null : Number(i.value))
    return {
      artist: fArtist.value.trim(),
      artistExact: fExact.checked,
      album: fAlbum.value.trim(),
      genre: fGenre.value.trim(),
      charter: fCharter.value.trim(),
      minDiff: n(fMinDiff),
      maxDiff: n(fMaxDiff),
      minYear: n(fMinYear),
      maxYear: n(fMaxYear),
      minLength: n(fMinLen),
      maxLength: n(fMaxLen),
      onlySolos: fSolos.checked,
      noIssues: fNoIssues.checked
    }
  }

  function updateFilterUi() {
    const count = countEncoreFilters(filters)
    filterBadge.textContent = String(count)
    filterBadge.classList.toggle('hidden', count === 0)
    filterToggle.classList.toggle('active', count > 0)
    input.placeholder = count > 0 ? PLACEHOLDER_FILTERED : PLACEHOLDER_SIMPLE
    // atalho: buscou um nome sem filtrar artista → oferece "só da banda X"
    const showQuick = query !== '' && !filters.artist
    quickArtist.classList.toggle('hidden', !showQuick)
    if (showQuick) {
      const name = query
      quickArtist.textContent = `Só da banda “${name}”`
      quickArtist.onclick = () => filterByArtist(name)
    }
  }

  function togglePanel(open = panel.classList.contains('hidden')) {
    panel.classList.toggle('hidden', !open)
    filterToggle.classList.toggle('open', open)
  }

  function clearFilters() {
    for (const i of [fArtist, fAlbum, fGenre, fCharter, fMinYear, fMaxYear, fMinLen, fMaxLen]) i.value = ''
    fMinDiff.value = fMaxDiff.value = ''
    fExact.checked = true
    fSolos.checked = fNoIssues.checked = false
    void search(true)
  }

  /** Filtra só por esse artista (nome exato). O texto da busca é limpo, já que ele era o nome da banda. */
  function filterByArtist(name: string, typed = '') {
    correctedFrom = typed
    fArtist.value = name
    fExact.checked = true
    input.value = ''
    togglePanel(false)
    void search(true)
  }

  // seletores e caixas aplicam na hora; campos de texto aplicam com Enter
  for (const c of [fMinDiff, fMaxDiff, fExact, fSolos, fNoIssues, fHideDupes]) c.addEventListener('change', () => void search(true))

  function diffDots(n: number | null) {
    if (n === null || n < 0) return h('span', { class: 'dots dim' }, '—')
    return h('span', { class: 'dots', title: `Dificuldade ${n}/6` }, '●'.repeat(Math.min(6, n)) + '○'.repeat(Math.max(0, 6 - n)))
  }

  /** Id da música na biblioteca, se esse chart já foi baixado (ou importado). */
  function libraryIdFor(c: EncoreChart): string | undefined {
    return downloaded.get(c.md5) ?? byMd5.get(c.md5) ?? byKey.get(songKey(c.artist, c.name, c.charter))
  }

  const artUrl = (md5: string) => `https://files.enchor.us/${md5}.jpg`

  function openInLibrary(songId: string) {
    app.selectedSongId = songId
    void import('./songSelect').then((m) => app.show(m.songSelectScreen()))
  }

  function row(c: EncoreChart) {
    const btn = h('button', { class: 'btn primary small' }) as HTMLButtonElement
    const bar = h('div', { class: 'dl-bar hidden' }, h('div', { class: 'dl-fill' }))
    let downloading = false
    const render = () => {
      if (downloading) return
      const id = libraryIdFor(c)
      btn.disabled = false
      btn.className = id ? 'btn small in-library' : 'btn primary small'
      btn.textContent = id ? '▶ Na biblioteca' : '⇩ Baixar'
      btn.title = id ? 'Já baixada: abrir na biblioteca' : ''
    }
    render()
    btn.onclick = async () => {
      const id = libraryIdFor(c)
      if (id) return openInLibrary(id)
      downloading = true
      btn.disabled = true
      btn.textContent = 'Baixando…'
      bar.classList.remove('hidden')
      const res = await window.cranko.encoreDownload(c)
      downloading = false
      if (res.ok) {
        if (res.songId) downloaded.set(c.md5, res.songId)
        app.songs = null // força nova leitura da biblioteca
        toast(`"${c.name}" baixada!`)
        for (const r of renderers) r()
        if (!res.songId) btn.textContent = '✓ Baixada'
      } else {
        btn.disabled = false
        btn.textContent = 'Tentar de novo'
        toast(res.error ?? 'Falha no download', 'error')
      }
      bar.classList.add('hidden')
    }
    renderers.add(render)
    const art = c.albumArtMd5
      ? h('img', { class: 'encore-art', src: artUrl(c.albumArtMd5), loading: 'lazy', alt: '' })
      : h('div', { class: 'encore-art placeholder' })
    const r = h(
      'div',
      { class: 'encore-row' },
      art,
      h(
        'div',
        { class: 'encore-info' },
        h('b', {}, c.name),
        h(
          'a',
          {
            class: 'encore-artist',
            href: '#',
            title: `Ver só músicas de ${c.artist}`,
            onclick: (e: Event) => {
              e.preventDefault()
              filterByArtist(c.artist)
            }
          },
          c.artist
        ),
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
