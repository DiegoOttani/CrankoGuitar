// Tipos compartilhados entre o processo main, preload e renderer.

export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert'
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard', 'expert']
export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: 'Fácil',
  medium: 'Médio',
  hard: 'Difícil',
  expert: 'Expert'
}

export type SongSource = 'clonehero' | 'audio'

export interface SongEntry {
  /** Caminho relativo à pasta da biblioteca (estável entre execuções). */
  id: string
  source: SongSource
  name: string
  artist: string
  album: string
  charter: string
  year: string
  genre: string
  /** Pasta da música (absoluta). */
  dir: string
  /** Arquivo de chart (absoluto) para músicas Clone Hero. */
  chartFile?: string
  /** Arquivos de áudio (absolutos). Para Clone Hero são os stems. */
  audioFiles: string[]
  albumArt?: string
  /** Duração em ms (do song.ini, se houver). */
  lengthMs?: number
  /** Atraso do chart em ms (song.ini `delay`). */
  delayMs?: number
  previewStartMs?: number
  /** Dificuldade de guitarra declarada no song.ini (0-6, -1 desconhecido). */
  diffGuitar?: number
  /** Para músicas de áudio: existe chart gerado em cache? */
  hasAutoChart?: boolean
  /** Caminho do chart gerado em cache (para músicas de áudio). */
  autoChartFile?: string
  /** md5 do chart no Chorus Encore, se foi baixado por lá. */
  encoreMd5?: string
}

export interface KeyConfig {
  /** `KeyboardEvent.code` das 5 pistas. */
  lanes: [string, string, string, string, string]
  starPower: string
  pause: string
}

/** Botões do controle (índices do "standard mapping", posições de um controle de Xbox). */
export interface PadConfig {
  lanes: [number, number, number, number, number]
  starPower: number
  pause: number
}

/** Igual ao Guitar Hero jogado no controle: LT, LB, RB, RT e A; Y = especial; Start = pausa. */
export const PAD_GH_LAYOUT: PadConfig = { lanes: [6, 4, 5, 7, 0], starPower: 3, pause: 9 }
/** Guitarra de Guitar Hero/Rock Band ligada no PC (verde A, vermelho B, amarelo Y, azul X, laranja LB). */
export const PAD_GUITAR_LAYOUT: PadConfig = { lanes: [0, 1, 3, 2, 4], starPower: 8, pause: 9 }

export type ThemeId = 'neon' | 'classic' | 'ocean' | 'inferno' | 'matrix' | 'synthwave'
export type GemStyle = 'classic' | 'flat' | 'neon' | 'square' | 'diamond'
export type SustainStyle = 'wave' | 'solid' | 'lightning' | 'neon' | 'pulse'
export type WrongPressMode = 'ignore' | 'combo' | 'full'
/** Cenário atrás da pista: capa + visualização, só uma delas, ou nada. */
export type BackdropMode = 'mix' | 'visualizer' | 'art' | 'off'
/** Estilo da visualização do cenário. */
export type VisualizerStyle = 'swirl' | 'bars' | 'nebula'

export const DEFAULT_LANE_COLORS: [string, string, string, string, string] = ['#2fe05a', '#ff3b3b', '#ffd630', '#3a8dff', '#ff8a1f']

export interface AppConfig {
  keys: KeyConfig
  pad: PadConfig
  /** Multiplicador de velocidade da pista (1 a 10). */
  noteSpeed: number
  musicVolume: number
  sfxVolume: number
  /** Atraso de áudio em ms (positivo = o som chega depois). */
  audioOffsetMs: number
  noFail: boolean
  showFps: boolean
  lastDifficulty: Difficulty
  /** O que acontece ao apertar uma tecla sem nota (ou fora da janela). */
  wrongPress: WrongPressMode
  /** Inclinação da pista (0 = quase reta, 10 = bem inclinada). */
  highwayTilt: number
  /** Altura dos botões/linha de acerto (0 = embaixo, 10 = meio da tela). */
  fretHeight: number
  /** Largura da pista (0.6 a 1.2 do tamanho padrão). */
  highwayScale: number
  /** Zoom da interface (menus e placar), 0.6 a 1.4. */
  uiZoom: number
  /** Assistência de tempo: janela maior (com "Bom") e apertar cedo não conta como erro. */
  timingAssist: boolean
  /** Ao errar, silencia a guitarra da música (se ela vier separada). Desligado: toca um som de erro. */
  muteGuitarOnMiss: boolean
  /** Mostrar "PERFEITO / ÓTIMO / BOM" ao acertar. */
  showJudgement: boolean
  theme: ThemeId
  gemStyle: GemStyle
  sustainStyle: SustainStyle
  laneColors: [string, string, string, string, string]
  /** Cenário do palco (atrás da pista). */
  backdrop: BackdropMode
  visualizerStyle: VisualizerStyle
  /** Brilho do cenário (0.2 a 1). */
  backdropBrightness: number
}

