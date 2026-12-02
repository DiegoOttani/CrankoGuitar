// Temas visuais (pista + interface) e opções de aparência.
import type { AppConfig, BackdropMode, GemStyle, SustainStyle, ThemeId, VisualizerStyle } from '../../../shared/types'
import type { BackdropOptions } from './StageBackdrop'

export interface Theme {
  name: string
  /** Fundo da tela de jogo. */
  bg: number
  /** Corpo da pista. */
  body: number
  /** Faixas alternadas. */
  stripe: number
  divider: number
  rail: number
  hitLine: number
  /** Brilho atrás da pista. */
  glow: number
  glowAlpha: number
  beat: number
  /** Variáveis CSS da interface. */
  css: { bg: string; panel: string; panel2: string; line: string; accent: string; accent2: string; dim: string }
}

export const THEMES: Record<ThemeId, Theme> = {
  neon: {
    name: 'Neon Roxo',
    bg: 0x07060d, body: 0x120e1c, stripe: 0x1a1428, divider: 0x5a4a7a, rail: 0xc77dff, hitLine: 0xffffff,
    glow: 0x6a2bb0, glowAlpha: 0.35, beat: 0xffffff,
    css: { bg: '#07060d', panel: '#13101d', panel2: '#1b1628', line: '#2c2440', accent: '#ff8a1f', accent2: '#c77dff', dim: '#9a90b4' }
  },
  classic: {
    name: 'Palco Clássico',
    bg: 0x050403, body: 0x2a1a10, stripe: 0x332014, divider: 0x8a7a66, rail: 0xd9d2c5, hitLine: 0xfff2d6,
    glow: 0x8a4a12, glowAlpha: 0.3, beat: 0xfff2d6,
    css: { bg: '#080605', panel: '#17110c', panel2: '#221911', line: '#3a2b1e', accent: '#ffb347', accent2: '#e8d6b5', dim: '#a8977f' }
  },
  ocean: {
    name: 'Oceano',
    bg: 0x02070f, body: 0x081626, stripe: 0x0c2036, divider: 0x2d5f8a, rail: 0x3fd0ff, hitLine: 0xd6f6ff,
    glow: 0x0a5aa8, glowAlpha: 0.4, beat: 0xbfefff,
    css: { bg: '#03070e', panel: '#0a1522', panel2: '#0f1f31', line: '#1b334d', accent: '#3fd0ff', accent2: '#5ab0ff', dim: '#88a6c2' }
  },
  inferno: {
    name: 'Inferno',
    bg: 0x0a0202, body: 0x1a0606, stripe: 0x240a08, divider: 0x7a2a1a, rail: 0xff5a1f, hitLine: 0xffd9b0,
    glow: 0xb02a0a, glowAlpha: 0.42, beat: 0xffc9a0,
    css: { bg: '#0a0303', panel: '#1a0909', panel2: '#250e0c', line: '#3e1712', accent: '#ff5a1f', accent2: '#ff9a3c', dim: '#c0918a' }
  },
  matrix: {
    name: 'Matrix',
    bg: 0x010602, body: 0x041208, stripe: 0x061a0c, divider: 0x1f5a2c, rail: 0x39ff6a, hitLine: 0xd6ffe0,
    glow: 0x0f7a2a, glowAlpha: 0.32, beat: 0xb8ffc9,
    css: { bg: '#020703', panel: '#07140b', panel2: '#0b1d10', line: '#16361e', accent: '#39ff6a', accent2: '#7dffa0', dim: '#86b393' }
  },
  synthwave: {
    name: 'Synthwave',
    bg: 0x0b0216, body: 0x1a0830, stripe: 0x240c40, divider: 0xff3fb4, rail: 0x00e5ff, hitLine: 0xffe1f6,
    glow: 0xff2fa0, glowAlpha: 0.35, beat: 0xff8ad8,
    css: { bg: '#0b0216', panel: '#170828', panel2: '#210c38', line: '#3a1760', accent: '#ff3fb4', accent2: '#00e5ff', dim: '#b294c8' }
  }
}

export const GEM_STYLES: Record<GemStyle, string> = {
  classic: 'Clássico',
  flat: 'Chapado',
  neon: 'Anel neon',
  square: 'Quadrado',
  diamond: 'Diamante'
}

