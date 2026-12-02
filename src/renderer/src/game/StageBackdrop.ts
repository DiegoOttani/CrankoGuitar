// Cenário do palco: a capa da música (desfocada, respirando com o grave) misturada com uma
// visualização reativa ao som, feita com "realimentação" (cada quadro redesenha o anterior
// um pouco ampliado/girado e mais apagado, deixando rastros).
import { Container, Graphics, RenderTexture, Sprite, Texture, type Application } from 'pixi.js'
import type { BackdropMode, VisualizerStyle } from '../../../shared/types'
import type { AudioLevels } from './audioLevels'

export interface BackdropOptions {
  mode: BackdropMode
  style: VisualizerStyle
  /** 0.2..1 */
  brightness: number
  /** Cores de reserva (do tema) quando não há capa. */
  fallbackColors: number[]
}

type RGB = [number, number, number]

const toRgb = (c: number): RGB => [(c >> 16) & 255, (c >> 8) & 255, c & 255]
const toNum = ([r, g, b]: RGB) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)

function rgbToHsv([r, g, b]: RGB): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let hh = 0
  if (d > 0) {
    if (max === r) hh = ((g - b) / d) % 6
    else if (max === g) hh = (b - r) / d + 2
    else hh = (r - g) / d + 4
    hh /= 6
    if (hh < 0) hh += 1
  }
  return [hh, max === 0 ? 0 : d / max, max]
}

function hsvToRgb(hh: number, s: number, v: number): RGB {
  hh = ((hh % 1) + 1) % 1
  const i = Math.floor(hh * 6)
  const f = hh * 6 - i
  const p = v * (1 - s)
  const q = v * (1 - f * s)
  const t = v * (1 - (1 - f) * s)
  const [r, g, b] = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q]
  ][i % 6]
  return [r * 255, g * 255, b * 255]
}

/** Extrai até 4 cores vivas da capa (por faixas de matiz, pesadas por saturação e brilho). */
export function paletteFromImage(img: CanvasImageSource): number[] {
  const n = 32
  const c = document.createElement('canvas')
  c.width = c.height = n
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0, n, n)
  const px = g.getImageData(0, 0, n, n).data
  const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
  for (let i = 0; i < px.length; i += 4) {
    const rgb: RGB = [px[i], px[i + 1], px[i + 2]]
    const [hh, s, v] = rgbToHsv(rgb)
    const w = s * s * v + 0.002
    const bin = bins[Math.floor(hh * 12) % 12]
    bin.w += w
    bin.r += rgb[0] * w
    bin.g += rgb[1] * w
    bin.b += rgb[2] * w
  }
  const top = bins.filter((b) => b.w > 0.5).sort((a, b) => b.w - a.w).slice(0, 4)
  return top.map((b) => {
    // cor média da faixa, puxada para bem viva (é luz somada sobre a capa)
    const [hh, s] = rgbToHsv([b.r / b.w, b.g / b.w, b.b / b.w])
    return toNum(hsvToRgb(hh, Math.max(0.55, Math.min(1, s * 1.3)), 1))
  })
}

function radialTexture(size: number, stops: [number, string][]): Texture {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  for (const [o, col] of stops) grad.addColorStop(o, col)
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return Texture.from(c)
}

export class StageBackdrop {
  readonly root = new Container()
  private readonly base = new Graphics()
  private readonly artSprite = new Sprite()
  private readonly shade = new Graphics()
  private readonly vizSprite = new Sprite()
  private readonly vignette: Sprite
  private readonly flashSprite: Sprite

  // realimentação
  private fbA: RenderTexture | null = null
  private fbB: RenderTexture | null = null
  private readonly fbScene = new Container()
  private readonly fbSprite = new Sprite()
  private readonly draw = new Graphics()
  private readonly blobs: Sprite[] = []
  private fw = 640
  private fh = 360

  private artTex: Texture | null = null
  private artW = 1
  private artH = 1
  private palette: number[]
  private readonly ownTextures: Texture[] = []

  private w = 1280
  private h = 720
  private t = 0
  private spin = 0
  private flashLife = 0
  private star = 0
  private readonly useArt: boolean
  private readonly useViz: boolean

