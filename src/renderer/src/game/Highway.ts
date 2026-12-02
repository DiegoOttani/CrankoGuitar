// Renderização da pista (estilo 2D com perspectiva) usando PixiJS.
import { Container, Graphics, Sprite, Text, type Application, type Texture } from 'pixi.js'
import type { SustainStyle } from '../../../shared/types'
import type { BeatLine } from '../chart/model'
import type { NoteState, Rating } from '../core/session'
import {
  beamTexture,
  fadeTexture,
  flameTexture,
  fretTexture,
  gemTexture,
  glowTexture,
  ringTexture,
  STAR_CSS
} from './textures'
import { THEMES, type Look, type Theme } from './themes'

const STAR_COLOR = 0x7ff6ff

interface Particle {
  s: Sprite
  vx: number
  vy: number
  life: number
  max: number
}

interface Ring {
  s: Sprite
  life: number
}

export interface HighwayFrame {
  time: number
  notes: NoteState[]
  beats: BeatLine[]
  held: boolean[]
  holding: (NoteState | null)[]
  starActive: boolean
  energy: number
  starPhraseNotes: boolean
  /** Frases quebradas: as notas delas deixam de ser estrela. */
  brokenPhrases?: boolean[]
  dt: number
}

export class Highway {
  readonly root = new Container()
  private readonly bg = new Graphics()
  private readonly body = new Graphics()
  private readonly dynamic = new Graphics()
  private readonly beamLayer = new Container()
  private readonly fretLayer = new Container()
  private readonly noteLayer = new Container()
  private readonly fxLayer = new Container()
  private readonly fade: Sprite
  private readonly fadeMask = new Graphics()
  private readonly transparentBg: boolean
  private readonly backGlow: Sprite
  private readonly labels: Text[] = []

  private gemTex: Texture[] = []
  private starTex: Texture
  private fretUp: Texture[] = []
  private fretDown: Texture[] = []
  private glowTex: Texture
  private ringTex: Texture
  private flameTex: Texture
  private beamTex: Texture

  private readonly ownTextures: Texture[] = []
  private readonly theme: Theme
  private readonly laneColors: number[]
  private readonly sustainStyle: SustainStyle
  private readonly K: number
  private readonly widthScale: number
  private readonly bolt = new Graphics()
  private thunderLife = 0
  private boltPaths: [number, number][][] = []
  /** Posição da linha de acerto (fração da altura da tela). */
  private readonly hitFrac: number
  /** Profundidade da borda de baixo da pista (abaixo da linha de acerto). */
  private zBottom = -0.12

  private notePool: Sprite[] = []
  private frets: Sprite[] = []
  private beams: Sprite[] = []
  private flames: Sprite[] = []
  private particles: Particle[] = []
  private rings: Ring[] = []
  private firstVisible = 0
  private beatIdx = 0

  private w = 1280
  private h = 720
  private cx = 640
  private hitY = 600
  private vanishY = 0
  private width = 500 // largura da pista na linha de acerto
  /** Segundos de antecedência visíveis na pista. */
  lookahead = 1.9
  private starGlow = 0