export const DEFAULT_CONFIG: AppConfig = {
  keys: {
    lanes: ['KeyA', 'KeyS', 'KeyJ', 'KeyK', 'KeyL'],
    starPower: 'Space',
    pause: 'Escape'
  },
  pad: { ...PAD_GH_LAYOUT, lanes: [...PAD_GH_LAYOUT.lanes] },
  noteSpeed: 5,
  musicVolume: 0.9,
  sfxVolume: 0.5,
  audioOffsetMs: 0,
  noFail: false,
  showFps: false,
  lastDifficulty: 'medium',
  wrongPress: 'ignore',
  highwayTilt: 6,
  fretHeight: 0,
  highwayScale: 1,
  uiZoom: 1,
  timingAssist: false,
  muteGuitarOnMiss: true,
  showJudgement: false,
  theme: 'neon',
  gemStyle: 'classic',
  sustainStyle: 'wave',
  laneColors: [...DEFAULT_LANE_COLORS],
  backdrop: 'mix',
  visualizerStyle: 'swirl',
  backdropBrightness: 0.7
}

export interface ScoreRecord {
  score: number
  stars: number
  accuracy: number
  maxCombo: number
  fc: boolean
  date: string
}

export type Records = Record<string, ScoreRecord>

export interface EncoreChart {
  name: string
  artist: string
  album: string
  genre: string
  year: string
  charter: string
  md5: string
  albumArtMd5: string | null
  song_length: number | null
  diff_guitar: number | null
  hasVideoBackground?: boolean
}

/** Filtros da busca avançada do Encore. Campos vazios/null não filtram. */
export interface EncoreFilters {
  artist: string
  /** Nome do artista exatamente igual (só a banda, sem covers/parcerias). */
  artistExact: boolean
  album: string
  genre: string
  charter: string
  /** Dificuldade da guitarra (0–6). */
  minDiff: number | null
  maxDiff: number | null
  minYear: number | null
  maxYear: number | null
  /** Duração em minutos. */
  minLength: number | null
  maxLength: number | null
  onlySolos: boolean
  noIssues: boolean
}

export const EMPTY_ENCORE_FILTERS: EncoreFilters = {
  artist: '',
  artistExact: true,
  album: '',
  genre: '',
  charter: '',
  minDiff: null,
  maxDiff: null,
  minYear: null,
  maxYear: null,
  minLength: null,
  maxLength: null,
  onlySolos: false,
  noIssues: false
}

/** Quantos filtros estão ativos (0 = busca simples). */
export function countEncoreFilters(f: EncoreFilters): number {
  return [
    f.artist.trim(),
    f.album.trim(),
    f.genre.trim(),
    f.charter.trim(),
    f.minDiff !== null || f.maxDiff !== null,
    f.minYear !== null || f.maxYear !== null,
    f.minLength !== null || f.maxLength !== null,
    f.onlySolos,
    f.noIssues
  ].filter(Boolean).length
}

export interface EmbeddedArt {
  mime: string
  data: Uint8Array
}

export interface EncoreSearchResult {
  found: number
  page: number
  data: EncoreChart[]
}

export interface DownloadProgress {
  md5: string
  received: number
  total: number
  done: boolean
  error?: string
}

export interface ImportResult {
  imported: number
  errors: string[]
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'
  /** Versão instalada. */
  current: string
  /** Versão nova encontrada. */
  version?: string
  percent?: number
  error?: string
  /** Rodando pelo .exe portátil (não se atualiza sozinho). */
  portable: boolean
}

/** API exposta pelo preload em `window.cranko`. */
export interface CrankoApi {
  scanLibrary(): Promise<SongEntry[]>
  readFile(path: string): Promise<Uint8Array>
  writeAutoChart(songId: string, json: string): Promise<string>
  getConfig(): Promise<AppConfig>
  setConfig(cfg: AppConfig): Promise<void>
  getRecords(): Promise<Records>
  setRecord(key: string, rec: ScoreRecord): Promise<void>
  importDialog(kind: 'files' | 'folder'): Promise<ImportResult>
  importPaths(paths: string[]): Promise<ImportResult>
  /** Move a música (pasta Clone Hero ou arquivo de áudio + cache) para a Lixeira. */
  deleteSong(id: string): Promise<{ ok: boolean; error?: string }>
  pathForFile(file: File): string
  openLibraryFolder(): Promise<void>
  libraryDir(): Promise<string>
  /** `perPage` só vale para buscas com filtros (máx. 250). */
  encoreSearch(query: string, page: number, filters?: EncoreFilters, perPage?: number): Promise<EncoreSearchResult>
  /** Nome certo da banda (como está no Encore) para um nome digitado errado. `known`: artistas já vistos na busca. */
  suggestArtist(typed: string, known?: string[]): Promise<string | null>
  /** `songId`: id da música na biblioteca depois de baixada. */
  encoreDownload(chart: EncoreChart): Promise<{ ok: boolean; error?: string; songId?: string }>
  onDownloadProgress(cb: (p: DownloadProgress) => void): () => void
  fileUrl(path: string): string
  /** Capa embutida no arquivo de áudio (ID3, FLAC, MP4), se houver. */
  embeddedArt(path: string): Promise<EmbeddedArt | null>
  toggleFullscreen(): Promise<void>
  /** Zoom da página inteira (1 = 100%). */
  setZoom(factor: number): void
  quit(): void
  getUpdateState(): Promise<UpdateState>
  checkUpdate(): Promise<void>
  /** Baixa a versão nova (no portátil, abre a página de download). */
  downloadUpdate(): Promise<void>
  /** Fecha, instala a versão baixada e abre de novo. */
  installUpdate(): Promise<void>
  onUpdateState(cb: (s: UpdateState) => void): () => void
}
