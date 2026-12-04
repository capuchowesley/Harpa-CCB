/* harp.js — motor de HARPA: afinação, grafia das notas, avisos de alavancas/pedais,
 * digitação 1-4 e linha do tempo de estado (para a harpa animada e para a partitura).
 * Funciona no navegador (window.HarpEngine) e no Node (module.exports).
 *
 * VISÃO GERAL (como as peças se encaixam)
 *   Arranger.arrangeFor()  → eventos (soprano + acompanhamento), iguais aos do piano
 *   HarpEngine.plan()      → para cada nota decide a CORDA e a GRAFIA (ex.: Fá♯ ou Sol♭), calcula
 *                            o ajuste inicial e as TROCAS (cues) de alavanca/pedal, e os "resets"
 *                            necessários para repetir a estrofe
 *   HarpEngine.arrange()   → escolhe o melhor tom para a harpa escolhida (ou usa o tom pedido)
 *   timeline(seq)          → estado das alavancas/pedais em qualquer instante da execução
 *
 * MODELO DE ESTADO
 *   Harpa de alavancas: cada CORDA (letra + oitava) tem 2 estados: "base" e "elevada" (+1 semitom).
 *       Afinação Mi♭ : Mi♭ Fá Sol Lá♭ Si♭ Dó Ré  (alavanca levanta cada corda 1 semitom)
 *       Afinação Dó  : Dó Ré Mi Fá Sol Lá Si     (só dá para subir: tons com ♯)
 *   Harpa de pedais: cada LETRA (Dó…Si) tem 3 estados (♭ ♮ ♯) e vale para TODAS as oitavas.
 *       Pedais: Ré Dó Si (pé esquerdo) | Mi Fá Sol Lá (pé direito).
 *   O estado é guardado como "acidente atual" (-1, 0, +1) em Int8Array.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./arranger.js'), require('./audio.js'));
  else root.HarpEngine = factory(root.Arranger, root.PianoAudio);
})(typeof self !== 'undefined' ? self : this, function (Arranger, PianoAudio) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* 1. Constantes                                                       */
  /* ------------------------------------------------------------------ */
  var NAT = [0, 2, 4, 5, 7, 9, 11];                    // classe de altura de Dó Ré Mi Fá Sol Lá Si
  var LET = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  var PTN = ['Dó', 'Ré', 'Mi', 'Fá', 'Sol', 'Lá', 'Si'];
  var LOFN = [0, 2, 4, -1, 1, 3, 5];                   // posição de cada letra na "linha das quintas"
  var SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];             // Fá Dó Sol Ré Lá Mi Si
  var FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];              // Si Mi Lá Ré Sol Dó Fá
  var ACC_SYM = { '-1': '♭', '0': '♮', '1': '♯' };
  var DEG = [[1, 3, 5], [1, 3, 5], [1, 3, 5, 7], [1, 3, 5, 7], [1, 3, 5, 7], [1, 3, 5], [1, 3, 5, 7], [1, 3, 5, 7], [1, 3, 5], [1, 4, 5], [1, 3, 5, 6]];
  var PEDAL_ORDER = [1, 0, 6, 2, 3, 4, 5];             // ordem física dos pedais: Ré Dó Si | Mi Fá Sol Lá
  var ROLE_PRI = { mel: 3, bass: 2, acc: 1, orn: 0 };
  var BEAM = 36;

  function mod(a, n) { return ((a % n) + n) % n; }
  function sidxOf(oct, L) { return oct * 7 + L; }
  function lofOf(L, acc) { return LOFN[L] + 7 * acc; }

  /* ------------------------------------------------------------------ */
  /* 2. Modelos de harpa                                                  */
  /*    lo/hi = índice diatônico da corda (oitava*7 + letra).             */
  /*    Edite aqui para o seu modelo (nº de cordas / extensão).           */
  /* ------------------------------------------------------------------ */
  var PRESETS = {
    'lever-eb-34': { kind: 'lever', tuning: 'eb', lo: sidxOf(2, 0), hi: sidxOf(6, 5), label: 'Harpa de alavancas · 34 cordas · Mi♭', short: 'Alavancas 34 · Mi♭', range: 'Dó2–Lá6' },
    'lever-eb-22': { kind: 'lever', tuning: 'eb', lo: sidxOf(3, 0), hi: sidxOf(6, 0), label: 'Harpa de alavancas · 22 cordas · Mi♭', short: 'Alavancas 22 · Mi♭', range: 'Dó3–Dó6' },
    'lever-c-34': { kind: 'lever', tuning: 'c', lo: sidxOf(2, 0), hi: sidxOf(6, 5), label: 'Harpa de alavancas · 34 cordas · Dó', short: 'Alavancas 34 · Dó', range: 'Dó2–Lá6' },
    'lever-c-22': { kind: 'lever', tuning: 'c', lo: sidxOf(3, 0), hi: sidxOf(6, 0), label: 'Harpa de alavancas · 22 cordas · Dó', short: 'Alavancas 22 · Dó', range: 'Dó3–Dó6' },
    'pedal-47': { kind: 'pedal', tuning: 'cb', lo: sidxOf(1, 0), hi: sidxOf(7, 4), label: 'Harpa de concerto · 47 cordas · pedais', short: 'Concerto 47 · pedais', range: 'Dó1–Sol7' }
  };
  var PRESET_IDS = ['lever-eb-34', 'lever-eb-22', 'lever-c-34', 'lever-c-22', 'pedal-47'];
  var EB_BASE = [0, 0, -1, 0, 0, -1, -1];              // acidente "solto" de cada letra na afinação Mi♭

  function buildOpt(allowed) {
    var opt = [], pc, L, k;
    for (pc = 0; pc < 12; pc++) opt.push([]);
    for (L = 0; L < 7; L++) for (k = 0; k < allowed[L].length; k++) opt[mod(NAT[L] + allowed[L][k], 12)].push({ L: L, acc: allowed[L][k] });
    opt.forEach(function (a) { a.sort(function (x, y) { return Math.abs(x.acc) - Math.abs(y.acc); }); });
    return opt;
  }

  function resolveCfg(x) {
    var id = typeof x === 'string' ? x : (x && x.id) || 'lever-eb-34';
    var p = PRESETS[id] || PRESETS['lever-eb-34'];
    var cfg = { id: PRESETS[id] ? id : 'lever-eb-34', kind: p.kind, tuning: p.tuning, lo: p.lo, hi: p.hi, label: p.label, short: p.short, range: p.range };
    if (x && typeof x === 'object') ['lo', 'hi'].forEach(function (k) { if (x[k] != null) cfg[k] = x[k]; });
    var L, allowed = [], base = [];
    for (L = 0; L < 7; L++) {
      if (cfg.kind === 'pedal') { allowed.push([-1, 0, 1]); base.push(-1); }
      else if (cfg.tuning === 'eb') { allowed.push([EB_BASE[L], EB_BASE[L] + 1]); base.push(EB_BASE[L]); }
      else { allowed.push([0, 1]); base.push(0); }
    }
    cfg.allowed = allowed; cfg.base = base; cfg.opt = buildOpt(allowed);
    cfg.nStr = cfg.hi - cfg.lo + 1;
    cfg.loMidi = 12 * (Math.floor(cfg.lo / 7) + 1) + NAT[cfg.lo % 7] + allowed[cfg.lo % 7][0];
    cfg.hiMidi = 12 * (Math.floor(cfg.hi / 7) + 1) + NAT[cfg.hi % 7] + allowed[cfg.hi % 7][allowed[cfg.hi % 7].length - 1];
    cfg.bassLo = Math.max(33, 12 * (Math.floor(cfg.lo / 7) + 1) + NAT[cfg.lo % 7]);   // raiz do baixo: entre bassLo e bassLo+11
    cfg.voice = cfg.kind === 'pedal' ? 'harpa' : 'harpa_celta';
    cfg.fingers = 4;
    return cfg;
  }

  /* ------------------------------------------------------------------ */
  /* 3. Armadura e grafia das notas                                       */
  /* ------------------------------------------------------------------ */
  function keyAcc(fifths) {
    var a = [0, 0, 0, 0, 0, 0, 0], i;
    if (fifths > 0) for (i = 0; i < Math.min(7, fifths); i++) a[SHARP_ORDER[i]] = 1;
    else for (i = 0; i < Math.min(7, -fifths); i++) a[FLAT_ORDER[i]] = -1;
    return a;
  }
  function keyLof(fifths) { return fifths; }            // a tônica maior está em "fifths" na linha das quintas

  // opções de grafia (letra, acidente de -1 a +1) de uma classe de altura, sem restrição de instrumento
  var FREE = (function () {
    var t = [], pc, L, a;
    for (pc = 0; pc < 12; pc++) t.push([]);
    for (L = 0; L < 7; L++) for (a = -1; a <= 1; a++) t[mod(NAT[L] + a, 12)].push({ L: L, acc: a });
    return t;
  })();

  function bestFree(pc, center, bias) {
    var best = null, bc = 1e9;
    FREE[pc].forEach(function (o) {
      var c = Math.abs(lofOf(o.L, o.acc) - center) + (o.acc === 0 ? -0.2 : 0);
      if (bias) c -= bias * (o.acc > 0 ? 1 : (o.acc < 0 ? -1 : 0)) * 1;
      if (center >= 0 && o.acc > 0) c -= 0.01; else if (center < 0 && o.acc < 0) c -= 0.01;
      if (c < bc) { bc = c; best = o; }
    });
    return best;
  }

  // grafia de cada nota do acorde, empilhando terças a partir da raiz
  function spellChord(c, kLof) {
    var rootSp = bestFree(c.root, kLof, 0), map = {}, j;
    map[c.root] = rootSp;
    for (j = 1; j < c.pcs.length; j++) {
      var pc = c.pcs[j], deg = DEG[c.qi][j];
      var L = (rootSp.L + deg - 1) % 7;
      var diff = mod(pc - NAT[L] + 6, 12) - 6;
      if (Math.abs(diff) <= 1) { if (!map[pc]) map[pc] = { L: L, acc: diff }; }
      else if (!map[pc]) map[pc] = bestFree(pc, lofOf(rootSp.L, rootSp.acc), 0);
    }
    return map;
  }

  /* ------------------------------------------------------------------ */
  /* 4. Estado (alavancas / pedais)                                       */
  /* ------------------------------------------------------------------ */
  function newState(cfg) { return new Int8Array(cfg.kind === 'pedal' ? 7 : cfg.nStr); }
  function copyState(s) { return new Int8Array(s); }
  function sget(cfg, s, key) { return cfg.kind === 'pedal' ? s[key] : s[key - cfg.lo]; }
  function sset(cfg, s, key, v) { if (cfg.kind === 'pedal') s[key] = v; else s[key - cfg.lo] = v; }
  function keyLetter(cfg, key) { return cfg.kind === 'pedal' ? key : key % 7; }
  function keyOct(cfg, key) { return cfg.kind === 'pedal' ? null : Math.floor(key / 7); }

  // ajuste "de armadura": o que a harpa teria ao afinar para o tom do hino
  function keyState(cfg, fifths) {
    var ka = keyAcc(fifths), s = newState(cfg), bad = [], i, L;
    function fit(L) {
      var al = cfg.allowed[L], v = ka[L];
      if (al.indexOf(v) >= 0) return v;
      return v < al[0] ? al[0] : al[al.length - 1];
    }
    if (cfg.kind === 'pedal') { for (L = 0; L < 7; L++) s[L] = ka[L]; }
    else for (i = 0; i < cfg.nStr; i++) { L = (cfg.lo + i) % 7; s[i] = fit(L); }
    for (L = 0; L < 7; L++) if (cfg.allowed[L].indexOf(ka[L]) < 0) bad.push(L);
    return { state: s, infeasible: bad };
  }

  /* ------------------------------------------------------------------ */
  /* 5. Digitação de harpa (1 = polegar … 4 = anular)                     */
  /* ------------------------------------------------------------------ */
  /* Na harpa o polegar (1) toca a nota MAIS AGUDA da posição, nas duas mãos (os agudos ficam junto ao peito);
   * o anular (4) toca a mais grave. Logo, SUBIR na altura = número do dedo DIMINUI (4→3→2→1),
   * ao subir os dedos passam POR BAIXO do polegar (1→4) e ao descer o polegar passa POR CIMA (4→1). */
  var HMAX = [0, 3, 5, 8];                               // distância máxima (em cordas) entre dedos vizinhos, a 2 e a 3 de distância
  function hPairCost(s0, f0, s1, f1) {
    var d = s1 - s0, ad = Math.abs(d), fd = f1 - f0, afd = Math.abs(fd), c = 0;
    if (d === 0) return f0 === f1 ? 0 : 1.1;
    if (fd === 0) return ad <= 1 ? 3.0 : 0.9 + 0.35 * ad;                    // mesma posição: a mão se desloca
    if ((d > 0) === (fd < 0)) {                                              // sentido natural: mais agudo = dedo menor
      var ideal = Math.min(3, Math.max(1, Math.ceil(ad / 2)));
      var maxsp = HMAX[afd] + ((f0 === 1 || f1 === 1) ? 1 : 0);
      if (ad > maxsp) c += 1.4 + 0.5 * (ad - maxsp);
      if (ad < afd) c += 0.9 * (afd - ad);
      c += 0.4 * Math.abs(afd - ideal);
      return c;
    }
    if (d > 0) {                                                             // subindo com dedo "maior": passa por baixo do polegar (1→4, 1→3)
      if (f0 === 1 && f1 >= 3) return 0.9 + (f1 === 3 ? 0.25 : 0) + 0.6 * Math.max(0, ad - 2);
      if (f0 === 1) return 2.4 + 0.6 * Math.max(0, ad - 2);
      return 3.0 + 0.3 * ad;
    }
    if (f1 === 1 && f0 >= 3) return 1.0 + (f0 === 3 ? 0.25 : 0) + 0.5 * Math.max(0, ad - 2);     // descendo: polegar por cima (4→1, 3→1)
    if (f1 === 1) return 2.2 + 0.5 * Math.max(0, ad - 2);
    return 3.0 + 0.3 * ad;
  }
  function hStateCost(f) { return f === 4 ? 0.3 : (f === 1 ? 0.1 : 0); }

  function harpFingerLine(idx, cons) {
    var n = idx.length, INF = 1e9, i, f, g;
    if (!n) return [];
    var cost = [], back = [];
    for (i = 0; i < n; i++) { cost.push([INF, INF, INF, INF, INF]); back.push([0, 0, 0, 0, 0]); }
    // restrições dos adornos viram penalidade (com 4 dedos, às vezes não dá para cumprir todas)
    function viol(i, f) { var c = cons && cons[i]; return c && ((c.min != null && f < c.min) || (c.max != null && f > c.max)) ? 40 : 0; }
    // "99% das vezes o polegar toca a nota mais aguda de uma passagem": picos melódicos preferem o dedo 1
    function peak(i, f) { return i > 0 && i < n - 1 && idx[i] > idx[i - 1] && idx[i] > idx[i + 1] ? (f === 1 ? -0.15 : 0.7) : 0; }
    for (f = 1; f <= 4; f++) cost[0][f] = hStateCost(f) + viol(0, f) + peak(0, f);
    for (i = 1; i < n; i++) {
      for (f = 1; f <= 4; f++) {
        var best = INF, bg = 1;
        for (g = 1; g <= 4; g++) {
          var v = cost[i - 1][g] + hPairCost(idx[i - 1], g, idx[i], f);
          if (v < best) { best = v; bg = g; }
        }
        cost[i][f] = best + hStateCost(f) + viol(i, f) + peak(i, f); back[i][f] = bg;
      }
    }
    var bf = 1, bv = INF;
    for (f = 1; f <= 4; f++) if (cost[n - 1][f] < bv) { bv = cost[n - 1][f]; bf = f; }
    var out = new Array(n);
    for (i = n - 1; i >= 0; i--) { out[i] = bf; bf = back[i][bf]; }
    return out;
  }

  // altura MIDI → índice de corda aproximado (grafia padrão do tom): suficiente para medir distâncias entre dedos
  function defaultStringIdx(midi, fifths) {
    var pc = mod(midi, 12), ka = keyAcc(fifths), L, best = null;
    for (L = 0; L < 7; L++) if (mod(NAT[L] + ka[L], 12) === pc) { best = { L: L, acc: ka[L] }; break; }
    if (!best) best = bestFree(pc, fifths, 0);
    var oct = (midi - NAT[best.L] - best.acc) / 12 - 1;
    return sidxOf(oct, best.L);
  }
  function makeFingerFn() {
    return function (midis, cons, fifths) {
      return harpFingerLine(midis.map(function (m) { return defaultStringIdx(m, fifths || 0); }), cons);
    };
  }

  /* ------------------------------------------------------------------ */
  /* 6. Planejador                                                        */
  /* ------------------------------------------------------------------ */
  function eventOptions(cfg, e) {
    var pc = mod(e.midi, 12), out = [];
    cfg.opt[pc].forEach(function (o) {
      var oct = (e.midi - NAT[o.L] - o.acc) / 12 - 1;
      if (oct !== Math.floor(oct)) return;
      var sidx = sidxOf(oct, o.L);
      if (sidx < cfg.lo || sidx > cfg.hi) return;
      out.push({ L: o.L, acc: o.acc, oct: oct, sidx: sidx, key: cfg.kind === 'pedal' ? o.L : sidx });
    });
    return out;
  }

  function prepare(arr, h, cfg) {
    var ev = arr.events, minfo = arr.minfo, kLof = keyLof(arr.fifths), ka = keyAcc(arr.fifths), i;
    function mOf(t) {
      var lo = 0, hi = minfo.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (minfo[mid].t0 <= t + 0.5) lo = mid; else hi = mid - 1; }
      return lo;
    }
    var keySp = {};
    for (i = 0; i < 7; i++) keySp[mod(NAT[i] + ka[i], 12)] = { L: i, acc: ka[i] };
    var chSp = arr.chords.map(function (c) { return spellChord(c, kLof); });
    var melList = ev.filter(function (e) { return e.role === 'mel' || e.role === 'orn'; }).sort(function (a, b) { return a.pt - b.pt; });
    var nb = new Map();
    melList.forEach(function (e, k) { nb.set(e, { prev: melList[k - 1] || null, next: melList[k + 1] || null }); });

    ev.forEach(function (e, k) {
      e._k = k; e.hm = mOf(e.mt);
      var pc = mod(e.midi, 12), ch = arr.chords[e.ci], pref = null;
      if (ch && chSp[ch.idx] && chSp[ch.idx][pc]) pref = chSp[ch.idx][pc];
      else if (keySp[pc]) pref = keySp[pc];
      else {
        var up = 0, dn = 0, q = nb.get(e);
        if (q) {
          if (q.next && q.next.midi - e.midi === 1) up = 1;
          if (q.next && q.next.midi - e.midi === -1) dn = 1;
          if (q.prev && q.prev.midi - e.midi === -1) up = 1;
          if (q.prev && q.prev.midi - e.midi === 1) dn = 1;
        }
        var center = ch ? lofOf(chSp[ch.idx][ch.root].L, chSp[ch.idx][ch.root].acc) : kLof;
        pref = bestFree(pc, center, up && !dn ? 2.5 : (dn && !up ? -2.5 : 0));
      }
      e._pref = pref;
      e._opts = eventOptions(cfg, e);
      e._end = e.pt + Math.max(6, e.pd);
      e._pri = ROLE_PRI[e.role] == null ? 1 : ROLE_PRI[e.role];
    });
    var byM = minfo.map(function () { return []; });
    ev.forEach(function (e) { byM[e.hm].push(e); });
    byM.forEach(function (l) { l.sort(function (a, b) { return (a.pt - b.pt) || (b._pri - a._pri) || (a.midi - b.midi); }); });
    var seq = PianoAudio.buildSequence(h, 'all'), fol = {};
    seq.forEach(function (p, k) { if (k + 1 < seq.length) (fol[p.mi] = fol[p.mi] || {})[seq[k + 1].mi] = 1; });
    return { arr: arr, cfg: cfg, minfo: minfo, ev: ev, byM: byM, mOf: mOf, seq: seq, followers: fol, fifths: arr.fifths };
  }

  function isPref(o, e) { return o.L === e._pref.L && o.acc === e._pref.acc; }

  /* ----- harpa de alavancas: cada corda é independente ----- */
  function planMeasureLever(C, mi, S, lastEnd, out) {
    var cfg = C.cfg, list = C.byM[mi], ringing = {};
    list.forEach(function (e, idx) {
      if (!e._opts.length) { e._bad = 'range'; return; }
      var best = null, bc = 1e9;
      e._opts.forEach(function (o) {
        var cur = sget(cfg, S, o.key), c = 0;
        if (cur !== o.acc) c += 1;
        if (!isPref(o, e)) c += 0.35;
        var r = ringing[o.key];
        if (r && r.end > e.pt + 0.5 && r.acc !== o.acc) c += 50;               // outra nota soando nessa corda com outro estado
        // olhar adiante: próximos usos desta corda
        var fut = 0, cnt = 0;
        for (var q = idx + 1; q < list.length && cnt < 3; q++) {
          var f2 = list[q];
          for (var z = 0; z < f2._opts.length; z++) if (f2._opts[z].key === o.key) { if (f2._opts[z].acc !== o.acc && isPref(f2._opts[z], f2)) fut += 0.12; cnt++; break; }
        }
        c += fut;
        if (c < bc) { bc = c; best = o; }
      });
      var cur = sget(cfg, S, best.key), r2 = ringing[best.key];
      if (r2 && r2.end > e.pt + 0.5 && r2.acc !== best.acc) {                  // conflito real: duas notas na mesma corda
        e._bad = 'conflict'; if (e._pri < r2.pri) e._drop = true; return;
      }
      if (cur !== best.acc) {
        out.changes.push({ key: best.key, L: best.L, oct: best.oct, from: cur, to: best.acc, tNote: e.pt, mi: mi, tFree: lastEnd[best.key] == null ? null : lastEnd[best.key], ev: e._k });
        sset(cfg, S, best.key, best.acc);
      }
      e._dec = best;
      ringing[best.key] = { end: e._end, acc: best.acc, pri: e._pri };
      lastEnd[best.key] = Math.max(lastEnd[best.key] || 0, e._end);
      if (out.first[best.key] == null) out.first[best.key] = best.acc;
    });
  }

  /* ----- harpa de pedais: busca em feixe (beam) sobre os passos de tempo ----- */
  function stepsOf(C, measures) {
    var steps = [], cur = null;
    measures.forEach(function (mi) {
      C.byM[mi].forEach(function (e) {
        if (!e._opts.length) { e._bad = 'range'; return; }
        var t = Math.round(e.pt);
        if (!cur || cur.t !== t || cur.mi !== mi) { cur = { t: t, mi: mi, evs: [] }; steps.push(cur); }
        cur.evs.push(e);
      });
    });
    steps.forEach(function (st) {
      var g = {}, order = [];
      st.evs.forEach(function (e) {
        var pc = mod(e.midi, 12);
        if (!g[pc]) { g[pc] = { pc: pc, evs: [], opts: null, pri: 0, dmax: 0 }; order.push(g[pc]); }
        g[pc].evs.push(e);
        g[pc].pri = Math.max(g[pc].pri, e._pri);
        g[pc].dmax = Math.max(g[pc].dmax, e._end - st.t);
      });
      order.forEach(function (gr) {
        var o = gr.evs[0]._opts.filter(function (a) {
          return gr.evs.every(function (e) { return e._opts.some(function (b) { return b.L === a.L && b.acc === a.acc; }); });
        });
        gr.opts = o;
        gr.pref = gr.evs[0]._pref;
      });
      order.sort(function (a, b) { return b.pri - a.pri; });
      st.groups = order.filter(function (gr) { return gr.opts.length; });
      order.forEach(function (gr) { if (!gr.opts.length) gr.evs.forEach(function (e) { e._bad = 'range'; }); });
    });
    return steps.filter(function (s) { return s.groups.length; });
  }

  function footOf(L) { return (L === 1 || L === 0 || L === 6) ? 'E' : 'D'; }   // Ré Dó Si = esquerdo; Mi Fá Sol Lá = direito

  function beamSegment(C, measures, S0) {
    var steps = stepsOf(C, measures);
    var nodes = [{ P: copyState(S0), lock: [0, 0, 0, 0, 0, 0, 0], cost: 0, par: null, rec: null }], si;
    for (si = 0; si < steps.length; si++) {
      var st = steps[si], next = {}, list = [];
      for (var ni = 0; ni < nodes.length; ni++) {
        var node = nodes[ni];
        (function expand(gi, used, assign, cost, drops) {
          if (gi === st.groups.length) {
            var P = copyState(node.P), lock = node.lock.slice(), chg = [], feet = { E: 0, D: 0 }, c = cost, L;
            for (L = 0; L < 7; L++) {
              if (used[L] == null) continue;
              if (P[L] !== used[L]) {
                var gap = st.t - lock[L];
                if (gap < -0.5) c += 12;                                      // trocar com a corda ainda soando
                else if (gap < 24) c += 0.8; else if (gap < 96) c += 0.15;
                c += 1; feet[footOf(L)]++;
                chg.push({ L: L, from: P[L], to: used[L] });
                P[L] = used[L];
              }
            }
            if (feet.E > 1) c += 0.7 * (feet.E - 1);
            if (feet.D > 1) c += 0.7 * (feet.D - 1);
            for (var g2 = 0; g2 < st.groups.length; g2++) {
              if (drops[g2]) continue;
              var o2 = assign[g2];
              lock[o2.L] = Math.max(lock[o2.L], st.t + st.groups[g2].dmax);
            }
            var key = Array.prototype.join.call(P, ',');
            var nn = { P: P, lock: lock, cost: node.cost + c, par: node, rec: { step: st, assign: assign.slice(), drops: drops.slice(), chg: chg } };
            if (!next[key] || next[key].cost > nn.cost) next[key] = nn;
            return;
          }
          var gr = st.groups[gi], k;
          for (k = 0; k < gr.opts.length; k++) {
            var o = gr.opts[k], c2 = cost + (o.L === gr.pref.L && o.acc === gr.pref.acc ? 0 : 0.35);
            assign[gi] = o;
            if (used[o.L] != null && used[o.L] !== o.acc) {                  // mesma letra com dois acidentes ao mesmo tempo: o de menor prioridade cai
              drops[gi] = true; used = used.slice(); assign[gi] = o;
              expand(gi + 1, used, assign, c2 + 30, drops);
              drops[gi] = false;
              continue;
            }
            var u2 = used.slice(); u2[o.L] = o.acc;
            var wasDrop = drops[gi]; drops[gi] = false;
            // grupo que não é melodia e exige trocar uma letra que ainda soa: cai
            if (node.P[o.L] !== o.acc && node.lock[o.L] > st.t + 0.5 && gr.pri < 3) {
              drops[gi] = true;
              expand(gi + 1, used, assign, c2 + 30, drops);
              drops[gi] = false;
              continue;
            }
            expand(gi + 1, u2, assign, c2, drops);
            drops[gi] = wasDrop;
          }
        })(0, [null, null, null, null, null, null, null], [], 0, []);
      }
      Object.keys(next).forEach(function (k) { list.push(next[k]); });
      list.sort(function (a, b) { return a.cost - b.cost; });
      nodes = list.slice(0, BEAM);
      if (!nodes.length) nodes = [{ P: copyState(nodes.length ? nodes[0].P : S0), lock: [0, 0, 0, 0, 0, 0, 0], cost: 0, par: null, rec: null }];
    }
    var best = nodes[0], recs = [];
    while (best && best.rec) { recs.push(best.rec); best = best.par; }
    recs.reverse();
    return { steps: steps, recs: recs };
  }

  function planSegmentPedal(C, measures, S, lastEnd, out) {
    var cfg = C.cfg, res = beamSegment(C, measures, S), ri, measureIdx = 0;
    var entryDone = {};
    // reconstrói medida a medida (entrada/saída) a partir das decisões
    var recByM = {};
    res.recs.forEach(function (r) { (recByM[r.step.mi] = recByM[r.step.mi] || []).push(r); });
    measures.forEach(function (mi) {
      out.entry[mi] = copyState(S);
      (recByM[mi] || []).forEach(function (r) {
        var st = r.step;
        r.chg.forEach(function (c) {
          var firstUse = lastEnd[c.L] == null;
          out.changes.push({ key: c.L, L: c.L, oct: null, from: c.from, to: c.to, tNote: st.t, mi: mi, tFree: lastEnd[c.L] == null ? null : lastEnd[c.L], ev: null });
          sset(cfg, S, c.L, c.to);
        });
        st.groups.forEach(function (gr, gi) {
          var o = r.assign[gi];
          gr.evs.forEach(function (e) {
            if (r.drops[gi]) { e._drop = true; e._bad = 'conflict'; return; }
            var oct = (e.midi - NAT[o.L] - o.acc) / 12 - 1;
            e._dec = { L: o.L, acc: o.acc, oct: oct, sidx: sidxOf(oct, o.L), key: o.L };
            lastEnd[o.L] = Math.max(lastEnd[o.L] || 0, e._end);
            if (out.first[o.L] == null) out.first[o.L] = o.acc;
          });
        });
      });
      out.exit[mi] = copyState(S);
    });
    return S;
  }

  function usedKeys(C) {
    var seen = {}, list = [];
    C.ev.forEach(function (e) { e._opts.forEach(function (o) { if (!seen[o.key]) { seen[o.key] = 1; list.push(o.key); } }); });
    return list;
  }

  function lastEndFromMeasure(C, mi) {
    var le = {};
    (C.byM[mi] || []).forEach(function (e) { if (e._dec) le[e._dec.key] = Math.max(le[e._dec.key] || 0, e._end); });
    return le;
  }

  // roda o planejamento sobre toda a sequência de execução (estrofes, repetições e finais)
  function runPlan(C, init) {
    var cfg = C.cfg, S = copyState(init), seq = C.seq, visited = {}, out = { changes: [], resets: [], resetSeen: {}, entry: {}, exit: {}, first: {}, prevPath: {} };
    var used = usedKeys(C), k = 0, lastEnd = {};
    C.ev.forEach(function (e) { e._dec = null; e._bad = null; e._drop = false; });
    function same(a, b) { for (var i = 0; i < used.length; i++) if (sget(cfg, a, used[i]) !== sget(cfg, b, used[i])) return false; return true; }
    while (k < seq.length) {
      var mi = seq[k].mi;
      if (visited[mi]) {
        if (k > 0 && !same(S, out.entry[mi])) {
          var from = seq[k - 1].mi, diffs = [];
          used.forEach(function (key) { var a = sget(cfg, S, key), b = sget(cfg, out.entry[mi], key); if (a !== b) diffs.push({ key: key, L: keyLetter(cfg, key), oct: keyOct(cfg, key), from: a, to: b }); });
          var rk = from + '>' + mi;
          if (!out.resetSeen[rk]) { out.resetSeen[rk] = 1; out.resets.push({ from: from, jumpTo: mi, changes: diffs }); }
          S = copyState(out.entry[mi]);
        }
        S = copyState(out.exit[mi]);
        k++; continue;
      }
      var seg = [], j = k;
      while (j < seq.length && !visited[seq[j].mi] && seg.indexOf(seq[j].mi) < 0) { seg.push(seq[j].mi); j++; }
      seg.forEach(function (m, q) { visited[m] = true; out.prevPath[m] = q > 0 ? seg[q - 1] : (k > 0 ? seq[k - 1].mi : null); });
      lastEnd = k > 0 ? lastEndFromMeasure(C, seq[k - 1].mi) : {};
      if (cfg.kind === 'pedal') S = planSegmentPedal(C, seg, S, lastEnd, out);
      else seg.forEach(function (m) { out.entry[m] = copyState(S); planMeasureLever(C, m, S, lastEnd, out); out.exit[m] = copyState(S); });
      k = j;
    }
    out.final = S;
    return out;
  }

  /* ----- escolha do instante de cada troca ----- */
  function buildCues(C, run, S0) {
    var cfg = C.cfg, minfo = C.minfo, cues = [], starts = [];
    C.ev.forEach(function (e) { if (!e._drop) starts.push({ t: e.pt, hand: e.hand, mi: e.hm }); });
    starts.sort(function (a, b) { return a.t - b.t; });
    function busyAt(c) {
      var L = false, R = false;
      for (var i = 0; i < starts.length; i++) {
        if (starts[i].t > c + 18) break;
        if (starts[i].t >= c - 18) { if (starts[i].hand === 'L') L = true; else R = true; }
      }
      return { n: (L ? 1 : 0) + (R ? 1 : 0), L: L, R: R };
    }
    function uniq(list) { var o = [], seen = {}; list.forEach(function (x) { var k = Math.round(x); if (!seen[k]) { seen[k] = 1; o.push(x); } }); return o; }

    run.changes.forEach(function (ch) {
      var mi = ch.mi, m = minfo[mi], tNote = ch.tNote, tFree = ch.tFree == null ? m.t0 - 1e-6 : ch.tFree;
      var lowBound = Math.max(tFree, tNote - 288), hard = false, t = null, hand = null, bestS = 1e9;
      // o aviso só pode morar no compasso anterior se ele for SEMPRE seguido por este (senão valeria no caminho errado)
      var allowM = [mi], fprev = C.followers[mi - 1];
      if (run.prevPath[mi] === mi - 1 && fprev && Object.keys(fprev).length === 1 && fprev[mi]) allowM.push(mi - 1);
      var cands = [];
      starts.forEach(function (s) { if (allowM.indexOf(s.mi) >= 0 && s.t >= lowBound - 0.5 && s.t < tNote - 5.5) cands.push(s.t); });
      // início dos compassos dentro da janela também servem
      allowM.forEach(function (q) { var t0 = minfo[q].t0; if (t0 >= lowBound - 0.5 && t0 < tNote - 5.5) cands.push(t0); });
      cands = uniq(cands);
      if (cands.length) {
        cands.forEach(function (c) {
          var b = busyAt(c), dd = tNote - c, sc = 0;
          if (cfg.kind === 'lever') sc += 2.2 * b.n;
          sc += dd < 24 ? 2.5 : Math.abs(dd - 110) / 110;
          if (Math.abs(((c - m.t0) % 96)) < 0.5) sc -= 0.3;
          if (sc < bestS) { bestS = sc; t = c; hand = !b.R ? 'R' : (!b.L ? 'L' : null); hard = cfg.kind === 'lever' && b.n === 2; }
        });
      } else if (tFree < tNote - 6) {
        t = Math.max(tFree, tNote - 96);
        if (allowM.indexOf(C.mOf(t + 0.5)) < 0) { t = tNote - 2; hard = true; }
        var b2 = busyAt(t); hand = !b2.R ? 'R' : (!b2.L ? 'L' : null);
      } else { t = tNote - 2; hard = true; }
      if (tFree > tNote - 24 && ch.tFree != null) hard = true;
      // notas de adorno antecipadas (soam antes do início do compasso, mas pertencem a ele) na mesma corda:
      // o aviso precisa vir depois delas, então passa a morar neste compasso
      if (t < m.t0 - 0.5) {
        var early = -1;
        (C.byM[mi] || []).forEach(function (e) { if (e._dec && e._dec.key === ch.key && e.pt < m.t0 - 0.5 && e.pt < tNote - 0.5) early = Math.max(early, e._end); });
        if (early > t) { t = Math.max(early, m.t0 - 0.25); hard = hard || early > tNote - 24; }
      }
      cues.push({ kind: cfg.kind, t: t, tNote: tNote, mi: (t < m.t0 - 0.5 && allowM.indexOf(mi - 1) >= 0) ? mi - 1 : mi, reset: false, hard: hard, hand: cfg.kind === 'lever' ? hand : null, changes: [{ key: ch.key, L: ch.L, oct: ch.oct, from: ch.from, to: ch.to }] });
    });
    // agrupa trocas simultâneas
    cues.sort(function (a, b) { return a.t - b.t; });
    var grouped = [];
    cues.forEach(function (c) {
      var g = grouped[grouped.length - 1];
      if (g && !g.reset && g.mi === c.mi && Math.abs(g.t - c.t) < 1) { g.changes = g.changes.concat(c.changes); g.hard = g.hard || c.hard; if (!g.hand) g.hand = c.hand; }
      else grouped.push(c);
    });
    // pedais: dois pedais do mesmo pé ao mesmo tempo é difícil
    if (cfg.kind === 'pedal') grouped.forEach(function (g) {
      var f = { E: 0, D: 0 }; g.changes.forEach(function (c) { f[footOf(c.L)]++; });
      if (f.E > 1 || f.D > 1) g.hard = true;
    });

    // resets para repetir (volta ao começo da estrofe / do refrão)
    run.resets.forEach(function (r) {
      var m = minfo[r.from], tEnd = m.t0 + m.len, maxFree = m.t0 - 1;
      var lastUse = {};
      (C.byM[r.from] || []).forEach(function (e) { if (e._dec) lastUse[e._dec.key] = Math.max(lastUse[e._dec.key] || 0, e._end); });
      r.changes.forEach(function (c) { if (lastUse[c.key] != null) maxFree = Math.max(maxFree, lastUse[c.key]); });
      var t = Math.min(tEnd - 1, Math.max(maxFree, tEnd - 60)), hard = maxFree > tEnd - 24;
      grouped.push({ kind: cfg.kind, t: t, tNote: tEnd, mi: r.from, reset: true, jumpTo: r.jumpTo, hard: hard, hand: null, changes: r.changes });
    });
    grouped.sort(function (a, b) { return a.t - b.t; });
    grouped.forEach(function (g, i) { g.id = i; });
    return grouped;
  }

  /* ----- plano completo para um arranjo ----- */
  function plan(arr, h, cfgIn, opts) {
    opts = opts || {};
    var cfg = cfgIn && cfgIn.allowed ? cfgIn : resolveCfg(cfgIn);
    var C = prepare(arr, h, cfg), ks = keyState(cfg, arr.fifths), init = ks.state, run, t0 = Date.now();
    run = runPlan(C, init);
    var preset = opts.preset !== false;
    if (preset) {                                                         // 1º uso alterado vira "ajuste inicial" (sem troca durante o hino)
      var init2 = copyState(init);
      Object.keys(run.first).forEach(function (key) { sset(cfg, init2, cfg.kind === 'pedal' ? +key : +key, run.first[key]); });
      run = runPlan(C, init2);
      init = init2;
    }
    var cues = buildCues(C, run, init);
    // aplica decisões nos eventos
    var bad = 0, drops = 0, conflicts = 0;
    C.ev.forEach(function (e) {
      if (e._dec) { e.sp = { L: e._dec.L, acc: e._dec.acc, oct: e._dec.oct }; e.hs = e._dec.sidx; e.hk = e._dec.key; e.hp = null; }
      else { e.sp = null; e.hs = null; e.hk = null; e.hp = { bad: e._bad || 'range' }; }
      if (e._drop) { e.hp = { bad: 'conflict', drop: true }; drops++; }
      else if (e._bad === 'conflict') conflicts++;
      else if (!e._dec) bad++;
    });
    var nChange = 0, nHard = 0, nReset = 0;
    cues.forEach(function (c) { if (c.reset) nReset++; else { nChange += c.changes.length; if (c.hard) nHard++; } });
    var raised = 0, diff = 0;
    for (var i = 0; i < init.length; i++) { if (cfg.kind === 'lever') { if (init[i] !== ks.state[i]) diff++; } else if (init[i] !== ks.state[i]) diff++; }
    var nUsed = usedKeys(C).length;
    var stats = {
      changes: nChange, cues: cues.length, hard: nHard, resets: nReset, unplayable: bad, dropped: drops, conflicts: conflicts,
      keyInfeasible: ks.infeasible.length, presetDiff: diff, strings: nUsed,
      cost: nChange + 1.2 * nHard + 0.3 * nReset + 40 * bad + 8 * drops + 25 * conflicts + 6 * ks.infeasible.length
    };
    var H = {
      cfg: cfg, S0: init, keyState: ks.state, keyInfeasible: ks.infeasible, cues: cues, stats: stats, fifths: arr.fifths,
      cuesByMeasure: arr.minfo.map(function () { return []; }), prevPath: run.prevPath, ms: Date.now() - t0
    };
    cues.forEach(function (c) { (H.cuesByMeasure[c.mi] = H.cuesByMeasure[c.mi] || []).push(c); });
    H.cuesByMeasure.forEach(function (l) { l.sort(function (a, b) { return a.t - b.t; }); });
    // letras usadas em mais de uma oitava (para o rótulo dos avisos)
    var octs = {};
    C.ev.forEach(function (e) { if (e.sp) { (octs[e.sp.L] = octs[e.sp.L] || {})[e.sp.oct] = 1; } });
    H.multiOct = {};
    Object.keys(octs).forEach(function (L) { H.multiOct[L] = Object.keys(octs[L]).length > 1; });
    H.minfo = arr.minfo;
    arr.harp = H;
    return H;
  }

  /* ------------------------------------------------------------------ */
  /* 7. Linha do tempo: estado em qualquer ponto da execução              */
  /* ------------------------------------------------------------------ */
  function applyCue(cfg, S, c) { c.changes.forEach(function (ch) { sset(cfg, S, ch.key, ch.to); }); }

  // seq: lista de índices de compasso na ordem em que o player toca (player.passes.map(p => p.mi))
  function timeline(H, seq) {
    var cfg = H.cfg, entry = [], S = copyState(H.S0), k;
    function active(c, k) { return !c.reset || (k + 1 < seq.length && seq[k + 1] === c.jumpTo); }
    for (k = 0; k < seq.length; k++) {
      entry.push(copyState(S));
      (H.cuesByMeasure[seq[k]] || []).forEach(function (c) { if (active(c, k)) applyCue(cfg, S, c); });
    }
    return {
      seq: seq, entry: entry,
      stateAt: function (pass, tick) {
        var s = copyState(entry[Math.max(0, Math.min(entry.length - 1, pass))] || H.S0), mi = seq[pass];
        (H.cuesByMeasure[mi] || []).forEach(function (c) { if (c.t <= tick + 0.01 && active(c, pass)) applyCue(cfg, s, c); });
        return s;
      },
      // avisos que vêm nos próximos "look" ticks (inclui o começo do compasso seguinte)
      upcoming: function (pass, tick, look) {
        var out = [], mi = seq[pass], m = H.minfo[mi], tEnd = m.t0 + m.len;
        (H.cuesByMeasure[mi] || []).forEach(function (c) {
          if (active(c, pass) && c.t > tick + 0.01 && c.t <= tick + look) out.push({ cue: c, dt: c.t - tick });
        });
        if (pass + 1 < seq.length && tEnd - tick < look) {
          var mi2 = seq[pass + 1], m2 = H.minfo[mi2];
          (H.cuesByMeasure[mi2] || []).forEach(function (c) {
            if (!c.reset || (pass + 2 < seq.length && seq[pass + 2] === c.jumpTo)) {
              var dt = (tEnd - tick) + (c.t - m2.t0);
              if (dt > 0 && dt <= look) out.push({ cue: c, dt: dt });
            }
          });
        }
        return out;
      }
    };
  }

  /* ----- verificação independente: reproduz a execução e confere cada nota ----- */
  function verify(arr, h, verseMode) {
    var H = arr.harp, cfg = H.cfg, seq = PianoAudio.buildSequence(h, verseMode || 'all').map(function (p) { return p.mi; });
    var S = copyState(H.S0), errors = [], ringing = [], k, byM = arr.minfo.map(function () { return []; });
    arr.events.forEach(function (e) { byM[e.hm].push(e); });
    var lastEnd = {};
    for (k = 0; k < seq.length; k++) {
      var mi = seq[k], items = [];
      (H.cuesByMeasure[mi] || []).forEach(function (c) {
        if (!c.reset || (k + 1 < seq.length && seq[k + 1] === c.jumpTo)) items.push({ t: c.t, cue: c });
      });
      byM[mi].forEach(function (e) { if (e.sp && !e.hp) items.push({ t: e.pt, ev: e }); });
      items.sort(function (a, b) { return (a.t - b.t) || ((a.cue ? 0 : 1) - (b.cue ? 0 : 1)); });
      items.forEach(function (it) {
        if (it.cue) {
          it.cue.changes.forEach(function (ch) {
            var le = lastEnd[ch.key];
            if (le != null && le > it.t + 2 && !it.cue.hard) errors.push({ type: 'ringing', mi: mi, key: ch.key, t: it.t, le: le });
            if (sget(cfg, S, ch.key) !== ch.from) errors.push({ type: 'from-mismatch', mi: mi, key: ch.key, t: it.t });
          });
          applyCue(cfg, S, it.cue);
        } else {
          var e = it.ev, have = sget(cfg, S, e.hk);
          if (have !== e.sp.acc) errors.push({ type: 'wrong-acc', mi: mi, t: e.pt, midi: e.midi, key: e.hk, have: have, want: e.sp.acc });
          lastEnd[e.hk] = Math.max(lastEnd[e.hk] || 0, e._end);
        }
      });
      // reinício do contador de "soando" ao saltar de compasso não contíguo
      if (k + 1 < seq.length && seq[k + 1] !== mi + 1) lastEnd = {};
    }
    return errors;
  }

  /* ------------------------------------------------------------------ */
  /* 8. Rótulos e descrições (partitura, painel, harpa animada)           */
  /* ------------------------------------------------------------------ */
  function noteLabel(L, acc, style) {
    return (style === 'solfejo' ? PTN[L] : LET[L]) + ACC_SYM[acc];
  }
  function changeLabel(ch, H, style) {
    var s = noteLabel(ch.L, ch.to, style);
    if (H.cfg.kind === 'lever' && ch.oct != null && H.multiOct && H.multiOct[ch.L]) s += ch.oct;
    return s;
  }
  function cueText(c, H, style) {
    var up = c.changes.every(function (x) { return x.to > x.from; }), dn = c.changes.every(function (x) { return x.to < x.from; });
    var arrow = up ? '▲' : (dn ? '▼' : '▲▼');
    return (c.reset ? '↺ ' : '') + arrow + ' ' + c.changes.map(function (x) { return changeLabel(x, H, style); }).join(' ');
  }
  function describeSetup(H, style) {
    var cfg = H.cfg, S = H.S0, parts = [], L, i;
    if (cfg.kind === 'pedal') {
      var txt = PEDAL_ORDER.map(function (l) { return noteLabel(l, S[l], style); });
      return { kind: 'pedal', text: 'Pedais (Ré Dó Si | Mi Fá Sol Lá): ' + txt.slice(0, 3).join(' ') + ' | ' + txt.slice(3).join(' '), pedals: PEDAL_ORDER.map(function (l) { return { L: l, acc: S[l] }; }) };
    }
    var raised = {}, oneOct = {};
    for (i = 0; i < cfg.nStr; i++) {
      L = (cfg.lo + i) % 7;
      if (S[i] > cfg.base[L]) { (raised[L] = raised[L] || []).push(Math.floor((cfg.lo + i) / 7)); }
      (oneOct[L] = oneOct[L] || []).push(Math.floor((cfg.lo + i) / 7));
    }
    var names = [];
    [0, 1, 2, 3, 4, 5, 6].forEach(function (l) {
      if (!raised[l]) return;
      var all = raised[l].length === oneOct[l].length;
      names.push(noteLabel(l, cfg.base[l] + 1, style) + (all ? '' : ' (' + raised[l].join(',') + ')'));
    });
    return { kind: 'lever', raised: raised, text: names.length ? 'Alavancas elevadas: ' + names.join(' · ') + ' — demais abaixadas' : 'Todas as alavancas abaixadas' };
  }
  /* ------------------------------------------------------------------ */
  /* 9. Arranjo para harpa: escolhe tom, digitação e plano               */
  /* ------------------------------------------------------------------ */
  function arrOpts(opts, cfg) {
    return {
      level: opts.level || 'arp1', orn: opts.orn == null ? 'none' : opts.orn, pedal: true,
      bassLo: cfg.bassLo, maxFinger: 4, thumbHigh: true, fingerFn: makeFingerFn(),
      lhFing: { bass: 4, ladder: [4, 3, 2, 1], wide: [4, 2, 1], narrow: [4, 3, 1] }
    };
  }

  function evaluate(h, T, opts, cfg) {
    var arr = Arranger.arrangeFor(h, T, arrOpts(opts, cfg));
    var H = plan(arr, h, cfg, { preset: opts.preset !== false });
    var melMin = 999, melMax = 0, lowN = 0, hiN = 0;
    arr.events.forEach(function (e) {
      if (e.midi < cfg.loMidi) lowN++; if (e.midi > cfg.hiMidi) hiN++;
      if (e.role === 'mel') { if (e.midi < melMin) melMin = e.midi; if (e.midi > melMax) melMax = e.midi; }
    });
    var score = H.stats.cost + 1.0 * Math.abs(T) + 0.25 * Math.abs(arr.fifths) + 6 * (lowN + hiN);   // transpor custa: a congregação canta no tom
    if (melMin < 55) score += (55 - melMin) * 0.8;                       // melodia muito grave soa pouco na harpa
    if (melMax > cfg.hiMidi - 3) score += (melMax - (cfg.hiMidi - 3)) * 1.5;
    return { T: T, arr: arr, harp: H, score: score };
  }

  function keyNames(arr, h) {
    var md = h.md ? 1 : 0, pcT = mod(h.k * 7 + arr.T + (md ? 9 : 0) + 120, 12);
    return { keyName: Arranger.ptName(pcT, arr.fifths) + (md ? ' menor' : ' maior'), keyNameShort: Arranger.ptName(pcT, arr.fifths) + (md ? 'm' : '') };
  }

  function arrange(h, opts) {
    opts = opts || {};
    var cfg = resolveCfg(opts.harp), mode = opts.mode || 'facil', cands = [], T, best = null, i;
    if (mode === 'manual') cands.push(opts.T || 0);
    else if (mode === 'original') cands.push(0);
    else for (i = -6; i <= 5; i++) cands.push(i);
    cands.forEach(function (T0) {
      var r = evaluate(h, T0, opts, cfg);
      if (!best || r.score < best.score - 1e-9) best = r;
    });
    var arr = best.arr, kn = keyNames(arr, h);
    arr.keyName = kn.keyName; arr.keyNameShort = kn.keyNameShort; arr.instrument = 'harp'; arr.harpCfg = cfg;
    return arr;
  }

  // avalia UM tom (T em semitons) — usado pelo painel "Tom ideal para a sua harpa" (uma linha por vez, sem travar a tela)
  function compareOne(h, T, opts) {
    opts = opts || {};
    var cfg = resolveCfg(opts.harp), r = evaluate(h, T, opts, cfg), kn = keyNames(r.arr, h);
    return { T: T, key: kn.keyNameShort, keyName: kn.keyName, fifths: r.arr.fifths, stats: r.harp.stats, score: r.score };
  }
  function compareKeys(h, opts, onRow) {
    var rows = [], T;
    for (T = -6; T <= 5; T++) { var row = compareOne(h, T, opts); rows.push(row); if (onRow) onRow(row); }
    return rows;
  }

  return {
    PRESETS: PRESETS, PRESET_IDS: PRESET_IDS, NAT: NAT, LET: LET, PTN: PTN, PEDAL_ORDER: PEDAL_ORDER, ACC_SYM: ACC_SYM,
    resolveCfg: resolveCfg, keyState: keyState, keyAcc: keyAcc, plan: plan, arrange: arrange, compareKeys: compareKeys, compareOne: compareOne,
    timeline: timeline, verify: verify, harpFingerLine: harpFingerLine, defaultStringIdx: defaultStringIdx, makeFingerFn: makeFingerFn,
    noteLabel: noteLabel, changeLabel: changeLabel, cueText: cueText, describeSetup: describeSetup,
    sget: sget, sset: sset, copyState: copyState, sidxOf: sidxOf, footOf: footOf
  };
});
