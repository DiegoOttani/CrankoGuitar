import type { KeyConfig } from '../../../shared/types'

export interface InputHandlers {
  /** `timeStamp` = event.timeStamp (mesma base de performance.now()). */
  onLane(lane: number, down: boolean, timeStamp: number): void
  onStar(): void
  onPause(): void
}

/** Teclado: lê as teclas das 5 pistas com o timestamp exato do evento. */
export class KeyboardInput {
  readonly held = [false, false, false, false, false]
  private readonly down = (e: KeyboardEvent) => this.handle(e, true)
  private readonly up = (e: KeyboardEvent) => this.handle(e, false)
  private readonly blur = () => this.releaseAll()

  constructor(
    private keys: KeyConfig,
    private readonly h: InputHandlers
  ) {}

  attach(): void {
    window.addEventListener('keydown', this.down, true)
    window.addEventListener('keyup', this.up, true)
    window.addEventListener('blur', this.blur)
  }

  detach(): void {
    window.removeEventListener('keydown', this.down, true)
    window.removeEventListener('keyup', this.up, true)
    window.removeEventListener('blur', this.blur)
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

  private handle(e: KeyboardEvent, isDown: boolean): void {
    const lane = this.keys.lanes.indexOf(e.code)
    if (lane >= 0) {
      e.preventDefault()
      if (e.repeat) return
      if (this.held[lane] === isDown) return
      this.held[lane] = isDown
      this.h.onLane(lane, isDown, e.timeStamp)
      return
    }
    if (!isDown || e.repeat) return
    if (e.code === this.keys.starPower) {
      e.preventDefault()
      this.h.onStar()
    } else if (e.code === this.keys.pause || e.code === 'Escape') {
      e.preventDefault()
      this.h.onPause()
    }
  }
}

export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  if (code.startsWith('Numpad')) return 'Num' + code.slice(6)
  const map: Record<string, string> = {
    Space: 'Espaço',
    Escape: 'Esc',
    ShiftLeft: 'Shift E',
    ShiftRight: 'Shift D',
    ControlLeft: 'Ctrl E',
    ControlRight: 'Ctrl D',
    Enter: 'Enter',
    Semicolon: 'Ç',
    Backspace: '⌫',
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓'
  }
  return map[code] ?? code
}
