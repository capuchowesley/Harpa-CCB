# Harpa — arquitetura

O app agora é só de harpa (DigitaHinos Harpa); o arranjador continua compatível com piano (`arranger.js` inalterado para quem usar sem opções de harpa).

## Arquivos
| arquivo | papel |
|---|---|
| `harp.js` | motor (Node + navegador): modelos de harpa, grafia, planejador de alavancas/pedais, digitação 1-4, linha do tempo |
| `harpview.js` | harpa animada em SVG (no lugar do teclado) |
| `arranger.js` | ganhou 4 opções retrocompatíveis: `bassLo`, `maxFinger`, `fingerFn`, `lhFing` |
| `sheet.js` | grafia real das notas, pílulas de troca entre as pautas, diagrama de pedais, ajuste inicial |
| `audio.js` | vozes sintetizadas `harpa` e `harpa_celta` + `Player.recentAt()` |
| `app.js` | seleção de instrumento/modelo, painel **Cordas** (tom ideal, ajuste inicial, lista de trocas) |
| `tests/harp.test.js` | `node tests/harp.test.js` |

## Fluxo
```
Arranger.arrangeFor(hino, T, opções de harpa)   mesmos arranjos do piano (arpejos fácil/difícil, acordes)
  └─ HarpEngine.plan(arr)                        grafia → corda → trocas → resets → arr.harp
       └─ HarpEngine.arrange()                   testa 12 tons e escolhe o de menor custo (ou usa o tom pedido)
HarpEngine.timeline(passes)  →  stateAt(passe, tick) · upcoming(passe, tick, janela)   (alimenta a harpa animada)
```

## Modelo de estado
* **Alavancas**: cada corda (letra+oitava) tem 2 estados (solta / elevada +1 semitom). Afinação **Mi♭** (Mi♭ Fá Sol Lá♭ Si♭ Dó Ré) cobre Mi♭…Mi; afinação **Dó** só cobre tons com ♯.
* **Pedais**: cada letra tem 3 estados (♭ ♮ ♯) para todas as oitavas. Pé esquerdo: Ré Dó Si · direito: Mi Fá Sol Lá.
* Estado = `Int8Array` do acidente atual (-1, 0, +1).
* Edite extensões/modelos em `PRESETS` (`harp.js`).

## Algoritmo (resumo)
1. **Grafia**: raiz do acorde pela linha das quintas (mais perto do tom); notas do acorde por terças empilhadas (ex.: Sol♯ em Mi7); notas de passagem cromáticas seguem a direção melódica.
2. **Opções físicas por nota**: cada altura vira 1–2 cordas possíveis (ex.: Ré♯ = corda Ré elevada **ou** Mi♭ solta; na harpa de pedais também Fá♭, Mi♯…).
3. **Alavancas**: guloso por corda com olhar adiante (3 usos) e custo de grafia.
   **Pedais**: busca em feixe (36 estados) sobre os passos de tempo; custo = trocas + 2 trocas no mesmo pé + troca com corda ainda soando + grafia pouco usual. Mesma letra com dois acidentes ao mesmo tempo ⇒ a nota de menor prioridade (melodia > baixo > acompanhamento > adorno) é omitida e sinalizada.
4. **Ajuste inicial** (`preset`): o que só aparece alterado no 1º uso vira pré-ajuste, não troca.
5. **Quando trocar**: janela entre o fim da última nota naquela corda/letra e a nota nova; escolhe o instante com menos atividade das mãos (alavancas) a ~1 tempo da nota. `hard` = sem janela, ou as duas mãos ocupadas.
6. **Estrofes e finais**: o planejamento segue a sequência real de execução (`PianoAudio.buildSequence`); onde há salto (próxima estrofe, repetição) gera avisos `↺` que restauram o ajuste. Avisos só moram no compasso anterior se este for *sempre* seguido pelo compasso da nota.
7. **Digitação 1-4 (orientação de harpa, inverso do piano)**: nas duas mãos o **polegar toca a nota mais aguda** da posição (os agudos ficam junto ao peito) e o anular a mais grave. Subir na altura = número do dedo **diminui** (4→3→2→1); ao subir os dedos passam **por baixo** do polegar (1→4/3) e ao descer o polegar passa **por cima** (4/3→1). DP (Viterbi) em distância de **cordas** (não semitons); picos melódicos preferem o polegar; saltos reposicionam a mão. Mão esquerda: arpejo `4-3-2-1` (raiz→10ª), acorde `4-2-1` / `4-3-1`. Adornos (`arranger.js`, opção `thumbHigh`) seguem a mesma orientação.
8. **Harpa animada**: cada mão é desenhada com os 4 dedos em ordem 4·3·2·1 do grave para o agudo, o polegar destacado ("polegar") do lado agudo, seta apontando para o agudo e legenda esquemática no cabeçalho. Dedos que ainda não tocaram são estimados (tracejado).

## Partitura (regras de desenho)
* Avisos: pílulas entre as pautas (`Y_CUE`), no instante calculado, fio tracejado até a nota. `▲` sobe · `▼` desce · `↺` restaurar · `!` difícil · bolinha D/E = mão livre.
* Pedais: diagrama Ré Dó Si | Mi Fá Sol Lá (♭ em cima · ♮ no meio · ♯ embaixo) em `Y_PED`, sem sobreposição.
* Ajuste inicial: linha sob o título (alavancas) ou diagrama "início" (pedais).
* Nomes: cifra (F♯) ou solfejo (Fá♯) em Ajustes.

## Verificação
`HarpEngine.verify(arr, hino)` reproduz toda a execução aplicando os avisos e confere cada nota. 480 hinos × 5 harpas × níveis/adornos: 0 erros.
