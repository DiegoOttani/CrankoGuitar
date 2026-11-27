// Utilitários de processamento de sinal (FFT, janelas, filtros simples).

export function hann(n: number): Float32Array {
  const w = new Float32Array(n)
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))
  return w
}

/** FFT complexa in-place radix-2 (n potência de 2). */
export class FFT {
  private readonly rev: Uint32Array
  private readonly cos: Float32Array
  private readonly sin: Float32Array

  constructor(readonly n: number) {
    this.rev = new Uint32Array(n)
    const bits = Math.log2(n)
    for (let i = 0; i < n; i++) {
      let r = 0
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b)
      this.rev[i] = r
    }
    this.cos = new Float32Array(n / 2)
    this.sin = new Float32Array(n / 2)
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / n)
      this.sin[i] = Math.sin((-2 * Math.PI * i) / n)
    }
  }

  transform(re: Float32Array, im: Float32Array): void {
    const n = this.n
    for (let i = 0; i < n; i++) {
      const j = this.rev[i]
      if (j > i) {
        let t = re[i]
        re[i] = re[j]
        re[j] = t
        t = im[i]
        im[i] = im[j]
        im[j] = t
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1
      const step = n / size
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = this.cos[k * step]
          const wi = this.sin[k * step]
          const a = start + k
          const b = a + half
          const xr = re[b] * wr - im[b] * wi
          const xi = re[b] * wi + im[b] * wr
          re[b] = re[a] - xr
          im[b] = im[a] - xi
          re[a] += xr
          im[a] += xi
        }
      }
    }
  }
}

/** Média móvel centrada (janela 2*radius+1). */
export function movingAverage(x: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(x.length)
  let sum = 0
  let count = 0
  let lo = 0
  let hi = -1
  for (let i = 0; i < x.length; i++) {
    const a = Math.max(0, i - radius)
    const b = Math.min(x.length - 1, i + radius)
    while (hi < b) {
      hi++
      sum += x[hi]
      count++
    }
    while (lo < a) {
      sum -= x[lo]
      lo++
      count--
    }
    out[i] = sum / count
  }
  return out
}

/** Reduz a taxa de amostragem por média de blocos. */
export function downsample(x: Float32Array, factor: number): Float32Array {
  if (factor <= 1) return x
  const out = new Float32Array(Math.floor(x.length / factor))
  for (let i = 0; i < out.length; i++) {
    let s = 0
    for (let k = 0; k < factor; k++) s += x[i * factor + k]
    out[i] = s / factor
  }
  return out
}

export function percentile(values: ArrayLike<number>, p: number): number {
  const arr = Array.from(values).sort((a, b) => a - b)
  if (arr.length === 0) return 0
  const idx = Math.min(arr.length - 1, Math.max(0, Math.round(p * (arr.length - 1))))
  return arr[idx]
}
