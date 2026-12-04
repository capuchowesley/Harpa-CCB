/* arranger.js — motor de arranjo para PIANO / TECLADO
 * Entrada: hino (hinos.json) → saída: acordes, eventos (mão direita = soprano com adornos,
 * mão esquerda = acompanhamento), digitação 1-5 das duas mãos, tom e tempos.
 * Funciona no navegador (window.Arranger) e no Node (module.exports).
 *
 * Níveis de acompanhamento (mão esquerda):
 *   acordes — baixo + acordes em bloco (mais simples)
 *   arp1    — arpejo simples (raiz · 5ª · 10ª · 5ª)
 *   arp2    — arpejo avançado (arpejo rolante de 4 notas: raiz · 5ª · 8ª · 10ª · 8ª · 5ª)
 * Adornos no soprano (mão direita): none | moderado | rico
 *   - começo de frase: apojatura (nota breve por baixo)
 *   - fim de frase / notas longas: mordente, grupeto (turn) ou trinado
 *   - rico: também "escadinha" de ligação até a próxima frase e mordentes em notas prolongadas
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Arranger = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var Q = 96;
  var QUAL = ['M', 'm', '7', 'm7', 'M7', 'dim', 'm7b5', 'dim7', 'aug', 'sus4', '6'];
  var IV = [
    [0, 4, 7], [0, 3, 7], [0, 4, 7, 10], [0, 3, 7, 10], [0, 4, 7, 11],
    [0, 3, 6], [0, 3, 6, 10], [0, 3, 6, 9], [0, 4, 8], [0, 5, 7], [0, 4, 7, 9]
  ];
  var HAS7 = { 2: 1, 3: 1, 4: 1, 10: 1 };           // qualidades em que a 7ª/6ª entra no acompanhamento
  var SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  var PT_SHARP = ['Dó', 'Dó♯', 'Ré', 'Ré♯', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Sol♯', 'Lá', 'Lá♯', 'Si'];
  var PT_FLAT = ['Dó', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fá', 'Sol♭', 'Sol', 'Lá♭', 'Lá', 'Si♭', 'Si'];
  var SUFFIX = ['', 'm', '7', 'm7', 'maj7', 'dim', 'm7(b5)', 'dim7', 'aug', 'sus4', '6'];
  var MAJ = [0, 2, 4, 5, 7, 9, 11];
  var LADDER_FING = [5, 3, 2, 1];                    // dedos da mão esquerda para: raiz, 5ª, 8ª, 10ª

  function mod(a, n) { return ((a % n) + n) % n; }
  function fifthsFromPc(pc) { var f = (pc * 7) % 12; if (f > 6) f -= 12; return f; }
  function pcName(pc, fifths) { return (fifths > 0 ? SHARP : FLAT)[mod(pc, 12)]; }
  function ptName(pc, fifths) { return (fifths > 0 ? PT_SHARP : PT_FLAT)[mod(pc, 12)]; }
  function chordName(root, qi, fifths) { return pcName(root, fifths) + SUFFIX[qi]; }
  function isBlack(m) { var p = mod(m, 12); return p === 1 || p === 3 || p === 6 || p === 8 || p === 10; }

  /* ---------- compasso / pulso ---------- */
  function measureInfo(h, level) {
    var ms = h.ms, t = 0, ts = [4, 4], tempo = h.tp || 60, out = [];
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      if (m.b) ts = m.b;
      if (m.tp) tempo = m.tp;
      var num = ts[0], den = ts[1], pulse, beat;
      var compound = den === 8 && num % 3 === 0 && num >= 6;
      if (compound) beat = 144;
      else if (den === 4 && num >= 6 && num % 3 === 0) beat = 288;
      else if (den === 2) beat = 192;
      else beat = 96;
      if (level === 'acordes') {
        if (compound) pulse = 144;
        else if (den === 4 && num >= 6 && num % 3 === 0) pulse = 288;
        else pulse = 96;
      } else {
        if (compound) pulse = 48;
        else if (den === 4 && num >= 6 && num % 3 === 0) pulse = 96;
        else pulse = tempo <= 100 ? 48 : 96;
      }
      out.push({ t0: t, len: m.l, pad: m.p || 0, ts: ts.slice(), pulse: pulse, beat: beat, tempo: tempo, idx: i });
      t += m.l;
    }
    return out;
  }

  /* ---------- digitação da mão direita (programação dinâmica) ---------- */
  // pitches: alturas MIDI sucessivas; cons: [{min,max}] por nota (limites de dedo). Retorna dedos 1-5.
  var MAXSP = [0, 4, 6, 9, 11];
  function pairCost(p0, f0, p1, f1) {
    var d = p1 - p0, ad = Math.abs(d), fd = f1 - f0, afd = Math.abs(fd);
    if (d === 0) return f0 === f1 ? 0 : 1.4;
    if (fd === 0) return ad <= 2 ? 4 : 6 + 0.3 * ad;                 // mesmo dedo em notas diferentes
    var c = 0;
    if ((fd > 0) === (d > 0)) {                                       // movimento natural
      var ideal = Math.min(4, Math.max(1, Math.round(ad / 1.8)));
      var maxsp = MAXSP[afd] + ((f0 === 1 || f1 === 1) ? 1 : 0);
      if (ad > maxsp) c += 1.6 + 0.9 * (ad - maxsp);
      if (ad < 0.55 * afd) c += 0.9 * (0.55 * afd - ad + 1);
      c += 0.45 * Math.abs(afd - ideal);
    } else {                                                          // passagem de polegar / cruzamento
      var thumbUnder = d > 0 ? (f1 === 1 && f0 >= 3) : false;
      var overThumb = d < 0 ? (f0 === 1 && f1 >= 3) : false;
      if (thumbUnder) c += 1.1 + (f0 === 5 ? 1.4 : f0 === 4 ? 0.7 : 0) + Math.max(0, ad - 4) * 0.9 + (isBlack(p1) ? 1.0 : 0);
      else if (overThumb) c += 1.5 + (f1 === 5 ? 1.4 : f1 === 4 ? 0.6 : 0) + Math.max(0, ad - 4) * 0.9;
      else c += 3.4 + 0.3 * ad;                                       // mudança de posição da mão
    }
    return c;
  }
  function stateCost(p, f) {
    var c = f === 4 ? 0.3 : (f === 5 ? 0.5 : 0);
    if (isBlack(p)) { if (f === 1) c += 1.3; else if (f === 5) c += 0.9; else if (f === 4) c += 0.25; }
    return c;
  }
  function fingerLine(pitches, cons) {
    var n = pitches.length, INF = 1e9, i, f, g;
    if (!n) return [];
    var cost = [], back = [];
    for (i = 0; i < n; i++) { cost.push([INF, INF, INF, INF, INF, INF]); back.push([0, 0, 0, 0, 0, 0]); }
    function allowed(i, f) { var c = cons && cons[i]; return !c || ((c.min == null || f >= c.min) && (c.max == null || f <= c.max)); }
    for (f = 1; f <= 5; f++) if (allowed(0, f)) cost[0][f] = stateCost(pitches[0], f);
    for (i = 1; i < n; i++) {
      for (f = 1; f <= 5; f++) {
        if (!allowed(i, f)) continue;
        var best = INF, bg = 1;
        for (g = 1; g <= 5; g++) {
          if (cost[i - 1][g] >= INF) continue;
          var v = cost[i - 1][g] + pairCost(pitches[i - 1], g, pitches[i], f);
          if (v < best) { best = v; bg = g; }
        }
        cost[i][f] = best + stateCost(pitches[i], f); back[i][f] = bg;
      }
    }
    var bf = 1, bv = INF;
    for (f = 1; f <= 5; f++) if (cost[n - 1][f] < bv) { bv = cost[n - 1][f]; bf = f; }
    var out = new Array(n);
    for (i = n - 1; i >= 0; i--) { out[i] = bf; bf = back[i][bf]; }
    return out;
  }

  /* ---------- acompanhamento: formas do acorde ---------- */
  function chordShapes(root, qi, bassLo, lf) {
    var iv = IV[qi];
    var R = bassLo + mod(root - bassLo, 12);               // raiz grave entre bassLo e bassLo+11 (piano: A1–G♯2; harpa: início da extensão)
    var third = iv[1], fifth = iv[2], sev = iv.length > 3 ? iv[3] : null;
    var X = (HAS7[qi] && sev != null) ? sev : fifth;       // 2ª nota do arpejo: 7ª (acordes com sétima) ou 5ª
    var RB = R + 12;                                       // raiz do acorde em bloco
    var block = HAS7[qi] && sev != null ? [RB, RB + third, RB + sev] : [RB, RB + third, RB + fifth];
    var span = block[2] - block[0];
    return {
      R: R,
      ladder: [R, R + X, R + 12, R + 12 + third],         // raiz · 5ª(7ª) · 8ª · 10ª
      block: block,
      blockFing: span >= 10 ? lf.wide : lf.narrow
    };
  }

  /* ---------- arranjo para um tom (T = semitons) ---------- */
  function arrangeFor(h, T, opts) {
    var level = opts.level || 'arp1';
    var ornLevel = opts.orn == null ? 'moderado' : opts.orn;
    var pedal = opts.pedal !== false;
    var MAXF = opts.maxFinger || 5;                        // piano: 5 dedos · harpa: 4 (sem o mindinho)
    var THI = !!opts.thumbHigh;                            // harpa: o polegar toca a nota MAIS AGUDA da posição (nas duas mãos) — inverso do piano
    var bassLo = opts.bassLo || 33;
    var LF = opts.lhFing || { bass: 5, ladder: LADDER_FING, wide: [5, 2, 1], narrow: [5, 3, 1] };
    var fingerSolver = opts.fingerFn || fingerLine;
    var tonicMajor = mod(((h.k * 7) % 12 + 12) % 12 + T, 12);
    var fifths = fifthsFromPc(tonicMajor);
    var inScale = {};
    MAJ.forEach(function (x) { inScale[mod(tonicMajor + x, 12)] = true; });
    function stepScale(m, dir) {
      for (var k = 1; k <= 3; k++) { var x = m + dir * k; if (inScale[mod(x, 12)]) return x; }
      return m + dir;
    }

    var minfo = measureInfo(h, level);
    var last = minfo[minfo.length - 1];
    var total = last ? last.t0 + last.len : 0;
    function mOf(t) {
      var lo = 0, hi = minfo.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (minfo[mid].t0 <= t + 0.5) lo = mid; else hi = mid - 1; }
      return lo;
    }
    function sptAt(t) { return 60 / (minfo[mOf(t)].tempo * Q); }

    var mel = h.mel.map(function (r, i) { return { t: r[0], d: r[1], midi: r[2] + T, fer: !!r[3], ly: r[4] || null, i: i }; });
    var n = mel.length;

    /* ----- acordes (fundidos) ----- */
    var chords = [];
    h.ch.forEach(function (c) {
      var o = { t: c[0], d: c[1], root: mod(c[2] + T, 12), qi: c[3] };
      var l = chords[chords.length - 1];
      if (l && l.root === o.root && l.qi === o.qi && Math.abs(l.t + l.d - o.t) < 1) l.d += o.d; else chords.push(o);
    });
    chords.forEach(function (c, k) { c.idx = k; c.name = chordName(c.root, c.qi, fifths); c.sh = chordShapes(c.root, c.qi, bassLo, LF); c.pcs = IV[c.qi].map(function (x) { return mod(c.root + x, 12); }); });
    function chordAt(t) {
      var lo = 0, hi = chords.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (chords[mid].t <= t + 0.5) lo = mid; else hi = mid - 1; }
      return chords[lo];
    }

    /* ===================== MÃO DIREITA: soprano + adornos ===================== */
    var isEnd = [], isStart = [], plan = [], k, i;
    for (i = 0; i < n; i++) {
      var gap = i + 1 < n ? mel[i + 1].t - (mel[i].t + mel[i].d) : 1e9;
      isEnd[i] = i === n - 1 || mel[i].d >= 192 || gap >= 24 || mel[i].fer;
    }
    for (i = 0; i < n; i++) { isStart[i] = i === 0 || isEnd[i - 1]; plan[i] = { pre: null, main: null, lead: null }; }
    var phraseOf = [], pc = -1;
    for (i = 0; i < n; i++) { if (isStart[i]) pc++; phraseOf[i] = pc; }

    function durSec(i) { return mel[i].d * sptAt(mel[i].t); }
    var rotEnd = 0, rotMid = 0;

    if (ornLevel !== 'none') {
      var rich = ornLevel === 'rico';
      // escadinha de ligação até a próxima frase (rico): só quando há um salto de 3 semitons ou mais
      if (rich) {
        for (i = 0; i + 1 < n; i++) {
          if (!isEnd[i] || mel[i].d < 192 || i === n - 1 || mel[i].fer) continue;
          var nx = mel[i + 1], gp = nx.t - (mel[i].t + mel[i].d);
          if (gp > 6 || mOf(nx.t) - mOf(mel[i].t) > 1) continue;
          var a = mel[i].midi, b = nx.midi, between = [], x;
          if (Math.abs(b - a) < 3 || durSec(i) < 1.0) continue;
          var dir = b > a ? 1 : -1;
          x = stepScale(a, dir);
          while (dir * (b - x) > 0) { between.push(x); x = stepScale(x, dir); }
          if (!between.length) continue;
          var nn = Math.min(3, between.length);
          plan[i].lead = { notes: between.slice(between.length - nn), dir: dir };
        }
      }
      // fim de frase / notas longas
      for (i = 0; i < n; i++) {
        var ds = durSec(i), p = phraseOf[i], must = i === n - 1 || mel[i].fer;
        if (plan[i].lead) continue;
        if (isEnd[i] && mel[i].d >= 192) {
          var want = rich || must || (p % 2 === 1);
          if (!want) continue;
          var kind;
          if (must && ds >= 1.1) kind = 'trill';
          else { kind = ['mordent', 'turn', 'trill'][rotEnd % 3]; rotEnd++; }
          if (kind === 'trill' && ds < 1.1) kind = 'mordent';
          if (kind === 'turn' && ds < 1.15) kind = 'mordent';
          if (kind === 'mordent' && ds < 0.6) continue;
          plan[i].main = { kind: kind };
        } else if (rich && !isEnd[i] && mel[i].d >= 144 && ds >= 0.7) {
          if ((rotMid++ % 2) === 0) plan[i].main = { kind: 'mordent' };
        }
      }
      // começo de frase: apojatura por baixo
      for (i = 0; i < n; i++) {
        if (!isStart[i] || mel[i].d < 48 || i === 0) continue;
        var ph = phraseOf[i];
        if (!(rich || ph % 2 === 0)) continue;
        if (i > 0 && plan[i - 1].lead) continue;          // já tem escadinha antes dela
        if (plan[i].main && plan[i].main.kind === 'turn') continue;
        plan[i].pre = { midi: stepScale(mel[i].midi, -1) };
      }
    }

    /* ----- restrições de dedo e dedilhado ----- */
    var cons = mel.map(function () { return { min: 1, max: MAXF }; });
    for (i = 0; i < n; i++) {
      var pl = plan[i], c = cons[i];
      if (pl.pre) { if (THI) c.max = Math.min(c.max, MAXF - 1); else c.min = Math.max(c.min, 2); }   // apojatura abaixo da nota
      if (pl.main) {
        if (pl.main.kind === 'turn') { c.min = Math.max(c.min, 2); c.max = Math.min(c.max, MAXF - 1); }
        else if (THI) c.min = Math.max(c.min, 2);              // vizinha superior = dedo de número menor
        else c.max = Math.min(c.max, MAXF - 1);
      }
      if (i > 0 && plan[i - 1].lead) {
        var ld = plan[i - 1].lead, cnt = ld.notes.length;
        if ((ld.dir > 0) !== THI) c.min = Math.max(c.min, cnt + 1); else c.max = Math.min(c.max, MAXF - cnt);
      }
    }
    var fin = fingerSolver(mel.map(function (m) { return m.midi; }), cons, fifths);

    /* ----- eventos da mão direita ----- */
    var events = [];
    var melEv = mel.map(function (m, i) {
      var spt = sptAt(m.t);
      var ph = phraseOf[i];
      var vel = 0.9 + (m.d >= 192 ? 0.06 : 0) + (isStart[i] ? 0.02 : 0) - (m.d <= 24 ? 0.07 : 0);
      var e = {
        t: m.t, pt: m.t, mt: m.t, d: m.d, pd: m.d, sd: m.d, role: 'mel', hand: 'R', midi: m.midi, fin: fin[i],
        vel: Math.min(1, vel), mi: i, ly: m.ly, ci: chordAt(m.t).idx, gr: null, grKind: null, sym: null, fer: m.fer
      };
      return e;
    });
    var seq = 0;
    function addOrn(t, d, midi, fng, vel, parent, mt) {
      var e = { t: t, pt: t, d: d, pd: d, sd: d, role: 'orn', hand: 'R', midi: midi, fin: fng, vel: vel, ci: parent.ci, mi: parent.mi, ornOf: parent.mi, mt: mt == null ? parent.t : mt };
      events.push(e); return e;
    }
    for (i = 0; i < n; i++) {
      var e0 = melEv[i], pl2 = plan[i], spt2 = sptAt(mel[i].t), f0 = e0.fin;
      var sSh = 0.075 / spt2;                              // duração de nota de adorno (≈75 ms)
      // apojatura
      if (pl2.pre) {
        var g = Math.max(5, Math.min(14, 0.08 / spt2));
        e0.gr = [pl2.pre.midi]; e0.grKind = 'slash';
        var gev = addOrn(mel[i].t - g, g, pl2.pre.midi, THI ? Math.min(MAXF, f0 + 1) : Math.max(1, f0 - 1), 0.62, e0);
        gev.sd = g * 1.2;
        if (i > 0) {
          var pv = melEv[i - 1], room = (mel[i].t - g) - pv.pt;
          if (room >= 12 && room < pv.pd) { pv.pd = room; pv.sd = room; }
        }
      }
      // escadinha de ligação → notas "grace" da próxima nota, tocadas no fim da nota i
      if (pl2.lead && i + 1 < n) {
        var ld2 = pl2.lead, cn = ld2.notes.length, s2 = 0.105 / spt2;
        var tn = mel[i + 1].t, tstart = tn - cn * s2;
        melEv[i].pd = Math.max(12, tstart - melEv[i].pt); melEv[i].sd = melEv[i].pd;
        var nf = fin[i + 1];
        for (var q = 0; q < cn; q++) {
          var ff = (ld2.dir > 0) !== THI ? nf - (cn - q) : nf + (cn - q);
          addOrn(tstart + q * s2, s2, ld2.notes[q], Math.max(1, Math.min(MAXF, ff)), 0.66, melEv[i + 1], mel[i].t);
        }
        melEv[i + 1].gr = ld2.notes.slice(); melEv[i + 1].grKind = 'run';
      }
      // mordente / grupeto / trinado
      if (pl2.main) {
        var kd = pl2.main.kind, up = stepScale(mel[i].midi, 1), lo = stepScale(mel[i].midi, -1);
        var fu = THI ? Math.max(1, f0 - 1) : Math.min(MAXF, f0 + 1), fl = THI ? Math.min(MAXF, f0 + 1) : Math.max(1, f0 - 1);   // fu = dedo da nota vizinha superior
        var dTot = e0.pd, tt = mel[i].t, dsec = dTot * spt2;
        if (kd === 'mordent') {
          var s = Math.min(sSh, dTot / 5);
          e0.pd = s; e0.sd = s; e0.sym = 'mordent';
          addOrn(tt + s, s, up, fu, 0.62, e0);
          addOrn(tt + 2 * s, dTot - 2 * s, mel[i].midi, f0, 0.8, e0);
        } else if (kd === 'trill') {
          var st = Math.min(0.07 / spt2, dTot / 8);
          var tot = Math.min(0.55 * dsec, 1.2) / spt2;
          var K = Math.max(2, 2 * Math.floor(tot / (2 * st)));
          e0.pd = st; e0.sd = st; e0.sym = 'trill';
          for (var j = 1; j <= K; j++) {
            if (j < K) addOrn(tt + j * st, st, j % 2 ? up : mel[i].midi, j % 2 ? fu : f0, j % 2 ? 0.6 : 0.68, e0);
            else addOrn(tt + j * st, dTot - K * st, mel[i].midi, f0, 0.78, e0);
          }
        } else if (kd === 'turn') {
          var s3 = 0.085 / spt2, tailHold = 0.3 / spt2;
          var h0 = dTot - 4 * s3 - tailHold;
          if (h0 < 0.4 * dTot) { // sem espaço: mordente
            var s4 = Math.min(sSh, dTot / 5); e0.pd = s4; e0.sd = s4; e0.sym = 'mordent';
            addOrn(tt + s4, s4, up, fu, 0.62, e0); addOrn(tt + 2 * s4, dTot - 2 * s4, mel[i].midi, f0, 0.8, e0);
          } else {
            e0.pd = h0; e0.sd = h0; e0.sym = 'turn';
            addOrn(tt + h0, s3, up, fu, 0.6, e0);
            addOrn(tt + h0 + s3, s3, mel[i].midi, f0, 0.64, e0);
            addOrn(tt + h0 + 2 * s3, s3, lo, fl, 0.6, e0);
            addOrn(tt + h0 + 3 * s3, dTot - h0 - 3 * s3, mel[i].midi, f0, 0.74, e0);
          }
        }
      }
    }
    melEv.forEach(function (e) { events.push(e); });

    /* ===================== MÃO ESQUERDA ===================== */
    var slots = [];
    minfo.forEach(function (m) {
      var base = m.t0 - m.pad, sc = Math.round((m.len + m.pad) / m.pulse);
      for (var s = 0; s < sc; s++) {
        var tt = base + s * m.pulse;
        if (tt >= m.t0 - 0.5) slots.push({ t: Math.round(tt), k: s, sc: sc, m: m.idx });
      }
    });
    // garante um slot no início de cada acorde
    chords.forEach(function (c) {
      var ok = slots.some(function (s) { return Math.abs(s.t - c.t) < 1; });
      if (!ok) {
        var mi = mOf(c.t), m = minfo[mi];
        slots.push({ t: Math.round(c.t), k: Math.max(0, Math.round((c.t - (m.t0 - m.pad)) / m.pulse)), sc: Math.round((m.len + m.pad) / m.pulse), m: mi, extra: true });
      }
    });
    slots.sort(function (a, b) { return a.t - b.t; });
    var lastCi = -1;
    slots.forEach(function (s, si) {
      var c = chordAt(s.t);
      s.c = c; s.first = c.idx !== lastCi; lastCi = c.idx;
      var nextT = si + 1 < slots.length ? slots[si + 1].t : total;
      s.d = Math.max(12, Math.min(nextT, c.t + c.d, minfo[s.m].t0 + minfo[s.m].len) - s.t);
      if (s.d < 12) s.d = nextT - s.t;
    });
    var P6 = [0, 1, 2, 3, 2, 1], P4 = [0, 1, 3, 1], P6s = [0, 1, 3, 1, 3, 1];
    slots.forEach(function (s) {
      var c = s.c, sh = c.sh, m = minfo[s.m], spb = Math.max(1, Math.round(m.beat / m.pulse));
      var chordEnd = c.t + c.d, isDown = s.k % spb === 0;
      var sd, notes = [];
      if (level === 'acordes') {
        if (s.first || s.k === 0) {
          notes.push({ midi: sh.R, fin: LF.bass, role: 'bass' });
        } else {
          sh.block.forEach(function (mm, j) { notes.push({ midi: mm, fin: sh.blockFing[j], role: 'acc' }); });
        }
        sd = pedal ? s.d * 1.05 : s.d * 0.95;
        if (s.first || s.k === 0) sd = pedal ? Math.min(chordEnd - s.t, s.d * 2) : s.d * 0.95;
      } else {
        var pat = level === 'arp2' ? P6 : (s.sc % 3 === 0 ? P6s : P4);
        var li = s.first ? 0 : pat[s.k % pat.length];
        notes.push({ midi: sh.ladder[li], fin: LF.ladder[li], role: li === 0 ? 'bass' : 'acc' });
        sd = pedal ? Math.max(s.d, chordEnd - s.t) : s.d * 1.1;
        if (sd > 3 * 384) sd = 3 * 384;
      }
      notes.forEach(function (nt) {
        var vel = nt.role === 'bass' ? 0.78 : (level === 'acordes' ? 0.55 : 0.5 + (isDown ? 0.07 : 0));
        if (level === 'arp2' && nt.role === 'acc') vel -= 0.02;
        events.push({ t: s.t, pt: s.t, mt: s.t, d: s.d, pd: s.d, sd: sd, role: nt.role, hand: 'L', midi: nt.midi, fin: nt.fin, vel: vel, ci: c.idx });
      });
    });

    var rank = { bass: 0, acc: 1, orn: 2, mel: 3 };
    events.sort(function (a, b) { return (a.pt - b.pt) || (rank[a.role] - rank[b.role]) || (a.midi - b.midi); });

    var lo = 999, hi = 0;
    events.forEach(function (e) { if (e.midi < lo) lo = e.midi; if (e.midi > hi) hi = e.midi; });
    return {
      T: T, fifths: fifths, level: level, orn: ornLevel, pedal: pedal, minfo: minfo, chords: chords, events: events,
      total: total, lo: lo, hi: hi, tonicMajor: tonicMajor
    };
  }

  /* ---------- escolha automática do tom ---------- */
  function arrange(h, opts) {
    opts = opts || {};
    var mode = opts.mode || 'facil';
    var melMin = 999, melMax = 0, sum = 0;
    h.mel.forEach(function (r) { if (r[2] < melMin) melMin = r[2]; if (r[2] > melMax) melMax = r[2]; sum += r[2]; });
    var mean = sum / Math.max(1, h.mel.length);
    var cands = [], i;
    if (mode === 'manual') cands.push(opts.T || 0);
    else if (mode === 'original') cands.push(0);
    else for (i = -6; i <= 5; i++) cands.push(i);
    var best = null, bestScore = Infinity;
    cands.forEach(function (T) {
      var fifths = fifthsFromPc(mod(((h.k * 7) % 12 + 12) % 12 + T, 12));
      var lo = melMin + T, hi = melMax + T;
      var sc = 1.3 * Math.abs(fifths) + 0.5 * Math.abs(T) + 0.12 * Math.abs(mean + T - 70);
      if (lo < 58) sc += (58 - lo) * 3;
      if (hi > 83) sc += (hi - 83) * 3;
      if (sc < bestScore) { bestScore = sc; best = T; }
    });
    var r = arrangeFor(h, best, opts);
    r.keyName = ptName(mod(h.k * 7 + r.T + (h.md ? 9 : 0) + 120, 12), r.fifths) + (h.md ? ' menor' : ' maior');
    r.keyNameShort = ptName(mod(h.k * 7 + r.T + (h.md ? 9 : 0) + 120, 12), r.fifths) + (h.md ? 'm' : '');
    return r;
  }

  return {
    Q: Q, QUAL: QUAL, arrange: arrange, arrangeFor: arrangeFor, measureInfo: measureInfo,
    chordName: chordName, pcName: pcName, ptName: ptName, fifthsFromPc: fifthsFromPc, fingerLine: fingerLine, isBlack: isBlack
  };
});
