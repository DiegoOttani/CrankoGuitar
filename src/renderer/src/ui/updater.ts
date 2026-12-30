// Atualização do app: botão no menu e seção nas configurações.
import type { UpdateState } from '../../../shared/types'
import { h } from './dom'

/** O que o botão faz em cada situação; null = nada para fazer. */
function action(s: UpdateState): { label: string; sub: string; run?: () => void } | null {
  const download = () => void window.cranko.downloadUpdate()
  if (s.status === 'ready')
    return { label: 'Reiniciar e atualizar', sub: `Versão ${s.version} baixada`, run: () => void window.cranko.installUpdate() }
  if (s.status === 'downloading') return { label: `Baixando… ${s.percent ?? 0}%`, sub: `Versão ${s.version}` }
  if (!s.version) return null
  if (s.status === 'error') return { label: 'Tentar de novo', sub: s.error ?? '', run: download }
  if (s.portable) return { label: `Versão ${s.version} disponível`, sub: 'Abrir a página de download', run: download }
  return { label: `Atualizar para ${s.version}`, sub: 'Baixa e instala por aqui mesmo', run: download }
}

function watch(cb: (s: UpdateState) => void): () => void {
  let live = true
  void window.cranko.getUpdateState().then((s) => live && cb(s))
  const off = window.cranko.onUpdateState(cb)
  return () => {
    live = false
    off()
  }
}

/** Item do menu principal; fica escondido enquanto não há versão nova. */
export function updateMenuItem(): { el: HTMLButtonElement; dispose(): void } {
  const label = h('span', { class: 'menu-label' })
  const sub = h('span', { class: 'menu-sub' })
  const el = h('button', { class: 'menu-item update hidden' }, label, sub)
  const dispose = watch((s) => {
    const a = action(s)
    el.classList.toggle('hidden', !a)
    el.style.setProperty('--p', `${s.status === 'downloading' ? (s.percent ?? 0) : 0}%`)
    label.textContent = a?.label ?? ''
    sub.textContent = a?.sub ?? ''
    el.onclick = a?.run ?? null
  })
  return { el, dispose }
}

export function updateSection(): { el: HTMLElement; dispose(): void } {
  const info = h('p', {})
  const btn = h('button', { class: 'btn' })
  const el = h('section', {}, h('h3', {}, 'Atualizações'), info, h('div', { class: 'row' }, btn))
  const dispose = watch((s) => {
    const a = action(s)
    const text =
      s.status === 'checking'
        ? 'Procurando atualizações…'
        : s.status === 'none'
          ? 'Você já está na versão mais recente.'
          : s.status === 'error'
            ? `${s.error}. Confira a internet e tente de novo.`
            : a
              ? a.sub
              : ''
    info.textContent = `Versão instalada: ${s.current}. ${text}`
    btn.textContent = a?.label ?? 'Procurar atualizações'
    btn.className = a ? 'btn primary' : 'btn'
    btn.disabled = s.status === 'checking' || s.status === 'downloading'
    btn.onclick = a ? (a.run ?? null) : () => void window.cranko.checkUpdate()
  })
  return { el, dispose }
}