  constructor(
    private readonly app: Application,
    keyLabels: string[],
    look?: Look
  ) {
    this.theme = look?.theme ?? THEMES.neon
    const laneCss = look?.laneCss ?? ['#2fe05a', '#ff3b3b', '#ffd630', '#3a8dff', '#ff8a1f']
    this.laneColors = laneCss.map((c) => parseInt(c.slice(1), 16))
    this.sustainStyle = look?.sustainStyle ?? 'wave'
    this.K = look?.k ?? 4.5
    this.hitFrac = look?.hitFrac ?? 0.86
    this.widthScale = look?.highwayScale ?? 1
    this.transparentBg = look?.backdrop ?? false
    const style = look?.gemStyle ?? 'classic'
    const own = <T extends Texture>(t: T): T => {
      this.ownTextures.push(t)
      return t
    }
    this.gemTex = laneCss.map((c) => own(gemTexture(c, false, style)))
    this.starTex = own(gemTexture(STAR_CSS, true, style))
    this.fretUp = laneCss.map((c) => own(fretTexture(c, false)))
    this.fretDown = laneCss.map((c) => own(fretTexture(c, true)))
    this.glowTex = own(glowTexture())
    this.ringTex = own(ringTexture())
    this.flameTex = own(flameTexture())
    this.beamTex = own(beamTexture())
    this.fade = new Sprite(own(fadeTexture('#' + this.theme.bg.toString(16).padStart(6, '0'))))
    this.backGlow = new Sprite(own(glowTexture(256)))
    this.backGlow.anchor.set(0.5)
    this.backGlow.tint = this.theme.glow
    this.backGlow.alpha = this.theme.glowAlpha

    this.root.addChild(this.bg, this.backGlow, this.body, this.beamLayer, this.dynamic, this.fade, this.fretLayer, this.noteLayer, this.fxLayer, this.bolt)
    if (this.transparentBg) {
      // com cenário atrás, o degradê do topo só pode escurecer a própria pista
      this.root.addChild(this.fadeMask)
      this.fade.mask = this.fadeMask
      this.backGlow.alpha = this.theme.glowAlpha * 0.6
    }
    this.bolt.blendMode = 'add'
    for (let i = 0; i < 5; i++) {
      const beam = new Sprite(this.beamTex)
      beam.anchor.set(0.5, 1)
      beam.tint = this.laneColors[i]
      beam.blendMode = 'add'
      beam.alpha = 0
      this.beams.push(beam)
      this.beamLayer.addChild(beam)

      const fret = new Sprite(this.fretUp[i])
      fret.anchor.set(0.5)
      this.frets.push(fret)
      this.fretLayer.addChild(fret)

      const flame = new Sprite(this.flameTex)
      flame.anchor.set(0.5, 1)
      flame.blendMode = 'add'
      flame.visible = false
      this.flames.push(flame)
      this.fxLayer.addChild(flame)

      const label = new Text({
        text: keyLabels[i] ?? '',
        style: { fontFamily: 'Segoe UI, Arial', fontSize: 18, fontWeight: '800', fill: 0xffffff }
      })
      label.anchor.set(0.5, 0)
      label.alpha = 0.6
      this.labels.push(label)
      this.fretLayer.addChild(label)
    }
    this.layout(app.screen.width, app.screen.height)
  }

  setKeyLabels(labels: string[]): void {
    labels.forEach((l, i) => (this.labels[i].text = l))
  }

  layout(w: number, h: number): void {
    this.w = w
    this.h = h
    this.cx = w / 2
    this.hitY = h * this.hitFrac
    // pista mais inclinada = base mais larga (como uma câmera mais baixa)
    const widen = Math.min(1.25, 0.9 + this.K * 0.06)
    this.width = Math.min(w * 0.62, h * 0.78 * widen) * this.widthScale
    const topY = h * 0.03
    const top = 1 / (1 + this.K)
    const D = (this.hitY - topY) / (1 - top)
    this.vanishY = this.hitY - D
    // a borda de baixo fica numa posição fixa da tela, qualquer que seja a inclinação
    const bottomY = this.hitY + Math.min((h - this.hitY) * 0.75, h * 0.11)
    const sb = (bottomY - this.vanishY) / D
    this.zBottom = (1 / sb - 1) / this.K
    this.drawStatic()
  }

  /** Escala de perspectiva para profundidade z (0 = linha de acerto, 1 = topo). */
  private scale(z: number): number {
    return 1 / (1 + this.K * Math.max(this.zBottom - 0.05, z))
  }
  private y(z: number): number {
    return this.vanishY + (this.hitY - this.vanishY) * this.scale(z)
  }
  private x(lanePos: number, z: number): number {
    // lanePos: -0.5 (borda esquerda) .. 0.5 (borda direita)
    return this.cx + lanePos * this.width * this.scale(z)
  }
  private laneCenter(lane: number): number {
    return (lane + 0.5) / 5 - 0.5
  }

