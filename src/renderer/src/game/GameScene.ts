// Cena de jogo: junta relógio de áudio, input, julgamento, pista e HUD.
import type { Application, Ticker } from 'pixi.js'
import { DIFFICULTY_LABEL, type AppConfig, type Difficulty } from '../../../shared/types'
import { makePhrases } from '../autogen/analyze'
import { trackEnd, type Track } from '../chart/model'
import type { AudioEngine } from '../core/audioEngine'
import { GamepadInput, padLabel, padPoller } from '../core/gamepad'
import { KeyboardInput, keyLabel, type InputHandlers } from '../core/input'
import { GameSession, starsFor, type Rating, type SessionStats } from '../core/session'
import { Highway } from './Highway'
import { StageBackdrop } from './StageBackdrop'
import { loadSongArt } from './artLoader'
import { AudioLevels, analyserSource } from './audioLevels'
import { backdropOptions, lookFromConfig } from './themes'
import type { LoadedSong } from './songLoader'

export interface GameResult {
  score: number
  stars: number
  accuracy: number
  maxCombo: number
  stats: SessionStats
  failed: boolean
  fc: boolean
  difficulty: Difficulty
}

const RATING_TEXT: Record<Rating, [string, string]> = {
  perfect: ['PERFEITO', '#7ff6ff'],
  great: ['ÓTIMO', '#7dff8a'],
  good: ['BOM', '#ffd630']
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  e.className = cls
  parent?.appendChild(e)
  return e
}

export class GameScene {
  private session!: GameSession
  private readonly highway: Highway
  private readonly backdrop: StageBackdrop | null = null
  private destroyed = false
  private readonly input: KeyboardInput
  private readonly padInput: GamepadInput
  /** Pista apertada no teclado OU no controle. */
  private readonly held = [false, false, false, false, false]
  /** Mostrar os botões do controle (havia controle conectado ao começar). */
  private readonly usePad: boolean
  private readonly track: Track
  private readonly endTime: number
  private readonly startTime: number
  private paused = false
  private finished = false
  private failShown = false
  private lastTime = 0
  private fpsAcc = 0
  private fpsFrames = 0
  private hudCache = new Map<HTMLElement, string>()
  private readyNotified = false

  // HUD
  private readonly hud: HTMLElement
  private readonly scoreEl: HTMLElement
  private readonly comboEl: HTMLElement
  private readonly multEl: HTMLElement
  private readonly multRing: HTMLElement
  private readonly rockNeedle: HTMLElement
  private readonly energyFill: HTMLElement
  private readonly judgeEl: HTMLElement
  private readonly msgEl: HTMLElement
  private readonly progressEl: HTMLElement
  private readonly fpsEl: HTMLElement
  private readonly leftPanel: HTMLElement
  private readonly rightPanel: HTMLElement
  private readonly overlay: HTMLElement

  private readonly tick = (t: Ticker) => this.frame(t.deltaMS / 1000)
  private readonly onResize = () => {
    // o PixiJS só redimensiona no próximo frame; força agora para a pista não usar o tamanho antigo
    this.app.resize()
    this.layout()
  }
  private readonly onBlur = () => this.pause()

