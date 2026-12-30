import { DEFAULT_CONFIG, PAD_GH_LAYOUT, PAD_GUITAR_LAYOUT, type AppConfig, type BackdropMode, type GemStyle, type SustainStyle, type ThemeId, type VisualizerStyle, type WrongPressMode } from '../../../shared/types'
import { padLabel, padPoller } from '../core/gamepad'
import { keyLabel } from '../core/input'
import { BACKDROP_MODES, GEM_STYLES, LANE_PALETTES, SUSTAIN_STYLES, THEMES, VISUALIZER_STYLES } from '../game/themes'
import { app, type Screen } from './app'
import { h, toast } from './dom'
import { HighwayPreview } from './preview'
import { updateSection } from './updater'

const WRONG_PRESS: Record<WrongPressMode, string> = {
  ignore: 'Ignorar',
  combo: 'Quebra o combo',
  full: 'Quebra combo e tira vida'
}

export function settingsScreen(): Screen {
  const cfg: AppConfig = structuredClone(app.config)
  let capturing: { el: HTMLButtonElement; set: (code: string) => void; label: string } | null = null
  const preview = new HighwayPreview(structuredClone(cfg))
  const updates = updateSection()

  const save = () => {
    // o zoom pode ter mudado pelo atalho Ctrl +/−; não sobrescreve
    cfg.uiZoom = app.config.uiZoom
    void app.saveConfig(structuredClone(cfg))
  }
  /** Salva e atualiza a prévia (mudanças visuais). */
  const saveLook = () => {
    save()
    preview.update(structuredClone(cfg))
  }

  function keyButton(get: () => string, set: (code: string) => void, color?: string) {
    const b = h('button', { class: 'keybind', style: color ? `--c:${color}` : '' }, keyLabel(get())) as HTMLButtonElement
    b.onclick = () => {
      if (capturing) {
        capturing.el.classList.remove('capturing')
        capturing.el.textContent = capturing.label
      }
      capturing = {
        el: b,
        label: keyLabel(get()),
        set: (code) => {
          set(code)
          b.textContent = keyLabel(code)
          saveLook()
        }
      }
      b.classList.add('capturing')
      b.textContent = '…'
    }
    return b
  }

  // troca de botão do controle: o próximo botão apertado no controle vira o novo
  let padCapture: { el: HTMLButtonElement; label: string; release: () => void } | null = null
  const cancelPadCapture = () => {
    if (!padCapture) return
    padCapture.release()
    padCapture.el.classList.remove('capturing')
    padCapture.el.textContent = padCapture.label
    padCapture = null
  }
  function padButton(get: () => number, set: (b: number) => void, color?: string) {
    const b = h('button', { class: 'keybind', style: color ? `--c:${color}` : '' }, padLabel(get())) as HTMLButtonElement
    b.onclick = () => {
      cancelPadCapture()
      const release = padPoller.grab((btn, down) => {
        if (!down) return
        set(btn)
        save()
        padCapture!.label = padLabel(btn)
        cancelPadCapture()
      })
      padCapture = { el: b, label: padLabel(get()), release }
      b.classList.add('capturing')
      b.textContent = '…'
      if (!padPoller.connected().length) toast('Aperte um botão no controle (nenhum controle detectado ainda)')
    }
    return b
  }

  const padStatus = h('p', { class: 'small pad-status' })
  const renderPadStatus = () => {
    const pads = padPoller.connected()
    padStatus.innerHTML = ''
    if (!pads.length) {
      padStatus.className = 'small pad-status dim'
      padStatus.textContent = 'Nenhum controle detectado. Ligue o controle e aperte qualquer botão dele.'
      return
    }
    padStatus.className = 'small pad-status ok'
    for (const p of pads) {
      const name = p.id.replace(/\s*\(.*?\)\s*/g, ' ').trim() || 'Controle'
      padStatus.append(h('div', {}, `🎮 ${name}`))
      if (p.mapping !== 'standard')
        padStatus.append(
          h(
            'div',
            { class: 'warn' },
            'Este controle está num modo sem mapeamento padrão (DirectInput): os botões podem ficar trocados. Em controles 8BitDo, use o modo X-input (Xbox), ou troque os botões abaixo.'
          )
        )
    }
  }
  renderPadStatus()
  const offPadChange = padPoller.onChange(renderPadStatus)

  function slider(label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string, live = false) {
    const out = h('span', { class: 'val' }, fmt(get()))
    const input = h('input', { type: 'range', min, max, step, value: get() }) as HTMLInputElement
    input.oninput = () => {
      set(Number(input.value))
      out.textContent = fmt(Number(input.value))
      if (live) preview.update(structuredClone(cfg))
    }
    input.onchange = save
    return h('label', { class: 'setting' }, h('span', { class: 'name' }, label), input, out)
  }

  function toggle(label: string, get: () => boolean, set: (v: boolean) => void) {
    const input = h('input', { type: 'checkbox', checked: get() }) as HTMLInputElement
    input.onchange = () => {
      set(input.checked)
      save()
    }
    return h('label', { class: 'setting toggle' }, h('span', { class: 'name' }, label), input)
  }

  /** Grupo de botões de escolha única. */
  function choices<T extends string>(options: Record<T, string>, get: () => T, set: (v: T) => void, extra?: (k: T) => HTMLElement | null) {
    const box = h('div', { class: 'choices' })
    const render = () => {
      box.innerHTML = ''
      for (const k of Object.keys(options) as T[]) {
        const b = h(
          'button',
          {
            class: 'choice' + (get() === k ? ' on' : ''),
            onclick: () => {
              set(k)
              saveLook()
              render()
            }
          },
          extra?.(k) ?? '',
          options[k]
        )
        box.append(b)
      }
    }
    render()
    return box
  }

  const themeSwatch = (id: ThemeId) => {
    const t = THEMES[id]
    const c = (n: number) => '#' + n.toString(16).padStart(6, '0')
    return h('span', { class: 'swatch', style: `background:linear-gradient(135deg, ${c(t.body)} 0 45%, ${c(t.rail)} 45% 65%, ${c(t.glow)} 65%)` })
  }

  // cores das pistas
  const colorInputs = cfg.laneColors.map((col, i) => {
    const input = h('input', { type: 'color', value: col, class: 'lane-color' }) as HTMLInputElement
    input.oninput = () => {
      cfg.laneColors[i] = input.value
      preview.update(structuredClone(cfg))
    }
    input.onchange = saveLook
    return input
  })
  const setPalette = (p: string[]) => {
    p.forEach((c, i) => {
      cfg.laneColors[i] = c
      colorInputs[i].value = c
    })
    saveLook()
  }

  /** Zoom da interface: aplica ao soltar o slider (aplicar ao arrastar mexe no layout embaixo do mouse). */
  function zoomSlider() {
    const fmt = (v: number) => `${Math.round(v * 100)}%`
    const out = h('span', { class: 'val' }, fmt(cfg.uiZoom))
    const input = h('input', { type: 'range', min: 0.6, max: 1.4, step: 0.05, value: cfg.uiZoom }) as HTMLInputElement
    input.oninput = () => (out.textContent = fmt(Number(input.value)))
    input.onchange = () => {
      cfg.uiZoom = Number(input.value)
      void app.saveConfig({ ...app.config, uiZoom: cfg.uiZoom })
    }
    return h(
      'div',
      {},
      h('label', { class: 'setting' }, h('span', { class: 'name' }, 'Zoom da interface'), input, out),
      h('p', { class: 'dim small' }, 'Diminua se em tela cheia os menus e o placar ficarem grandes demais. Atalhos: Ctrl + / Ctrl − / Ctrl 0.')
    )
  }

  const offsetOut = h('span', { class: 'val' }, `${cfg.audioOffsetMs} ms`)
  const offsetInput = h('input', { type: 'range', min: -200, max: 400, step: 1, value: cfg.audioOffsetMs }) as HTMLInputElement
  offsetInput.oninput = () => {
    cfg.audioOffsetMs = Number(offsetInput.value)
    offsetOut.textContent = `${cfg.audioOffsetMs} ms`
  }
  offsetInput.onchange = save

  const wrongSelect = h(
    'select',
    {
      class: 'select',
      onchange: (e: Event) => {
        cfg.wrongPress = (e.target as HTMLSelectElement).value as WrongPressMode
        save()
      }
    },
    ...(Object.keys(WRONG_PRESS) as WrongPressMode[]).map((k) => h('option', { value: k, selected: cfg.wrongPress === k }, WRONG_PRESS[k]))
  )

  const el = h(
    'div',
    { class: 'screen settings' },
    h(
      'div',
      { class: 'toolbar' },
      h('button', { class: 'btn ghost', onclick: back }, '← Voltar'),
      h('h2', { class: 'toolbar-title' }, 'Configurações')
    ),
    h(
      'div',
      { class: 'settings-body' },
      h(
        'section',
        { class: 'look' },
        h('h3', {}, 'Aparência'),
        h(
          'div',
          { class: 'look-grid' },
          h(
            'div',
            { class: 'look-options' },
            h('div', { class: 'opt-title' }, 'Tema'),
            choices(
              Object.fromEntries(Object.entries(THEMES).map(([k, t]) => [k, t.name])) as Record<ThemeId, string>,
              () => cfg.theme,
              (v) => (cfg.theme = v),
              themeSwatch
            ),
            slider('Inclinação da pista', 0, 10, 0.5, () => cfg.highwayTilt, (v) => (cfg.highwayTilt = v), (v) => v.toFixed(1), true),
            slider('Altura dos botões', 0, 10, 0.5, () => cfg.fretHeight, (v) => (cfg.fretHeight = v), (v) => (v === 0 ? 'Embaixo' : v.toFixed(1)), true),
            h('p', { class: 'dim small' }, 'Suba os botões se, em tela cheia, eles ficarem baixos demais para enxergar bem.'),
            slider('Largura da pista', 0.6, 1.2, 0.05, () => cfg.highwayScale, (v) => (cfg.highwayScale = v), (v) => `${Math.round(v * 100)}%`, true),
            zoomSlider(),
            h('div', { class: 'opt-title' }, 'Estilo das notas'),
            choices(GEM_STYLES, () => cfg.gemStyle, (v: GemStyle) => (cfg.gemStyle = v)),
            h('div', { class: 'opt-title' }, 'Cores das pistas'),
            h('div', { class: 'row lane-colors' }, ...colorInputs),
            h(
              'div',
              { class: 'row presets' },
              ...Object.entries(LANE_PALETTES).map(([name, p]) =>
                h(
                  'button',
                  { class: 'btn ghost small palette', onclick: () => setPalette(p) },
                  h('span', { class: 'mini-pal' }, ...p.map((c) => h('i', { style: `background:${c}` }))),
                  name
                )
              )
            ),
            h('div', { class: 'opt-title' }, 'Linha ao segurar (sustain)'),
            choices(SUSTAIN_STYLES, () => cfg.sustainStyle, (v: SustainStyle) => (cfg.sustainStyle = v)),
            h('div', { class: 'opt-title' }, 'Cenário do palco'),
            choices(BACKDROP_MODES, () => cfg.backdrop, (v: BackdropMode) => (cfg.backdrop = v)),
            h('p', { class: 'dim small' }, 'A capa da música (do chart ou embutida no MP3/FLAC/M4A) atrás da pista, misturada com uma visualização que reage ao som.'),
            h('div', { class: 'opt-title' }, 'Estilo da visualização'),
            choices(VISUALIZER_STYLES, () => cfg.visualizerStyle, (v: VisualizerStyle) => (cfg.visualizerStyle = v)),
            slider('Brilho do cenário', 0.2, 1, 0.05, () => cfg.backdropBrightness, (v) => (cfg.backdropBrightness = v), (v) => `${Math.round(v * 100)}%`, true)
          ),
          h('div', { class: 'look-preview' }, preview.el, h('p', { class: 'dim small' }, 'Prévia ao vivo'))
        )
      ),
      h(
        'section',
        {},
        h('h3', {}, 'Teclas'),
        h('p', { class: 'dim small' }, 'Clique em uma tecla e pressione a nova tecla desejada.'),
        h(
          'div',
          { class: 'lanes-keys' },
          ...cfg.keys.lanes.map((_, i) => keyButton(() => cfg.keys.lanes[i], (c) => (cfg.keys.lanes[i] = c), cfg.laneColors[i]))
        ),
        h(
          'div',
          { class: 'row' },
          h('span', { class: 'name' }, 'Modo Especial'),
          keyButton(() => cfg.keys.starPower, (c) => (cfg.keys.starPower = c)),
          h('span', { class: 'name' }, 'Pausar'),
          keyButton(() => cfg.keys.pause, (c) => (cfg.keys.pause = c))
        ),
        h(
          'div',
          { class: 'row presets' },
          h('span', { class: 'dim small' }, 'Predefinições:'),
          ...(
            [
              ['A S J K L', ['KeyA', 'KeyS', 'KeyJ', 'KeyK', 'KeyL']],
              ['1 2 3 4 5', ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5']],
              ['F1 – F5', ['F1', 'F2', 'F3', 'F4', 'F5']],
              ['A S D F G', ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG']]
            ] as [string, AppConfig['keys']['lanes']][]
          ).map(([name, lanes]) =>
            h(
              'button',
              {
                class: 'btn ghost small',
                onclick: () => {
                  cfg.keys.lanes = [...lanes]
                  save()
                  app.show(settingsScreenAfterSave())
                }
              },
              name
            )
          )
        )
      ),
      h(
        'section',
        {},
        h('h3', {}, 'Controle'),
        padStatus,
        h('p', { class: 'dim small' }, 'Clique em um botão e aperte o novo botão no controle. Os nomes seguem o controle de Xbox (A = botão de baixo, B = direita, X = esquerda, Y = cima).'),
        h(
          'div',
          { class: 'lanes-keys' },
          ...cfg.pad.lanes.map((_, i) => padButton(() => cfg.pad.lanes[i], (b) => (cfg.pad.lanes[i] = b), cfg.laneColors[i]))
        ),
        h(
          'div',
          { class: 'row' },
          h('span', { class: 'name' }, 'Modo Especial'),
          padButton(() => cfg.pad.starPower, (b) => (cfg.pad.starPower = b)),
          h('span', { class: 'name' }, 'Pausar'),
          padButton(() => cfg.pad.pause, (b) => (cfg.pad.pause = b))
        ),
        h(
          'div',
          { class: 'row presets' },
          h('span', { class: 'dim small' }, 'Predefinições:'),
          ...(
            [
              ['Guitar Hero no controle (LT LB RB RT A)', PAD_GH_LAYOUT],
              ['Guitarra de Guitar Hero / Rock Band', PAD_GUITAR_LAYOUT]
            ] as const
          ).map(([name, layout]) =>
            h(
              'button',
              {
                class: 'btn ghost small',
                onclick: () => {
                  cfg.pad = structuredClone(layout) as AppConfig['pad']
                  save()
                  app.show(settingsScreenAfterSave())
                }
              },
              name
            )
          )
        ),
        h('p', { class: 'dim small' }, 'Nos menus: direcional ou analógico para andar, A para confirmar, B para voltar.')
      ),
      h(
        'section',
        {},
        h('h3', {}, 'Jogo'),
        slider('Velocidade das notas', 1, 10, 0.5, () => cfg.noteSpeed, (v) => (cfg.noteSpeed = v), (v) => v.toFixed(1), true),
        h('label', { class: 'setting wide' }, h('span', { class: 'name' }, 'Tecla errada / cedo'), wrongSelect),
        h('p', { class: 'dim small' }, 'O que acontece ao apertar uma pista sem nota ou antes da hora. "Ignorar" é o mais tranquilo: só perde vida quem deixa a nota passar.'),
        toggle('Assistência de tempo', () => cfg.timingAssist, (v) => (cfg.timingAssist = v)),
        h(
          'p',
          { class: 'dim small' },
          'Desligada (padrão): só vale Perfeito (±35 ms) e Ótimo (±70 ms); apertar a pista da nota cedo demais é erro, e atrasado também. Ligada: janela maior com "Bom" (±110 ms) e apertar cedo não erra.'
        ),
        toggle('Silenciar guitarra ao errar', () => cfg.muteGuitarOnMiss, (v) => (cfg.muteGuitarOnMiss = v)),
        h(
          'p',
          { class: 'dim small' },
          'Ligado: ao errar, a guitarra da música some até você acertar de novo (só em músicas com a guitarra em faixa separada). Desligado: a música continua normal e toca um som de erro.'
        ),
        toggle('Mostrar Perfeito / Ótimo', () => cfg.showJudgement, (v) => (cfg.showJudgement = v)),
        toggle('Modo sem falha', () => cfg.noFail, (v) => (cfg.noFail = v)),
        toggle('Mostrar FPS', () => cfg.showFps, (v) => (cfg.showFps = v))
      ),
      h(
        'section',
        {},
        h('h3', {}, 'Áudio'),
        slider('Volume da música', 0, 1, 0.05, () => cfg.musicVolume, (v) => (cfg.musicVolume = v), (v) => `${Math.round(v * 100)}%`),
        slider('Volume dos efeitos', 0, 1, 0.05, () => cfg.sfxVolume, (v) => (cfg.sfxVolume = v), (v) => `${Math.round(v * 100)}%`),
        h('label', { class: 'setting' }, h('span', { class: 'name' }, 'Atraso de áudio'), offsetInput, offsetOut),
        h('p', { class: 'dim small' }, 'Se você sente que acerta "atrasado", aumente o atraso. Fones Bluetooth costumam precisar de 150–250 ms.'),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn primary', onclick: () => void import('./calibration').then((m) => app.show(m.calibrationScreen())) }, 'Calibrar automaticamente'),
          h('button', { class: 'btn ghost', onclick: () => void window.cranko.toggleFullscreen() }, 'Alternar tela cheia (F11)'),
          h(
            'button',
            {
              class: 'btn ghost',
              onclick: () => {
                Object.assign(cfg, structuredClone(DEFAULT_CONFIG))
                save()
                toast('Configurações restauradas')
                app.show(settingsScreenAfterSave())
              }
            },
            'Restaurar padrão'
          )
        )
      ),
      updates.el
    )
  )

  function settingsScreenAfterSave(): Screen {
    // recria a tela com a config já salva
    app.config = structuredClone(cfg)
    return settingsScreen()
  }

  function back() {
    save()
    void import('./menu').then((m) => app.show(m.menuScreen()))
  }

  const onKey = (e: KeyboardEvent) => {
    if (padCapture && e.code === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancelPadCapture()
      return
    }
    if (capturing) {
      e.preventDefault()
      e.stopPropagation()
      if (e.code !== 'Escape') capturing.set(e.code)
      else capturing.el.textContent = capturing.label
      capturing.el.classList.remove('capturing')
      capturing = null
      return
    }
    if (e.code === 'Escape') back()
  }
  window.addEventListener('keydown', onKey, true)
  return {
    el,
    dispose: () => {
      window.removeEventListener('keydown', onKey, true)
      updates.dispose()
      cancelPadCapture()
      offPadChange()
      preview.dispose()
    }
  }
}
