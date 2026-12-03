// Calibração de atraso: o jogador aperta no ritmo de um metrônomo.
// A mediana da diferença entre o toque e o clique (já considerando a latência
// reportada pelo sistema) vira o atraso de áudio.
import { padPoller } from '../core/gamepad'
import { app, type Screen } from './app'
import { h, toast } from './dom'

const BPM = 100
const TOTAL_BEATS = 24
const WARMUP = 4

export function calibrationScreen(): Screen {
  const engine = app.engine
  const beat = 60 / BPM
  let startCtx = 0
  let running = false
  let raf = 0
  const deltas: number[] = []

  const dot = h('div', { class: 'calib-dot' })
  const result = h('div', { class: 'calib-result' }, 'Aperte ESPAÇO (ou qualquer tecla de pista, ou um botão do controle) no ritmo dos cliques.')
  const list = h('div', { class: 'calib-list' })
  const startBtn = h('button', { class: 'btn primary big', onclick: () => void start() }, 'Começar') as HTMLButtonElement
  const applyBtn = h('button', { class: 'btn hidden', onclick: apply }, 'Aplicar') as HTMLButtonElement

  const el = h(
    'div',
    { class: 'screen calibration' },
    h(
      'div',
      { class: 'toolbar' },
      h('button', { class: 'btn ghost', onclick: back }, '← Voltar'),
      h('h2', { class: 'toolbar-title' }, 'Calibração de áudio')
    ),
    h(
      'div',
      { class: 'calib-body' },
      h('p', { class: 'dim' }, `Você vai ouvir ${TOTAL_BEATS} cliques. Os ${WARMUP} primeiros são para pegar o ritmo.`),
      dot,
      result,
      list,
      h('div', { class: 'row center' }, startBtn, applyBtn)
    )
  )

  function median(a: number[]): number {
    const s = [...a].sort((x, y) => x - y)
    return s.length ? s[Math.floor(s.length / 2)] : 0
  }

  function suggested(): number {
    return Math.round(median(deltas) * 1000)
  }

  async function start() {
    deltas.length = 0
    list.innerHTML = ''
    applyBtn.classList.add('hidden')
    startBtn.disabled = true
    engine.setVolumes(app.config.musicVolume, Math.max(0.4, app.config.sfxVolume))
    if (engine.ctx.state !== 'running') await engine.ctx.resume()
    startCtx = engine.ctx.currentTime + 0.5
    for (let i = 0; i < TOTAL_BEATS; i++) engine.scheduleClick(startCtx + i * beat, i % 4 === 0)
    running = true
    result.textContent = 'Ouça e aperte no clique…'
    const loop = () => {
      // pisca no ritmo (usando o tempo de saída do áudio)
      const t = engine.ctxTimeAt(performance.now()) - startCtx
      const phase = ((t % beat) + beat) % beat
      dot.style.opacity = t > -0.1 && phase < 0.1 ? '1' : '0.25'
      if (t > TOTAL_BEATS * beat + 0.4) finish()
      else raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
  }

  function finish() {
    running = false
    startBtn.disabled = false
    startBtn.textContent = 'Repetir'
    dot.style.opacity = '0.25'
    if (deltas.length < 6) {
      result.textContent = 'Poucos toques registrados. Tente de novo.'
      return
    }
    const ms = suggested()
    result.innerHTML = `Atraso sugerido: <b>${ms} ms</b> (atual: ${app.config.audioOffsetMs} ms)`
    applyBtn.classList.remove('hidden')
  }

  function apply() {
    const ms = suggested()
    void app.saveConfig({ ...app.config, audioOffsetMs: ms })
    toast(`Atraso de áudio ajustado para ${ms} ms`)
    back()
  }

  function back() {
    void import('./settings').then((m) => app.show(m.settingsScreen()))
  }

  const lanes = () => app.config.keys.lanes
  function tap(timeStamp: number) {
    const t = engine.ctxTimeAt(timeStamp) - startCtx
    const idx = Math.round(t / beat)
    if (idx < WARMUP || idx >= TOTAL_BEATS) return
    const d = t - idx * beat
    if (Math.abs(d) > beat / 2) return
    deltas.push(d)
    const ms = Math.round(d * 1000)
    list.append(h('span', { class: ms > 0 ? 'late' : 'early' }, `${ms > 0 ? '+' : ''}${ms}`))
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Escape') {
      back()
      return
    }
    if (!running || e.repeat || !e.isTrusted) return
    if (e.code !== 'Space' && !lanes().includes(e.code)) return
    e.preventDefault()
    tap(e.timeStamp)
  }
  // controle: qualquer botão vale como toque (menos o B, que volta)
  const offPad = padPoller.listen((b, down, ts) => {
    if (running && down && b !== 1) tap(ts)
  })
  window.addEventListener('keydown', onKey)
  return {
    el,
    dispose: () => {
      cancelAnimationFrame(raf)
      offPad()
      window.removeEventListener('keydown', onKey)
    }
  }
}
