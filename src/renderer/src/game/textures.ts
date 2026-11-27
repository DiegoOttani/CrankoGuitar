// Texturas geradas proceduralmente via canvas 2D (sem assets externos).
import { Texture } from 'pixi.js'
import type { GemStyle } from '../../../shared/types'

export const LANE_COLORS = [0x2fe05a, 0xff3b3b, 0xffd630, 0x3a8dff, 0xff8a1f]
export const LANE_CSS = ['#2fe05a', '#ff3b3b', '#ffd630', '#3a8dff', '#ff8a1f']
export const STAR_CSS = '#7ff6ff'

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!]
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16)
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))))
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`
}

/** Gema no estilo escolhido. */
export function gemTexture(color: string, star = false, style: GemStyle = 'classic'): Texture {
  switch (style) {
    case 'flat':
      return flatGem(color, star)
    case 'neon':
      return neonGem(color, star)
    case 'square':
      return squareGem(color, star)
    case 'diamond':
      return diamondGem(color, star)
    default:
      return classicGem(color, star)
  }
}

function starPath(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, squash = 0.62): void {
  g.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const rr = i % 2 === 0 ? r : r * 0.43
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * squash)
  }
  g.closePath()
}

/** Círculo chapado com contorno branco grosso (estilo jogo de navegador). */
function flatGem(color: string, star: boolean): Texture {
  const [c, g] = canvas(160, 110)
  const cx = 80
  const cy = 52
  const base = star ? STAR_CSS : color
  g.fillStyle = 'rgba(0,0,0,0.5)'
  g.beginPath()
  g.ellipse(cx, cy + 8, 68, 41, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.ellipse(cx, cy, 68, 41, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = base
  g.beginPath()
  g.ellipse(cx, cy, 56, 32, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = 'rgba(255,255,255,0.28)'
  g.beginPath()
  g.ellipse(cx, cy - 10, 40, 14, 0, 0, Math.PI * 2)
  g.fill()
  if (star) {
    g.fillStyle = '#ffffff'
    starPath(g, cx, cy, 26)
    g.fill()
  }
  return Texture.from(c)
}

/** Anel luminoso vazado. */
function neonGem(color: string, star: boolean): Texture {
  const [c, g] = canvas(160, 110)
  const cx = 80
  const cy = 54
  const base = star ? STAR_CSS : color
  g.shadowColor = base
  g.shadowBlur = 18
  g.strokeStyle = base
  g.lineWidth = 12
  g.beginPath()
  g.ellipse(cx, cy, 60, 35, 0, 0, Math.PI * 2)
  g.stroke()
  g.shadowBlur = 0
  g.strokeStyle = '#ffffff'
  g.lineWidth = 4
  g.beginPath()
  g.ellipse(cx, cy, 60, 35, 0, 0, Math.PI * 2)
  g.stroke()
  const inner = g.createRadialGradient(cx, cy, 2, cx, cy, 50)
  inner.addColorStop(0, shade(base, 0.2).replace('rgb', 'rgba').replace(')', ',0.55)'))
  inner.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = inner
  g.beginPath()
  g.ellipse(cx, cy, 52, 29, 0, 0, Math.PI * 2)
  g.fill()
  if (star) {
    g.fillStyle = '#ffffff'
    g.shadowColor = '#ffffff'
    g.shadowBlur = 10
    starPath(g, cx, cy, 22)
    g.fill()
  }
  return Texture.from(c)
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

/** Bloco retangular com relevo. */
function squareGem(color: string, star: boolean): Texture {
  const [c, g] = canvas(160, 110)
  const base = star ? STAR_CSS : color
  g.fillStyle = 'rgba(0,0,0,0.55)'
  roundRect(g, 14, 26, 132, 70, 14)
  g.fill()
  g.fillStyle = shade(base, -0.55)
  roundRect(g, 14, 22, 132, 66, 14)
  g.fill()
  const body = g.createLinearGradient(0, 14, 0, 80)
  body.addColorStop(0, shade(base, 0.45))
  body.addColorStop(0.5, base)
  body.addColorStop(1, shade(base, -0.35))
  g.fillStyle = body
  roundRect(g, 14, 14, 132, 64, 14)
  g.fill()
  g.strokeStyle = 'rgba(255,255,255,0.75)'
  g.lineWidth = 3
  roundRect(g, 22, 21, 116, 50, 9)
  g.stroke()
  if (star) {
    g.fillStyle = '#ffffff'
    starPath(g, 80, 46, 24, 0.75)
    g.fill()
  }
  return Texture.from(c)
}

/** Losango facetado. */
function diamondGem(color: string, star: boolean): Texture {
  const [c, g] = canvas(160, 110)
  const base = star ? STAR_CSS : color
  const cx = 80
  const cy = 52
  const rx = 70
  const ry = 42
  const pts: [number, number][] = [[cx, cy - ry], [cx + rx, cy], [cx, cy + ry], [cx - rx, cy]]
  g.fillStyle = 'rgba(0,0,0,0.5)'
  g.beginPath()
  pts.forEach(([x, y]) => g.lineTo(x, y + 8))
  g.closePath()
  g.fill()
  const faces: [string, number][] = [[shade(base, 0.5), 0], [base, 1], [shade(base, -0.45), 2], [shade(base, -0.15), 3]]
  for (const [fill, i] of faces) {
    const a = pts[i]
    const b = pts[(i + 1) % 4]
    g.fillStyle = fill
    g.beginPath()
    g.moveTo(cx, cy)
    g.lineTo(a[0], a[1])
    g.lineTo(b[0], b[1])
    g.closePath()
    g.fill()
  }
  g.strokeStyle = 'rgba(255,255,255,0.85)'
  g.lineWidth = 3
  g.beginPath()
  pts.forEach(([x, y]) => g.lineTo(x, y))
  g.closePath()
  g.stroke()
  if (star) {
    g.fillStyle = '#ffffff'
    starPath(g, cx, cy, 22)
    g.fill()
  }
  return Texture.from(c)
}

/** Gema vista em perspectiva (elipse), com anel escuro, corpo colorido e botão central. */
function classicGem(color: string, star: boolean): Texture {
  const W = 160
  const H = 110
  const [c, g] = canvas(W, H)
  const cx = W / 2
  const cy = H / 2 - 4
  const rx = 70
  const ry = 42
  // sombra/base
  g.fillStyle = 'rgba(0,0,0,0.55)'
  g.beginPath()
  g.ellipse(cx, cy + 10, rx, ry, 0, 0, Math.PI * 2)
  g.fill()
  // lateral (espessura)
  g.fillStyle = shade(star ? STAR_CSS : color, -0.55)
  g.beginPath()
  g.ellipse(cx, cy + 7, rx, ry, 0, 0, Math.PI * 2)
  g.fill()
  // anel externo
  const ring = g.createLinearGradient(0, cy - ry, 0, cy + ry)
  ring.addColorStop(0, '#f4f4f8')
  ring.addColorStop(1, '#7a7a88')
  g.fillStyle = ring
  g.beginPath()
  g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
  g.fill()
  // corpo colorido
  const base = star ? STAR_CSS : color
  const body = g.createRadialGradient(cx - 18, cy - 16, 6, cx, cy, rx)
  body.addColorStop(0, shade(base, 0.55))
  body.addColorStop(0.55, base)
  body.addColorStop(1, shade(base, -0.45))
  g.fillStyle = body
  g.beginPath()
  g.ellipse(cx, cy, rx - 8, ry - 6, 0, 0, Math.PI * 2)
  g.fill()
  if (star) {
    // estrela no centro
    g.fillStyle = '#ffffff'
    g.beginPath()
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      const r = i % 2 === 0 ? 30 : 13
      g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.62)
    }
    g.closePath()
    g.fill()
  } else {
    // botão central
    const btn = g.createRadialGradient(cx - 6, cy - 6, 2, cx, cy, 24)
    btn.addColorStop(0, '#ffffff')
    btn.addColorStop(1, '#c9c9d6')
    g.fillStyle = btn
    g.beginPath()
    g.ellipse(cx, cy, 24, 15, 0, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = 'rgba(0,0,0,0.35)'
    g.lineWidth = 2
    g.stroke()
  }
  // brilho
  g.fillStyle = 'rgba(255,255,255,0.35)'
  g.beginPath()
  g.ellipse(cx - 22, cy - 20, 22, 8, -0.2, 0, Math.PI * 2)
  g.fill()
  return Texture.from(c)
}

/** Botão de traste na linha de acerto. */
export function fretTexture(color: string, pressed: boolean): Texture {
  const W = 160
  const H = 110
  const [c, g] = canvas(W, H)
  const cx = W / 2
  const cy = H / 2
  g.fillStyle = 'rgba(0,0,0,0.6)'
  g.beginPath()
  g.ellipse(cx, cy + 6, 72, 44, 0, 0, Math.PI * 2)
  g.fill()
  g.lineWidth = 9
  g.strokeStyle = color
  g.beginPath()
  g.ellipse(cx, cy, 64, 38, 0, 0, Math.PI * 2)
  g.stroke()
  if (pressed) {
    const fill = g.createRadialGradient(cx, cy, 4, cx, cy, 62)
    fill.addColorStop(0, '#ffffff')
    fill.addColorStop(0.35, color)
    fill.addColorStop(1, shade(color, -0.4))
    g.fillStyle = fill
  } else {
    g.fillStyle = '#16131f'
  }
  g.beginPath()
  g.ellipse(cx, cy, 58, 33, 0, 0, Math.PI * 2)
  g.fill()
  g.lineWidth = 3
  g.strokeStyle = 'rgba(255,255,255,0.5)'
  g.beginPath()
  g.ellipse(cx, cy, 70, 42, 0, Math.PI * 1.1, Math.PI * 1.9)
  g.stroke()
  return Texture.from(c)
}

export function glowTexture(size = 64): Texture {
  const [c, g] = canvas(size, size)
  const r = size / 2
  const grad = g.createRadialGradient(r, r, 0, r, r, r)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.3, 'rgba(255,255,255,0.6)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return Texture.from(c)
}

export function ringTexture(size = 128): Texture {
  const [c, g] = canvas(size, size)
  const r = size / 2
  g.strokeStyle = 'white'
  g.lineWidth = 6
  g.shadowColor = 'white'
  g.shadowBlur = 12
  g.beginPath()
  g.arc(r, r, r - 12, 0, Math.PI * 2)
  g.stroke()
  return Texture.from(c)
}

export function flameTexture(): Texture {
  const W = 64
  const H = 128
  const [c, g] = canvas(W, H)
  const grad = g.createLinearGradient(0, H, 0, 0)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.25, 'rgba(255,220,120,0.9)')
  grad.addColorStop(0.6, 'rgba(255,110,20,0.6)')
  grad.addColorStop(1, 'rgba(255,40,0,0)')
  g.fillStyle = grad
  g.beginPath()
  g.moveTo(W / 2, 0)
  g.bezierCurveTo(W * 0.95, H * 0.45, W, H * 0.8, W / 2, H)
  g.bezierCurveTo(0, H * 0.8, W * 0.05, H * 0.45, W / 2, 0)
  g.fill()
  return Texture.from(c)
}

/** Feixe vertical (luz que sobe da pista quando aperta). */
export function beamTexture(): Texture {
  const W = 32
  const H = 256
  const [c, g] = canvas(W, H)
  const grad = g.createLinearGradient(0, H, 0, 0)
  grad.addColorStop(0, 'rgba(255,255,255,0.9)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, W, H)
  const side = g.createLinearGradient(0, 0, W, 0)
  side.addColorStop(0, 'rgba(0,0,0,1)')
  side.addColorStop(0.5, 'rgba(0,0,0,0)')
  side.addColorStop(1, 'rgba(0,0,0,1)')
  g.globalCompositeOperation = 'destination-out'
  g.fillStyle = side
  g.fillRect(0, 0, W, H)
  return Texture.from(c)
}

/** Gradiente vertical usado para escurecer o topo da pista. */
export function fadeTexture(color: string): Texture {
  const [c, g] = canvas(4, 256)
  const grad = g.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, color)
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 4, 256)
  return Texture.from(c)
}
