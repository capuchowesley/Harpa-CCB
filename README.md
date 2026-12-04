# DigitaHinos Harpa (PWA)

Aplicativo instalável (PWA) para **executar os 480 hinos do Hinário nº 5 na harpa** — de alavancas (Mi♭ ou Dó) ou de concerto (pedais). Funciona offline depois da primeira abertura.

- **Em cima:** partitura 16:9 (ideal para YouTube) com pauta dupla, cifras, letra, **digitação 1-4** (vermelho = mão direita, azul = esquerda) e **avisos de troca de alavanca/pedal** entre as pautas (diagrama dos 7 pedais na harpa de concerto).
- **Embaixo:** **harpa animada** — cada corda mostra a nota atual, alavancas/pedais se movem, a próxima troca é avisada antes, e as cordas vibram na cor da mão que toca.
- **Painel "Cordas":** ajuste inicial, comparação dos 12 tons para a sua harpa e lista de trocas.
- Níveis de acompanhamento: acordes, arpejo simples e arpejo avançado. Tom fácil / original / manual. PDF com partitura e letra.

Arquitetura do motor de harpa: veja `HARPA.md`. Teste: `node tests/harp.test.js`.

## Publicar (GitHub Pages)
Envie todos os arquivos desta pasta para a raiz do repositório e ative **Settings → Pages → Deploy from a branch → main / (root)**.
Ao publicar uma nova versão, aumente `VERSION` em `sw.js` para forçar a atualização nos aparelhos.

## Arquivos
| arquivo | função |
|---|---|
| `index.html`, `app.css`, `app.js` | interface e fluxo do app |
| `harp.js` | motor da harpa (grafia, alavancas/pedais, digitação, linha do tempo) |
| `harpview.js` | harpa animada |
| `arranger.js` | arranjo (melodia + acompanhamento) |
| `sheet.js`, `vexflow.js` | partitura |
| `audio.js` | som de harpa sintetizado e reprodução sincronizada |
| `pdf.js` | exportação em PDF |
| `hinos.json` | os 480 hinos |
| `sw.js`, `manifest.webmanifest`, `icon*.png`, `apple-touch-icon.png`, `favicon-32.png`, `icon.svg` | PWA e ícones |
