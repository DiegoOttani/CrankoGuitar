// Níveis de áudio para a visualização do palco: espectro, forma de onda, graves/médios/agudos e batidas.

export interface LevelSource {
  /** Preenche o espectro (0-255 por faixa) e a forma de onda (-1..1). */
  read(freq: Uint8Array<ArrayBuffer>, wave: Float32Array<ArrayBuffer>): void
}

/** Lê de um AnalyserNode do Web Audio. */
export function analyserSource(an: AnalyserNode): LevelSource {
  return {
    read(freq, wave) {
      an.getByteFrequencyData(freq)
      an.getFloatTimeDomainData(wave)
    }
  }
}

/** Fonte sintética (prévia nas Configurações): bumbo no tempo + "música" suave. */
export function syntheticSource(bpm = 120): LevelSource {
  return {
    read(freq, wave) {
      const t = performance.now() / 1000
      const beat = (t * bpm) / 60
      const phase = beat % 1
      const kick = Math.exp(-phase * 7) * (Math.floor(beat) % 2 === 0 ? 1 : 0.75)
      const snare = Math.floor(beat) % 2 === 1 ? Math.exp(-phase * 10) : 0
      for (let i = 0; i < freq.length; i++) {
        const v =
          kick * Math.exp(-i / 7) * 0.95 +
          snare * Math.exp(-Math.abs(i - 90) / 60) * 0.55 +
          0.38 * Math.exp(-i / 160) * (0.65 + 0.35 * Math.sin(t * 2.3 + i * 0.045)) +
          Math.random() * 0.04
        freq[i] = Math.max(0, Math.min(255, v * 255))
      }
      for (let i = 0; i < wave.length; i++) {
        wave[i] =
          0.45 * kick * Math.sin(i * 0.035 + t * 30) +
          0.22 * Math.sin(i * 0.13 + t * 9) +
          0.12 * snare * (Math.random() * 2 - 1) +
          0.08 * Math.sin(i * 0.41 - t * 13)
      }
    }
  }
}

export class AudioLevels {
  readonly freq: Uint8Array<ArrayBuffer> = new Uint8Array(1024)
  readonly wave: Float32Array<ArrayBuffer> = new Float32Array(1024)
  /** 0..1, suavizados. */
  bass = 0
  mid = 0
  high = 0
  /** Energia geral 0..1. */
  energy = 0
  /** Verdadeiro no quadro em que uma batida forte foi detectada. */
  beat = false
  /** Decai de 1 a 0 depois de cada batida. */
  pulse = 0
  private bassAvg = 0.25
  private cooldown = 0

  constructor(private readonly src: LevelSource) {}

  private band(a: number, b: number): number {
    let s = 0
    for (let i = a; i < b; i++) s += this.freq[i]
    return s / ((b - a) * 255)
  }

  update(dt: number): void {
    this.src.read(this.freq, this.wave)
    // faixas para fft de 2048 a ~44-48 kHz (≈ 22 Hz por faixa)
    const bass = this.band(1, 7)
    const mid = this.band(7, 90)
    const high = this.band(90, 420)
    const k = Math.min(1, dt * 14)
    this.bass += (bass - this.bass) * k
    this.mid += (mid - this.mid) * k
    this.high += (high - this.high) * k
    this.energy = Math.min(1, this.bass * 0.5 + this.mid * 0.8 + this.high * 1.2)

    this.bassAvg += (bass - this.bassAvg) * Math.min(1, dt * 1.5)
    this.cooldown -= dt
    this.beat = false
    if (bass > 0.28 && bass > this.bassAvg * 1.22 && this.cooldown <= 0) {
      this.beat = true
      this.pulse = 1
      this.cooldown = 0.18
    }
    this.pulse = Math.max(0, this.pulse - dt * 3.2)
  }
}
