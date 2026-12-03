// Controle (Gamepad API do Chromium). Não há eventos de botão: o estado é lido
// a cada 4 ms e as mudanças viram eventos de "apertou / soltou".
// Os índices seguem o "standard mapping" (posições de um controle de Xbox):
// 0 A · 1 B · 2 X · 3 Y · 4 LB · 5 RB · 6 LT · 7 RT · 8 Select · 9 Start
// 10 L3 · 11 R3 · 12 ↑ · 13 ↓ · 14 ← · 15 → · 16 Home
import type { PadConfig } from '../../../shared/types'
import type { InputHandlers } from './input'

const NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', '↑', '↓', '←', '→', 'Home']

export function padLabel(b: number): string {
  return NAMES[b] ?? `Botão ${b}`
}

export const PAD_UP = 12
export const PAD_DOWN = 13
export const PAD_LEFT = 14
export const PAD_RIGHT = 15

/** `timeStamp` na mesma base de performance.now(). */
export type PadListener = (button: number, down: boolean, timeStamp: number, pad: Gamepad) => void

const POLL_MS = 4

class PadPoller {
  private readonly listeners = new Set<PadListener>()
  private readonly changeListeners = new Set<() => void>()
  private grabber: PadListener | null = null
  private readonly state = new Map<number, boolean[]>()
  private timer = 0
  private lastPoll = 0

  constructor() {
    window.addEventListener('gamepadconnected', () => this.refresh())
    window.addEventListener('gamepaddisconnected', (e) => {
      this.releasePad(e.gamepad)
      this.state.delete(e.gamepad.index)
      this.refresh()
    })
    this.refresh()
  }

  /** Controles conectados (o Chromium só mostra depois do primeiro botão apertado). */
  connected(): Gamepad[] {
    return navigator.getGamepads().filter((g): g is Gamepad => !!g && g.connected)
  }

  listen(fn: PadListener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** Avisa quando um controle conecta ou desconecta. */
  onChange(fn: () => void): () => void {
    this.changeListeners.add(fn)
    return () => this.changeListeners.delete(fn)
  }

  /** Enquanto ativo, só `fn` recebe os botões (usado para trocar o botão de uma pista). */
  grab(fn: PadListener): () => void {
    this.grabber = fn
    return () => {
      if (this.grabber === fn) this.grabber = null
    }
  }

  private refresh(): void {
    const any = this.connected().length > 0
    if (any && !this.timer) {
      this.lastPoll = performance.now()
      this.timer = window.setInterval(() => this.poll(), POLL_MS)
    } else if (!any && this.timer) {
      clearInterval(this.timer)
      this.timer = 0
    }
    for (const fn of [...this.changeListeners]) fn()
  }

  private emit(b: number, down: boolean, ts: number, gp: Gamepad): void {
    if (this.grabber) {
      this.grabber(b, down, ts, gp)
      return
    }
    for (const fn of [...this.listeners]) fn(b, down, ts, gp)
  }

  private releasePad(gp: Gamepad): void {
    const prev = this.state.get(gp.index)
    if (!prev) return
    const now = performance.now()
    prev.forEach((d, b) => {
      if (d) {
        prev[b] = false
        this.emit(b, false, now, gp)
      }
    })
  }

  private poll(): void {
    const now = performance.now()
    for (const gp of navigator.getGamepads()) {
      if (!gp || !gp.connected) continue
      let prev = this.state.get(gp.index)
      if (!prev) this.state.set(gp.index, (prev = []))
      // gp.timestamp marca quando o controle mudou; usa se for plausível (mais preciso que "agora")
      const ts = gp.timestamp > this.lastPoll && gp.timestamp <= now ? gp.timestamp : now
      const n = Math.max(gp.buttons.length, 16)
      for (let b = 0; b < n; b++) {
        const was = prev[b] ?? false
        const is = isDown(gp, b, was)
        if (is !== was) {
          prev[b] = is
          this.emit(b, is, ts, gp)
        }
      }
    }
    this.lastPoll = now
  }
}

function isDown(gp: Gamepad, b: number, was: boolean): boolean {
  const btn = gp.buttons[b]
  let down: boolean
  if (b === 6 || b === 7) {
    // gatilhos analógicos: histerese para não "piscar" no meio do curso
    const v = btn ? Math.max(btn.value, btn.pressed && btn.value === 0 ? 1 : 0) : 0
    down = was ? v > 0.15 : v > 0.3
  } else down = btn?.pressed ?? false
  // analógico esquerdo também vale como direcional
  if (b >= PAD_UP && b <= PAD_RIGHT && gp.mapping === 'standard') {
    const axis = gp.axes[b <= PAD_DOWN ? 1 : 0] ?? 0
    const sign = b === PAD_UP || b === PAD_LEFT ? -1 : 1
    const v = axis * sign
    down = down || (was ? v > 0.4 : v > 0.6)
  }
  return down
}

export const padPoller = new PadPoller()

/** Controle no jogo: pistas, especial e pausa, com o mesmo contrato do teclado. */
export class GamepadInput {
  readonly held = [false, false, false, false, false]
  private off: (() => void) | null = null

  constructor(
    private readonly pad: PadConfig,
    private readonly h: InputHandlers
  ) {}

  attach(): void {
    this.off ??= padPoller.listen((b, down, ts) => this.handle(b, down, ts))
  }

  detach(): void {
    this.off?.()
    this.off = null
    this.releaseAll()
  }

  releaseAll(): void {
    const now = performance.now()
    this.held.forEach((h, lane) => {
      if (h) {
        this.held[lane] = false
        this.h.onLane(lane, false, now)
      }
    })
  }

  private handle(b: number, down: boolean, ts: number): void {
    const lane = this.pad.lanes.indexOf(b)
    if (lane >= 0) {
      if (this.held[lane] === down) return
      this.held[lane] = down
      this.h.onLane(lane, down, ts)
      return
    }
    if (!down) return
    if (b === this.pad.starPower) this.h.onStar()
    else if (b === this.pad.pause) this.h.onPause()
  }
}