  constructor(
    private readonly app: Application,
    private readonly engine: AudioEngine,
    private readonly song: LoadedSong,
    private readonly difficulty: Difficulty,
    private readonly config: AppConfig,
    private readonly hudRoot: HTMLElement,
    private readonly onEnd: (r: GameResult | null, retry: boolean) => void
  ) {
    const base = song.chart.tracks[difficulty]!
    // charts sem frases de especial ganham frases automáticas (notas estrela)
    this.track = base.starPhrases.length ? base : { ...base, starPhrases: makePhrases(base.notes) }
    const lastNote = trackEnd(this.track)
    this.endTime = Math.min(song.duration, lastNote + 4)
    this.usePad = padPoller.connected().length > 0
    const labels = this.usePad ? config.pad.lanes.map(padLabel) : config.keys.lanes.map(keyLabel)
    this.highway = new Highway(app, labels, lookFromConfig(config))
    this.highway.lookahead = 3.2 - Math.max(1, Math.min(10, config.noteSpeed)) * 0.25
    const first = this.track.notes[0]?.time ?? 0
    this.startTime = Math.min(-1, first - this.highway.lookahead - 0.3)
    const bopts = backdropOptions(config)
    if (bopts.mode !== 'off') {
      const backdrop = new StageBackdrop(app, new AudioLevels(analyserSource(engine.analyser)), bopts)
      this.backdrop = backdrop
      app.stage.addChild(backdrop.root)
      void loadSongArt(song.entry).then((img) => {
        if (!this.destroyed) backdrop.setArt(img)
      })
    }
    app.stage.addChild(this.highway.root)

    const handlers: InputHandlers = {
      // a pista conta como apertada se estiver apertada em qualquer um dos dois
      onLane: (lane, _down, ts) => {
        const down = this.input.held[lane] || this.padInput.held[lane]
        if (down === this.held[lane]) return
        this.held[lane] = down
        this.onLane(lane, down, ts)
      },
      onStar: () => this.session.activateStar(),
      onPause: () => (this.paused ? this.resume() : this.pause())
    }
    this.input = new KeyboardInput(config.keys, handlers)
    this.padInput = new GamepadInput(config.pad, handlers)

    // HUD em HTML por cima do canvas
    this.hud = el('div', 'hud', hudRoot)
    const title = el('div', 'hud-title', this.hud)
    title.innerHTML = `<b></b><span></span><em></em>`
    title.querySelector('b')!.textContent = song.entry.name
    title.querySelector('span')!.textContent = song.entry.artist
    title.querySelector('em')!.textContent = DIFFICULTY_LABEL[difficulty]
    this.progressEl = el('div', 'hud-progress-fill', el('div', 'hud-progress', this.hud))
    this.leftPanel = el('div', 'hud-left', this.hud)
    this.scoreEl = el('div', 'hud-score', this.leftPanel)
    const mult = el('div', 'hud-mult', this.leftPanel)
    this.multRing = el('div', 'hud-mult-ring', mult)
    this.multEl = el('div', 'hud-mult-text', mult)
    this.comboEl = el('div', 'hud-combo', this.leftPanel)
    this.rightPanel = el('div', 'hud-right', this.hud)
    const rock = el('div', 'hud-rock', this.rightPanel)
    el('div', 'hud-rock-bar', rock)
    this.rockNeedle = el('div', 'hud-rock-needle', rock)
    const energy = el('div', 'hud-energy', this.rightPanel)
    this.energyFill = el('div', 'hud-energy-fill', energy)
    el('div', 'hud-energy-label', this.rightPanel).textContent = 'ESPECIAL'
    this.judgeEl = el('div', 'hud-judge', this.hud)
    this.msgEl = el('div', 'hud-msg', this.hud)
    this.fpsEl = el('div', 'hud-fps', this.hud)
    this.fpsEl.style.display = config.showFps ? '' : 'none'
    this.overlay = el('div', 'hud-overlay hidden', this.hud)

    this.newSession()
  }

  private newSession(): void {
    this.session = new GameSession(
      this.track,
      {
        onHit: (n, rating) => {
          this.highway.hit(n.lane, rating, this.session.starActive || n.phrase >= 0)
          if (this.config.showJudgement ?? false) this.showJudge(rating)
          if (this.engine.hasGuitarStem) this.engine.setGuitarMuted(false)
          const c = this.session.combo
          if (c > 0 && c % 50 === 0) this.showMessage(`${c} NOTAS SEGUIDAS!`)
        },
        onMiss: () => {
          this.missFeedback()
        },
        onWrongPress: () => {
          this.missFeedback()
        },
        onComboBreak: (prev) => {
          if (prev >= 20) this.showMessage('COMBO PERDIDO', '#ff6b6b')
        },
        onPhraseComplete: () => {
          // trovão: frase de notas estrela completa enche o especial
          this.engine.playThunder()
          this.highway.thunder()
          this.backdrop?.flash()
          this.energyFill.parentElement!.classList.remove('charge')
          void this.energyFill.offsetWidth
          this.energyFill.parentElement!.classList.add('charge')
          if (this.session.energy >= 0.5 && !this.session.starActive && !this.readyNotified) {
            this.readyNotified = true
            this.showMessage(`ESPECIAL PRONTO! (${this.usePad ? padLabel(this.config.pad.starPower) : keyLabel(this.config.keys.starPower)})`, '#7ff6ff')
          } else if (!this.session.starActive) this.showMessage('+ ESPECIAL', '#7ff6ff')
        },
        onEarly: () => this.showJudgeText('CEDO!', '#ff6b6b'),
        onStarActivate: () => {
          this.readyNotified = false
          this.engine.playWhoosh()
          this.showMessage('MODO ESPECIAL!', '#7ff6ff')
        },
        onFail: () => this.fail()
      },
      this.config.noFail,
      this.config.wrongPress ?? 'ignore',
      this.config.timingAssist ?? false
    )
  }

