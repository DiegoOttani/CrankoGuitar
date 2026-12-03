// Estado global do app e navegação entre telas.
import { Application } from 'pixi.js'
import type { AppConfig, Difficulty, Records, SongEntry } from '../../../shared/types'
import { AudioEngine } from '../core/audioEngine'
import { GameScene, type GameResult } from '../game/GameScene'
import { loadSong, type LoadedSong } from '../game/songLoader'
import { applyThemeCss } from '../game/themes'
import { h, toast } from './dom'
import { startPadNav } from './padNav'

export interface Screen {
  el: HTMLElement
  /** Chamado ao sair da tela. */
  dispose?(): void
}

class CrankoApp {
  config!: AppConfig
  records: Records = {}
  songs: SongEntry[] | null = null
  selectedSongId: string | null = null
  engine!: AudioEngine
  pixi!: Application
  private uiRoot!: HTMLElement
  private hudRoot!: HTMLElement
  private stage!: HTMLElement
  private current: Screen | null = null
  private scene: GameScene | null = null
  private lastLoaded: LoadedSong | null = null

  async init(): Promise<void> {
    this.uiRoot = document.getElementById('ui')!
    this.hudRoot = document.getElementById('hud')!
    this.stage = document.getElementById('stage')!
    this.config = await window.cranko.getConfig()
    this.records = await window.cranko.getRecords()
    applyThemeCss(this.config)
    window.cranko.setZoom(this.config.uiZoom ?? 1)
    this.engine = new AudioEngine()
    this.pixi = new Application()
    await this.pixi.init({
      resizeTo: window,
      antialias: true,
      background: '#07060d',
      autoDensity: true,
      // resolução fixa (independe do zoom da interface): nítido mesmo com zoom reduzido
      resolution: Math.min(2, Math.max(1, window.devicePixelRatio || 1)),
      autoStart: false,
      preference: 'webgl'
    })
    this.pixi.ticker.stop()
    this.stage.appendChild(this.pixi.canvas)
    this.stage.classList.add('hidden')

    window.addEventListener('keydown', (e) => {
      if (e.code === 'F11') {
        e.preventDefault()
        void window.cranko.toggleFullscreen()
      } else if (e.ctrlKey && (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.code === 'Equal' || e.code === 'NumpadAdd' || e.code === 'Digit0' || e.code === 'Numpad0')) {
        // Ctrl + / Ctrl - / Ctrl 0: zoom da interface
        e.preventDefault()
        const cur = this.config.uiZoom ?? 1
        const next = e.code.includes('0') ? 1 : cur + (e.code === 'Minus' || e.code === 'NumpadSubtract' ? -0.1 : 0.1)
        void this.saveConfig({ ...this.config, uiZoom: Math.round(Math.max(0.6, Math.min(1.4, next)) * 100) / 100 })
        toast(`Zoom: ${Math.round((this.config.uiZoom ?? 1) * 100)}%`)
      }
    })

    // controle nos menus (e no menu de pausa); durante a música ele é lido pelo GameScene
    startPadNav(
      () => !document.querySelector('.loading') && (!this.scene || !!this.scene.overlayOpen),
      () => this.scene?.overlayOpen ?? this.uiRoot
    )
  }

  show(screen: Screen): void {
    this.current?.dispose?.()
    this.current?.el.remove()
    this.current = screen
    this.uiRoot.append(screen.el)
    this.uiRoot.classList.remove('hidden')
  }

  get inGame(): boolean {
    return this.scene !== null
  }

  async saveConfig(cfg: AppConfig): Promise<void> {
    this.config = cfg
    applyThemeCss(cfg)
    window.cranko.setZoom(cfg.uiZoom ?? 1)
    await window.cranko.setConfig(cfg)
  }

  /** Esquece a música (após excluir). */
  forgetSong(id: string): void {
    if (this.lastLoaded?.entry.id === id) this.lastLoaded = null
    if (this.selectedSongId === id) this.selectedSongId = null
    if (this.songs) this.songs = this.songs.filter((s) => s.id !== id)
  }

  async refreshSongs(): Promise<SongEntry[]> {
    this.songs = await window.cranko.scanLibrary()
    return this.songs
  }

  recordKey(id: string, d: Difficulty): string {
    return `${id}::${d}`
  }

  /** Carrega a música e entra no jogo. */
  async play(entry: SongEntry, difficulty: Difficulty, opts: { regenerate?: boolean } = {}): Promise<void> {
    const overlay = h('div', { class: 'loading' }, h('div', { class: 'spinner' }), h('div', { class: 'loading-text' }, 'Carregando…'), h('div', { class: 'loading-bar' }, h('div', { class: 'loading-fill' })))
    document.body.append(overlay)
    const text = overlay.querySelector('.loading-text') as HTMLElement
    const fill = overlay.querySelector('.loading-fill') as HTMLElement
    try {
      // reaproveita o áudio já decodificado ao repetir a mesma música
      let song = this.lastLoaded?.entry.id === entry.id && !opts.regenerate ? this.lastLoaded : null
      if (!song) {
        this.lastLoaded = null
        song = await loadSong(entry, this.engine, (t, p) => {
          text.textContent = t
          fill.style.width = p === undefined ? '100%' : `${Math.round(p * 100)}%`
        }, opts)
        this.lastLoaded = song
      }
      if (!song.chart.tracks[difficulty]) {
        const avail = Object.keys(song.chart.tracks) as Difficulty[]
        difficulty = avail[avail.length - 1]
      }
      overlay.remove()
      this.startGame(song, difficulty)
    } catch (e) {
      overlay.remove()
      console.error(e)
      toast((e as Error).message || 'Falha ao carregar a música', 'error')
    }
  }

  private startGame(song: LoadedSong, difficulty: Difficulty): void {
    this.uiRoot.classList.add('hidden')
    this.stage.classList.remove('hidden')
    this.hudRoot.classList.remove('hidden')
    this.config.lastDifficulty = difficulty
    void this.saveConfig(this.config)
    this.scene = new GameScene(this.pixi, this.engine, song, difficulty, this.config, this.hudRoot, (result) => {
      this.endGame(song, result)
    })
    void this.scene.start()
  }

  private endGame(song: LoadedSong, result: GameResult | null): void {
    this.scene?.destroy()
    this.scene = null
    this.stage.classList.add('hidden')
    this.hudRoot.classList.add('hidden')
    this.uiRoot.classList.remove('hidden')
    if (!result) {
      void import('./songSelect').then((m) => this.show(m.songSelectScreen()))
      return
    }
    void import('./results').then((m) => this.show(m.resultsScreen(song.entry, result)))
  }
}

export const app = new CrankoApp()
