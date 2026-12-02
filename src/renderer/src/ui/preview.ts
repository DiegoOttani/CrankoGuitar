// Prévia ao vivo da pista nas Configurações (tema, inclinação, notas, sustain).
import { Application, type Ticker } from 'pixi.js'
import type { AppConfig } from '../../../shared/types'
import type { BeatLine, Note, Track } from '../chart/model'
import { keyLabel } from '../core/input'
import { GameSession } from '../core/session'
import { Highway } from '../game/Highway'
import { StageBackdrop } from '../game/StageBackdrop'
import { AudioLevels, syntheticSource } from '../game/audioLevels'
import { backdropOptions, lookFromConfig } from '../game/themes'

const LOOP = 16 // segundos de demonstração antes de recomeçar
const BPM = 120

function demoTrack(): { track: Track; beats: BeatLine[] } {
  const beat = 60 / BPM
  const notes: Note[] = []
  // padrão: escala subindo/descendo, acordes e sustains
  const pattern: [number, number[], number][] = [
    [0, [0], 0], [0.5, [1], 0], [1, [2], 0], [1.5, [3], 0],
    [2, [4], 1.5], [4, [0, 2], 0], [4.5, [1, 3], 0], [5, [2, 4], 0],
    [6, [1], 1.2], [7.5, [3], 0], [8, [2], 0], [8.5, [1], 0],
    [9, [0], 0], [10, [3], 2.2], [10, [1], 2.2], [13, [4], 0], [13.5, [3], 0], [14, [2], 0], [14.5, [1], 0]
  ]
  for (const [b, lanes, sus] of pattern) for (const lane of lanes) notes.push({ time: 1.5 + b * beat * 2, lane, sustain: sus })
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane)
  const beats: BeatLine[] = []
  for (let i = 0; i * beat < LOOP + 4; i++) beats.push({ time: i * beat, strong: i % 4 === 0 })
  return { track: { notes, starPhrases: [{ start: 9.4, end: 12 }] }, beats }
}

/** Capa de exemplo para a prévia do cenário (pôr do sol com montanhas). */
function demoArt(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const sky = g.createLinearGradient(0, 0, 0, 256)
  sky.addColorStop(0, '#2a0f5c')
  sky.addColorStop(0.55, '#ff3f8e')
  sky.addColorStop(1, '#ffb347')
  g.fillStyle = sky
  g.fillRect(0, 0, 256, 256)
  g.fillStyle = '#ffe066'
  g.beginPath()
  g.arc(128, 150, 50, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#16063a'
  g.beginPath()
  g.moveTo(0, 256)
  g.lineTo(0, 190)
  g.lineTo(70, 130)
  g.lineTo(120, 185)
  g.lineTo(180, 120)
  g.lineTo(256, 200)
  g.lineTo(256, 256)
  g.fill()
  return c
}

export class HighwayPreview {
  readonly el: HTMLDivElement
  private app: Application | null = null
  private highway: Highway | null = null
  private backdrop: StageBackdrop | null = null
  private readonly art = demoArt()
  private session: GameSession | null = null
  private readonly demo = demoTrack()
  private t0 = performance.now()
  private pressedAt = new Array(5).fill(-1)
  private disposed = false
  private pending: AppConfig | null = null
  private readonly tick = (t: Ticker) => this.frame(t.deltaMS / 1000)

  constructor(private cfg: AppConfig) {
    this.el = document.createElement('div')
    this.el.className = 'preview-box'
    void this.init()
  }

  private async init(): Promise<void> {
    const app = new Application()
    await app.init({
      width: 460,
      height: 320,
      antialias: true,
      background: '#000000',
      resolution: Math.min(2, window.devicePixelRatio || 1),
      autoDensity: true,
      preference: 'webgl'
    })
    if (this.disposed) {
      app.destroy(true)
      return
    }
    this.app = app
    this.el.appendChild(app.canvas)
    this.build()
    app.ticker.add(this.tick)
  }

  /** Recria a pista com a nova aparência. */
  update(cfg: AppConfig): void {
    this.cfg = cfg
    if (!this.app) return
    // evita recriar várias vezes no mesmo frame (ex.: arrastando o slider)
    if (this.pending) {
      this.pending = cfg
      return
    }
    this.pending = cfg
    requestAnimationFrame(() => {
      this.pending = null
      this.build()
    })
  }

  private build(): void {
    const app = this.app
    if (!app || this.disposed) return
    if (this.highway) {
      app.stage.removeChild(this.highway.root)
      this.highway.destroy()
    }
    if (this.backdrop) {
      app.stage.removeChild(this.backdrop.root)
      this.backdrop.destroy()
      this.backdrop = null
    }
    const bopts = backdropOptions(this.cfg)
    if (bopts.mode !== 'off') {
      this.backdrop = new StageBackdrop(app, new AudioLevels(syntheticSource(BPM)), bopts)
      this.backdrop.setArt(this.art)
      app.stage.addChild(this.backdrop.root)
    }
    this.highway = new Highway(app, this.cfg.keys.lanes.map(keyLabel), lookFromConfig(this.cfg))
    this.highway.lookahead = 3.2 - Math.max(1, Math.min(10, this.cfg.noteSpeed)) * 0.25
    this.highway.layout(app.screen.width, app.screen.height)
    app.stage.addChild(this.highway.root)
    this.restart()
  }

  private restart(): void {
    this.t0 = performance.now()
    this.highway?.reset()
    this.session = new GameSession(this.demo.track, {
      onHit: (n, rating) => this.highway?.hit(n.lane, rating, n.phrase >= 0)
    })
    this.session.energy = 0.5
  }

  private frame(dt: number): void {
    if (!this.highway || !this.session) return
    let t = (performance.now() - this.t0) / 1000 - 1
    if (t > LOOP) {
      this.restart()
      t = -1
    }
    const s = this.session
    // "robô" que acerta tudo no tempo certo
    for (const n of s.notes) {
      if (n.time > t) break
      if (!n.judged) {
        s.press(n.lane, n.time)
        this.pressedAt[n.lane] = t
      }
    }
    s.update(t)
    if (t > 9.4 && t < 9.5 && !s.starActive) s.activateStar()
    this.backdrop?.update(Math.min(0.1, dt), s.starActive)
    const holding = [0, 1, 2, 3, 4].map((l) => s.isHolding(l))
    const held = holding.map((h, l) => !!h || t - this.pressedAt[l] < 0.09)
    this.highway.render({
      time: t,
      notes: s.notes,
      beats: this.demo.beats,
      held,
      holding,
      starActive: s.starActive,
      energy: s.energy,
      starPhraseNotes: true,
      dt: Math.min(0.1, dt)
    })
  }

  dispose(): void {
    this.disposed = true
    if (this.app) {
      this.app.ticker.remove(this.tick)
      this.highway?.destroy()
      this.backdrop?.destroy()
      this.app.destroy(true, { children: true })
      this.app = null
    }
  }
}
