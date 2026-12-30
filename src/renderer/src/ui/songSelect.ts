import { DIFFICULTIES, DIFFICULTY_LABEL, type Difficulty, type SongEntry } from '../../../shared/types'
import { artistKey, groupByBand, type BandGroup } from '../../../shared/grouping'
import type { Chart } from '../chart/model'
import { availableDifficulties, peekChart } from '../game/songLoader'
import { app, type Screen } from './app'
import { formatTime, h, starsHtml, toast } from './dom'
import { groupBlock, type GroupBlock } from './group'

/** Bandas abertas na lista; continua valendo ao voltar de uma música. */
const openBands = new Set<string>()

/** Onde está o cursor do teclado/controle: no cabeçalho de uma banda ou numa música. */
type Cursor = { band: string; song?: SongEntry }

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function songSelectScreen(): Screen {
  let songs: SongEntry[] = app.songs ?? []
  let bands: BandGroup[] = []
  const blocks = new Map<string, GroupBlock>()
  /** Buscando, tudo vem aberto; aqui ficam as bandas fechadas à mão durante a busca. */
  const closedInSearch = new Set<string>()
  let searching = false
  /** Banda com o cursor; null = o cursor está na música selecionada. */
  let cursorBand: string | null = null
  let selected: SongEntry | null = null
  let chart: Chart | null = null
  let diffs: Difficulty[] = []
  let difficulty: Difficulty = app.config.lastDifficulty
  let peekToken = 0
  let confirmingDelete = false
  const preview = new Audio()
  preview.volume = 0
  let fadeTimer = 0

  const search = h('input', { class: 'search', type: 'search', placeholder: 'Buscar música ou artista…' }) as HTMLInputElement
  const list = h('div', { class: 'song-list', tabindex: '0' })
  const count = h('div', { class: 'song-count' })
  const detail = h('div', { class: 'song-detail' })

  const toolbar = h(
    'div',
    { class: 'toolbar' },
    h('button', { class: 'btn ghost', onclick: () => void import('./menu').then((m) => app.show(m.menuScreen())) }, '← Voltar'),
    h('div', { class: 'grow' }),
    h('button', { class: 'btn', onclick: () => void doImport('files') }, '＋ Importar músicas'),
    h('button', { class: 'btn', onclick: () => void doImport('folder') }, '＋ Importar pasta'),
    h('button', { class: 'btn', onclick: () => void import('./encore').then((m) => app.show(m.encoreScreen())) }, '⇩ Baixar (Encore)'),
    h('button', { class: 'btn ghost', onclick: () => void window.cranko.openLibraryFolder() }, 'Abrir pasta'),
    h('button', { class: 'btn ghost', onclick: () => void reload() }, '⟳')
  )

  const dropHint = h('div', { class: 'drop-hint' }, 'Solte aqui suas músicas (MP3, OGG, WAV…), arquivos .sng ou pastas do Clone Hero')
  const el = h(
    'div',
    { class: 'screen select' },
    toolbar,
    h('div', { class: 'select-body' }, h('div', { class: 'select-left' }, search, count, list), detail),
    dropHint
  )

  async function doImport(kind: 'files' | 'folder') {
    const res = await window.cranko.importDialog(kind)
    afterImport(res)
  }

  function afterImport(res: { imported: number; errors: string[] }) {
    if (res.errors.length) toast(res.errors.join(' · '), 'error')
    if (res.imported) {
      toast(`${res.imported} item(ns) importado(s)!`)
      void reload()
    }
  }

  async function reload() {
    list.innerHTML = '<div class="empty">Lendo biblioteca…</div>'
    songs = await app.refreshSongs()
    applyFilter()
  }

  function recordFor(s: SongEntry): number {
    let best = 0
    for (const d of DIFFICULTIES) best = Math.max(best, app.records[app.recordKey(s.id, d)]?.stars ?? 0)
    return best
  }

  const isOpen = (key: string) => (searching ? !closedInSearch.has(key) : openBands.has(key))

  function applyFilter() {
    const q = normalize(search.value.trim())
    searching = q !== ''
    const filtered = q
      ? songs.filter((s) => normalize(`${s.name} ${s.artist} ${s.album} ${s.charter}`).includes(q))
      : songs
    bands = groupByBand(filtered)
    const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
    count.textContent = `${plural(bands.length, 'banda', 'bandas')} · ${plural(filtered.length, 'música', 'músicas')}`
    list.innerHTML = ''
    blocks.clear()
    if (songs.length === 0) {
      list.append(
        h(
          'div',
          { class: 'empty' },
          h('p', {}, 'Sua biblioteca está vazia.'),
          h('p', {}, 'Importe MP3s (as notas são geradas automaticamente), arraste arquivos aqui, ou baixe charts prontos no Encore.')
        )
      )
    } else if (!filtered.length) list.append(h('div', { class: 'empty' }, 'Nenhuma música encontrada.'))

    // buscando, a primeira já fica escolhida; senão, só a que estava antes
    const wanted = selected?.id ?? app.selectedSongId
    const keep = filtered.find((s) => s.id === wanted) ?? (searching ? bands[0]?.songs[0] : undefined)
    // chegou de outra tela com uma música escolhida: abre a banda dela
    if (keep && !selected && !searching) openBands.add(artistKey(keep.artist))

    for (const b of bands) {
      const stars = b.songs.reduce((n, s) => n + recordFor(s), 0)
      const block = groupBlock({
        covers: b.covers.map((c) => window.cranko.fileUrl(c)),
        name: b.name,
        sub: [plural(b.songs.length, 'música', 'músicas'), b.albums > 1 ? `${b.albums} álbuns` : ''].filter(Boolean).join(' · '),
        side: h('span', { class: 'group-stars', title: 'Estrelas conquistadas' }, stars ? `★ ${stars}/${b.songs.length * 5}` : ''),
        rows: () => b.songs.map(songRow),
        onToggle: () => {
          cursorBand = b.key
          toggleBand(b.key)
        }
      })
      block.setOpen(isOpen(b.key))
      blocks.set(b.key, block)
      list.append(block.el)
    }
    cursorBand = null
    if (keep) void select(keep)
    else {
      if (selected) stopPreview()
      selected = null
      peekToken++
      renderDetail()
    }
  }

  function songRow(s: SongEntry): HTMLElement {
    const stars = recordFor(s)
    return h(
      'div',
      {
        class: `song-row ${s.id === selected?.id ? 'active' : ''}`,
        'data-id': s.id,
        onclick: () => void select(s),
        ondblclick: () => void select(s).then(play)
      },
      h('div', { class: 'song-row-main' }, h('b', {}, s.name), s.album ? h('span', {}, s.album) : null),
      h('span', { class: `badge ${s.source}` }, s.source === 'audio' ? 'AUTO' : 'CHART'),
      h('span', { class: 'row-stars', html: stars ? starsHtml(stars) : '' })
    )
  }

  function toggleBand(key: string, open = !isOpen(key)) {
    if (searching) {
      if (open) closedInSearch.delete(key)
      else closedInSearch.add(key)
    } else if (open) openBands.add(key)
    else openBands.delete(key)
    blocks.get(key)?.setOpen(open)
    markSelected()
  }

  /** Tudo que está visível na lista, na ordem: cabeçalhos e músicas das bandas abertas. */
  function visibleItems(): Cursor[] {
    return bands.flatMap((b) => [{ band: b.key }, ...(isOpen(b.key) ? b.songs.map((song) => ({ band: b.key, song })) : [])])
  }

  /** Banda sob o cursor. Se a música escolhida está numa banda fechada, o cursor fica no cabeçalho dela. */
  function bandAtCursor(): string | null {
    if (cursorBand !== null) return cursorBand
    if (!selected) return null
    const key = artistKey(selected.artist)
    return blocks.has(key) && !isOpen(key) ? key : null
  }

  function moveCursor(step: 1 | -1) {
    const items = visibleItems()
    const band = bandAtCursor()
    const i = items.findIndex((it) => (band !== null ? it.band === band && !it.song : it.song && it.song.id === selected?.id))
    const next = items[Math.max(0, Math.min(items.length - 1, i + step))]
    if (!next) return
    if (next.song) void select(next.song)
    else {
      cursorBand = next.band
      markSelected()
      blocks.get(next.band)?.header.scrollIntoView({ block: 'nearest' })
    }
  }

  async function select(s: SongEntry) {
    cursorBand = null
    if (selected?.id === s.id && chart !== undefined && diffs.length) {
      markSelected()
      return
    }
    selected = s
    confirmingDelete = false
    app.selectedSongId = s.id
    chart = null
    diffs = availableDifficulties(null, s)
    markSelected()
    renderDetail(true)
    startPreview(s)
    const token = ++peekToken
    try {
      const c = await peekChart(s)
      if (token !== peekToken) return
      chart = c
      diffs = availableDifficulties(c, s)
    } catch (e) {
      if (token !== peekToken) return
      console.warn(e)
      diffs = []
    }
    if (!diffs.includes(difficulty) && diffs.length) {
      // escolhe a dificuldade mais próxima disponível
      const want = DIFFICULTIES.indexOf(app.config.lastDifficulty)
      difficulty = [...diffs].sort((a, b) => Math.abs(DIFFICULTIES.indexOf(a) - want) - Math.abs(DIFFICULTIES.indexOf(b) - want))[0]
    }
    renderDetail()
  }

  function markSelected() {
    const band = bandAtCursor()
    for (const [key, b] of blocks) b.el.classList.toggle('cursor', key === band)
    for (const row of list.querySelectorAll<HTMLElement>('.song-row')) {
      const on = row.dataset.id === selected?.id
      row.classList.toggle('active', on)
      if (on && band === null) row.scrollIntoView({ block: 'nearest' })
    }
  }

  function startPreview(s: SongEntry) {
    clearInterval(fadeTimer)
    preview.pause()
    const file = s.audioFiles.find((f) => /song\.|^[^\\/]*$/i.test(f.split(/[\\/]/).pop()!)) ?? s.audioFiles[0]
    if (!file) return
    preview.src = window.cranko.fileUrl(file)
    preview.volume = 0
    preview.onloadedmetadata = () => {
      const start = s.previewStartMs && s.previewStartMs > 0 ? s.previewStartMs / 1000 : preview.duration * 0.35
      try {
        preview.currentTime = Math.min(start, Math.max(0, preview.duration - 20))
      } catch {
        /* sem seek */
      }
      void preview.play().catch(() => undefined)
      const target = app.config.musicVolume * 0.6
      fadeTimer = window.setInterval(() => {
        preview.volume = Math.min(target, preview.volume + 0.04)
        if (preview.volume >= target) clearInterval(fadeTimer)
      }, 60)
    }
  }

  function renderDetail(loading = false) {
    detail.innerHTML = ''
    const s = selected
    if (!s) {
      if (songs.length)
        detail.append(
          h(
            'div',
            { class: 'detail-empty' },
            h('h2', {}, 'Escolha uma banda'),
            h('p', { class: 'dim' }, 'Abra uma banda na lista para ver as músicas dela.'),
            h('p', { class: 'dim small' }, '↑↓ andar · Enter abrir ou fechar')
          )
        )
      return
    }
    const art = s.albumArt
      ? h('img', { class: 'art', src: window.cranko.fileUrl(s.albumArt), alt: '' })
      : h('div', { class: 'art placeholder' }, h('span', {}, s.name.slice(0, 1).toUpperCase()))
    const meta = [s.album, s.year, s.genre].filter(Boolean).join(' · ')
    const diffButtons = DIFFICULTIES.map((d) => {
      const ok = diffs.includes(d)
      const rec = app.records[app.recordKey(s.id, d)]
      const notes = chart?.tracks[d]?.notes.length
      return h(
        'button',
        {
          class: `diff ${d === difficulty ? 'active' : ''}`,
          disabled: !ok,
          onclick: () => {
            difficulty = d
            renderDetail()
          }
        },
        h('b', {}, DIFFICULTY_LABEL[d]),
        h('small', {}, notes ? `${notes} notas` : ok ? '' : 'indisponível'),
        rec ? h('span', { class: 'rec', html: `${starsHtml(rec.stars)} ${rec.score.toLocaleString('pt-BR')}${rec.fc ? ' <i>FC</i>' : ''}` }) : null
      )
    })
    const info =
      s.source === 'audio'
        ? h('p', { class: 'hint' }, s.hasAutoChart ? 'Notas geradas automaticamente a partir do áudio.' : 'As notas serão geradas automaticamente ao jogar pela primeira vez (alguns segundos).')
        : null
    detail.append(
      h(
        'div',
        { class: 'detail-head' },
        art,
        h(
          'div',
          { class: 'detail-text' },
          h('h2', {}, s.name),
          h('h3', {}, s.artist),
          meta ? h('p', {}, meta) : null,
          h('p', { class: 'dim' }, `${s.charter ? `Chart: ${s.charter} · ` : ''}${formatTime(s.lengthMs)}`)
        )
      ),
      h('div', { class: 'diffs' }, ...diffButtons),
      info ?? "",
      h(
        'div',
        { class: 'detail-actions' },
        h('button', { class: 'btn primary big', disabled: loading || !diffs.length, onclick: play }, '▶  JOGAR'),
        s.source === 'audio' && s.hasAutoChart
          ? h('button', { class: 'btn ghost', onclick: () => void regenerate() }, 'Regerar notas')
          : null,
        confirmingDelete
          ? h(
              'span',
              { class: 'delete-confirm' },
              'Excluir esta música?',
              h('button', { class: 'btn danger', onclick: () => void removeSong() }, 'Sim, excluir'),
              h(
                'button',
                {
                  class: 'btn ghost',
                  onclick: () => {
                    confirmingDelete = false
                    renderDetail()
                  }
                },
                'Cancelar'
              )
            )
          : h(
              'button',
              {
                class: 'btn ghost delete',
                title: 'Excluir música (vai para a Lixeira)',
                onclick: () => {
                  confirmingDelete = true
                  renderDetail(loading)
                }
              },
              '🗑 Excluir'
            )
      ),
      h('p', { class: 'dim keys-hint' }, '↑↓ escolher · ←→ dificuldade · Enter jogar ou abrir a banda')
    )
  }

  function play() {
    if (!selected || !diffs.includes(difficulty)) return
    stopPreview()
    void app.play(selected, difficulty)
  }

  async function removeSong() {
    if (!selected) return
    const s = selected
    stopPreview()
    // a próxima escolhida é a vizinha da mesma banda
    const siblings = bands.find((b) => b.key === artistKey(s.artist))?.songs ?? []
    const idx = siblings.findIndex((x) => x.id === s.id)
    const next = siblings[idx + 1] ?? siblings[idx - 1] ?? null
    const res = await window.cranko.deleteSong(s.id)
    if (!res.ok) {
      toast('Não foi possível excluir: ' + (res.error ?? ''), 'error')
      confirmingDelete = false
      renderDetail()
      return
    }
    toast(`"${s.name}" foi para a Lixeira`)
    app.forgetSong(s.id)
    songs = songs.filter((x) => x.id !== s.id)
    selected = null
    confirmingDelete = false
    app.selectedSongId = next?.id ?? null
    applyFilter()
  }

  async function regenerate() {
    if (!selected) return
    stopPreview()
    await app.play(selected, difficulty, { regenerate: true })
  }

  function stopPreview() {
    clearInterval(fadeTimer)
    preview.pause()
    preview.removeAttribute('src')
    preview.load()
  }

  const onKey = (e: KeyboardEvent) => {
    if (app.inGame || document.querySelector('.loading')) return
    const typing = document.activeElement === search
    const band = bandAtCursor()
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault()
      moveCursor(e.code === 'ArrowDown' ? 1 : -1)
    } else if (!typing && band !== null && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      e.preventDefault()
      cursorBand = band
      toggleBand(band, e.code === 'ArrowRight')
    } else if (!typing && (e.code === 'ArrowLeft' || e.code === 'ArrowRight') && diffs.length) {
      e.preventDefault()
      const i = diffs.indexOf(difficulty)
      difficulty = diffs[Math.max(0, Math.min(diffs.length - 1, i + (e.code === 'ArrowRight' ? 1 : -1)))]
      renderDetail()
    } else if (e.code === 'Enter' && band !== null) {
      e.preventDefault()
      cursorBand = band
      toggleBand(band)
    } else if (e.code === 'Enter' && selected) {
      e.preventDefault()
      play()
    } else if (e.code === 'Escape') {
      if (typing && search.value) {
        search.value = ''
        applyFilter()
      } else void import('./menu').then((m) => app.show(m.menuScreen()))
    }
  }

  // arrastar e soltar
  const onDragOver = (e: DragEvent) => {
    e.preventDefault()
    el.classList.add('dragging')
  }
  const onDragLeave = (e: DragEvent) => {
    if (e.target === dropHint || !el.contains(e.relatedTarget as Node)) el.classList.remove('dragging')
  }
  const onDrop = async (e: DragEvent) => {
    e.preventDefault()
    el.classList.remove('dragging')
    const files = Array.from(e.dataTransfer?.files ?? [])
    const paths = files.map((f) => window.cranko.pathForFile(f)).filter(Boolean)
    if (!paths.length) return
    toast('Importando…')
    afterImport(await window.cranko.importPaths(paths))
  }

  search.addEventListener('input', () => {
    closedInSearch.clear()
    applyFilter()
  })
  window.addEventListener('keydown', onKey)
  el.addEventListener('dragover', onDragOver)
  el.addEventListener('dragleave', onDragLeave)
  el.addEventListener('drop', (e) => void onDrop(e))

  if (app.songs) applyFilter()
  else void reload()

  return {
    el,
    dispose: () => {
      window.removeEventListener('keydown', onKey)
      stopPreview()
    }
  }
}
