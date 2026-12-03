// Navegação dos menus pelo controle: direcional/analógico = setas, A = Enter, B = Esc.
// As telas continuam ouvindo só o teclado; aqui o controle vira teclas.
// Se a tela não tratar a tecla, as setas andam entre os botões e o A clica.
import { PAD_DOWN, PAD_LEFT, PAD_RIGHT, PAD_UP, padPoller } from '../core/gamepad'

const ARROWS: Record<number, string> = {
  [PAD_UP]: 'ArrowUp',
  [PAD_DOWN]: 'ArrowDown',
  [PAD_LEFT]: 'ArrowLeft',
  [PAD_RIGHT]: 'ArrowRight'
}
const A = 0
const B = 1

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** `isActive`: os menus estão na tela (fora da música, ou com a música pausada). */
export function startPadNav(isActive: () => boolean, container: () => HTMLElement): void {
  let repeat = 0
  let held = -1

  padPoller.listen((b, down) => {
    if (b in ARROWS) {
      if (!down) {
        if (held === b) {
          clearTimeout(repeat)
          held = -1
        }
        return
      }
      if (!isActive()) return
      clearTimeout(repeat)
      held = b
      press(ARROWS[b], container)
      // segurar o direcional repete
      const again = (delay: number) => {
        repeat = window.setTimeout(() => {
          if (held !== b || !isActive()) return
          press(ARROWS[b], container)
          again(110)
        }, delay)
      }
      again(380)
      return
    }
    if (!down || !isActive()) return
    if (b === A) press('Enter', container)
    else if (b === B) press('Escape', container)
  })

  // o contorno de foco some ao voltar para o mouse
  window.addEventListener('mousemove', () => document.body.classList.remove('pad-nav'), { passive: true })
}

function press(code: string, container: () => HTMLElement): void {
  document.body.classList.add('pad-nav')
  let target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body
  // Esc com a caixa de busca focada: sai dela, para o B sempre poder voltar
  if (code === 'Escape' && isTextField(target)) {
    target.blur()
    target = document.body
  }
  const ev = new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true })
  target.dispatchEvent(ev)
  if (ev.defaultPrevented) return
  if (code === 'Enter') activate(target)
  else if (code.startsWith('Arrow')) moveFocus(code, container())
}

function isTextField(e: Element): e is HTMLInputElement | HTMLTextAreaElement {
  return e instanceof HTMLTextAreaElement || (e instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'color', 'button'].includes(e.type))
}

function activate(e: HTMLElement): void {
  if (e === document.body || isTextField(e) || e instanceof HTMLSelectElement) return
  e.click()
}

function visible(e: HTMLElement): boolean {
  const r = e.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'
}

/** Foca o elemento mais próximo na direção da seta. */
function moveFocus(code: string, root: HTMLElement): void {
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible)
  if (!items.length) return
  const cur = document.activeElement instanceof HTMLElement && items.includes(document.activeElement) ? document.activeElement : null
  if (!cur) {
    focus(items[0])
    return
  }
  const c = center(cur.getBoundingClientRect())
  const [dx, dy] = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[code as 'ArrowUp']
  let best: HTMLElement | null = null
  let bestScore = Infinity
  for (const it of items) {
    if (it === cur) continue
    const p = center(it.getBoundingClientRect())
    const along = (p.x - c.x) * dx + (p.y - c.y) * dy
    if (along <= 2) continue
    const across = Math.abs((p.x - c.x) * dy) + Math.abs((p.y - c.y) * dx)
    const score = along + across * 2.5
    if (score < bestScore) {
      bestScore = score
      best = it
    }
  }
  if (best) focus(best)
}

function center(r: DOMRect): { x: number; y: number } {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

function focus(e: HTMLElement): void {
  e.focus()
  e.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