  constructor(
    private readonly app: Application,
    private readonly levels: AudioLevels,
    private readonly opts: BackdropOptions
  ) {
    this.useArt = opts.mode === 'mix' || opts.mode === 'art'
    this.useViz = opts.mode === 'mix' || opts.mode === 'visualizer'
    this.palette = opts.fallbackColors.length ? opts.fallbackColors : [0xc77dff, 0x3fd0ff, 0xff8a1f]

    this.artSprite.anchor.set(0.5)
    this.artSprite.visible = false
    this.vizSprite.blendMode = 'add'
    this.fbSprite.anchor.set(0.5)
    this.draw.blendMode = 'add'
    this.fbScene.addChild(this.fbSprite, this.draw)

    const vig = radialTexture(512, [
      [0, 'rgba(0,0,0,0)'],
      [0.55, 'rgba(0,0,0,0.15)'],
      [1, 'rgba(0,0,0,0.85)']
    ])
    this.ownTextures.push(vig)
    this.vignette = new Sprite(vig)
    const glow = radialTexture(256, [
      [0, 'rgba(255,255,255,1)'],
      [0.4, 'rgba(255,255,255,0.35)'],
      [1, 'rgba(255,255,255,0)']
    ])
    this.ownTextures.push(glow)
    this.flashSprite = new Sprite(glow)
    this.flashSprite.anchor.set(0.5)
    this.flashSprite.blendMode = 'add'
    this.flashSprite.alpha = 0

    if (opts.style === 'nebula') {
      for (let i = 0; i < 6; i++) {
        const b = new Sprite(glow)
        b.anchor.set(0.5)
        b.blendMode = 'add'
        this.blobs.push(b)
        this.fbScene.addChild(b)
      }
    }

    this.root.addChild(this.base, this.artSprite, this.shade, this.vizSprite, this.flashSprite, this.vignette)
    this.layout(app.screen.width, app.screen.height)
  }

  /** Define a capa (imagem já carregada). */
  setArt(img: HTMLImageElement | HTMLCanvasElement | null): void {
    if (!img || !this.useArt) {
      if (img) this.palette = paletteFromImage(img)
      return
    }
    // desfoca uma vez num canvas pequeno (barato) em vez de filtrar a cada quadro
    const size = 512
    const c = document.createElement('canvas')
    const iw = img.width || size
    const ih = img.height || size
    const scale = size / Math.max(iw, ih)
    c.width = Math.max(1, Math.round(iw * scale))
    c.height = Math.max(1, Math.round(ih * scale))
    const g = c.getContext('2d')!
    g.filter = 'blur(3px) saturate(1.3)'
    // desenha com sobra para o desfoque não escurecer as bordas
    g.drawImage(img, -12, -12, c.width + 24, c.height + 24)
    this.artTex?.destroy(true)
    this.artTex = Texture.from(c)
    this.artW = c.width
    this.artH = c.height
    this.artSprite.texture = this.artTex
    this.artSprite.visible = true
    const pal = paletteFromImage(img)
    if (pal.length) this.palette = pal
    this.fitArt()
  }

  layout(w: number, h: number): void {
    this.w = w
    this.h = h
    this.base.clear().rect(0, 0, w, h).fill({ color: 0x050409 })
    this.shade.clear().rect(0, 0, w, h).fill({ color: 0x000000 })
    this.vignette.position.set(-w * 0.1, -h * 0.1)
    this.vignette.width = w * 1.2
    this.vignette.height = h * 1.2
    this.fitArt()
    if (this.useViz) this.makeTargets()
  }

  private fitArt(): void {
    const s = Math.max(this.w / this.artW, this.h / this.artH) * 1.12
    this.artSprite.scale.set(s)
    this.artSprite.position.set(this.w / 2, this.h / 2)
  }

  private makeTargets(): void {
    // metade da resolução: rastros ficam macios e custa pouco
    this.fw = Math.max(64, Math.round(this.w / 2))
    this.fh = Math.max(64, Math.round(this.h / 2))
    this.fbA?.destroy(true)
    this.fbB?.destroy(true)
    this.fbA = RenderTexture.create({ width: this.fw, height: this.fh, resolution: 1 })
    this.fbB = RenderTexture.create({ width: this.fw, height: this.fh, resolution: 1 })
    this.vizSprite.texture = this.fbA
    this.vizSprite.width = this.w
    this.vizSprite.height = this.h
  }

  /** Brilho de trovão (frase de especial completa). */
  flash(): void {
    this.flashLife = 1
  }

  private color(offset: number, boost = 1): number {
    const p = this.palette
    const x = (((this.t * 0.07 + offset) % 1) + 1) % 1
    const i = x * p.length
    const a = toRgb(p[Math.floor(i) % p.length])
    const b = toRgb(p[(Math.floor(i) + 1) % p.length])
    const f = i - Math.floor(i)
    const mix: RGB = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
    const [hh, sat, val] = rgbToHsv(mix)
    const drift = Math.sin(this.t * 0.13 + offset * 6.28) * 0.08
    return toNum(hsvToRgb(hh + drift, sat, Math.min(1, val * boost)))
  }

