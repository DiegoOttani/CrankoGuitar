// Bloco que abre e fecha (banda na biblioteca, álbum no Encore).
import { h } from './dom'

export interface GroupBlock {
  el: HTMLElement
  header: HTMLButtonElement
  setOpen(open: boolean): void
}

/** Capa única, mosaico 2×2 (4 ou mais capas) ou a inicial do nome quando não há capa. */
export function coverArt(urls: string[], name: string): HTMLElement {
  const letter = () => h('span', { class: 'group-letter' }, name.trim().slice(0, 1).toUpperCase() || '?')
  if (!urls.length) return h('div', { class: 'group-cover' }, letter())
  const shown = urls.length >= 4 ? urls.slice(0, 4) : urls.slice(0, 1)
  const box = h('div', { class: `group-cover ${shown.length === 4 ? 'mosaic' : ''}` })
  for (const src of shown) {
    const img = h('img', { src, loading: 'lazy', alt: '' })
    img.onerror = () => {
      img.remove()
      box.classList.remove('mosaic')
      if (!box.childElementCount) box.append(letter())
    }
    box.append(img)
  }
  return box
}

export function groupBlock(opts: {
  covers: string[]
  name: string
  sub: string
  /** Conteúdo à direita do cabeçalho. */
  side?: HTMLElement
  /** Chamado só na primeira vez que o bloco abre. */
  rows: () => HTMLElement[]
  onToggle: () => void
}): GroupBlock {
  const header = h(
    'button',
    { class: 'group-head', type: 'button', 'aria-expanded': 'false', onclick: opts.onToggle },
    coverArt(opts.covers, opts.name),
    h('span', { class: 'group-text' }, h('b', { title: opts.name }, opts.name), h('small', {}, opts.sub)),
    opts.side,
    h('span', { class: 'group-chevron', 'aria-hidden': 'true' })
  )
  const inner = h('div', { class: 'group-rows' })
  const el = h('section', { class: 'group' }, header, h('div', { class: 'group-body' }, inner))
  if (opts.covers[0]) el.style.setProperty('--cover', `url("${opts.covers[0]}")`)
  let built = false
  return {
    el,
    header,
    setOpen(open) {
      if (open && !built) {
        built = true
        inner.append(...opts.rows())
      }
      el.classList.toggle('open', open)
      header.setAttribute('aria-expanded', String(open))
    }
  }
}
