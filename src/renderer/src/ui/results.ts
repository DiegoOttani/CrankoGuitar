import { DIFFICULTY_LABEL, type SongEntry } from '../../../shared/types'
import type { GameResult } from '../game/GameScene'
import { app, type Screen } from './app'
import { h, starsHtml } from './dom'

export function resultsScreen(entry: SongEntry, r: GameResult): Screen {
  const key = app.recordKey(entry.id, r.difficulty)
  const prev = app.records[key]
  const isRecord = !r.failed && (!prev || r.score > prev.score)
  if (isRecord) {
    const rec = {
      score: r.score,
      stars: r.stars,
      accuracy: r.accuracy,
      maxCombo: r.maxCombo,
      fc: r.fc,
      date: new Date().toISOString()
    }
    app.records[key] = rec
    void window.cranko.setRecord(key, rec)
  }

  const pct = (r.accuracy * 100).toFixed(1)
  const stat = (label: string, value: string | number, cls = '') =>
    h('div', { class: `stat ${cls}` }, h('span', {}, label), h('b', {}, String(value)))

  const retry = () => void app.play(entry, r.difficulty)
  const back = () => void import('./songSelect').then((m) => app.show(m.songSelectScreen()))

  const el = h(
    'div',
    { class: 'screen results' },
    h(
      'div',
      { class: 'results-card' },
      h('h3', {}, `${entry.artist} — ${DIFFICULTY_LABEL[r.difficulty]}`),
      h('h2', {}, entry.name),
      r.failed ? h('div', { class: 'failed' }, 'VOCÊ FALHOU') : h('div', { class: 'big-stars', html: starsHtml(r.stars) }),
      h('div', { class: 'big-score' }, r.score.toLocaleString('pt-BR')),
      isRecord ? h('div', { class: 'new-record' }, 'NOVO RECORDE!') : prev ? h('div', { class: 'dim' }, `Recorde: ${prev.score.toLocaleString('pt-BR')}`) : null,
      r.fc ? h('div', { class: 'fc' }, 'FULL COMBO!') : null,
      h(
        'div',
        { class: 'stats' },
        stat('Acerto', `${pct}%`),
        stat('Maior combo', r.maxCombo),
        stat('Perfeito', r.stats.perfect, 'perfect'),
        stat('Ótimo', r.stats.great, 'great'),
        stat('Bom', r.stats.good, 'good'),
        stat('Erros', r.stats.miss + (r.stats.total - r.stats.perfect - r.stats.great - r.stats.good - r.stats.miss), 'miss')
      ),
      h(
        'div',
        { class: 'row center' },
        h('button', { class: 'btn primary big', onclick: retry }, 'Tocar de novo'),
        h('button', { class: 'btn big', onclick: back }, 'Escolher música')
      ),
      h('p', { class: 'dim small' }, 'Enter: tocar de novo · Esc: voltar')
    )
  )

  const onKey = (e: KeyboardEvent) => {
    if (app.inGame || document.querySelector('.loading')) return
    if (e.code === 'Enter') {
      e.preventDefault()
      retry()
    } else if (e.code === 'Escape') back()
  }
  // evita que o Enter/Esc usado para sair da música dispare aqui
  const t = window.setTimeout(() => window.addEventListener('keydown', onKey), 400)
  return {
    el,
    dispose: () => {
      clearTimeout(t)
      window.removeEventListener('keydown', onKey)
    }
  }
}
