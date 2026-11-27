/// <reference lib="webworker" />
import { generateChart } from './analyze'

export interface AutogenRequest {
  samples: Float32Array
  sampleRate: number
}

export type AutogenMessage =
  | { type: 'progress'; value: number }
  | { type: 'done'; chart: ReturnType<typeof generateChart> }
  | { type: 'error'; message: string }

self.onmessage = (e: MessageEvent<AutogenRequest>) => {
  try {
    const chart = generateChart(e.data.samples, e.data.sampleRate, (value) =>
      self.postMessage({ type: 'progress', value } satisfies AutogenMessage)
    )
    self.postMessage({ type: 'done', chart } satisfies AutogenMessage)
  } catch (err) {
    self.postMessage({ type: 'error', message: (err as Error).message } satisfies AutogenMessage)
  }
}