  private drawStatic(): void {
    const { w, h } = this
    this.bg.clear()
    const th = this.theme
    if (!this.transparentBg) this.bg.rect(0, 0, w, h).fill({ color: th.bg })
    this.backGlow.position.set(this.cx, this.hitY * 0.55)
    this.backGlow.width = this.width * 2.6
    this.backGlow.height = h * 1.5
    // brilho atrás da pista

    const zBottom = this.zBottom
    const zTop = 1
    this.body.clear()
    this.body
      .poly([
        this.x(-0.5, zTop), this.y(zTop),
        this.x(0.5, zTop), this.y(zTop),
        this.x(0.5, zBottom), this.y(zBottom),
        this.x(-0.5, zBottom), this.y(zBottom)
      ])
      .fill({ color: th.body, alpha: 0.96 })
    // faixas alternadas
    for (let l = 0; l < 5; l++) {
      if (l % 2 === 1) continue
      const a = l / 5 - 0.5
      const b = (l + 1) / 5 - 0.5
      this.body
        .poly([this.x(a, zTop), this.y(zTop), this.x(b, zTop), this.y(zTop), this.x(b, zBottom), this.y(zBottom), this.x(a, zBottom), this.y(zBottom)])
        .fill({ color: th.stripe, alpha: 0.6 })
    }
    // divisórias
    for (let l = 1; l < 5; l++) {
      const p = l / 5 - 0.5
      this.body.moveTo(this.x(p, zTop), this.y(zTop)).lineTo(this.x(p, zBottom), this.y(zBottom))
    }
    this.body.stroke({ width: 1.5, color: th.divider, alpha: 0.5 })
    // trilhos laterais
    for (const side of [-0.5, 0.5]) {
      this.body.moveTo(this.x(side, zTop), this.y(zTop)).lineTo(this.x(side, zBottom), this.y(zBottom))
    }
    this.body.stroke({ width: 4, color: th.rail, alpha: 0.85 })
    // linha de acerto
    this.body.moveTo(this.x(-0.5, 0), this.y(0)).lineTo(this.x(0.5, 0), this.y(0))
    this.body.stroke({ width: 3, color: th.hitLine, alpha: 0.35 })

    this.fadeMask.clear()
    if (this.transparentBg) {
      this.fadeMask
        .poly([this.x(-0.5, zTop) - 2, this.y(zTop) - 2, this.x(0.5, zTop) + 2, this.y(zTop) - 2, this.x(0.5, zBottom) + 2, this.y(zBottom), this.x(-0.5, zBottom) - 2, this.y(zBottom)])
        .fill({ color: 0xffffff })
    }
    // escurecimento no topo
    this.fade.x = 0
    this.fade.y = this.y(1) - 2
    this.fade.width = w
    this.fade.height = (this.y(0.45) - this.y(1)) * 1.0

    const noteW = (this.width / 5) * 0.92
    for (let i = 0; i < 5; i++) {
      const x = this.x(this.laneCenter(i), 0)
      this.frets[i].position.set(x, this.hitY)
      this.frets[i].scale.set(noteW / 160)
      this.beams[i].position.set(x, this.hitY)
      this.beams[i].width = (this.width / 5) * 0.9
      this.beams[i].height = this.hitY - this.y(0.6)
      this.flames[i].position.set(x, this.hitY)
      this.labels[i].position.set(x, this.hitY + noteW * 0.36)
    }
  }

  private getNoteSprite(i: number): Sprite {
    let s = this.notePool[i]
    if (!s) {
      s = new Sprite()
      s.anchor.set(0.5, 0.55)
      this.notePool.push(s)
      this.noteLayer.addChild(s)
    }
    return s
  }

  reset(): void {
    this.firstVisible = 0
    this.beatIdx = 0
    for (const p of this.particles) p.s.destroy()
    for (const r of this.rings) r.s.destroy()
    this.particles = []
    this.rings = []
  }

