/* harpview.js — HARPA ANIMADA (SVG), no lugar do teclado quando o instrumento é a harpa.
 *
 *   • cordas na janela da música (Dó = vermelha, Fá = azul-escura, como numa harpa de verdade)
 *   • cada corda mostra o nome da nota que ela toca AGORA (ex.: Fá♯, Mi♭) — muda quando a alavanca/pedal muda
 *   • harpa de alavancas: uma alavanca por corda gira ao ser acionada
 *   • harpa de pedais: discos no pescoço + painel dos 7 pedais (Ré Dó Si | Mi Fá Sol Lá) que deslizam entre ♭ ♮ ♯
 *   • aviso antecipado da próxima troca: anel pulsando na corda/pedal + painel "Próxima troca" com barra de urgência
 *   • corda tocada: brilha na cor da mão (vermelho = direita · azul = esquerda), vibra e some aos poucos
 *   • MÃOS: o polegar (1) fica sempre do lado AGUDO (junto ao peito), nas duas mãos, e o anular (4) do lado grave —
 *     o inverso do piano. Cada mão é desenhada com os 4 dedos; o dedo que toca acende e o polegar é destacado.
 *
 *   view.frame(active, chord, ctx)  ctx = { sec, playing, recent, state, upcoming, look }
 */
(function (root) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var VW = 1080, VH = 470;
  var FONT = 'Trebuchet MS,Verdana,sans-serif';
  var HAND = { L: { badge: '#2f80d8', glow: '#79b6ff' }, R: { badge: '#e2483c', glow: '#ff9d8f' } };
  var ACC = { '-1': '♭', '0': '', '1': '♯' };

  var THEMES = {
    harpa: { panel0: '#2d1219', panel1: '#0e050a', trim: '#dcb55f', accent: '#f4cc55', label: '#f7ebd3', wood0: '#8a4126', wood1: '#3c180d', gut: '#f0e7d0', name: 'Harpa de concerto' },
    harpa_celta: { panel0: '#15281d', panel1: '#07120c', trim: '#c9945a', accent: '#e8bb6e', label: '#e9f2e2', wood0: '#93612f', wood1: '#432609', gut: '#efe6cc', name: 'Harpa de alavancas' }
  };

  function el(tag, attrs, parent, text) {
    var e = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  function HarpView(container, voice, cfg, range, opts) {
    this.container = container; this.voice = THEMES[voice] ? voice : (cfg.kind === 'pedal' ? 'harpa' : 'harpa_celta');
    this.cfg = cfg; this.opts = opts || {};
    this.HE = root.HarpEngine;
    this.style = this.opts.noteStyle || 'cifra';
    this.showNames = !!this.opts.showNames;
    // janela de cordas: a faixa usada pela música, com folga, no mínimo 3 oitavas
    var lo = Math.max(cfg.lo, range.lo - 1), hi = Math.min(cfg.hi, range.hi + 1);
    var guard = 0;
    while (hi - lo + 1 < 22 && guard++ < 60) { if (lo > cfg.lo) lo--; if (hi - lo + 1 < 22 && hi < cfg.hi) hi++; }
    this.lo = lo; this.hi = hi;
    this.build();
  }

  HarpView.prototype.build = function () {
    var self = this, T = THEMES[this.voice], cfg = this.cfg, HE = this.HE, i, v = this.voice;
    this.container.innerHTML = '';
    var svg = el('svg', { viewBox: '0 0 ' + VW + ' ' + VH, width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid meet' }, this.container);
    svg.style.display = 'block'; this.svg = svg;
    var defs = el('defs', null, svg);
    function grad(id, stops, x2, y2) {
      var g = el('linearGradient', { id: id + v, x1: 0, y1: 0, x2: x2, y2: y2 }, defs);
      stops.forEach(function (s) { el('stop', { offset: s[0], 'stop-color': s[1], 'stop-opacity': s[2] == null ? 1 : s[2] }, g); });
    }
    grad('pn', [['0%', T.panel0], ['100%', T.panel1]], 0, 1);
    grad('wd', [['0%', T.wood0], ['55%', T.wood1], ['100%', T.wood0]], 0, 1);
    grad('fadeL', [['0%', T.panel1, 1], ['100%', T.panel1, 0]], 1, 0);
    grad('fadeR', [['0%', T.panel1, 0], ['100%', T.panel1, 1]], 1, 0);
    var rg = el('radialGradient', { id: 'gl' + v, cx: '50%', cy: '30%', r: '70%' }, defs);
    el('stop', { offset: '0%', 'stop-color': T.accent, 'stop-opacity': 0.14 }, rg);
    el('stop', { offset: '100%', 'stop-color': T.accent, 'stop-opacity': 0 }, rg);
    el('rect', { x: 0, y: 0, width: VW, height: VH, fill: 'url(#pn' + v + ')' }, svg);
    el('rect', { x: 0, y: 0, width: VW, height: VH, fill: 'url(#gl' + v + ')' }, svg);

    /* ---------- geometria ---------- */
    var n = this.hi - this.lo + 1, M = 54, sp = Math.min(46, (VW - 2 * M) / Math.max(1, n - 1));
    var x0 = (VW - sp * (n - 1)) / 2, TOP0 = 152, TOP1 = 226, BOT0 = 412, BOT1 = 398;
    this.sp = sp;
    function tOf(k) { return n > 1 ? k / (n - 1) : 0; }
    function yTop(k) { return TOP0 + (TOP1 - TOP0) * (1 - Math.pow(1 - tOf(k), 1.55)); }   // curva harmônica: cordas encurtam rápido no começo e depois mais devagar
    function yBot(k) { return BOT0 + (BOT1 - BOT0) * tOf(k); }

    /* ---------- pescoço (curva) e caixa de ressonância ---------- */
    var up = [], dn = [];
    for (i = -1; i <= n; i++) { var xx = x0 + i * sp, tk = Math.max(0, Math.min(n - 1, i)); up.push([xx, yTop(tk) - 36 + (i < 0 ? -4 : 0)]); dn.push([xx, yTop(tk) - 7]); }
    var d = 'M' + up.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' L');
    d += ' L' + dn.slice().reverse().map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' L') + ' Z';
    el('path', { d: d, fill: 'url(#wd' + v + ')', stroke: T.trim, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }, svg);
    // friso dourado ao longo do pescoço
    el('path', { d: 'M' + dn.map(function (p) { return p[0].toFixed(1) + ',' + (p[1] - 6).toFixed(1); }).join(' L'), fill: 'none', stroke: T.trim, 'stroke-width': 1.4, opacity: 0.65 }, svg);
    var sbY0 = yBot(0) - 2, sb = el('path', { fill: 'url(#wd' + v + ')', stroke: T.trim, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }, svg);
    var bp = [], tp = [];
    for (i = -1; i <= n; i++) { var xb = x0 + i * sp, kb = Math.max(0, Math.min(n - 1, i)); tp.push([xb, yBot(kb) - 3]); bp.push([xb, yBot(kb) + 30]); }
    sb.setAttribute('d', 'M' + tp.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' L') + ' L' + bp.slice().reverse().map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' L') + ' Z');
    // veios da madeira
    for (i = 0; i < 5; i++) el('path', { d: 'M' + (x0 - sp) + ',' + (yBot(0) + 8 + i * 4.5) + ' L' + (x0 + sp * n) + ',' + (yBot(n - 1) + 8 + i * 4.5), stroke: T.trim, 'stroke-width': 0.8, opacity: 0.16, fill: 'none' }, svg);

    /* ---------- cordas ---------- */
    this.str = {}; this.byLetter = [[], [], [], [], [], [], []];
    var gStr = el('g', null, svg), gHand = el('g', null, svg), gLev = el('g', null, svg), gHnd = el('g', null, svg), gBdg = el('g', null, svg), gLbl = el('g', null, svg);
    this.hand = {};
    ['L', 'R'].forEach(function (h) {
      var col = HAND[h].badge, g = el('g', { opacity: 0 }, gHnd);
      var o = { g: g, body: el('rect', { rx: 15, height: 30, fill: col, 'fill-opacity': 0.16, stroke: col, 'stroke-opacity': 0.55, 'stroke-width': 1.5 }, g), tips: {} };
      o.dir = el('path', { fill: col, opacity: 0.8 }, g);                        // seta ▶ do lado do polegar (agudo)
      for (var f = 1; f <= 4; f++) {
        var tg = el('g', null, g), th = f === 1;
        var sh = th ? el('ellipse', { rx: 17, ry: 12, fill: col, 'fill-opacity': 0.9, stroke: '#fff', 'stroke-width': 2 }, tg) : el('circle', { r: 10, fill: col, 'fill-opacity': 0.35, stroke: col, 'stroke-width': 2 }, tg);
        var tx = el('text', { y: 5, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': th ? 15 : 13, 'font-weight': 'bold', fill: '#fff' }, tg, String(f));
        var cap = th ? el('text', { y: 28, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': 11, 'font-weight': 'bold', fill: '#fff', opacity: 0.9 }, tg, 'polegar') : null;
        o.tips[f] = { g: tg, shape: sh, txt: tx, cap: cap };
      }
      self.hand[h] = o;
    });
    for (i = 0; i < n; i++) {
      var sidx = this.lo + i, L = sidx % 7, oct = Math.floor(sidx / 7), x = x0 + i * sp, yt = yTop(i), yb = yBot(i);
      var isC = L === 0, isF = L === 3, bass = sidx < 7 * 3 + 3;
      var wdt = clamp(2.6 - tOf(i) * 1.2 + (bass ? 1.1 : 0), 1.4, 3.8);
      var col = isC ? '#d63a35' : (isF ? '#1e2d63' : (bass ? '#d9c08a' : T.gut));
      var halo = el('line', { x1: x, x2: x, y1: yt, y2: yb, stroke: '#fff', 'stroke-width': wdt + 8, 'stroke-linecap': 'round', opacity: 0 }, gStr);
      if (isF) el('line', { x1: x, x2: x, y1: yt, y2: yb, stroke: '#c5d0f2', 'stroke-width': wdt + 1.6, opacity: 0.9 }, gStr);
      var line = el('path', { d: 'M' + x + ',' + yt + ' L' + x + ',' + yb, stroke: col, 'stroke-width': wdt, fill: 'none', 'stroke-linecap': 'round' }, gStr);
      var S = { i: i, sidx: sidx, L: L, oct: oct, x: x, yt: yt, yb: yb, line: line, halo: halo, col: col, w: wdt, acc: null, disp: 0, tgt: 0, flip: 0, vib: false };
      // alavanca (harpa de alavancas) ou disco (pedais)
      var lg = el('g', null, gLev);
      if (cfg.kind === 'lever') {
        el('rect', { x: x - 4.5, y: yt - 9, width: 9, height: 7, rx: 2, fill: T.trim, opacity: 0.9 }, lg);
        var fl = el('g', { transform: 'translate(' + x + ',' + (yt + 1) + ')' }, lg);
        S.flapArm = el('line', { x1: 0, y1: 0, x2: -11, y2: 0, stroke: T.trim, 'stroke-width': 3, 'stroke-linecap': 'round' }, fl);
        S.flapKnob = el('circle', { cx: -11, cy: 0, r: 3.6, fill: '#fff' }, fl);
        S.flap = fl;
      } else {
        S.discA = el('circle', { cx: x - 4, cy: yt + 1, r: 4.2, fill: T.trim, stroke: '#00000055', 'stroke-width': 0.8 }, lg);
        S.discB = el('circle', { cx: x + 4, cy: yt + 1, r: 4.2, fill: T.trim, stroke: '#00000055', 'stroke-width': 0.8 }, lg);
      }
      S.ring = el('circle', { cx: x, cy: yt + 1, r: 11, fill: 'none', stroke: T.accent, 'stroke-width': 2.6, opacity: 0 }, gLev);
      S.arrow = el('text', { x: x, y: yt - 42, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': 20, 'font-weight': 'bold', fill: T.accent, opacity: 0 }, gLev, '');
      // nome da nota agora
      S.lbl = el('text', { x: x, y: yBot(i) + 52, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': Math.min(17, sp * 0.45), 'font-weight': 'bold', fill: T.label, opacity: 0.8 }, gLbl, '');
      if (isC) el('circle', { cx: x, cy: yb + 18, r: 3, fill: '#d63a35' }, gLbl);
      // distintivo do dedo
      var br = Math.max(11, Math.min(16, sp * 0.4)); this.br = br;
      var bg = el('g', { opacity: 0, transform: 'translate(' + x + ',' + (yt + (yb - yt) * 0.55) + ')' }, gBdg);
      S.bc = el('circle', { r: br, fill: '#fff', stroke: '#fff', 'stroke-width': 2 }, bg);
      S.bt = el('text', { y: br * 0.38, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': br * 1.15, 'font-weight': 'bold', fill: '#fff' }, bg, '');
      S.bg = bg;
      this.str[sidx] = S; this.byLetter[L].push(S);
    }
    // bordas esmaecidas: a harpa continua além da janela
    el('rect', { x: 0, y: 100, width: 70, height: 340, fill: 'url(#fadeL' + v + ')' }, svg);
    el('rect', { x: VW - 70, y: 100, width: 70, height: 340, fill: 'url(#fadeR' + v + ')' }, svg);

    /* ---------- cabeçalho: acorde · legenda · painel da próxima troca ---------- */
    this.chordTxt = el('text', { x: 28, y: 52, 'font-family': FONT, 'font-size': 44, 'font-weight': 'bold', fill: T.accent }, svg, '');
    this.chordSub = el('text', { x: 30, y: 80, 'font-family': FONT, 'font-size': 18, fill: T.label, opacity: 0.8 }, svg, '');
    var lg2 = el('g', { 'font-family': FONT, 'font-size': 16, fill: T.label }, svg);
    el('circle', { cx: 38, cy: 100, r: 8, fill: HAND.R.badge }, lg2); el('text', { x: 52, y: 106 }, lg2, 'direita');
    el('circle', { cx: 138, cy: 100, r: 8, fill: HAND.L.badge }, lg2); el('text', { x: 152, y: 106 }, lg2, 'esquerda');
    // orientação dos dedos na harpa: polegar (1) = nota mais aguda, junto ao peito — nas duas mãos
    var sg = el('g', { transform: 'translate(236,100)', 'font-family': FONT, 'font-size': 14, fill: T.label }, svg);
    el('text', { x: 0, y: 5, opacity: 0.8 }, sg, 'graves ◀');
    [4, 3, 2, 1].forEach(function (f, k) {
      var cx = 78 + k * 27;
      if (f === 1) el('ellipse', { cx: cx + 2, cy: 0, rx: 14, ry: 10, fill: T.accent }, sg);
      else el('circle', { cx: cx, cy: 0, r: 9, fill: 'none', stroke: T.label, 'stroke-opacity': 0.7, 'stroke-width': 1.6 }, sg);
      el('text', { x: cx + (f === 1 ? 2 : 0), y: 5, 'text-anchor': 'middle', 'font-weight': 'bold', fill: f === 1 ? '#1b1405' : T.label }, sg, String(f));
    });
    el('text', { x: 78 + 4 * 27 + 8, y: 5, opacity: 0.8 }, sg, '▶ agudos · peito  (polegar = mais agudo)');

    var px = cfg.kind === 'pedal' ? 392 : 430;
    var panel = el('g', null, svg); this.panel = panel;
    el('rect', { x: px, y: 8, width: (cfg.kind === 'pedal' ? 300 : 626), height: 84, rx: 12, fill: '#000', opacity: 0.28, stroke: T.trim, 'stroke-opacity': 0.5 }, panel);
    this.nextLbl = el('text', { x: px + 16, y: 28, 'font-family': FONT, 'font-size': 14, fill: T.label, opacity: 0.75 }, panel, 'Próxima troca');
    this.nextTxt = el('text', { x: px + 16, y: 62, 'font-family': FONT, 'font-size': 32, 'font-weight': 'bold', fill: T.label }, panel, '—');
    this.nextBar = el('rect', { x: px + 16, y: 76, width: 0, height: 6, rx: 3, fill: T.accent }, panel);
    el('rect', { x: px + 16, y: 76, width: (cfg.kind === 'pedal' ? 268 : 596), height: 6, rx: 3, fill: '#fff', opacity: 0.1 }, panel);
    this.nextHand = el('circle', { cx: px + 290, cy: 48, r: 12, fill: HAND.R.badge, opacity: 0 }, panel);
    this.nextHandT = el('text', { x: px + 290, y: 53, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': 14, 'font-weight': 'bold', fill: '#fff', opacity: 0 }, panel, '');
    this.panelW = cfg.kind === 'pedal' ? 300 : 626; this.px = px;

    if (cfg.kind === 'pedal') this.buildPedals(svg, T);
    this.T = T; this.sig = null; this.pend = {}; this.lastAcc = {};
  };

  /* painel dos 7 pedais: cada pedal desliza entre ♭ (em cima) · ♮ (meio) · ♯ (embaixo) */
  HarpView.prototype.buildPedals = function (svg, T) {
    var HE = this.HE, g = el('g', { transform: 'translate(712,8)' }, svg), self = this;
    el('rect', { x: 0, y: 0, width: 352, height: 84, rx: 12, fill: '#000', opacity: 0.28, stroke: T.trim, 'stroke-opacity': 0.5 }, g);
    this.ped = {};
    var names = ['D', 'C', 'B', 'E', 'F', 'G', 'A'], pitch = 43, gap = 16, ox = 22, top = 14, h = 40;
    HE.PEDAL_ORDER.forEach(function (L, i) {
      var cx = ox + i * pitch + (i >= 3 ? gap : 0);
      el('rect', { x: cx - 6, y: top - 2, width: 12, height: h + 4, rx: 6, fill: '#000', opacity: 0.45 }, g);
      [-1, 0, 1].forEach(function (a) { el('circle', { cx: cx, cy: top + 4 + (a + 1) * (h - 8) / 2, r: 2, fill: T.label, opacity: 0.45 }, g); });
      var knob = el('circle', { cx: cx, cy: top + 4 + (h - 8) / 2, r: 8, fill: T.trim, stroke: '#00000066', 'stroke-width': 1.2 }, g);
      var ring = el('circle', { cx: cx, cy: top + 4 + (h - 8) / 2, r: 12, fill: 'none', stroke: T.accent, 'stroke-width': 2.4, opacity: 0 }, g);
      el('text', { x: cx, y: 74, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': 15, 'font-weight': 'bold', fill: T.label }, g, names[i]);
      self.ped[L] = { cx: cx, knob: knob, ring: ring, top: top + 4, span: h - 8, d: 0.5, t: 0.5 };
    });
    el('line', { x1: ox + 3 * pitch - pitch / 2 + gap / 2 + 4, x2: ox + 3 * pitch - pitch / 2 + gap / 2 + 4, y1: 10, y2: 70, stroke: T.label, 'stroke-opacity': 0.3, 'stroke-dasharray': '3 3' }, g);
    var sym = ['♭', '♮', '♯'];
    sym.forEach(function (s, k) { el('text', { x: 346, y: 24 + k * 18, 'text-anchor': 'end', 'font-family': 'Georgia,serif', 'font-size': 14, fill: T.label, opacity: 0.6 }, g, s); });
  };

  HarpView.prototype.setNames = function (on) { this.showNames = !!on; this.sig = null; };

  function noteName(HE, L, acc, style, oct, withOct) {
    var s = (style === 'solfejo' ? HE.PTN[L] : HE.LET[L]) + (acc ? ACC[acc] : '');
    return withOct ? s + oct : s;
  }

  /* chamado a cada quadro */
  HarpView.prototype.frame = function (active, chord, ctx) {
    ctx = ctx || {};
    var self = this, cfg = this.cfg, HE = this.HE, T = this.T, now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    var sec = ctx.sec || 0, state = ctx.state, i, k;
    if (chord) { this.chordTxt.textContent = chord.name; this.chordSub.textContent = chord.sub || ''; }

    /* --- estado das alavancas / pedais --- */
    if (state) {
      if (cfg.kind === 'pedal') {
        for (var L = 0; L < 7; L++) {
          var P = this.ped[L], a = state[L];
          P.t = (a + 1) / 2;
          if (this.lastAcc['p' + L] != null && this.lastAcc['p' + L] !== a) P.flash = now;
          this.lastAcc['p' + L] = a;
          if (Math.abs(P.d - P.t) > 0.004) P.d += (P.t - P.d) * 0.3; else P.d = P.t;
          var py = P.top + P.d * P.span;
          P.knob.setAttribute('cy', py.toFixed(1)); P.ring.setAttribute('cy', py.toFixed(1));
        }
      }
      for (k in this.str) {
        var S = this.str[k], acc = cfg.kind === 'pedal' ? state[S.L] : state[S.sidx - cfg.lo];
        var raised = cfg.kind === 'pedal' ? (acc + 1) / 2 : (acc > cfg.base[S.L] ? 1 : 0);
        if (S.acc !== acc) {
          if (S.acc != null) S.flip = now;
          S.acc = acc;
          S.lbl.textContent = noteName(HE, S.L, acc, this.style, S.oct, S.L === 0);
          S.lbl.setAttribute('fill', acc !== cfg.base[S.L] && cfg.kind === 'lever' || (cfg.kind === 'pedal' && acc !== 0) ? T.accent : T.label);
        }
        S.tgt = raised;
        if (Math.abs(S.disp - S.tgt) > 0.004) S.disp += (S.tgt - S.disp) * 0.3; else S.disp = S.tgt;
        if (cfg.kind === 'lever') {
          S.flap.setAttribute('transform', 'translate(' + S.x + ',' + (S.yt + 1) + ') rotate(' + (62 * (1 - S.disp)).toFixed(1) + ')');
          S.flapKnob.setAttribute('fill', S.disp > 0.5 ? T.accent : '#d8d2c0');
        } else {
            S.discA.setAttribute('cx', (S.x - 2 - 2.5 * (1 - Math.abs(S.disp - 0.5) * 2)).toFixed(1));
          S.discB.setAttribute('cx', (S.x + 2 + 2.5 * (1 - Math.abs(S.disp - 0.5) * 2)).toFixed(1));
          S.discA.setAttribute('fill', acc === 0 ? T.trim : (acc > 0 ? '#ff8f7a' : '#8fb7ff'));
          S.discB.setAttribute('fill', acc === 0 ? T.trim : (acc > 0 ? '#ff8f7a' : '#8fb7ff'));
        }
        var fl = S.flip ? clamp(1 - (now - S.flip) / 0.7, 0, 1) : 0;
        S.lbl.setAttribute('font-size', (Math.min(17, this.sp * 0.45) * (1 + 0.28 * fl)).toFixed(1));
      }
    }

    /* --- avisos de troca à vista --- */
    var pend = {}, pendLetter = {}, upc = ctx.upcoming || [], look = ctx.look || 192, first = null;
    upc.sort(function (a, b) { return a.dt - b.dt; });
    upc.forEach(function (u, q) {
      if (q === 0) first = u;
      var urg = 1 - u.dt / look;
      u.cue.changes.forEach(function (c) {
        if (cfg.kind === 'pedal') pendLetter[c.L] = { urg: Math.max(pendLetter[c.L] ? pendLetter[c.L].urg : 0, urg), up: c.to > c.from };
        else pend[c.key] = { urg: urg, up: c.to > c.from };
      });
    });
    var pulse = 0.5 + 0.5 * Math.sin(now * 9);
    for (k in this.str) {
      var S2 = this.str[k], p = cfg.kind === 'pedal' ? pendLetter[S2.L] : pend[S2.sidx];
      if (p) {
        S2.ring.setAttribute('opacity', (0.35 + 0.65 * p.urg * (0.6 + 0.4 * pulse)).toFixed(2));
        S2.ring.setAttribute('r', (10 + 3 * pulse * (0.4 + p.urg)).toFixed(1));
        S2.arrow.setAttribute('opacity', (0.5 + 0.5 * p.urg).toFixed(2));
        if (S2.arrowDir !== p.up) { S2.arrowDir = p.up; S2.arrow.textContent = p.up ? '▲' : '▼'; }
      } else if (S2.arrowDir !== undefined || S2.ring.getAttribute('opacity') !== '0') {
        S2.ring.setAttribute('opacity', 0); S2.arrow.setAttribute('opacity', 0); S2.arrowDir = undefined;
      }
      // brilho curto depois que a alavanca/pedal troca
      var fl2 = S2.flip ? clamp(1 - (now - S2.flip) / 0.7, 0, 1) : 0;
      if (fl2 > 0 && !p) { S2.ring.setAttribute('opacity', (0.9 * fl2).toFixed(2)); S2.ring.setAttribute('r', (10 + 8 * (1 - fl2)).toFixed(1)); }
    }
    if (cfg.kind === 'pedal') for (var L2 = 0; L2 < 7; L2++) {
      var PP = this.ped[L2], q2 = pendLetter[L2], f3 = PP.flash ? clamp(1 - (now - PP.flash) / 0.7, 0, 1) : 0;
      if (q2) { PP.ring.setAttribute('opacity', (0.35 + 0.65 * q2.urg * (0.6 + 0.4 * pulse)).toFixed(2)); PP.ring.setAttribute('r', (12 + 3 * pulse).toFixed(1)); }
      else PP.ring.setAttribute('opacity', (0.9 * f3).toFixed(2));
    }
    // painel "próxima troca"
    var txt = 'nenhuma à vista', urg0 = 0, hand = null;
    if (first) {
      txt = HE.cueText(first.cue, { cfg: cfg, multiOct: ctx.multiOct || {} }, this.style);
      urg0 = clamp(1 - first.dt / look, 0, 1); hand = first.cue.hand;
      this.nextLbl.textContent = first.cue.reset ? 'Preparar para repetir' : (first.cue.hard ? 'Próxima troca — atenção, difícil' : 'Próxima troca');
    } else this.nextLbl.textContent = 'Próxima troca';
    if (txt !== this._ntxt) { this._ntxt = txt; this.nextTxt.textContent = txt; this.nextTxt.setAttribute('opacity', first ? 1 : 0.4); }
    this.nextBar.setAttribute('width', (urg0 * (this.panelW - 32)).toFixed(1));
    this.nextBar.setAttribute('fill', urg0 > 0.75 ? '#ff7a59' : T.accent);
    if (hand !== this._nhand) {
      this._nhand = hand;
      this.nextHand.setAttribute('opacity', hand ? 1 : 0); this.nextHandT.setAttribute('opacity', hand ? 1 : 0);
      if (hand) { this.nextHand.setAttribute('fill', HAND[hand].badge); this.nextHandT.textContent = hand === 'R' ? 'D' : 'E'; }
    }

    /* --- cordas tocadas: dedos, brilho e vibração --- */
    var best = {}, hands = { L: null, R: null }, ysum = { L: 0, R: 0 }, ycnt = { L: 0, R: 0 };
    (active || []).forEach(function (it) { var e = it.e; if (e.hs == null) return; var c = best[e.hs]; if (!c || it.sec >= c.sec) best[e.hs] = it; });
    var recent = ctx.recent || [], vib = {}, glow = {};
    recent.forEach(function (it) {
      var e = it.e; if (e.hs == null) return;
      var age = sec - it.sec; if (age < 0) return;
      var amp = Math.exp(-age / 0.85) * (0.4 + 0.8 * (e.vel || 0.7));
      var cur = vib[e.hs]; if (!cur || amp > cur.amp) vib[e.hs] = { amp: amp, age: age, hand: e.hand };
    });
    for (k in this.str) {
      var Sx = this.str[k], b = best[Sx.sidx], vb = ctx.playing ? vib[Sx.sidx] : null;
      if (b) {
        var e2 = b.e, H = HAND[e2.hand], sc = e2.role === 'orn' ? 0.82 : 1;
        Sx.bg.setAttribute('opacity', e2.role === 'orn' ? 0.8 : 1);
        Sx.bg.setAttribute('transform', 'translate(' + Sx.x + ',' + (Sx.yt + (Sx.yb - Sx.yt) * (e2.hand === 'L' ? 0.62 : 0.5)).toFixed(1) + ') scale(' + sc + ')');
        Sx.bc.setAttribute('fill', H.badge); Sx.bt.textContent = e2.fin;
        Sx.halo.setAttribute('stroke', H.glow);
        var gl = vb ? clamp(1 - vb.age / 0.7, 0.25, 1) : 0.6;
        Sx.halo.setAttribute('opacity', (0.55 * gl).toFixed(2));
        if (!hands[e2.hand]) hands[e2.hand] = { a: Sx.x, b: Sx.x }; else { hands[e2.hand].a = Math.min(hands[e2.hand].a, Sx.x); hands[e2.hand].b = Math.max(hands[e2.hand].b, Sx.x); }
        ysum[e2.hand] += Sx.yt + (Sx.yb - Sx.yt) * (e2.hand === 'L' ? 0.62 : 0.5); ycnt[e2.hand]++;
      } else {
        if (Sx.bg.getAttribute('opacity') !== '0') Sx.bg.setAttribute('opacity', 0);
        if (vb && vb.age < 0.9) { Sx.halo.setAttribute('stroke', HAND[vb.hand].glow); Sx.halo.setAttribute('opacity', (0.4 * clamp(1 - vb.age / 0.9, 0, 1)).toFixed(2)); }
        else if (Sx.halo.getAttribute('opacity') !== '0') Sx.halo.setAttribute('opacity', 0);
      }
      if (vb && vb.amp > 0.04) {
        var A = 6.5 * vb.amp * Math.sin(2 * Math.PI * (7 + (Sx.sidx % 5)) * vb.age), ym = (Sx.yt + Sx.yb) / 2;
        Sx.line.setAttribute('d', 'M' + Sx.x + ',' + Sx.yt + ' Q' + (Sx.x + A).toFixed(2) + ',' + ym.toFixed(1) + ' ' + Sx.x + ',' + Sx.yb);
        Sx.vib = true;
      } else if (Sx.vib) { Sx.line.setAttribute('d', 'M' + Sx.x + ',' + Sx.yt + ' L' + Sx.x + ',' + Sx.yb); Sx.vib = false; }
    }
    this.drawHands(recent, active, sec);
  };

  /* mãos: cada dedo na última corda que tocou (últimos ~2,5 s); dedos sem informação são estimados em tracejado.
   * Regra da harpa: polegar (1) = corda mais aguda da posição, anular (4) = a mais grave. */
  HarpView.prototype.drawHands = function (recent, active, sec) {
    var self = this, cfg = this.cfg;
    ['L', 'R'].forEach(function (h) {
      var H = self.hand[h], known = {}, nk = 0, f;
      (recent || []).forEach(function (it) {
        var e = it.e;
        if (e.hand !== h || e.hs == null || e.fin < 1 || e.fin > 4 || it.sec > sec + 0.001 || sec - it.sec > 2.6) return;
        if (!self.str[e.hs]) return;
        if (!known[e.fin] || it.sec >= known[e.fin].sec) known[e.fin] = { s: e.hs, sec: it.sec };
      });
      (active || []).forEach(function (it) { var e = it.e; if (e.hand === h && e.hs != null && e.fin >= 1 && e.fin <= 4 && self.str[e.hs]) known[e.fin] = { s: e.hs, sec: it.sec, on: true }; });
      for (f = 1; f <= 4; f++) if (known[f]) nk++;
      if (!nk) { if (H.shown) { H.g.setAttribute('opacity', 0); H.shown = false; } return; }
      // espaçamento médio entre cordas por dedo, para estimar os dedos que ainda não tocaram
      var ks = [], step = 2;
      for (f = 1; f <= 4; f++) if (known[f]) ks.push(f);
      if (ks.length >= 2) { var sum = 0, cnt = 0; for (var i = 1; i < ks.length; i++) { sum += Math.abs(known[ks[i]].s - known[ks[i - 1]].s) / (ks[i] - ks[i - 1]); cnt++; } step = clamp(Math.abs(sum / cnt), 1, 3); }
      var pos = {}, est = {};
      for (f = 1; f <= 4; f++) {
        if (known[f]) pos[f] = known[f].s;
        else {
          var near = ks.slice().sort(function (a, b) { return Math.abs(a - f) - Math.abs(b - f); })[0];
          pos[f] = clamp(Math.round(known[near].s + (near - f) * step), self.lo, self.hi);      // mais agudo = dedo menor
          est[f] = true;
        }
      }
      var xs = [], ys = [], rowY = function (S) { return S.yt + (S.yb - S.yt) * (h === 'L' ? 0.62 : 0.5) + 30; };
      for (f = 1; f <= 4; f++) {
        var S = self.str[pos[f]], T = H.tips[f], isOn = known[f] && known[f].on;
        xs.push(S.x); ys.push(rowY(S));
        T.g.setAttribute('transform', 'translate(' + S.x.toFixed(1) + ',' + rowY(S).toFixed(1) + ')' + (f === 1 ? ' rotate(-14)' : ''));
        T.g.setAttribute('opacity', est[f] ? 0.38 : (isOn ? 1 : 0.8));
        T.shape.setAttribute('stroke-dasharray', est[f] ? '3 3' : '');
        T.shape.setAttribute('fill-opacity', f === 1 ? (isOn ? 1 : 0.8) : (isOn ? 0.95 : 0.35));
        if (f !== 1) T.shape.setAttribute('r', isOn ? 12 : 10);
      }
      var x0 = Math.min.apply(null, xs) - 24, x1 = Math.max.apply(null, xs) + 24, yc = ys.reduce(function (a, b) { return a + b; }, 0) / 4;
      H.body.setAttribute('x', x0.toFixed(1)); H.body.setAttribute('width', (x1 - x0).toFixed(1)); H.body.setAttribute('y', (yc - 15).toFixed(1));
      // seta no lado do polegar (agudo)
      var thumbRight = pos[1] >= pos[4];
      var ax = thumbRight ? x1 + 4 : x0 - 4, dxA = thumbRight ? 9 : -9;
      H.dir.setAttribute('d', 'M' + ax.toFixed(1) + ',' + (yc - 8).toFixed(1) + ' L' + (ax + dxA).toFixed(1) + ',' + yc.toFixed(1) + ' L' + ax.toFixed(1) + ',' + (yc + 8).toFixed(1) + ' Z');
      H.g.setAttribute('opacity', 1); H.shown = true;
    });
  };

  root.HarpView = HarpView;
  root.HarpThemes = THEMES;
})(typeof self !== 'undefined' ? self : this);
