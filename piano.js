/* piano.js — teclado animado (SVG) com digitação: números 1-5 coloridos por mão.
 *   mão esquerda = azul · mão direita = vermelho (notas de adorno aparecem menores).
 * Três aparências, uma para cada voz: "cauda", "suave" e "eletrico".
 */
(function (root) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var VW = 1080, VH = 470;
  var FONT = 'Trebuchet MS,Verdana,sans-serif';
  var PT = ['Dó', 'Dó♯', 'Ré', 'Ré♯', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Sol♯', 'Lá', 'Lá♯', 'Si'];
  var HAND = { L: { badge: '#2f80d8', key: '#8fc2ff', key2: '#5aa0f0' }, R: { badge: '#e2483c', key: '#ffd08a', key2: '#ffae45' } };

  var THEMES = {
    cauda: {
      panel0: '#2a1b10', panel1: '#0d0805', trim: '#c79a4a', accent: '#f0c060', label: '#f6ecd2',
      w0: '#fffdf4', w1: '#eadfc2', wEdge: '#a8946a', b0: '#3a3a40', b1: '#050506', bEdge: '#000', name: 'Piano de cauda'
    },
    suave: {
      panel0: '#25303c', panel1: '#0c1218', trim: '#8fb6d8', accent: '#9ccaf0', label: '#e4eef7',
      w0: '#fbfaf7', w1: '#e6e3dc', wEdge: '#9aa0a8', b0: '#34383f', b1: '#08090b', bEdge: '#000', name: 'Piano suave'
    },
    eletrico: {
      panel0: '#123533', panel1: '#06161a', trim: '#cfd8da', accent: '#3ed1c0', label: '#dff6f2',
      w0: '#fcfcf8', w1: '#e3e6e1', wEdge: '#8d9a99', b0: '#2c2f31', b1: '#060707', bEdge: '#000', name: 'Piano elétrico'
    }
  };

  function el(tag, attrs, parent, text) {
    var e = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function isBlack(m) { var p = ((m % 12) + 12) % 12; return p === 1 || p === 3 || p === 6 || p === 8 || p === 10; }

  function PianoView(container, voice, lo, hi, opts) {
    this.container = container; this.voice = voice || 'cauda';
    this.opts = opts || {};
    // limites: tecla branca ≤ lo e ≥ hi, com folga
    lo = Math.max(21, lo - 1); hi = Math.min(108, hi + 1);
    while (isBlack(lo)) lo--;
    while (isBlack(hi)) hi++;
    var whites = 0, m;
    for (m = lo; m <= hi; m++) if (!isBlack(m)) whites++;
    var guard = 0;
    while (whites < 22 && guard++ < 80) {      // mínimo ~3 oitavas
      if (lo > 24) { lo--; while (isBlack(lo)) lo--; whites++; }
      if (whites < 22 && hi < 105) { hi++; while (isBlack(hi)) hi++; whites++; }
    }
    this.lo = lo; this.hi = hi;
    this.sig = null; this.showNames = !!this.opts.showNames;
    this.build();
  }

  PianoView.prototype.build = function () {
    var T = THEMES[this.voice] || THEMES.cauda, self = this, v = this.voice, m;
    this.container.innerHTML = '';
    var svg = el('svg', { viewBox: '0 0 ' + VW + ' ' + VH, width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid meet' }, this.container);
    svg.style.display = 'block'; this.svg = svg;
    var defs = el('defs', null, svg);
    function grad(id, a, b, vert) {
      var g = el('linearGradient', { id: id + v, x1: 0, y1: 0, x2: vert ? 0 : 1, y2: vert ? 1 : 0 }, defs);
      el('stop', { offset: '0%', 'stop-color': a }, g); el('stop', { offset: '100%', 'stop-color': b }, g);
    }
    grad('pn', T.panel0, T.panel1, true);
    grad('wk', T.w0, T.w1, true);
    grad('bk', T.b0, T.b1, true);
    el('rect', { x: 0, y: 0, width: VW, height: VH, fill: 'url(#pn' + v + ')' }, svg);
    var glow = el('radialGradient', { id: 'gl' + v, cx: '50%', cy: '0%', r: '80%' }, defs);
    el('stop', { offset: '0%', 'stop-color': T.accent, 'stop-opacity': 0.16 }, glow);
    el('stop', { offset: '100%', 'stop-color': T.accent, 'stop-opacity': 0 }, glow);
    el('rect', { x: 0, y: 0, width: VW, height: VH, fill: 'url(#gl' + v + ')' }, svg);

    /* ---- cabeçalho: acorde, legenda das mãos, pedal ---- */
    this.chordTxt = el('text', { x: 28, y: 52, 'font-family': FONT, 'font-size': 44, 'font-weight': 'bold', fill: T.accent }, svg, '');
    this.chordSub = el('text', { x: 30, y: 80, 'font-family': FONT, 'font-size': 18, fill: T.label, opacity: 0.8 }, svg, '');
    var lg = el('g', { 'font-family': FONT, 'font-size': 18, fill: T.label }, svg);
    el('circle', { cx: 560, cy: 40, r: 12, fill: HAND.L.badge }, lg);
    el('text', { x: 560, y: 46, 'text-anchor': 'middle', 'font-weight': 'bold', 'font-size': 15, fill: '#fff' }, lg, 'E');
    el('text', { x: 580, y: 46 }, lg, 'mão esquerda');
    el('circle', { cx: 740, cy: 40, r: 12, fill: HAND.R.badge }, lg);
    el('text', { x: 740, y: 46, 'text-anchor': 'middle', 'font-weight': 'bold', 'font-size': 15, fill: '#fff' }, lg, 'D');
    el('text', { x: 760, y: 46 }, lg, 'mão direita');
    // pedal
    var pg = el('g', { transform: 'translate(960,24)' }, svg);
    this.pedalEl = pg;
    el('rect', { x: 0, y: 14, width: 52, height: 14, rx: 6, fill: T.trim, opacity: 0.9 }, pg);
    el('rect', { x: 20, y: 0, width: 12, height: 16, rx: 3, fill: T.trim, opacity: 0.9 }, pg);
    this.pedalLbl = el('text', { x: 26, y: 46, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': 15, fill: T.label }, pg, 'Pedal');
    this.setPedal(this.opts.pedal !== false);

    /* ---- teclado ---- */
    var whites = [], mm;
    for (mm = this.lo; mm <= this.hi; mm++) if (!isBlack(mm)) whites.push(mm);
    var M = 20, kw = Math.min(64, (VW - 2 * M) / whites.length);
    var kbW = kw * whites.length, x0 = (VW - kbW) / 2;
    var kTop = 104, kH = 316, bH = 190, bw = kw * 0.62;
    this.kw = kw; this.keys = {};
    // moldura
    el('rect', { x: x0 - 12, y: kTop - 14, width: kbW + 24, height: kH + 34, rx: 10, fill: T.trim, opacity: 0.9 }, svg);
    el('rect', { x: x0 - 6, y: kTop - 8, width: kbW + 12, height: kH + 22, rx: 6, fill: '#050505' }, svg);
    var kg = el('g', null, svg), bg = el('g', null, svg), badges = el('g', null, svg);
    whites.forEach(function (m, i) {
      var x = x0 + i * kw;
      var r = el('rect', { x: x + 0.5, y: kTop, width: kw - 1, height: kH, rx: 4, fill: 'url(#wk' + v + ')', stroke: T.wEdge, 'stroke-width': 1, 'class': 'key w' }, kg);
      var pc = m % 12;
      var lab = null;
      if (pc === 0) lab = el('text', { x: x + kw / 2, y: kTop + kH - 12, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': Math.min(15, kw * 0.46), fill: '#8a7a5a', 'font-weight': 'bold' }, kg, m === 60 ? 'Dó·4' : 'Dó');
      self.keys[m] = { rect: r, x: x + kw / 2, black: false, lab: lab, pc: pc, kw: kw, top: kTop, h: kH };
    });
    whites.forEach(function (m, i) {
      if ([0, 2, 5, 7, 9].indexOf(m % 12) < 0 || m + 1 > self.hi) return;
      var x = x0 + (i + 1) * kw - bw / 2;
      var r = el('rect', { x: x, y: kTop, width: bw, height: bH, rx: 3, fill: 'url(#bk' + v + ')', stroke: T.bEdge, 'stroke-width': 1.2, 'class': 'key b' }, bg);
      el('rect', { x: x + bw * 0.14, y: kTop + 3, width: bw * 0.72, height: bH * 0.7, rx: 2, fill: '#fff', opacity: 0.07 }, bg);
      self.keys[m + 1] = { rect: r, x: x + bw / 2, black: true, pc: (m + 1) % 12, kw: bw, top: kTop, h: bH };
    });
    // distintivos de digitação
    var br = Math.max(11, Math.min(17, kw * 0.4));
    this.br = br;
    Object.keys(this.keys).forEach(function (k) {
      var K = self.keys[k];
      var y = K.black ? K.top + K.h - br - 8 : K.top + K.h - br - 40;
      var g = el('g', { 'class': 'bdg', opacity: 0, transform: 'translate(' + K.x + ',' + y + ')' }, badges);
      var c = el('circle', { r: br, fill: '#fff', stroke: '#fff', 'stroke-width': 2 }, g);
      var t = el('text', { y: br * 0.38, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': br * 1.15, 'font-weight': 'bold', fill: '#fff' }, g, '');
      var nm = el('text', { y: K.black ? br + 20 : br + 26, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': Math.min(14, kw * 0.45), 'font-weight': 'bold', fill: K.black ? '#fff' : '#4a3a20', opacity: 0 }, g, PT[K.pc]);
      K.bdg = g; K.bc = c; K.bt = t; K.bn = nm; K.on = null;
    });
    this.T = T;
  };

  PianoView.prototype.setPedal = function (on) {
    if (!this.pedalEl) return;
    this.pedalEl.setAttribute('opacity', on ? 1 : 0.28);
    this.pedalLbl.textContent = on ? 'Pedal' : 'sem pedal';
  };
  PianoView.prototype.setNames = function (on) { this.showNames = !!on; this.sig = null; };

  // active: [{e:{midi,hand,fin,role}, sec}] ; chord: {name, pcs, sub}
  PianoView.prototype.frame = function (active, chord) {
    var best = {}, i, sig = [], self = this;
    for (i = 0; i < active.length; i++) {
      var it = active[i], e = it.e;
      var cur = best[e.midi];
      if (!cur || it.sec >= cur.sec) best[e.midi] = it;
    }
    Object.keys(best).sort().forEach(function (k) { var e = best[k].e; sig.push(k + e.hand + e.fin + (e.role === 'orn' ? 'o' : '')); });
    var chName = chord ? chord.name : '';
    var s = sig.join(',') + '|' + chName + '|' + this.showNames;
    if (s === this.sig) return;
    this.sig = s;
    if (chord) { this.chordTxt.textContent = chord.name; this.chordSub.textContent = chord.sub || ''; }
    Object.keys(this.keys).forEach(function (k) {
      var K = self.keys[k], b = best[k];
      if (!b) {
        if (K.on) {
          K.on = null; K.bdg.setAttribute('opacity', 0);
          K.rect.setAttribute('fill', 'url(#' + (K.black ? 'bk' : 'wk') + self.voice + ')');
          K.rect.removeAttribute('transform');
        }
        return;
      }
      var e = b.e, H = HAND[e.hand];
      K.on = e.hand;
      K.rect.setAttribute('fill', K.black ? H.key2 : H.key);
      K.rect.setAttribute('transform', 'translate(0,3)');
      K.bc.setAttribute('fill', H.badge);
      K.bt.textContent = e.fin;
      K.bdg.setAttribute('opacity', e.role === 'orn' ? 0.8 : 1);
      K.bdg.setAttribute('transform', 'translate(' + K.x + ',' + (K.black ? K.top + K.h - self.br - 8 : K.top + K.h - self.br - 40) + ') scale(' + (e.role === 'orn' ? 0.82 : 1) + ')');
      K.bn.setAttribute('opacity', self.showNames ? 1 : 0);
    });
  };

  root.PianoView = PianoView;
  root.PianoThemes = THEMES;
})(typeof self !== 'undefined' ? self : this);