  hit(lane: number, rating: Rating, star: boolean): void {
    const x = this.x(this.laneCenter(lane), 0)
    const color = star ? STAR_COLOR : this.laneColors[lane]
    const ring = new Sprite(this.ringTex)
    ring.anchor.set(0.5)
    ring.position.set(x, this.hitY)
    ring.tint = color
    ring.blendMode = 'add'
    this.fxLayer.addChild(ring)
    this.rings.push({ s: ring, life: 0 })
    const count = rating === 'perfect' ? 14 : rating === 'great' ? 9 : 5
    for (let i = 0; i < count; i++) {
      const s = new Sprite(this.glowTex)
      s.anchor.set(0.5)
      s.position.set(x, this.hitY)
      s.tint = i % 3 === 0 ? 0xffffff : color
      s.blendMode = 'add'
      s.scale.set(0.25 + Math.random() * 0.25)
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4
      const v = 250 + Math.random() * 450
      this.fxLayer.addChild(s)
      this.particles.push({ s, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.35 + Math.random() * 0.3 })
    }
    this.beams[lane].alpha = 0.9
  }

  render(f: HighwayFrame): void {
    const L = this.lookahead
    const noteW = (this.width / 5) * 0.92
    const z = (t: number) => (t - f.time) / L
    this.starGlow += ((f.starActive ? 1 : 0) - this.starGlow) * Math.min(1, f.dt * 6)

    // frets e feixes
    for (let i = 0; i < 5; i++) {
      this.frets[i].texture = f.held[i] ? this.fretDown[i] : this.fretUp[i]
      const s = (noteW / 160) * (f.held[i] ? 1.06 : 1)
      this.frets[i].scale.set(s)
      const beam = this.beams[i]
      beam.alpha = Math.max(f.held[i] ? 0.18 : 0, beam.alpha - f.dt * 3)
      const holding = f.holding[i]
      const flame = this.flames[i]
      flame.visible = !!holding
      if (holding) {
        flame.tint = f.starActive ? STAR_COLOR : this.laneColors[i]
        flame.scale.set((noteW / 64) * (0.55 + Math.random() * 0.15), (noteW / 128) * (0.9 + Math.random() * 0.4))
      }
    }

    const d = this.dynamic
    d.clear()
    // brilho do Modo Especial
    if (this.starGlow > 0.01) {
      d.poly([
        this.x(-0.5, 1), this.y(1), this.x(0.5, 1), this.y(1),
        this.x(0.5, this.zBottom), this.y(this.zBottom), this.x(-0.5, this.zBottom), this.y(this.zBottom)
      ]).fill({ color: 0x2b7bff, alpha: 0.22 * this.starGlow })
      for (const side of [-0.5, 0.5]) d.moveTo(this.x(side, 1), this.y(1)).lineTo(this.x(side, this.zBottom), this.y(this.zBottom))
      d.stroke({ width: 7, color: 0x7ff6ff, alpha: 0.8 * this.starGlow })
    }

    // linhas de batida
    while (this.beatIdx < f.beats.length && f.beats[this.beatIdx].time < f.time - 0.3) this.beatIdx++
    while (this.beatIdx > 0 && f.beats[this.beatIdx - 1].time >= f.time - 0.3) this.beatIdx--
    for (let i = this.beatIdx; i < f.beats.length; i++) {
      const b = f.beats[i]
      const bz = z(b.time)
      if (bz > 1) break
      if (bz < this.zBottom) continue
      const y = this.y(bz)
      d.moveTo(this.x(-0.5, bz), y).lineTo(this.x(0.5, bz), y)
      d.stroke({ width: (b.strong ? 4 : 1.6) * this.scale(bz), color: this.theme.beat, alpha: b.strong ? 0.35 : 0.14 })
    }

    // notas e sustains
    const notes = f.notes
    while (this.firstVisible < notes.length) {
      const n = notes[this.firstVisible]
      const endZ = z(n.time + n.sustain)
      if (endZ < this.zBottom - 0.05 && z(n.time) < this.zBottom - 0.05) this.firstVisible++
      else break
    }
    let used = 0
    for (let i = this.firstVisible; i < notes.length; i++) {
      const n = notes[i]
      const nz = z(n.time)
      if (nz > 1.02) break
      const lanePos = this.laneCenter(n.lane)
      const inStar = n.phrase >= 0 && f.starPhraseNotes && !f.brokenPhrases?.[n.phrase]
      // sustain
      if (n.sustain > 0) {
        const held = f.holding[n.lane] === n
        const done = n.sustainDoneAt !== undefined
        const startZ = held || (n.hit && !done) ? 0 : n.hit && done ? z(Math.max(n.time, n.sustainDoneAt!)) : nz
        const endZ = Math.min(1, z(n.time + n.sustain))
        if (endZ > startZ && !(n.hit && done && n.sustainDoneAt! >= n.time + n.sustain - 0.01)) {
          const color = !n.judged || held ? (f.starActive || inStar ? STAR_COLOR : this.laneColors[n.lane]) : 0x555566
          const alpha = held ? 1 : n.judged ? 0.45 : 0.85
          this.drawSustain(lanePos, startZ, endZ, color, alpha, held, f.time)
        }
      }
      if (n.hit) continue
      if (nz < this.zBottom) continue
      const s = this.getNoteSprite(used++)
      s.visible = true
      s.texture = inStar ? this.starTex : this.gemTex[n.lane]
      const sc = this.scale(nz)
      s.position.set(this.x(lanePos, nz), this.y(nz))
      s.scale.set((noteW / 160) * sc)
      s.alpha = n.judged ? 0.35 : Math.min(1, (1.02 - nz) * 6)
      s.tint = f.starActive && !n.judged ? 0xbff8ff : 0xffffff
      s.zIndex = -nz
    }
    for (let i = used; i < this.notePool.length; i++) this.notePool[i].visible = false
    this.noteLayer.sortableChildren = true

    this.drawThunder(f.dt)

    // efeitos
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]
      p.life += f.dt
      p.vy += 900 * f.dt
      p.s.x += p.vx * f.dt
      p.s.y += p.vy * f.dt
      p.s.alpha = Math.max(0, 1 - p.life / p.max)
      if (p.life >= p.max) {
        p.s.destroy()
        this.particles.splice(i, 1)
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]
      r.life += f.dt
      const k = r.life / 0.28
      r.s.scale.set(((noteW / 128) * (0.6 + k * 0.9)), ((noteW / 128) * (0.6 + k * 0.9)) * 0.6)
      r.s.alpha = Math.max(0, 1 - k)
      if (k >= 1) {
        r.s.destroy()
        this.rings.splice(i, 1)
      }
    }
  }

  /** Trovão: frase de especial completa (raios descendo a pista + clarão). */
  thunder(): void {
    this.thunderLife = 1
    this.boltPaths = []
    const count = 3
    for (let b = 0; b < count; b++) {
      const path: [number, number][] = []
      let pos = (Math.random() - 0.5) * 0.7
      const target = this.laneCenter(Math.floor(Math.random() * 5))
      for (let k = 0; k <= 14; k++) {
        const z = 1 - k / 14
        const pull = k / 14
        pos = pos * (1 - pull * 0.35) + target * pull * 0.35 + (Math.random() - 0.5) * 0.16
        path.push([k === 14 ? target : pos, z])
      }
      this.boltPaths.push(path)
    }
    for (let i = 0; i < 5; i++) this.hit(i, 'perfect', true)
  }

  private drawThunder(dt: number): void {
    const g = this.bolt
    g.clear()
    if (this.thunderLife <= 0) return
    this.thunderLife = Math.max(0, this.thunderLife - dt / 0.75)
    const life = this.thunderLife
    // clarão na pista
    const zb = this.zBottom
    g.poly([
      this.x(-0.5, 1), this.y(1), this.x(0.5, 1), this.y(1),
      this.x(0.5, zb), this.y(zb), this.x(-0.5, zb), this.y(zb)
    ]).fill({ color: 0x9fe8ff, alpha: 0.32 * life * life })
    g.rect(0, 0, this.w, this.h).fill({ color: 0xffffff, alpha: 0.12 * life * life * life })
    // raios (piscando)
    if (life < 0.35 && Math.random() < 0.5) return
    for (const path of this.boltPaths) {
      for (const [width, color, alpha] of [[9, 0x4fd8ff, 0.5], [3.5, 0xffffff, 1]] as const) {
        path.forEach(([p, z], k) => {
          const px = this.x(p, z)
          const py = this.y(z)
          if (k === 0) g.moveTo(px, py)
          else g.lineTo(px, py)
        })
        g.stroke({ width: width * (0.5 + life * 0.5), color, alpha: alpha * life })
      }
    }
  }

  /** Faixa (polígono) ao longo da pista, com largura e deslocamento por profundidade. */
  private ribbon(lanePos: number, zs: number[], halfW: (k: number) => number, off: (k: number) => number, color: number, alpha: number): void {
    const pts: number[] = []
    for (let k = 0; k < zs.length; k++) pts.push(this.x(lanePos - halfW(k) + off(k), zs[k]), this.y(zs[k]))
    for (let k = zs.length - 1; k >= 0; k--) pts.push(this.x(lanePos + halfW(k) + off(k), zs[k]), this.y(zs[k]))
    this.dynamic.poly(pts).fill({ color, alpha })
  }

  private drawSustain(lanePos: number, startZ: number, endZ: number, color: number, alpha: number, held: boolean, t: number): void {
    const steps = this.sustainStyle === 'lightning' ? 18 : 12
    const zs: number[] = []
    for (let k = 0; k <= steps; k++) zs.push(startZ + ((endZ - startZ) * k) / steps)
    const none = () => 0
    switch (this.sustainStyle) {
      case 'solid': {
        this.ribbon(lanePos, zs, () => 0.035, none, color, alpha)
        if (held) this.ribbon(lanePos, zs, () => 0.01, none, 0xffffff, 0.8)
        break
      }
      case 'lightning': {
        if (!held) {
          this.ribbon(lanePos, zs, () => 0.028, none, color, alpha)
          break
        }
        const offs = zs.map((_, k) => (k === 0 || k === steps ? 0 : (Math.random() - 0.5) * 0.06))
        this.ribbon(lanePos, zs, () => 0.05, (k) => offs[k] * 0.5, color, 0.25)
        this.ribbon(lanePos, zs, () => 0.022, (k) => offs[k], color, 1)
        this.ribbon(lanePos, zs, () => 0.007, (k) => offs[k], 0xffffff, 0.95)
        break
      }
      case 'neon': {
        const glow = held ? 0.09 + 0.01 * Math.sin(t * 20) : 0.06
        this.ribbon(lanePos, zs, () => glow, none, color, alpha * 0.18)
        this.ribbon(lanePos, zs, () => glow * 0.55, none, color, alpha * 0.35)
        this.ribbon(lanePos, zs, () => 0.026, none, color, alpha)
        this.ribbon(lanePos, zs, () => (held ? 0.011 : 0.007), none, 0xffffff, held ? 0.95 : 0.5)
        break
      }
      case 'pulse': {
        const w = (k: number) => (held ? 0.035 * (1 + 0.5 * Math.sin(t * 16 - zs[k] * 24)) : 0.032)
        this.ribbon(lanePos, zs, w, none, color, alpha)
        if (held) this.ribbon(lanePos, zs, (k) => w(k) * 0.3, none, 0xffffff, 0.7)
        break
      }
      default: {
        const wobble = held ? 0.012 : 0
        const off = (k: number) => wobble * Math.sin(zs[k] * 40 + t * 30)
        this.ribbon(lanePos, zs, () => 0.035, off, color, alpha)
      }
    }
  }

  get screenWidth(): number {
    return this.w
  }

  /** Posição horizontal (px) das bordas da pista na linha de acerto. */
  get edges(): { left: number; right: number; hitY: number } {
    return { left: this.x(-0.5, 0), right: this.x(0.5, 0), hitY: this.hitY }
  }

  destroy(): void {
    this.root.destroy({ children: true })
    for (const t of this.ownTextures) t.destroy(true)
    void this.app
  }
}