  update(dt: number, starActive = false): void {
    const L = this.levels
    L.update(dt)
    this.t += dt
    this.star += ((starActive ? 1 : 0) - this.star) * Math.min(1, dt * 4)
    const bright = Math.max(0.2, Math.min(1, this.opts.brightness))

    if (this.artSprite.visible) {
      // "respira" devagar e pulsa no grave
      const breathe = 1 + Math.sin(this.t * 0.15) * 0.03 + L.pulse * 0.025 + L.bass * 0.02
      const s = Math.max(this.w / this.artW, this.h / this.artH) * 1.12 * breathe
      this.artSprite.scale.set(s)
      this.artSprite.rotation = Math.sin(this.t * 0.05) * 0.02
      this.artSprite.position.set(this.w / 2 + Math.sin(this.t * 0.07) * this.w * 0.015, this.h / 2 + Math.cos(this.t * 0.06) * this.h * 0.015)
      this.artSprite.alpha = 1
    }
    // escurece a capa para a pista continuar legível; acende um pouco nas batidas
    const artLevel = (this.useViz ? 0.55 : 0.8) * bright + L.pulse * 0.1 * bright + this.flashLife * 0.25
    this.shade.alpha = this.artSprite.visible ? Math.max(0, 1 - artLevel) : 0

    if (this.useViz && this.fbA && this.fbB) {
      this.renderViz(dt)
      this.vizSprite.alpha = Math.min(1, 0.55 + bright * 0.5)
    }

    this.flashLife = Math.max(0, this.flashLife - dt * 1.6)
    this.flashSprite.alpha = this.flashLife * 0.5
    this.flashSprite.position.set(this.w / 2, this.h * 0.3)
    this.flashSprite.width = this.flashSprite.height = Math.max(this.w, this.h) * (1.2 - this.flashLife * 0.3)
    this.flashSprite.tint = 0xbff4ff
  }

  private renderViz(dt: number): void {
    const L = this.levels
    const { fw, fh } = this
    const style = this.opts.style
    const g = this.draw
    g.clear()
    const step = Math.min(2, dt * 60) // normaliza pelo FPS

    const fb = this.fbSprite
    fb.texture = this.fbA!
    fb.tint = 0xffffff
    if (style === 'swirl') {
      this.spin += dt * (0.25 + L.mid * 0.9) * (Math.sin(this.t * 0.11) >= 0 ? 1 : -1)
      fb.position.set(fw / 2, fh * 0.38)
      fb.scale.set(1 + (0.012 + L.bass * 0.03) * step)
      fb.rotation = Math.sin(this.spin) * 0.012 * step
      fb.alpha = Math.pow(0.9, step)
      fb.tint = this.color(0.5, 1.2) | 0x404040
      this.drawSwirl(g)
    } else if (style === 'bars') {
      fb.position.set(fw / 2, fh / 2 - (1.6 + L.energy * 3) * step)
      fb.scale.set(1 + 0.004 * step, 1)
      fb.rotation = 0
      fb.alpha = Math.pow(0.76, step)
      this.drawBars(g)
    } else {
      fb.position.set(fw / 2 + Math.sin(this.t * 0.3) * 1.2, fh * 0.42 + Math.cos(this.t * 0.23) * 1.2)
      fb.scale.set(1 - (0.006 - L.bass * 0.012) * step)
      fb.rotation = -0.004 * step * (1 + L.mid)
      fb.alpha = Math.pow(0.95, step)
      this.drawNebula(g, dt)
    }

    this.app.renderer.render({ container: this.fbScene, target: this.fbB!, clear: true })
    const tmp = this.fbA
    this.fbA = this.fbB
    this.fbB = tmp
    this.vizSprite.texture = this.fbA!
  }

  /** Forma de onda reduzida a `n` pontos (média por janela) e fechada em laço sem degrau. */
  private smoothWave(n: number, offset = 0): Float32Array {
    const w = this.levels.wave
    const out = new Float32Array(n)
    const win = Math.max(1, Math.floor(w.length / n))
    for (let i = 0; i < n; i++) {
      let s = 0
      const a = (i * win + offset) % w.length
      for (let j = 0; j < win; j++) s += w[(a + j) % w.length]
      out[i] = s / win
    }
    // suaviza de novo e emenda o fim no começo (anel contínuo)
    const res = new Float32Array(n)
    for (let i = 0; i < n; i++) res[i] = (out[(i - 1 + n) % n] + out[i] * 2 + out[(i + 1) % n]) / 4
    return res
  }