export const SUSTAIN_STYLES: Record<SustainStyle, string> = {
  wave: 'Ondulada',
  solid: 'Sólida',
  lightning: 'Elétrica',
  neon: 'Neon brilhante',
  pulse: 'Pulsante'
}

export const BACKDROP_MODES: Record<BackdropMode, string> = {
  mix: 'Capa + visualização',
  visualizer: 'Só visualização',
  art: 'Só a capa',
  off: 'Desligado'
}

export const VISUALIZER_STYLES: Record<VisualizerStyle, string> = {
  swirl: 'Redemoinho',
  bars: 'Barras e ondas',
  nebula: 'Nebulosa'
}

/** Opções do cenário do palco a partir da config. */
export function backdropOptions(cfg: AppConfig): BackdropOptions {
  const th = THEMES[cfg.theme] ?? THEMES.neon
  return {
    mode: cfg.backdrop ?? 'mix',
    style: cfg.visualizerStyle ?? 'swirl',
    brightness: cfg.backdropBrightness ?? 0.7,
    fallbackColors: [th.rail, th.glow, hexToNum(th.css.accent), hexToNum(th.css.accent2)]
  }
}

export const LANE_PALETTES: Record<string, [string, string, string, string, string]> = {
  Clássico: ['#2fe05a', '#ff3b3b', '#ffd630', '#3a8dff', '#ff8a1f'],
  Neon: ['#39ff88', '#ff2f6d', '#fff23a', '#2fd4ff', '#ff7a1f'],
  Pastel: ['#8ff0a4', '#ff9a9a', '#ffe58f', '#9cc8ff', '#ffc38f'],
  Gelo: ['#d6f6ff', '#9fe4ff', '#5ac8ff', '#3a8dff', '#7a6bff'],
  Fogo: ['#ffe066', '#ffb340', '#ff7a1f', '#ff3b3b', '#c71f4a'],
  'Arco-íris': ['#ff3b3b', '#ff9a1f', '#ffe03a', '#2fe05a', '#3a8dff']
}

export function hexToNum(hex: string): number {
  return parseInt(hex.replace('#', ''), 16)
}

export interface Look {
  theme: Theme
  gemStyle: GemStyle
  sustainStyle: SustainStyle
  laneCss: string[]
  laneColors: number[]
  /** Intensidade da perspectiva (K). */
  k: number
  /** Linha de acerto como fração da altura da tela. */
  hitFrac: number
  /** Largura da pista em relação ao padrão. */
  highwayScale: number
  /** Há um cenário atrás da pista (fundo transparente). */
  backdrop: boolean
}

/** Converte a altura dos botões 0..10 da config em fração da tela. */
export function fretHeightToFrac(v: number): number {
  return 0.86 - Math.max(0, Math.min(10, v)) * 0.028
}

/** Converte a inclinação 0..10 da config na constante de perspectiva. */
export function tiltToK(tilt: number): number {
  return 0.8 + Math.max(0, Math.min(10, tilt)) * 0.62
}

export function lookFromConfig(cfg: AppConfig): Look {
  const laneCss = cfg.laneColors?.length === 5 ? [...cfg.laneColors] : LANE_PALETTES['Clássico'].slice()
  return {
    theme: THEMES[cfg.theme] ?? THEMES.neon,
    gemStyle: cfg.gemStyle ?? 'classic',
    sustainStyle: cfg.sustainStyle ?? 'wave',
    laneCss,
    laneColors: laneCss.map(hexToNum),
    k: tiltToK(cfg.highwayTilt ?? 6),
    hitFrac: fretHeightToFrac(cfg.fretHeight ?? 0),
    highwayScale: Math.max(0.5, Math.min(1.3, cfg.highwayScale ?? 1)),
    backdrop: (cfg.backdrop ?? 'mix') !== 'off'
  }
}

/** Aplica as cores do tema e das pistas nas variáveis CSS da interface. */
export function applyThemeCss(cfg: AppConfig): void {
  const look = lookFromConfig(cfg)
  const r = document.documentElement.style
  const c = look.theme.css
  r.setProperty('--bg', c.bg)
  r.setProperty('--panel', c.panel)
  r.setProperty('--panel-2', c.panel2)
  r.setProperty('--line', c.line)
  r.setProperty('--accent', c.accent)
  r.setProperty('--accent-2', c.accent2)
  r.setProperty('--dim', c.dim)
  look.laneCss.forEach((col, i) => r.setProperty(`--l${i}`, col))
}
