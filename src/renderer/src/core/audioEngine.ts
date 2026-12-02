// Motor de áudio + relógio da música.
// O relógio do jogo é SEMPRE derivado do relógio do AudioContext (o que está saindo
// na caixa de som), e não do tempo de frame. Assim as notas ficam sincronizadas
// mesmo se o FPS oscilar.

export interface Stem {
  buffer: AudioBuffer
  /** Stem de guitarra: abaixa o volume quando o jogador erra. */
  isGuitar: boolean
}

export class AudioEngine {
  readonly ctx: AudioContext
  private readonly musicGain: GainNode
  private readonly sfxGain: GainNode
  /** Analisador da música (antes do volume): alimenta a visualização do palco. */
  readonly analyser: AnalyserNode
  private stems: { stem: Stem; gain: GainNode }[] = []
  private sources: AudioBufferSourceNode[] = []
  private startCtx = 0
  private clockOff: number | null = null
  private missBuffer: AudioBuffer
  private playing = false
  /** Atraso configurado pelo usuário, em segundos. */
  userOffset = 0

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' })
    this.musicGain = this.ctx.createGain()
    this.sfxGain = this.ctx.createGain()
    this.musicGain.connect(this.ctx.destination)
    this.sfxGain.connect(this.ctx.destination)
    this.analyser = this.ctx.createAnalyser()
    this.analyser.fftSize = 2048
    this.analyser.smoothingTimeConstant = 0.6
    this.missBuffer = this.makeMissBuffer()
  }

  setVolumes(music: number, sfx: number): void {
    this.musicGain.gain.value = music
    this.sfxGain.gain.value = sfx
  }

  async decode(bytes: Uint8Array): Promise<AudioBuffer> {
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    return this.ctx.decodeAudioData(copy)
  }

  setStems(stems: Stem[]): void {
    this.stop()
    for (const s of this.stems) s.gain.disconnect()
    this.stems = stems.map((stem) => {
      const gain = this.ctx.createGain()
      gain.connect(this.musicGain)
      gain.connect(this.analyser)
      return { stem, gain }
    })
  }

  get duration(): number {
    return this.stems.reduce((m, s) => Math.max(m, s.stem.buffer.duration), 0)
  }

  get hasGuitarStem(): boolean {
    return this.stems.some((s) => s.stem.isGuitar)
  }

  get isPlaying(): boolean {
    return this.playing
  }

  /** Começa a tocar a partir de `fromSongTime` (pode ser negativo = contagem antes da música). */
  async play(fromSongTime: number): Promise<void> {
    this.stop()
    if (this.ctx.state !== 'running') await this.ctx.resume()
    const now = this.ctx.currentTime + 0.06
    this.startCtx = now - fromSongTime
    for (const { stem, gain } of this.stems) {
      gain.gain.value = 1
      const src = this.ctx.createBufferSource()
      src.buffer = stem.buffer
      src.connect(gain)
      if (fromSongTime >= 0) src.start(now, fromSongTime)
      else src.start(now - fromSongTime, 0)
      this.sources.push(src)
    }
    this.clockOff = null
    this.playing = true
  }

  /** Abaixa a música até o silêncio em `sec` segundos. */
  fadeOut(sec: number): void {
    const t = this.ctx.currentTime
    for (const s of this.stems) {
      s.gain.gain.cancelScheduledValues(t)
      s.gain.gain.setValueAtTime(s.gain.gain.value, t)
      s.gain.gain.linearRampToValueAtTime(0, t + sec)
    }
  }

  stop(): void {
    for (const s of this.sources) {
      try {
        s.stop()
      } catch {
        /* já parado */
      }
      s.disconnect()
    }
    this.sources = []
    this.playing = false
  }

  async pause(): Promise<void> {
    await this.ctx.suspend()
    this.clockOff = null
  }

  async resume(): Promise<void> {
    await this.ctx.resume()
    this.clockOff = null
  }

  /** Atualiza a relação entre performance.now() e o relógio de saída do áudio. */
  private sampleClock(): void {
    const ts = this.ctx.getOutputTimestamp?.()
    if (!ts || !ts.contextTime || !ts.performanceTime) return
    const off = ts.contextTime - ts.performanceTime / 1000
    if (this.clockOff === null || Math.abs(off - this.clockOff) > 0.03) this.clockOff = off
    else this.clockOff += (off - this.clockOff) * 0.05
  }

  /** Tempo do AudioContext (o que está sendo ouvido) correspondente a um instante de performance.now(). */
  ctxTimeAt(perfMs: number): number {
    this.sampleClock()
    if (this.clockOff === null || this.ctx.state !== 'running') {
      return this.ctx.currentTime - (this.ctx.outputLatency || 0)
    }
    return perfMs / 1000 + this.clockOff
  }

  /** Tempo da música (segundos) em um instante de performance.now(). */
  songTime(perfMs: number = performance.now()): number {
    return this.ctxTimeAt(perfMs) - this.startCtx - this.userOffset
  }

  setGuitarMuted(muted: boolean): void {
    const t = this.ctx.currentTime
    for (const s of this.stems) {
      if (!s.stem.isGuitar) continue
      s.gain.gain.cancelScheduledValues(t)
      s.gain.gain.setTargetAtTime(muted ? 0.08 : 1, t, muted ? 0.01 : 0.03)
    }
  }

  playMiss(): void {
    const src = this.ctx.createBufferSource()
    src.buffer = this.missBuffer
    src.connect(this.sfxGain)
    src.start()
  }

  /** Clique de metrônomo agendado em um tempo exato do AudioContext. */
  scheduleClick(ctxTime: number, accent = false): void {
    const osc = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    osc.frequency.value = accent ? 1500 : 1000
    g.gain.setValueAtTime(0, ctxTime)
    g.gain.linearRampToValueAtTime(0.6, ctxTime + 0.002)
    g.gain.exponentialRampToValueAtTime(0.001, ctxTime + 0.05)
    osc.connect(g).connect(this.sfxGain)
    osc.start(ctxTime)
    osc.stop(ctxTime + 0.06)
  }

  playWhoosh(): void {
    const t = this.ctx.currentTime
    const len = 0.6
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * len), this.ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / d.length)
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    const f = this.ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.Q.value = 2
    f.frequency.setValueAtTime(400, t)
    f.frequency.exponentialRampToValueAtTime(5000, t + len)
    const g = this.ctx.createGain()
    g.gain.value = 0.5
    src.connect(f).connect(g).connect(this.sfxGain)
    src.start(t)
  }

  private thunderBuffer: AudioBuffer | null = null

  /** Trovão (frase de especial completa): estalo + ronco grave. */
  playThunder(): void {
    if (!this.thunderBuffer) this.thunderBuffer = this.makeThunderBuffer()
    const src = this.ctx.createBufferSource()
    src.buffer = this.thunderBuffer
    const g = this.ctx.createGain()
    g.gain.value = 0.9
    src.connect(g).connect(this.sfxGain)
    src.start()
  }

  private makeThunderBuffer(): AudioBuffer {
    const sr = this.ctx.sampleRate
    const len = Math.floor(sr * 2.2)
    const buf = this.ctx.createBuffer(2, len, sr)
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch)
      let low = 0
      let low2 = 0
      let mod = 1
      let modTarget = 1
      for (let i = 0; i < len; i++) {
        const t = i / sr
        const n = Math.random() * 2 - 1
        // estalo inicial: ruído brilhante bem curto, com uns "picos" de rachadura
        const crackEnv = Math.exp(-t * 22) + (t > 0.05 && t < 0.09 ? 0.5 * Math.exp(-(t - 0.05) * 60) : 0)
        const crack = n * crackEnv * 0.55
        // ronco: ruído filtrado (passa-baixa duplo), com variação lenta de volume
        low += (n - low) * 0.035
        low2 += (low - low2) * 0.06
        if (i % 2048 === 0) modTarget = 0.5 + Math.random() * 0.5
        mod += (modTarget - mod) * 0.002
        const rumbleEnv = Math.min(1, t / 0.08) * Math.exp(-t * 1.6)
        const rumble = low2 * 9 * rumbleEnv * mod
        d[i] = Math.max(-1, Math.min(1, crack + rumble))
      }
    }
    return buf
  }

  /** Som de erro: palhetada "morta" e desafinada em cordas graves (Karplus-Strong abafado). */
  private makeMissBuffer(): AudioBuffer {
    const sr = this.ctx.sampleRate
    const len = Math.floor(sr * 0.32)
    const buf = this.ctx.createBuffer(1, len, sr)
    const d = buf.getChannelData(0)
    // duas cordas quase na mesma nota (dissonantes) + uma oitava acima levemente desafinada
    for (const [freq, amp] of [[82.4, 0.55], [87.9, 0.45], [167, 0.25]] as const) {
      const period = Math.round(sr / freq)
      const line = new Float32Array(period)
      for (let i = 0; i < period; i++) line[i] = Math.random() * 2 - 1
      let idx = 0
      let prev = 0
      for (let i = 0; i < len; i++) {
        const cur = line[idx]
        // média + forte amortecimento = corda abafada com a mão
        const next = (cur + prev) * 0.5 * 0.985
        prev = cur
        line[idx] = next
        idx = (idx + 1) % period
        d[i] += cur * amp
      }
    }
    // ataque da palheta e envelope curto
    let lp = 0
    for (let i = 0; i < len; i++) {
      const t = i / sr
      const pick = t < 0.012 ? (Math.random() * 2 - 1) * (1 - t / 0.012) * 0.5 : 0
      lp += (d[i] + pick - lp) * 0.35
      const env = Math.min(1, t / 0.002) * Math.exp(-t * 11)
      d[i] = Math.tanh(lp * 2.2 * env) * 0.6
    }
    return buf
  }


  dispose(): void {
    this.stop()
    void this.ctx.close()
  }
}
