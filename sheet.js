/* sheet.js — folha 16:9 (1920x1080) para piano: pauta dupla (clave de sol + clave de fá), letra,
 * cifras, digitação (1-5) das duas mãos, adornos e diagramas de acorde em miniatura de teclado.
 * Depende de VexFlow (window.Vex) e do resultado de Arranger.arrange().
 */
(function (root) {
  'use strict';
  var W = 1920, H = 1080, S = 2.0;
  var NS = 'http://www.w3.org/2000/svg';
  var INK = '#3a2713', INK2 = '#6b4a2b', ACCENT = '#a3361a';
  var RH_COL = '#b3261e', LH_COL = '#1f5fa8';
  var SERIF = 'Georgia, "Times New Roman", "DejaVu Serif", serif';
  var SANS = '"Trebuchet MS", "DejaVu Sans", Verdana, sans-serif';

  var Y_CHORD = 212, Y_FRH = 276, TOP_T = 338, Y_LYR = 512, TOP_B = 584, Y_FLH = 782, Y_DIAG = 858, Y_LEG = 925;
  var Y_CUE = 524, Y_PED = 872, Y_SETUP = 176;      // harpa: avisos entre as pautas · diagrama de pedais · ajuste inicial
  var HLET = ['c', 'd', 'e', 'f', 'g', 'a', 'b'], HACC = { '-1': 'b', '0': '', '1': '#' };
  function spKey(sp) { return HLET[sp.L] + HACC[sp.acc] + '/' + sp.oct; }

  var KEYS_MAJOR = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
  var SPELL_FLAT = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];
  var SPELL_SHARP = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
  var SHARP_ORDER = ['f', 'c', 'g', 'd', 'a', 'e', 'b'], FLAT_ORDER = ['b', 'e', 'a', 'd', 'g', 'c', 'f'];

  function el(tag, attrs, parent, text) {
    var e = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  var measCanvas = null;
  function textW(str, font) {
    if (!measCanvas) measCanvas = document.createElement('canvas').getContext('2d');
    measCanvas.font = font;
    return measCanvas.measureText(str).width;
  }
  function spell(midi, fifths) {
    var pc = ((midi % 12) + 12) % 12, oct = Math.floor(midi / 12) - 1;
    var n = (fifths > 0 ? SPELL_SHARP : SPELL_FLAT)[pc];
    return n + '/' + oct;
  }
  // acidente necessário para uma nota de adorno dada a armadura de clave
  function accFor(key, fifths) {
    var letter = key.charAt(0), acc = key.length > 1 && key.charAt(1) !== '/' ? key.charAt(1) : '';
    var inKey = '';
    if (fifths > 0 && SHARP_ORDER.indexOf(letter) >= 0 && SHARP_ORDER.indexOf(letter) < fifths) inKey = '#';
    if (fifths < 0 && FLAT_ORDER.indexOf(letter) >= 0 && FLAT_ORDER.indexOf(letter) < -fifths) inKey = 'b';
    var ra = acc === '#' ? '#' : (acc === 'b' ? 'b' : '');
    if (ra === inKey) return null;
    return ra || 'n';
  }

  /* ---- quantização de durações ---- */
  var DUR = [
    { t: 384, v: 'w', dots: 0, base: 384 }, { t: 288, v: 'h', dots: 1, base: 192 }, { t: 192, v: 'h', dots: 0, base: 192 },
    { t: 144, v: 'q', dots: 1, base: 96 }, { t: 96, v: 'q', dots: 0, base: 96 }, { t: 72, v: '8', dots: 1, base: 48 },
    { t: 48, v: '8', dots: 0, base: 48 }, { t: 36, v: '16', dots: 1, base: 24 }, { t: 24, v: '16', dots: 0, base: 24 },
    { t: 12, v: '32', dots: 0, base: 12 }
  ];
  var TUP = [{ t: 128, v: 'h' }, { t: 64, v: 'q' }, { t: 32, v: '8' }, { t: 16, v: '16' }];

  function pieces(p, r) {
    var out = [], guard = 0;
    while (r > 0.5 && guard++ < 40) {
      var done = false, i;
      var tupl = (Math.abs(p % 24) > 0.5 || Math.abs(r % 12) > 0.5);
      if (tupl) {
        for (i = 0; i < TUP.length; i++) {
          if (TUP[i].t <= r + 0.5) { out.push({ rel: p, dur: TUP[i].t, v: TUP[i].v, dots: 0, tup: true }); p += TUP[i].t; r -= TUP[i].t; done = true; break; }
        }
        if (!done) { out.push({ rel: p, dur: r, v: '16', dots: 0, tup: true }); r = 0; }
        continue;
      }
      for (i = 0; i < DUR.length; i++) {
        var d = DUR[i];
        if (d.t <= r + 0.5 && Math.abs(p % (d.base >= 192 ? 96 : Math.min(d.base, 48))) < 0.5) { out.push({ rel: p, dur: d.t, v: d.v, dots: d.dots }); p += d.t; r -= d.t; done = true; break; }
      }
      if (!done) { out.push({ rel: p, dur: 12, v: '32', dots: 0 }); p += 12; r -= 12; }
    }
    return out;
  }

  /* vozes de um compasso: v1 = soprano (clave de sol), v2 = mão esquerda (clave de fá) */
  function buildVoices(arr, mi) {
    var m = arr.minfo[mi], t0 = m.t0, t1 = m.t0 + m.len;
    var mel = [], other = [];
    arr.events.forEach(function (e) {
      if (e.role === 'orn') return;
      if (e.t >= t0 - 0.5 && e.t < t1 - 0.5) (e.role === 'mel' ? mel : other).push(e);
    });
    function voice(list, isMel) {
      var out = [], cursor = 0;
      var evs = list.slice().sort(function (a, b) { return a.t - b.t; });
      var groups = [];
      evs.forEach(function (e) {
        var g = groups[groups.length - 1];
        if (g && Math.abs(g.t - e.t) < 1) g.ev.push(e); else groups.push({ t: e.t, ev: [e] });
      });
      groups.forEach(function (g, gi) {
        var start = g.t - t0;
        var next = groups[gi + 1] ? groups[gi + 1].t - t0 : m.len;
        var dur;
        if (isMel) {
          dur = Math.min(g.ev[0].d, m.len - start);
          if (gi + 1 < groups.length) dur = Math.min(dur, next - start);
        } else dur = next - start;
        if (dur < 6) dur = Math.max(dur, 12);
        if (start > cursor + 0.5) pieces(cursor, start - cursor).forEach(function (pc) { pc.rest = true; out.push(pc); });
        var ps = pieces(start, dur);
        var sorted = g.ev.slice().sort(function (a, b) { return a.midi - b.midi; });
        ps.forEach(function (pc, k) { pc.midis = sorted.map(function (x) { return x.midi; }); pc.evs = sorted; pc.tieNext = k < ps.length - 1; pc.first = k === 0; out.push(pc); });
        cursor = start + dur;
        if (isMel && g.ev[0].d > m.len - start + 0.5) {
          out.cont = { mi: mi + 1, midi: g.ev[0].midi, dur: g.ev[0].d - (m.len - start), evs: g.ev };
          out[out.length - 1].tieNext = true;
        }
      });
      if (cursor < m.len - 0.5) pieces(cursor, m.len - cursor).forEach(function (pc) { pc.rest = true; out.push(pc); });
      return out;
    }
    return { v1: voice(mel, true), v2: voice(other, false), m: m };
  }

  /* ================================================================== */
  function Sheet(opts) {
    this.h = opts.hymn; this.arr = opts.arr; this.opts = opts;
    this.pages = [];
    this.showFingers = opts.showFingers !== false;
    this.theme = opts.theme || {};
    this.harp = opts.instrument === 'harp' && opts.arr.harp ? opts.arr.harp : null;     // plano de alavancas/pedais
    this.noteStyle = opts.noteStyle || 'cifra';
    this.pedalDiagram = opts.pedalDiagram !== false;
  }

  Sheet.prototype.verseText = function (ev, verse, mi) {
    var ly = ev.ly; if (!ly) return null;
    var s = ly[verse - 1];
    if (s) return s;
    if (!this.hasLy[mi] || !this.hasLy[mi][verse]) return ly[0] || null;
    return null;
  };

  Sheet.prototype.prepare = function () {
    var self = this, arr = this.arr;
    this.hasLy = arr.minfo.map(function () { return {}; });
    arr.events.forEach(function (e) {
      if (e.role !== 'mel' || !e.ly) return;
      var lo = 0, hi = arr.minfo.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (arr.minfo[mid].t0 <= e.t + 0.5) lo = mid; else hi = mid - 1; }
      e.mi_ = lo;
      e.ly.forEach(function (s, i) { if (s) self.hasLy[lo][i + 1] = true; });
    });
    this.mv = arr.minfo.map(function (m, mi) { return buildVoices(arr, mi); });
    for (var mi = 0; mi < this.mv.length - 1; mi++) {
      var c = this.mv[mi].v1.cont;
      if (c) {
        var nxt = this.mv[mi + 1].v1;
        if (nxt.length && nxt[0].rest) {
          var rest = nxt.shift();
          var ps = pieces(0, Math.min(c.dur, arr.minfo[mi + 1].len));
          var add = ps.map(function (pc, k) { pc.midis = [c.midi]; pc.evs = []; pc.sp1 = c.evs && c.evs[0] && c.evs[0].sp; pc.cont = true; pc.tieNext = k < ps.length - 1; return pc; });
          var used = add.reduce(function (a, b) { return a + b.dur; }, 0);
          var restLeft = rest.dur - used, tail = [];
          if (restLeft > 0.5) pieces(used, restLeft).forEach(function (pc) { pc.rest = true; tail.push(pc); });
          nxt.unshift.apply(nxt, add.concat(tail));
        }
      }
    }
    // índices por tempo: dedos e graces
    this.fRH = {}; this.fLH = {}; this.graceN = {};
    arr.events.forEach(function (e) {
      var k = Math.round(e.t);
      if (e.role === 'mel') { self.fRH[k] = e.fin; if (e.gr) self.graceN[k] = e.gr.length; }
      else if (e.role === 'bass' || e.role === 'acc') (self.fLH[k] = self.fLH[k] || []).push(e);
    });
  };

  Sheet.prototype.measureColumns = function (mi) {
    var mv = this.mv[mi], cols = {};
    function add(rel) { var k = Math.round(rel); if (!cols[k]) cols[k] = { rel: k }; return cols[k]; }
    mv.v1.concat(mv.v2).forEach(function (pc) { add(pc.rel); });
    return Object.keys(cols).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return cols[k]; });
  };

  Sheet.prototype.layoutSystem = function (a, b, avail, first, verses) {
    var self = this, arr = this.arr;
    var cols = [], mstarts = [];
    for (var mi = a; mi <= b; mi++) {
      var mc = this.measureColumns(mi);
      mstarts.push(cols.length);
      mc.forEach(function (c) { cols.push({ mi: mi, rel: c.rel, t: arr.minfo[mi].t0 + c.rel }); });
    }
    var n = cols.length, i, j;
    var gaps = new Array(n).fill(0);
    for (i = 0; i < n - 1; i++) {
      var dt = cols[i + 1].t - cols[i].t;
      var g = Math.max(32, Math.min(150, 28 + 0.5 * dt));
      if (cols[i + 1].mi !== cols[i].mi) g = Math.max(g, 74);
      var gn = this.graceN[Math.round(cols[i + 1].t)];
      if (gn) g = Math.max(g, 40 + 24 * gn);
      gaps[i] = g;
    }
    var cons = [], colByT = {};
    cols.forEach(function (c, k) { colByT[Math.round(c.t)] = k; });
    var melCols = [];
    arr.events.forEach(function (e) {
      if (e.role !== 'mel') return;
      var k = colByT[Math.round(e.t)];
      if (k == null) return;
      var best = 0, txt = '';
      verses.forEach(function (v) {
        var s = self.verseText(e, v, e.mi_);
        if (s) { var w = textW(s.replace(/-$/, ''), '38px ' + SERIF); if (w > best) best = w; txt = s; }
      });
      melCols.push({ k: k, w: best, hy: /-$/.test(txt) });
    });
    melCols.sort(function (p, q) { return p.k - q.k; });
    for (i = 0; i + 1 < melCols.length; i++) {
      var p = melCols[i], q = melCols[i + 1];
      cons.push({ i: p.k, j: q.k, w: p.w / 2 + q.w / 2 + (p.hy ? 34 : 16) });
    }
    var chCols = [];
    arr.chords.forEach(function (c) {
      var k = colByT[Math.round(c.t)];
      if (k == null) return;
      chCols.push({ k: k, w: Math.max(100, textW(c.name, 'bold 38px ' + SANS) + 16) });
    });
    chCols.sort(function (p, q) { return p.k - q.k; });
    for (i = 0; i + 1 < chCols.length; i++) cons.push({ i: chCols[i].k, j: chCols[i + 1].k, w: (chCols[i].w + chCols[i + 1].w) / 2 });
    var x = new Array(n).fill(0);
    for (j = 1; j < n; j++) {
      x[j] = x[j - 1] + gaps[j - 1];
      cons.forEach(function (c) { if (c.j === j) x[j] = Math.max(x[j], x[c.i] + c.w); });
    }
    return { cols: cols, x: x, minW: n ? x[n - 1] + 44 : 0, mstarts: mstarts, gaps: gaps };
  };

  Sheet.prototype.paginate = function (verses) {
    var arr = this.arr, nm = arr.minfo.length, pages = [], a = 0;
    var contentL = 64, contentR = W - 64;
    while (a < nm) {
      var clefW = 290;
      var avail = contentR - contentL - clefW - 20;
      var b = a, best = null;
      while (b < nm) {
        var lay = this.layoutSystem(a, b, avail, true, verses);
        if (lay.minW <= avail || b === a) { best = lay; best.b = b; if (lay.minW > avail) break; b++; }
        else break;
      }
      pages.push({ a: a, b: best.b, lay: best });
      a = best.b + 1;
    }
    return pages;
  };

  Sheet.prototype.build = function (verse, verses) {
    this.prepare();
    var pgs = this.paginate(verses || [verse]);
    this.pages = pgs.map(this.drawPage.bind(this, verse));
    this.measurePage = {};
    var self = this;
    this.pages.forEach(function (p, pi) { for (var mi = p.a; mi <= p.b; mi++) self.measurePage[mi] = pi; });
    return this.pages;
  };

  var LEVEL_LBL = { acordes: 'Acordes', arp1: 'Arpejo simples', arp2: 'Arpejo avançado' };
  var ORN_LBL = { none: 'sem adornos', moderado: 'adornos moderados', rico: 'adornos ricos' };

  Sheet.prototype.drawPage = function (verse, pg, pageIndex) {
    var self = this, arr = this.arr, h = this.h, VF = Vex.Flow;
    var lay = pg.lay;
    var host = document.createElement('div');
    var renderer = new VF.Renderer(host, VF.Renderer.Backends.SVG);
    renderer.resize(W, H);
    var ctx = renderer.getContext();
    var svg = host.querySelector('svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.style.display = 'block';
    var T = this.theme;

    // ---- papel sépia ----
    var defs = el('defs', null, svg);
    var g1 = el('radialGradient', { id: 'paper' + pageIndex, cx: '50%', cy: '45%', r: '75%' }, defs);
    el('stop', { offset: '0%', 'stop-color': T.paper0 || '#f3e4c3' }, g1);
    el('stop', { offset: '70%', 'stop-color': T.paper1 || '#e8d2a6' }, g1);
    el('stop', { offset: '100%', 'stop-color': T.paper2 || '#d4b684' }, g1);
    var bg = el('g', { 'class': 'bg' }, null);
    svg.insertBefore(bg, svg.firstChild);
    el('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#paper' + pageIndex + ')' }, bg);
    el('rect', { x: 18, y: 18, width: W - 36, height: H - 36, fill: 'none', stroke: T.border || '#9c7a45', 'stroke-width': 3, rx: 10, opacity: 0.55 }, bg);
    el('rect', { x: 28, y: 28, width: W - 56, height: H - 56, fill: 'none', stroke: T.border || '#9c7a45', 'stroke-width': 1, rx: 6, opacity: 0.45 }, bg);

    // ---- cabeçalho ----
    var hd = el('g', { 'class': 'head' }, svg);
    var num = ('00' + h.n).slice(-3);
    el('text', { x: 72, y: 84, 'font-family': SERIF, 'font-size': 52, 'font-weight': 'bold', fill: INK }, hd, num + ' — ' + h.t);
    var info = [];
    if (h.c) info.push(h.c);
    info.push('Tom: ' + arr.keyName + (arr.T ? ' (' + (arr.T > 0 ? '+' : '') + arr.T + ' st)' : ''));
    var tp = arr.minfo[0].tempo, ts0 = arr.minfo[0].ts;
    info.push(ts0[0] + '/' + ts0[1] + ' · ♩ = ' + tp);
    el('text', { x: 74, y: 124, 'font-family': SERIF, 'font-size': 27, 'font-style': 'italic', fill: INK2 }, hd, info.join('   •   '));
    this._verseLabel = el('text', { x: W - 72, y: 84, 'text-anchor': 'end', 'font-family': SERIF, 'font-size': 40, 'font-weight': 'bold', fill: ACCENT, 'class': 'verseLbl' }, hd, '');
    el('text', { x: W - 72, y: 124, 'text-anchor': 'end', 'font-family': SERIF, 'font-size': 24, fill: INK2 }, hd, (self.opts.voiceLabel || 'Piano') + ' · ' + (LEVEL_LBL[arr.level] || '') + ' · ' + (ORN_LBL[arr.orn] || ''));

    // ---- larguras e posições das colunas ----
    var staffX0 = 64, firstMeasure = pg.a;
    var curKey = KEYS_MAJOR[arr.fifths + 7];
    var probe = new VF.Stave(0, 0, 400);
    probe.addClef('treble').addKeySignature(curKey);
    var showTs = (pg.a === 0) || !!h.ms[pg.a].b;
    if (showTs) probe.addTimeSignature(arr.minfo[firstMeasure].ts[0] + '/' + arr.minfo[firstMeasure].ts[1]);
    var noteStartPx = probe.getNoteStartX() * S;
    var firstColX = staffX0 + noteStartPx + 36;
    var avail = (W - 64) - firstColX - 52;
    var comp = lay.minW > avail ? avail / lay.minW : 1;
    var slack = Math.max(0, avail - lay.minW);
    var n = lay.cols.length, wts = [], tot = 0, i;
    for (i = 0; i < n - 1; i++) {
      var dt = lay.cols[i + 1].t - lay.cols[i].t;
      var wt = Math.pow(Math.max(dt, 12), 0.65) * (lay.cols[i + 1].mi !== lay.cols[i].mi ? 1.2 : 1);
      wts.push(wt); tot += wt;
    }
    var X = [firstColX], acc = 0;
    for (i = 1; i < n; i++) { acc += wts[i - 1]; X.push(firstColX + lay.x[i] * comp + slack * (acc / (tot || 1))); }
    var xByT = {};
    lay.cols.forEach(function (c, k) { xByT[Math.round(c.t)] = X[k]; });
    var rightEdge = W - 64;

    // ---- pautas ----
    var vfStart = svg.childNodes.length;
    ctx.setFillStyle(INK); ctx.setStrokeStyle(INK);
    var tickCenter = {}, allBeams = [], allTuplets = [], allTies = [], mStaves = [];
    for (var mi = pg.a; mi <= pg.b; mi++) {
      var li = mi - pg.a;
      var firstCol = lay.mstarts[li];
      var lastCol = (li + 1 < lay.mstarts.length ? lay.mstarts[li + 1] : n) - 1;
      var sx = (mi === pg.a) ? staffX0 : (X[firstCol] - 40);
      var ex = (mi === pg.b) ? rightEdge : (X[lastCol + 1] - 40);
      var m = arr.minfo[mi];
      var tS = new VF.Stave(sx / S, TOP_T / S - 40, (ex - sx) / S);
      var bS = new VF.Stave(sx / S, TOP_B / S - 40, (ex - sx) / S);
      if (mi === pg.a) {
        tS.addClef('treble').addKeySignature(curKey);
        bS.addClef('bass').addKeySignature(curKey);
        if (showTs) { var tsx = m.ts[0] + '/' + m.ts[1]; tS.addTimeSignature(tsx); bS.addTimeSignature(tsx); }
      } else if (h.ms[mi].b) {
        var tsy = m.ts[0] + '/' + m.ts[1]; tS.addTimeSignature(tsy); bS.addTimeSignature(tsy);
      }
      var msd = h.ms[mi];
      [tS, bS].forEach(function (st) {
        if (msd.r && msd.r.indexOf('f') >= 0) st.setBegBarType(VF.Barline.type.REPEAT_BEGIN);
        if (msd.r && msd.r.indexOf('b') >= 0) st.setEndBarType(VF.Barline.type.REPEAT_END);
        if (mi === arr.minfo.length - 1) st.setEndBarType(VF.Barline.type.END);
      });
      if (msd.e && msd.e.t === 'start') tS.setVoltaType(VF.Volta.type.BEGIN_END, msd.e.n.join(',') + '.', 0);
      tS.setContext(ctx); bS.setContext(ctx);
      mStaves.push({ tS: tS, bS: bS, mi: mi, sx: sx, ex: ex });
    }

    function graceNotesFor(ev) {
      var dur = ev.grKind === 'run' ? '16' : '8';
      var gns = ev.gr.map(function (mm) {
        var key = spell(mm, arr.fifths);
        var gn = new VF.GraceNote({ keys: [key], duration: dur, slash: ev.grKind === 'slash', clef: 'treble' });
        var ac = accFor(key, arr.fifths);
        if (ac) gn.addModifier(new VF.Accidental(ac), 0);
        return gn;
      });
      var grp = new VF.GraceNoteGroup(gns, true);
      if (ev.grKind === 'run') { try { grp.beamNotes(); } catch (e) { } }
      return grp;
    }
    var ORN = { trill: 'tr', mordent: 'mordent_inverted', turn: 'turn' };
    function vfNote(pc, clef) {
      var dur = pc.v + (pc.dots ? 'd' : '') + (pc.rest ? 'r' : '');
      if (pc.rest) {
        var rn = new VF.StaveNote({ keys: [clef === 'treble' ? 'b/4' : 'd/3'], duration: dur, clef: clef });
        if (pc.dots) VF.Dot.buildAndAttach([rn], { all: true });
        return rn;
      }
      var keys = pc.midis.map(function (mm, i) {
        var ev = pc.evs && pc.evs[i];
        if (ev && ev.sp) return spKey(ev.sp);                     // harpa: grafia escolhida pelo planejador
        if (pc.sp1 && pc.midis.length === 1) return spKey(pc.sp1);
        return spell(mm, arr.fifths);
      });
      var nn = new VF.StaveNote({ keys: keys, duration: dur, clef: clef });
      if (pc.dots) VF.Dot.buildAndAttach([nn], { all: true });
      if (clef === 'bass') nn.setStyle({ fillStyle: '#4a3320', strokeStyle: '#4a3320' });
      else {
        var ev = pc.evs && pc.evs[0];
        if (ev && pc.first) {
          if (ev.sym && ORN[ev.sym]) { try { nn.addModifier(new VF.Ornament(ORN[ev.sym]), 0); } catch (e) { } }
          if (ev.gr) { try { nn.addModifier(graceNotesFor(ev), 0); } catch (e) { } }
        }
      }
      return nn;
    }

    mStaves.forEach(function (ms) {
      var mi = ms.mi, mv = self.mv[mi], m = mv.m;
      ms.tS.setContext(ctx).draw(); ms.bS.setContext(ctx).draw();
      function conv(list, clef) {
        var notes = [], run = [];
        list.forEach(function (pc) { var nn = vfNote(pc, clef); nn._pc = pc; notes.push(nn); });
        notes.forEach(function (nn) {
          if (nn._pc.tup) { run.push(nn); if (run.length === 3) { allTuplets.push(new VF.Tuplet(run.slice(), { num_notes: 3, notes_occupied: 2, bracketed: false, ratioed: false })); run = []; } } else run = [];
        });
        return notes;
      }
      var v1n = conv(mv.v1, 'treble'), v2n = conv(mv.v2, 'bass');
      var nb = Math.max(1, m.len / 96);
      var vA = new VF.Voice({ num_beats: nb, beat_value: 4 }).setStrict(false);
      var vB = new VF.Voice({ num_beats: nb, beat_value: 4 }).setStrict(false);
      vA.addTickables(v1n); vB.addTickables(v2n);
      VF.Accidental.applyAccidentals([vA], curKey);
      VF.Accidental.applyAccidentals([vB], curKey);
      var wfmt = Math.max(100, (ms.ex - ms.sx) / S - 40);
      new VF.Formatter().joinVoices([vA]).format([vA], wfmt, { auto_beam: false });
      new VF.Formatter().joinVoices([vB]).format([vB], wfmt, { auto_beam: false });
      v1n.forEach(function (nn) { nn.setStave(ms.tS); });
      v2n.forEach(function (nn) { nn.setStave(ms.bS); });
      [v1n, v2n].forEach(function (notes) {
        var seenTc = [];
        notes.forEach(function (nn) {
          var tc = nn.getTickContext();
          if (seenTc.indexOf(tc) >= 0) return;
          seenTc.push(tc);
          var target = xByT[Math.round(m.t0 + nn._pc.rel)];
          if (target != null) tc.setX(tc.getX() + (target / S - 6 - nn.getAbsoluteX()));
        });
      });
      var gr = m.beat === 144 ? [new VF.Fraction(3, 8)] : (m.beat === 288 ? [new VF.Fraction(3, 4)] : (m.beat === 192 ? [new VF.Fraction(1, 2)] : [new VF.Fraction(1, 4)]));
      [v1n, v2n].forEach(function (notes) {
        try { VF.Beam.generateBeams(notes, { groups: gr, beam_rests: false }).forEach(function (b) { allBeams.push(b); }); } catch (e) { }
      });
      vA.draw(ctx, ms.tS); vB.draw(ctx, ms.bS);
      v1n.concat(v2n).forEach(function (nn) {
        if (nn._pc.rest) return;
        try { tickCenter[Math.round(m.t0 + nn._pc.rel)] = ((nn.getNoteHeadBeginX() + nn.getNoteHeadEndX()) / 2) * S; } catch (e) { }
      });
      [v1n, v2n].forEach(function (notes) {
        for (var q = 0; q + 1 < notes.length; q++) {
          if (notes[q]._pc.tieNext && !notes[q]._pc.rest && !notes[q + 1]._pc.rest && notes[q]._pc.midis.length === 1) allTies.push(new VF.StaveTie({ first_note: notes[q], last_note: notes[q + 1], first_indices: [0], last_indices: [0] }));
        }
      });
      ms.v1n = v1n; ms.v2n = v2n;
    });
    for (var q = 0; q + 1 < mStaves.length; q++) {
      var A = mStaves[q].v1n, B = mStaves[q + 1].v1n;
      if (A.length && B.length && A[A.length - 1]._pc.tieNext && B[0]._pc.cont) {
        allTies.push(new VF.StaveTie({ first_note: A[A.length - 1], last_note: B[0], first_indices: [0], last_indices: [0] }));
      }
    }
    allBeams.forEach(function (b) { b.setContext(ctx).draw(); });
    allTuplets.forEach(function (t) { try { t.setContext(ctx).draw(); } catch (e) { } });
    allTies.forEach(function (t) { try { t.setContext(ctx).draw(); } catch (e) { } });
    // chave (colchete) e barras que ligam as duas pautas
    mStaves.forEach(function (ms, k) {
      try {
        var CT = VF.StaveConnector.type;
        if (k === 0) {
          new VF.StaveConnector(ms.tS, ms.bS).setType(CT.BRACE).setContext(ctx).draw();
          new VF.StaveConnector(ms.tS, ms.bS).setType(CT.SINGLE_LEFT).setContext(ctx).draw();
        }
        new VF.StaveConnector(ms.tS, ms.bS).setType(ms.mi === arr.minfo.length - 1 ? CT.BOLD_DOUBLE_RIGHT : CT.SINGLE_RIGHT).setContext(ctx).draw();
      } catch (e) { }
    });
    var vfG = el('g', { transform: 'scale(' + S + ')', 'class': 'vf' }, null);
    Array.prototype.slice.call(svg.childNodes, vfStart).forEach(function (k) { vfG.appendChild(k); });
    svg.appendChild(vfG);

    // rótulos (Coro, Final)
    var lbl = el('g', { 'class': 'labels' }, svg);
    mStaves.forEach(function (ms) {
      var d = h.ms[ms.mi];
      if (d.lb) el('text', { x: X[lay.mstarts[ms.mi - pg.a]] - 20, y: TOP_T - 118, 'font-family': SERIF, 'font-size': 30, 'font-weight': 'bold', 'font-style': 'italic', fill: ACCENT }, lbl, d.lb);
    });

    // centros das colunas
    var cx = {};
    lay.cols.forEach(function (c, k) { var key = Math.round(c.t); cx[key] = tickCenter[key] != null ? tickCenter[key] : X[k] + 12; });

    // letra
    var lyr = el('g', { 'class': 'lyr' }, svg);
    this.drawLyrics(lyr, pg, cx, lay, verse, Y_LYR);

    // cifras (nomes dos acordes) e diagramas em teclado
    var dg = el('g', { 'class': 'diagrams' }, svg);
    var chordEls = {};
    arr.chords.filter(function (c) { return xByT[Math.round(c.t)] != null; }).forEach(function (c) {
      var x = cx[Math.round(c.t)];
      var gEl = el('g', { 'class': 'chord', 'data-t': Math.round(c.t) }, dg);
      el('text', { x: x, y: Y_CHORD, 'text-anchor': 'middle', 'font-family': SANS, 'font-size': 38, 'font-weight': 'bold', fill: INK }, gEl, c.name);
      if (!self.harp) self.drawDiagram(gEl, c, x, Y_DIAG);
    });

    // dedos (mão direita em cima da pauta de sol, mão esquerda embaixo da pauta de fá)
    var fg = el('g', { 'class': 'fingers' }, svg);
    var colG = {};
    function colOf(key) { return colG[key] || (colG[key] = el('g', { 'class': 'col', 'data-t': key }, fg)); }
    lay.cols.forEach(function (c) {
      var key = Math.round(c.t), x = cx[key], g = null;
      if (self.showFingers && self.fRH[key] != null) {
        g = colOf(key);
        el('rect', { x: x - 20, y: Y_FRH - 30, width: 40, height: 40, rx: 20, fill: 'none' }, g);
        el('text', { x: x, y: Y_FRH, 'text-anchor': 'middle', 'font-family': SANS, 'font-size': 32, 'font-weight': 'bold', fill: RH_COL }, g, '' + self.fRH[key]);
      }
      var lh = self.fLH[key];
      if (self.showFingers && lh && lh.length) {
        g = colOf(key);
        var sorted = lh.slice().sort(function (a, b) { return b.midi - a.midi; });
        el('rect', { x: x - 20, y: Y_FLH - 30, width: 40, height: 14 + 30 * sorted.length, rx: 12, fill: 'none' }, g);
        sorted.forEach(function (e, k) {
          el('text', { x: x, y: Y_FLH + k * 30, 'text-anchor': 'middle', 'font-family': SANS, 'font-size': 28, 'font-weight': 'bold', fill: LH_COL }, g, '' + e.fin);
        });
      }
      if (!g) colOf(key);
    });
    // legenda
    var lg = el('g', { 'class': 'legend' }, svg);
    var ly = Y_LEG + 38;
    el('circle', { cx: 86, cy: ly - 10, r: 13, fill: RH_COL }, lg);
    el('text', { x: 86, y: ly - 4, 'text-anchor': 'middle', 'font-family': SANS, 'font-size': 17, 'font-weight': 'bold', fill: '#fff' }, lg, 'D');
    el('text', { x: 108, y: ly - 3, 'font-family': SANS, 'font-size': 22, fill: INK }, lg, 'mão direita (soprano)');
    el('circle', { cx: 400, cy: ly - 10, r: 13, fill: LH_COL }, lg);
    el('text', { x: 400, y: ly - 4, 'text-anchor': 'middle', 'font-family': SANS, 'font-size': 17, 'font-weight': 'bold', fill: '#fff' }, lg, 'E');
    el('text', { x: 422, y: ly - 3, 'font-family': SANS, 'font-size': 22, fill: INK }, lg, 'mão esquerda (acompanhamento)');
    if (self.harp) {
      el('text', { x: 880, y: ly - 3, 'font-family': SANS, 'font-size': 22, fill: INK2 }, lg, 'Dedos: 1 = polegar · 2 = indicador · 3 = médio · 4 = anular (sem o mindinho)');
      el('text', { x: 86, y: ly + 36, 'font-family': SANS, 'font-size': 22, fill: INK2 }, lg, self.harp.cfg.kind === 'pedal'
        ? 'Avisos entre as pautas:  ▲ pedal sobe (♭→♮→♯)  ·  ▼ pedal desce  ·  ↺ voltar ao ajuste do começo (próxima estrofe)  ·  ! troca difícil'
        : 'Avisos entre as pautas:  ▲ levantar a alavanca  ·  ▼ abaixar  ·  ↺ voltar ao ajuste do começo (próxima estrofe)  ·  ! troca difícil');
    } else {
    el('text', { x: 820, y: ly - 3, 'font-family': SANS, 'font-size': 22, fill: INK2 }, lg, 'Dedos: 1 = polegar · 2 = indicador · 3 = médio · 4 = anular · 5 = mindinho');
    el('text', { x: 86, y: ly + 36, 'font-family': SANS, 'font-size': 22, fill: INK2 }, lg, 'Adornos no soprano:  nota pequena = apojatura / escadinha  ·  tr = trinado  ·  mordente  ·  grupeto (turn)');
    }

    // rodapé
    var ft = el('g', { 'class': 'foot' }, svg);
    el('text', { x: 72, y: 1052, 'font-family': SANS, 'font-size': 20, fill: INK2 }, ft, 'DigitaHinos · Hinário nº 5 · arranjo para ' + (self.harp ? 'harpa' : 'piano e teclado'));
    el('text', { x: W - 72, y: 1052, 'text-anchor': 'end', 'font-family': SANS, 'font-size': 20, fill: INK2 }, ft, 'Página ' + (pageIndex + 1));

    if (self.harp) self.drawHarpMarks(svg, pg, pageIndex, lay, cx);

    // cabeça de reprodução
    var ph = el('g', { 'class': 'playhead', opacity: 0 }, svg);
    el('rect', { x: -22, y: 160, width: 44, height: 800, fill: ACCENT, opacity: 0.12, rx: 10 }, ph);
    el('line', { x1: 0, x2: 0, y1: 160, y2: 960, stroke: ACCENT, 'stroke-width': 3, opacity: 0.6 }, ph);

    var colList = lay.cols.map(function (c) { return { t: Math.round(c.t), x: cx[Math.round(c.t)] }; });
    return { a: pg.a, b: pg.b, svg: svg, host: host, cols: colList, cx: cx, xByT: xByT, lay: lay, ph: ph, lyr: lyr, colG: colG, dg: dg };
  };

  /* ---------------------------------------------------------------------------------
   * HARPA — avisos de troca (alavanca / pedal), ajuste inicial e diagramas de pedal
   *   · cada aviso é uma "pílula" entre as pautas, no instante exato calculado pelo motor
   *   · ligada por um fio tracejado à nota que exige a troca
   *   · pedais: diagrama dos 7 pedais embaixo (♭ em cima · ♮ no meio · ♯ embaixo)
   * ------------------------------------------------------------------------------- */
  Sheet.prototype.harpTimeline = function () {
    if (this._tl) return this._tl;
    var HE = root.HarpEngine || (typeof HarpEngine !== 'undefined' ? HarpEngine : null);
    var seq = (root.PianoAudio || PianoAudio).buildSequence(this.h, 'all').map(function (p) { return p.mi; });
    this._tl = HE.timeline(this.harp, seq);
    this._firstPass = {}; var fp = this._firstPass;
    seq.forEach(function (mi, k) { if (fp[mi] == null) fp[mi] = k; });
    this._seq = seq;
    return this._tl;
  };

  // diagrama de pedais: Ré Dó Si | Mi Fá Sol Lá — ponto acima da linha = ♭, na linha = ♮, abaixo = ♯
  Sheet.prototype.drawPedalDiagram = function (g, cx0, y, state, changed, tag) {
    var HE = root.HarpEngine, order = HE.PEDAL_ORDER, pitch = 17, gap = 14, w = 7 * pitch + gap, x0 = cx0 - w / 2;
    var line = y + 16;
    el('rect', { x: x0 - 8, y: y - 12, width: w + 16, height: 62, rx: 9, fill: '#fbf3dc', opacity: 0.55, stroke: INK2, 'stroke-width': 1 }, g);
    el('line', { x1: x0, x2: x0 + w, y1: line, y2: line, stroke: INK2, 'stroke-width': 1.2 }, g);
    var names = ['D', 'C', 'B', 'E', 'F', 'G', 'A'];
    order.forEach(function (L, i) {
      var px = x0 + pitch / 2 + i * pitch + (i >= 3 ? gap : 0), acc = state[L], hit = changed && changed[L];
      var py = line + 10 * acc;                  // ♯ (+1) fica abaixo da linha · ♭ (-1) acima
      if (hit) el('circle', { cx: px, cy: py, r: 8.5, fill: 'none', stroke: ACCENT, 'stroke-width': 2.2 }, g);
      el('circle', { cx: px, cy: py, r: hit ? 4.8 : 3.8, fill: hit ? ACCENT : INK }, g);
      el('text', { x: px, y: y + 46, 'text-anchor': 'middle', 'font-family': SANS, 'font-size': 14, 'font-weight': hit ? 'bold' : 'normal', fill: hit ? ACCENT : INK2 }, g, names[i]);
    });
    el('line', { x1: x0 + 3 * pitch + gap / 2, x2: x0 + 3 * pitch + gap / 2, y1: y - 4, y2: y + 36, stroke: INK2, 'stroke-width': 1.2, 'stroke-dasharray': '2 3' }, g);
    // ♭ ♮ ♯ à esquerda, para ler a posição
    el('text', { x: x0 - 3, y: line - 7, 'text-anchor': 'end', 'font-family': SERIF, 'font-size': 13, fill: INK2 }, g, '♭');
    el('text', { x: x0 - 3, y: line + 4, 'text-anchor': 'end', 'font-family': SERIF, 'font-size': 13, fill: INK2 }, g, '♮');
    el('text', { x: x0 - 3, y: line + 17, 'text-anchor': 'end', 'font-family': SERIF, 'font-size': 13, fill: INK2 }, g, '♯');
    if (tag) el('text', { x: cx0, y: y - 18, 'text-anchor': 'middle', 'font-family': SANS, 'font-size': 17, fill: INK2 }, g, tag);
  };

  Sheet.prototype.drawHarpMarks = function (svg, pg, pageIndex, lay, cx) {
    var self = this, H = this.harp, HE = root.HarpEngine, cfg = H.cfg, style = this.noteStyle, tl = this.harpTimeline();
    var g = el('g', { 'class': 'harpmarks' }, svg);
    var cols = lay.cols.map(function (c) { var k = Math.round(c.t); return { t: k, x: cx[k] }; }).sort(function (a, b) { return a.t - b.t; });
    function xAt(t) {
      if (!cols.length) return 0;
      if (t <= cols[0].t) return cols[0].x - Math.min(46, (cols[0].t - t) * 0.5);
      for (var i = 1; i < cols.length; i++) if (t <= cols[i].t) { var a = cols[i - 1], b = cols[i]; return a.x + (b.x - a.x) * (t - a.t) / Math.max(1, b.t - a.t); }
      var l = cols[cols.length - 1]; return l.x + Math.min(46, (t - l.t) * 0.3);
    }
    // ajuste inicial (primeira página)
    if (pg.a === 0) {
      var ds = HE.describeSetup(H, style);
      if (cfg.kind === 'lever') {
        el('text', { x: 74, y: Y_SETUP, 'font-family': SANS, 'font-size': 25, 'font-weight': 'bold', fill: INK }, g, 'Ajuste inicial');
        el('text', { x: 264, y: Y_SETUP, 'font-family': SANS, 'font-size': 25, fill: INK2 }, g, ds.text);
      } else {
        el('text', { x: 74, y: Y_SETUP, 'font-family': SANS, 'font-size': 25, 'font-weight': 'bold', fill: INK }, g, 'Ajuste inicial dos pedais');
        if (this.pedalDiagram) this.drawPedalDiagram(g, 190, Y_PED, H.S0, null, 'início');
      }
    }
    // pílulas de aviso
    var list = [];
    for (var mi = pg.a; mi <= pg.b; mi++) (H.cuesByMeasure[mi] || []).forEach(function (c) { list.push(c); });
    list.sort(function (a, b) { return a.t - b.t; });
    var rightLimit = -1e9, rightDiag = 190 + 78, W = 1920;
    list.forEach(function (c) {
      var txt = (c.hard ? '! ' : '') + HE.cueText(c, H, style), font = 'bold 25px ' + SANS;
      var w = textW(txt, font) + (c.hand ? 36 : 22);
      var x = xAt(c.t), left = Math.max(x - w / 2, rightLimit + 8);
      if (left + w > W - 40) left = W - 40 - w;
      rightLimit = left + w;
      var gg = el('g', { 'class': 'cue' + (c.reset ? ' reset' : '') + (c.hard ? ' hard' : ''), 'data-t': Math.round(c.t), 'data-id': c.id }, g);
      var xn = xAt(c.tNote);
      if (!c.reset && Math.abs(xn - (left + w / 2)) > w / 2 + 6) {                   // fio até a nota que exige a troca
        var sx = xn > left + w / 2 ? left + w : left;
        el('line', { x1: sx, x2: xn, y1: Y_CUE + 16, y2: Y_CUE + 16, stroke: ACCENT, 'stroke-width': 1.6, 'stroke-dasharray': '3 4', opacity: 0.8 }, gg);
        el('circle', { cx: xn, cy: Y_CUE + 16, r: 4.5, fill: ACCENT }, gg);
      } else if (!c.reset) el('circle', { cx: xn, cy: Y_CUE + 38, r: 4, fill: ACCENT }, gg);
      el('rect', { x: left, y: Y_CUE, width: w, height: 32, rx: 16, fill: c.reset ? '#f1e6cb' : '#fbe9cf', stroke: c.hard ? '#b3261e' : (c.reset ? INK2 : ACCENT), 'stroke-width': c.hard ? 3 : 2, 'stroke-dasharray': c.reset ? '6 4' : null, 'class': 'pill' }, gg);
      el('text', { x: left + 11 + 0, y: Y_CUE + 24, 'font-family': SANS, 'font-size': 25, 'font-weight': 'bold', fill: c.reset ? INK2 : ACCENT }, gg, txt);
      if (c.hand) {                                                                    // mão livre para a alavanca (D = direita · E = esquerda)
        el('circle', { cx: left + w - 17, cy: Y_CUE + 16, r: 10, fill: c.hand === 'R' ? RH_COL : LH_COL }, gg);
        el('text', { x: left + w - 17, y: Y_CUE + 21, 'text-anchor': 'middle', 'font-family': SANS, 'font-size': 14, 'font-weight': 'bold', fill: '#fff' }, gg, c.hand === 'R' ? 'D' : 'E');
      }
      // diagrama de pedais no instante da troca
      if (cfg.kind === 'pedal' && self.pedalDiagram) {
        var k = null, q;
        if (c.reset) { for (q = 0; q + 1 < self._seq.length; q++) if (self._seq[q] === c.mi && self._seq[q + 1] === c.jumpTo) { k = q; break; } }
        else k = self._firstPass[c.mi];
        if (k != null) {
          var st = tl.stateAt(k, c.t), ch = {}; c.changes.forEach(function (z) { ch[z.L] = true; });
          var dcx = Math.max(100, left + w / 2, rightDiag + 12 + 78);            // diagramas não se sobrepõem
          if (dcx + 78 > W - 40) dcx = W - 40 - 78;
          rightDiag = dcx + 78;
          self.drawPedalDiagram(gg, dcx, Y_PED, st, ch, c.reset ? '↺' : null);
        }
      }
    });
  };

  Sheet.prototype.drawLyrics = function (g, pg, cx, lay, verse, y) {
    var self = this, arr = this.arr;
    while (g.firstChild) g.removeChild(g.firstChild);
    var items = [];
    arr.events.forEach(function (e) {
      if (e.role !== 'mel') return;
      var key = Math.round(e.t);
      if (cx[key] == null) return;
      var s = self.verseText(e, verse, e.mi_);
      if (s) items.push({ t: key, x: cx[key], s: s });
    });
    items.sort(function (a, b) { return a.x - b.x; });
    el('text', { x: 72, y: y, 'font-family': SERIF, 'font-size': 38, 'font-weight': 'bold', fill: ACCENT }, g, verse + '.');
    var font = '38px ' + SERIF;
    items.forEach(function (it, k) {
      var txt = it.s.replace(/-$/, '');
      var gg = el('g', { 'class': 'syl', 'data-t': it.t }, g);
      el('text', { x: it.x, y: y, 'text-anchor': 'middle', 'font-family': SERIF, 'font-size': 38, fill: INK }, gg, txt);
      if (/-$/.test(it.s)) {
        var nx = items[k + 1], w1 = textW(txt, font);
        var xa = it.x + w1 / 2, xb = nx ? nx.x - textW(nx.s.replace(/-$/, ''), font) / 2 : xa + 30;
        if (xb - xa > 12) el('text', { x: (xa + xb) / 2, y: y, 'text-anchor': 'middle', 'font-family': SERIF, 'font-size': 38, fill: INK2 }, gg, '-');
      }
    });
  };

  Sheet.prototype.setVerse = function (verse) {
    var self = this;
    this.pages.forEach(function (p) { self.drawLyrics(p.lyr, { a: p.a, b: p.b }, p.cx, p.lay, verse, Y_LYR); });
  };

  /* diagrama de acorde: teclado em miniatura (Dó a Si) com as notas do acorde */
  Sheet.prototype.drawDiagram = function (g, c, x, y) {
    var kw = 14, kh = 52, bw = 9, bh = 32, left = x - 3.5 * kw;
    var W7 = [0, 2, 4, 5, 7, 9, 11], BL = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 };
    var pcs = c.pcs, root = c.root;
    function col(pc) { return pc === root ? ACCENT : (pcs.indexOf(pc) >= 0 ? '#2a5f8a' : null); }
    W7.forEach(function (pc, i) {
      var cc = col(pc);
      el('rect', { x: left + i * kw, y: y, width: kw, height: kh, fill: cc || '#fbf3dc', stroke: INK, 'stroke-width': 1.5 }, g);
    });
    Object.keys(BL).forEach(function (pcs0) {
      var pc = +pcs0, i = BL[pc], cc = col(pc);
      el('rect', { x: left + (i + 1) * kw - bw / 2, y: y, width: bw, height: bh, fill: cc || INK, stroke: INK, 'stroke-width': 1.2 }, g);
      if (cc) el('rect', { x: left + (i + 1) * kw - bw / 2 + 1.5, y: y + 1.5, width: bw - 3, height: bh - 3, fill: cc, opacity: 0.9 }, g);
    });
  };

  Sheet.prototype.updatePlayhead = function (page, tick) {
    var cols = page.cols; if (!cols.length) return;
    var x = cols[0].x, lo = 0, hi = cols.length - 1;
    if (tick <= cols[0].t) x = cols[0].x;
    else if (tick >= cols[hi].t) x = cols[hi].x + Math.min(40, (tick - cols[hi].t) * 0.3);
    else {
      while (lo + 1 < hi) { var mid = (lo + hi) >> 1; if (cols[mid].t <= tick) lo = mid; else hi = mid; }
      var f = (tick - cols[lo].t) / (cols[lo + 1].t - cols[lo].t);
      x = cols[lo].x + f * (cols[lo + 1].x - cols[lo].x);
    }
    page.ph.setAttribute('transform', 'translate(' + x.toFixed(1) + ',0)');
    page.ph.setAttribute('opacity', 1);
    var act = null;
    for (var i = 0; i < cols.length; i++) if (cols[i].t <= tick + 0.5) act = cols[i].t; else break;
    if (page._act !== act) {
      if (page._act != null && page.colG[page._act]) page.colG[page._act].classList.remove('on');
      if (act != null && page.colG[act]) page.colG[act].classList.add('on');
      var sy = page.lyr.querySelectorAll('.syl');
      for (var k = 0; k < sy.length; k++) {
        var tt = +sy[k].getAttribute('data-t');
        sy[k].classList.toggle('on', tt <= tick + 0.5 && (k + 1 >= sy.length || +sy[k + 1].getAttribute('data-t') > tick + 0.5));
      }
      if (page.svg) {                                   // harpa: avisos de troca "acendem" quando estão chegando
        var cues = page.cueEls || (page.cueEls = page.svg.querySelectorAll('.cue'));
        for (k = 0; k < cues.length; k++) {
          var ct = +cues[k].getAttribute('data-t');
          cues[k].classList.toggle('on', ct > tick - 30 && ct <= tick + 200);
        }
      }
      var chs = page.dg.querySelectorAll('.chord'), cur = null;
      for (k = 0; k < chs.length; k++) if (+chs[k].getAttribute('data-t') <= tick + 0.5) cur = chs[k];
      for (k = 0; k < chs.length; k++) chs[k].classList.toggle('on', chs[k] === cur);
      page._act = act;
    }
  };

  root.Sheet = Sheet;
})(typeof self !== 'undefined' ? self : this);
