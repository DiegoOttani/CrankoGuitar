import { app, type Screen } from './app'
import { h } from './dom'
import { updateMenuItem } from './updater'

export function menuScreen(): Screen {
  const go = (loader: () => Promise<Screen>) => () => void loader().then((s) => app.show(s))
  const items: [string, string, () => void][] = [
    ['Jogar', 'Escolha uma música da sua biblioteca', go(async () => (await import('./songSelect')).songSelectScreen())],
    ['Baixar músicas', 'Charts da comunidade (Chorus Encore)', go(async () => (await import('./encore')).encoreScreen())],
    ['Configurações', 'Teclas, velocidade, áudio e calibração', go(async () => (await import('./settings')).settingsScreen())],
    ['Sair', '', () => window.cranko.quit()]
  ]
  const buttons = items.map(([label, sub, fn]) =>
    h('button', { class: 'menu-item', onclick: fn }, h('span', { class: 'menu-label' }, label), sub ? h('span', { class: 'menu-sub' }, sub) : null)
  )
  const update = updateMenuItem()
  const el = h(
    'div',
    { class: 'screen menu' },
    h('div', { class: 'menu-bg' }),
    h(
      'div',
      { class: 'menu-center' },
      h('h1', { class: 'logo' }, h('span', { class: 'logo-a' }, 'CRANKO'), h('span', { class: 'logo-b' }, 'GUITAR')),
      h('div', { class: 'menu-frets' }, ...[0, 1, 2, 3, 4].map((i) => h('i', { class: `fret-dot l${i}` }))),
      h('nav', { class: 'menu-list' }, update.el, ...buttons)
    ),
    h('div', { class: 'menu-footer' }, 'F11: tela cheia  ·  Esc ou Start (controle): pausar durante a música')
  )

  /** O item de atualização só entra na navegação quando está visível. */
  const visible = () => (update.el.classList.contains('hidden') ? buttons : [update.el, ...buttons])
  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'ArrowDown' && e.code !== 'ArrowUp') return
    e.preventDefault()
    const list = visible()
    const cur = Math.max(0, list.indexOf(document.activeElement as HTMLButtonElement))
    list[(cur + (e.code === 'ArrowDown' ? 1 : list.length - 1)) % list.length].focus()
  }
  window.addEventListener('keydown', onKey)
  setTimeout(() => buttons[0].focus(), 0)
  return {
    el,
    dispose: () => {
      window.removeEventListener('keydown', onKey)
      update.dispose()
    }
  }
}
