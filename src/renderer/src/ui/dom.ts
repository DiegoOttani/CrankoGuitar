type Child = Node | string | null | undefined | false
type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>

/** Pequeno helper para criar elementos. `on*` vira listener, `class` vira className. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v)
    else if (k === 'class') e.className = String(v)
    else if (k === 'html') e.innerHTML = String(v)
    else if (v === true) e.setAttribute(k, '')
    else e.setAttribute(k, String(v))
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue
    e.append(typeof c === 'string' ? document.createTextNode(c) : c)
  }
  return e
}

export function formatTime(ms: number | undefined | null): string {
  if (!ms || ms <= 0) return '--:--'
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function starsHtml(n: number, max = 5): string {
  return '★'.repeat(n) + '<span class="dim">' + '★'.repeat(Math.max(0, max - n)) + '</span>'
}

let toastTimer = 0
export function toast(text: string, kind: 'info' | 'error' = 'info'): void {
  let t = document.getElementById('toast')
  if (!t) {
    t = h('div', { id: 'toast' })
    document.body.append(t)
  }
  t.textContent = text
  t.className = `show ${kind}`
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (t!.className = ''), 3500)
}