  /** Redemoinho: anel de osciloscópio em volta do ponto de fuga da pista. */
  private drawSwirl(g: Graphics): void {
    const L = this.levels
    const { fw, fh } = this
    const cx = fw / 2
    const cy = fh * 0.38
    const r0 = Math.min(fw, fh) * (0.16 + L.bass * 0.16 + L.pulse * 0.05)
    const n = 96
    const wave = this.smoothWave(n)
    const pts: number[] = []
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2 + this.t * 0.4
      const s = wave[i % n]
      const r = r0 * (1 + s * 1.6)
      pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.82)
    }
    g.poly(pts, true).stroke({ width: 1.6 + L.mid * 3, color: this.color(0, 1.3), alpha: 0.9 })
    // segundo anel, mais fino, girando ao contrário
    const pts2: number[] = []
    const wave2 = this.smoothWave(n, 37)
    for (let i = 0; i <= n; i++) {
      const a = -(i / n) * Math.PI * 2 - this.t * 0.7
      const s = wave2[i % n]
      const r = r0 * 0.55 * (1 + s * 2)
      pts2.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
    }
    g.poly(pts2, true).stroke({ width: 1.2, color: this.color(0.33, 1.4), alpha: 0.7 })
    // faíscas na batida
    if (L.beat) {
      const k = 10 + Math.round(L.energy * 16)
      for (let i = 0; i < k; i++) {
        const a = Math.random() * Math.PI * 2
        const r = r0 * (1.1 + Math.random() * 0.8)
        g.circle(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.82, 1.5 + Math.random() * 2.5).fill({ color: this.color(Math.random(), 1.5), alpha: 0.9 })
      }
    }
  }

  /** Barras e ondas: espectro espelhado embaixo + onda atravessando a tela. */
  private drawBars(g: Graphics): void {
    const L = this.levels
    const { fw, fh } = this
    const bars = 48
    const bw = fw / 2 / bars
    for (let i = 0; i < bars; i++) {
      // faixas em escala logarítmica
      const a = Math.floor(Math.pow(400, i / bars))
      const b = Math.max(a + 1, Math.floor(Math.pow(400, (i + 1) / bars)))
      let s = 0
      for (let j = a; j < b; j++) s += L.freq[j]
      const v = s / ((b - a) * 255)
      const hgt = Math.pow(v, 1.4) * fh * 0.55
      const col = this.color(i / bars, 1.2)
      for (const x of [fw / 2 + i * bw, fw / 2 - (i + 1) * bw]) {
        g.rect(x + 0.5, fh - hgt, bw - 1, hgt).fill({ color: col, alpha: 0.3 })
      }
    }
    const pts: number[] = []
    const n = 128
    const wave = this.smoothWave(n)
    for (let i = 0; i <= n; i++) {
      const s = wave[Math.min(n - 1, i)] * 1.6
      pts.push((i / n) * fw, fh * 0.34 + s * fh * 0.28)
    }
    g.poly(pts, false).stroke({ width: 1.2 + L.high * 3, color: this.color(0.5, 1), alpha: 0.3 })
  }

  /** Nebulosa: nuvens de cor que giram e se espalham com a música. */
  private drawNebula(g: Graphics, dt: number): void {
    const L = this.levels
    const { fw, fh } = this
    const cx = fw / 2
    const cy = fh * 0.42
    const n = this.blobs.length
    this.blobs.forEach((b, i) => {
      const ph = this.t * (0.3 + i * 0.06) + (i * Math.PI * 2) / n
      const rad = Math.min(fw, fh) * (0.14 + 0.2 * L.mid + 0.06 * Math.sin(this.t * 0.5 + i))
      // as nuvens passeiam pelas laterais (o centro fica atrás da pista)
      b.position.set(cx + Math.cos(ph) * rad * 2.8, cy + Math.sin(ph * 1.3) * rad * 1.2)
      const size = Math.min(fw, fh) * (0.1 + L.bass * 0.16 + L.pulse * 0.08)
      b.width = b.height = size
      b.tint = this.color(i / n, 1.1)
      b.alpha = 0.14 + L.energy * 0.28
    })
    // poeira de estrelas nos agudos
    const dust = Math.round(L.high * 60 * Math.min(2, dt * 60))
    for (let i = 0; i < dust; i++) {
      const a = Math.random() * Math.PI * 2
      const r = Math.random() * Math.min(fw, fh) * 0.5
      g.circle(cx + Math.cos(a) * r * 1.5, cy + Math.sin(a) * r, 0.8 + Math.random()).fill({ color: 0xffffff, alpha: 0.6 })
    }
  }

  destroy(): void {
    this.root.destroy({ children: true })
    this.fbScene.destroy({ children: true })
    this.fbA?.destroy(true)
    this.fbB?.destroy(true)
    this.artTex?.destroy(true)
    for (const t of this.ownTextures) t.destroy(true)
  }
}