  async start(): Promise<void> {
    this.engine.userOffset = this.config.audioOffsetMs / 1000
    this.engine.setVolumes(this.config.musicVolume, this.config.sfxVolume)
    this.engine.setStems(this.song.stems)
    this.layout()
    this.input.attach()
    this.padInput.attach()
    window.addEventListener('resize', this.onResize)
    window.addEventListener('blur', this.onBlur)
    this.app.ticker.add(this.tick)
    this.app.ticker.start()
    await this.engine.play(this.startTime)
  }

  private layout(): void {
    const w = this.app.screen.width
    const h = this.app.screen.height
    this.highway.layout(w, h)
    this.backdrop?.layout(w, h)
    const { left, right, hitY } = this.highway.edges
    this.leftPanel.style.right = `${w - left + 24}px`
    this.rightPanel.style.left = `${right + 24}px`
    // painéis e textos acompanham a altura da linha de acerto
    const bottom = `${Math.max(8, h - hitY - h * 0.02)}px`
    this.leftPanel.style.bottom = bottom
    this.rightPanel.style.bottom = bottom
    this.judgeEl.style.top = `${hitY - h * 0.28}px`
    this.msgEl.style.top = `${Math.min(h * 0.34, hitY - h * 0.45)}px`
  }

  private onLane(lane: number, down: boolean, ts: number): void {
    if (this.paused || this.finished) return
    const t = this.engine.songTime(ts)
    if (down) this.session.press(lane, t)
    else this.session.release(lane, t)
  }

  private frame(dt: number): void {
    if (this.paused || this.finished) return
    const t = this.engine.songTime()
    this.session.update(t)
    this.backdrop?.update(Math.min(0.1, dt), this.session.starActive)
    this.highway.render({
      time: t,
      notes: this.session.notes,
      beats: this.song.chart.beats,
      held: this.held,
      holding: [0, 1, 2, 3, 4].map((l) => this.session.isHolding(l)),
      starActive: this.session.starActive,
      energy: this.session.energy,
      starPhraseNotes: true,
      brokenPhrases: this.session.phraseBroken,
      dt: Math.min(0.1, dt)
    })
    this.updateHud(t)
    if (this.config.showFps) {
      this.fpsAcc += dt
      this.fpsFrames++
      if (this.fpsAcc >= 0.5) {
        this.fpsEl.textContent = `${Math.round(this.fpsFrames / this.fpsAcc)} FPS`
        this.fpsAcc = 0
        this.fpsFrames = 0
      }
    }
    if (!this.failShown && t >= this.endTime - 1.5 && this.lastTime < this.endTime - 1.5 && this.endTime < this.song.duration - 0.5) {
      this.engine.fadeOut(1.5)
    }
    this.lastTime = t
    if (t >= this.endTime) this.finish(false)
  }

  private set(elm: HTMLElement, text: string): void {
    if (this.hudCache.get(elm) === text) return
    this.hudCache.set(elm, text)
    elm.textContent = text
  }

  private updateHud(t: number): void {
    const s = this.session
    this.set(this.scoreEl, s.score.toLocaleString('pt-BR'))
    this.set(this.comboEl, s.combo > 0 ? `${s.combo}` : '')
    this.set(this.multEl, `x${s.multiplier}`)
    this.multRing.style.setProperty('--p', String(s.multiplierProgress))
    this.multRing.parentElement!.classList.toggle('star', s.starActive)
    this.multRing.parentElement!.dataset.m = String(Math.min(4, s.multiplier))
    this.rockNeedle.style.bottom = `${s.rock * 100}%`
    this.rightPanel.classList.toggle('danger', s.rock < 0.25)
    this.energyFill.style.height = `${s.energy * 100}%`
    this.energyFill.classList.toggle('ready', s.energy >= 0.5)
    this.energyFill.classList.toggle('active', s.starActive)
    this.progressEl.style.width = `${Math.max(0, Math.min(1, t / this.endTime)) * 100}%`
  }

  private judgeTimer = 0
  /** Erro: silencia a guitarra da música (se ligado e houver faixa separada) ou toca o som de erro. */
  private missFeedback(): void {
    if ((this.config.muteGuitarOnMiss ?? true) && this.engine.hasGuitarStem) this.engine.setGuitarMuted(true)
    else this.engine.playMiss()
  }

