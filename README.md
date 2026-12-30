# CrankoGuitar

Jogo de ritmo de guitarra 2D para desktop (estilo Guitar Hero / Guitar Flash), feito com Electron + TypeScript + PixiJS.

## Rodar

```bash
npm install
npm run dev        # modo desenvolvimento (hot reload)
npm test           # testes (parsers, julgamento, gerador automático)
npm run dist       # gera o instalador e o .exe portátil em release/
```

## Músicas

Biblioteca: `Documentos/CrankoGuitar/Songs` (botão **Abrir pasta** na seleção de músicas).

Na biblioteca as músicas ficam agrupadas por banda: clique na banda para abrir ou fechar.

- **Suas músicas (MP3, OGG, OPUS, WAV, FLAC, M4A)**: importe pelo botão ou arraste para a tela. As notas são geradas automaticamente na primeira vez que você joga (alguns segundos) e ficam em cache ao lado do arquivo (`*.cranko.json`). Use **Regerar notas** para refazer.
- **Charts do Clone Hero**: pastas com `song.ini` + `notes.chart`/`notes.mid` + áudio, ou arquivos `.sng`.
- **Baixar músicas**: busca no Chorus Encore (charts feitos à mão pela comunidade) e baixa direto para a biblioteca. Ao filtrar **Só da banda**, as músicas vêm separadas por álbum. Se o nome da banda estiver escrito errado, o app procura o certo (usa a busca pública do Deezer).

## Atualizações

Quando sai um release novo no GitHub, aparece **Atualizar** no menu principal: o app baixa, instala e reabre sozinho. Também dá para procurar em **Configurações → Atualizações**. O `.exe` portátil só avisa e abre a página de download.

## Controles

| Ação | Tecla padrão | Controle (padrão Guitar Hero) |
| --- | --- | --- |
| Pistas (verde → laranja) | `A` `S` `J` `K` `L` | `LT` `LB` `RB` `RT` `A` |
| Modo Especial | `Espaço` | `Y` |
| Pausar | `Esc` | `Start` |
| Tela cheia | `F11` | |

Controles de Xbox e compatíveis (8BitDo no modo X-input, por exemplo) funcionam direto; nos menus, direcional/analógico anda, `A` confirma e `B` volta. Há também uma predefinição para guitarras de Guitar Hero / Rock Band ligadas no PC.

Tudo reconfigurável em **Configurações**. Se sentir que acerta "atrasado", use **Calibrar automaticamente**.

Apertar uma pista sem nota (ou antes da hora) não tira vida nem combo por padrão; dá para deixar mais rígido em **Configurações → Jogo → Tecla errada / cedo**.

## Aparência

Em **Configurações → Aparência**, com prévia ao vivo:

- **Tema**: Neon Roxo, Palco Clássico, Oceano, Inferno, Matrix, Synthwave (muda a pista e a interface).
- **Inclinação da pista**: de quase reta (0) a bem inclinada (10).
- **Estilo das notas**: Clássico, Chapado, Anel neon, Quadrado, Diamante.
- **Cores das pistas**: escolha livre por pista ou paletas prontas.
- **Linha ao segurar (sustain)**: Ondulada, Sólida, Elétrica, Neon brilhante, Pulsante.

## Como funciona a sincronização

O tempo do jogo vem do relógio de saída do áudio (`AudioContext.getOutputTimestamp`), não do frame. Cada nota é desenhada em `y = f(nota.tempo − tempoDaMúsica)`, e cada tecla é julgada pelo `timeStamp` exato do evento convertido para o mesmo relógio. Janelas: Perfeito ±35 ms, Ótimo ±70 ms, Bom ±110 ms.

## Estrutura

- `src/main` — processo principal: biblioteca, importação, extração de `.sng`, API do Encore, configurações/recordes.
- `src/renderer/src/core` — relógio de áudio, entrada e julgamento/pontuação.
- `src/renderer/src/chart` — modelo, mapa de tempo e parsers `.chart`/`.mid`.
- `src/renderer/src/autogen` — gerador automático (fluxo espectral, BPM, rastreamento de batidas, pistas por registro).
- `src/renderer/src/game` — pista (PixiJS), temas/texturas, cena de jogo e carregamento.
- `src/renderer/src/ui` — telas (menu, seleção, Encore, configurações, calibração, resultados).
