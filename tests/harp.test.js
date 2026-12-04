/* Teste do motor de harpa:  node tests/harp.test.js
 * Para cada hino e cada harpa, "toca" a execução inteira (todas as estrofes, repetições e finais),
 * aplica os avisos de alavanca/pedal na ordem e confere se a corda está no estado certo em CADA nota. */
const H = require('../harp.js'), d = require('../hinos.json');
const combos = [
  ['lever-eb-34', 'arp1', 'none'], ['lever-eb-22', 'arp2', 'moderado'], ['lever-c-34', 'arp1', 'none'],
  ['lever-c-22', 'acordes', 'none'], ['pedal-47', 'arp1', 'none'], ['pedal-47', 'arp2', 'moderado']
];
let fail = 0, n = 0;
for (const [id, level, orn] of combos) for (const h of d.hinos) {
  const arr = H.arrange(h, { harp: id, mode: 'facil', level, orn });
  const errs = H.verify(arr, h, 'all'); n++;
  const bad = arr.events.filter(e => e.fin < 1 || e.fin > 4).length;
  if (errs.length || bad || arr.harp.stats.unplayable) { fail++; console.log('FALHA', id, level, orn, 'hino', h.n, errs[0] || '', 'dedos fora de 1-4:', bad); }
}
console.log(fail ? fail + ' falha(s) em ' + n : 'OK — ' + n + ' arranjos verificados, 0 erros');
process.exit(fail ? 1 : 0);