  private showJudge(r: Rating): void {
    const [text, color] = RATING_TEXT[r]
    this.showJudgeText(text, color)
  }

  private showJudgeText(text: string, color: string): void {
    this.judgeEl.textContent = text
    this.judgeEl.style.color = color
    this.judgeEl.classList.remove('pop')
    void this.judgeEl.offsetWidth
    this.judgeEl.classList.add('pop')
    clearTimeout(this.judgeTimer)
    this.judgeTimer = window.setTimeout(() => this.judgeEl.classList.remove('pop'), 450)
  }

  private showMessage(text: string, color = '#ffd630'): void {
    this.msgEl.textContent = text
    this.msgEl.style.color = color
    this.msgEl.classList.remove('show')
    void this.msgEl.offsetWidth
    this.msgEl.classList.add('show')
  }

  private showOverlay(title: string, buttons: [string, () => void][]): void {
    this.overlay.innerHTML = ''
    el('h2', '', this.overlay).textContent = title
    const box = el('div', 'overlay-buttons', this.overlay)
    for (const [label, fn] of buttons) {
      const b = el('button', 'btn', box)
      b.textContent = label
      b.onclick = fn
    }
    this.overlay.classList.remove('hidden')
    ;(box.querySelector('button') as HTMLButtonElement | null)?.focus()
  }

  /** Menu de pausa / falha aberto (o controle navega nele). */
  get overlayOpen(): HTMLElement | null {
    return this.overlay.classList.contains('hidden') ? null : this.overlay
  }

  private hideOverlay(): void {
    this.overlay.classList.add('hidden')
  }

  pause(): void {
    if (this.paused || this.finished) return
    this.paused = true
    this.input.releaseAll()
    this.padInput.releaseAll()
    void this.engine.pause()
    this.showOverlay('PAUSADO', [
      ['Continuar', () => this.resume()],
      ['Reiniciar', () => this.restart()],
      ['Sair da música', () => this.quit()]
    ])
  }

  async resume(): Promise<void> {
    if (!this.paused || this.finished) return
    this.hideOverlay()
    // pequena volta para o jogador se preparar
    await this.engine.resume()
    this.paused = false
  }

  async restart(): Promise<void> {
    this.hideOverlay()
    this.finished = false
    this.failShown = false
    this.paused = false
    this.lastTime = 0
    this.readyNotified = false
    this.highway.reset()
    this.newSession()
    this.engine.setStems(this.song.stems)
    await this.engine.resume()
    await this.engine.play(this.startTime)
  }

  private quit(): void {
    this.finished = true
    this.engine.stop()
    void this.engine.resume()
    this.onEnd(null, false)
  }

  private fail(): void {
    if (this.failShown) return
    this.failShown = true
    this.engine.fadeOut(1.2)
    this.showMessage('VOCÊ FALHOU!', '#ff4d4d')
    window.setTimeout(() => {
      if (this.finished) return
      this.finished = true
      this.engine.stop()
      this.showOverlay('VOCÊ FALHOU!', [
        ['Tentar de novo', () => this.restart()],
        ['Ver resultado', () => this.onEnd(this.result(true), false)],
        ['Sair', () => this.quit()]
      ])
    }, 1400)
  }

  private result(failed: boolean): GameResult {
    const s = this.session
    const accuracy = s.finalAccuracy
    return {
      score: s.score,
      stars: failed ? 0 : starsFor(accuracy),
      accuracy,
      maxCombo: s.maxCombo,
      stats: { ...s.stats },
      failed,
      fc: !failed && s.stats.miss === 0 && s.maxCombo === s.stats.total,
      difficulty: this.difficulty
    }
  }

  private finish(failed: boolean): void {
    if (this.finished) return
    this.finished = true
    this.engine.stop()
    this.onEnd(this.result(failed), false)
  }

  destroy(): void {
    this.destroyed = true
    this.finished = true
    clearTimeout(this.judgeTimer)
    this.input.detach()
    this.padInput.detach()
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('blur', this.onBlur)
    this.app.ticker.remove(this.tick)
    this.app.ticker.stop()
    this.engine.stop()
    this.app.stage.removeChild(this.highway.root)
    this.highway.destroy()
    if (this.backdrop) {
      this.app.stage.removeChild(this.backdrop.root)
      this.backdrop.destroy()
    }
    this.hud.remove()
    void this.hudRoot
  }
}
