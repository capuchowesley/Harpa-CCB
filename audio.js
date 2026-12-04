/* audio.js — sintetizador de piano (síntese aditiva com inarmonicidade) e piano elétrico (FM)
 * + player sincronizado com a partitura e o teclado animado.
 * Três vozes: "cauda" (piano de cauda, brilhante), "suave" (piano macio, com mais reverb) e "eletrico" (tipo Rhodes).
 * Nenhum arquivo de áudio: tudo é sintetizado no próprio aparelho.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PianoAudio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VOICES = {
    cauda: { type: 'piano', dark: 0.085, tilt: 0.7, decay: 1.0, hammer: 1.0, gain: 1.0, strike: 0.125 },
    suave: { type: 'piano', dark: 0.2, tilt: 0.9, decay: 1.1, hammer: 0.35, gain: 1.0, strike: 0.15 },
    eletrico: { type: 'ep', gain: 0.95 },
    // harpas (cordas dedilhadas): "pluck" = ponto da corda onde se belisca; "dark" = quanto os agudos somem
    harpa: { type: 'harp', gain: 1.0, decay: 1.0, pluck: 0.27, dark: 0.07, tic: 1.0 },
    harpa_celta: { type: 'harp', gain: 1.0, decay: 0.72, pluck: 0.31, dark: 0.11, tic: 0.8 }
  };

  // amostras reais (Salamander Grand Piano, CC BY 3.0): a cada 3 semitons, de Dó1 (24) a Dó7 (96)
  var SAMPLE_VOICES = { cauda: 1, suave: 1 };
  var SN = { 0: 'C', 3: 'Ds', 6: 'Fs', 9: 'A' };
  function sampleMidi(m) { return Math.max(24, Math.min(96, Math.round(m / 3) * 3)); }
  function sampleUrl(sm) { return 'samples/' + SN[sm % 12] + (Math.floor(sm / 12) - 1) + '.mp3'; }

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function rng(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return (s / 4294967296) * 2 - 1; };
  }

  /* ---------- piano acústico: parciais inarmônicas, decaimento em dois estágios ---------- */
  function renderPiano(sr, midi, vp) {
    var f0 = mtof(midi), i, p;
    var ref = Math.pow(261.6 / f0, 1);
    var tauA = clamp(1.5 * Math.pow(ref, 0.6) * vp.decay, 0.35, 5);
    var tauB = clamp(6.5 * Math.pow(ref, 0.5) * vp.decay, 1.4, 12);
    var dur = midi < 48 ? 6.0 : (midi < 72 ? 4.6 : 3.2);
    var n = Math.floor(sr * dur);
    var out = new Float32Array(n);
    var B = 0.00008 + 0.0007 * Math.pow(midi / 90, 3);
    var rnd = rng(midi * 7919 + 11);
    var fmax = 9500;
    for (p = 1; p < 40; p++) {
      var fn = p * f0 * Math.sqrt(1 + B * p * p);
      if (fn > fmax || fn > sr * 0.45) break;
      var A = Math.pow(p, -vp.tilt) * (0.3 + 0.7 * Math.abs(Math.sin(Math.PI * p * vp.strike))) * Math.exp(-(p - 1) * vp.dark);
      if (A < 0.004) continue;
      var ta = tauA / (1 + 0.3 * (p - 1)), tb = tauB / (1 + 0.1 * (p - 1));
      var strings = (p <= 3 && midi >= 38) ? 2 : 1;
      for (var s = 0; s < strings; s++) {
        var ff = fn * (s ? 1 + 0.0007 * (1 + 0.5 * p) : 1);
        var w = 2 * Math.PI * ff / sr, cw = Math.cos(w), sw = Math.sin(w);
        var ph = rnd() * Math.PI, sn = Math.sin(ph), cs = Math.cos(ph);
        var amp = A * (strings === 2 ? 0.62 : 1);
        var eA = amp * 0.72, eB = amp * 0.28;
        var dA = Math.exp(-1 / (ta * sr)), dB = Math.exp(-1 / (tb * sr));
        var iEnd = Math.min(n, Math.floor(Math.log(2e4) * Math.max(ta, tb) * sr));
        for (i = 0; i < iEnd; i++) {
          out[i] += (eA + eB) * sn;
          var ns = sn * cw + cs * sw; cs = cs * cw - sn * sw; sn = ns;
          eA *= dA; eB *= dB;
        }
      }
    }
    // martelo: ruído curto filtrado
    var hl = Math.floor(sr * 0.03), y1 = 0, hamp = 0.5 * vp.hammer * Math.min(1, 0.4 + midi / 90);
    for (i = 0; i < hl; i++) { y1 = 0.62 * y1 + 0.38 * rnd(); out[i] += hamp * y1 * Math.pow(1 - i / hl, 2.2); }
    finish(out, sr, vp.gain, midi);
    return out;
  }

  /* ---------- piano elétrico (FM, estilo Rhodes) ---------- */
  function renderEP(sr, midi, vp) {
    var f0 = mtof(midi), ref = Math.pow(261.6 / f0, 1);
    var dur = clamp(5.2 - (midi - 48) * 0.035, 2.6, 5.4);
    var n = Math.floor(sr * dur), out = new Float32Array(n), i;
    var tauA = clamp(1.2 * Math.pow(ref, 0.4), 0.5, 2.2), tauB = clamp(4.4 * Math.pow(ref, 0.3), 1.5, 7);
    var I0 = clamp(2.8 - (midi - 48) * 0.03, 1.1, 3.0), bellOk = f0 * 14 < sr * 0.45;
    var tw = 2 * Math.PI * f0 / sr, tb = 2 * Math.PI * 14 * f0 / sr;
    for (i = 0; i < n; i++) {
      var t = i / sr;
      var env = 0.7 * Math.exp(-t / tauA) + 0.3 * Math.exp(-t / tauB);
      var idx = 0.35 + I0 * Math.exp(-t / 0.55);
      var y = Math.sin(tw * i + idx * Math.sin(tw * i));
      y += 0.35 * Math.sin(2 * tw * i + 0.6 * idx * Math.sin(2 * tw * i));
      if (bellOk) y += 0.14 * Math.sin(tb * i) * Math.exp(-t / 0.045);
      out[i] = Math.tanh(1.3 * y * env);
    }
    finish(out, sr, vp.gain, midi);
    return out;
  }

  /* ---------- harpa: corda dedilhada (parciais quase harmônicos, agudos decaem mais rápido) ---------- */
  function renderHarp(sr, midi, vp) {
    var f0 = mtof(midi), i, p, ref = 261.6 / f0;
    var tau1 = clamp(2.5 * Math.pow(ref, 0.75) * vp.decay, 0.45, 6.5);      // graves (corda de metal) soam mais; agudos (tripa) menos
    var dur = clamp(tau1 * 3.2, 1.6, 7.5);
    var n = Math.floor(sr * dur), out = new Float32Array(n);
    var rnd = rng(midi * 6271 + 5), B = 0.00003 + 0.00005 * Math.pow(midi / 90, 2);
    for (p = 1; p < 34; p++) {
      var fn = p * f0 * Math.sqrt(1 + B * p * p);
      if (fn > 9000 || fn > sr * 0.45) break;
      var A = (1 / Math.pow(p, 1.15)) * Math.abs(Math.sin(Math.PI * p * vp.pluck)) * Math.exp(-(p - 1) * vp.dark);
      if (A < 0.004) continue;
      var tp = tau1 / (1 + 0.5 * (p - 1)), dec = Math.exp(-1 / (tp * sr));
      var w = 2 * Math.PI * fn / sr, cw = Math.cos(w), sw = Math.sin(w), ph = rnd() * 0.5, sn = Math.sin(ph), cs = Math.cos(ph);
      var env = A, iEnd = Math.min(n, Math.floor(Math.log(1.5e4) * tp * sr));
      for (i = 0; i < iEnd; i++) {
        out[i] += env * sn;
        var ns = sn * cw + cs * sw; cs = cs * cw - sn * sw; sn = ns;
        env *= dec;
      }
    }
    // "tic" do dedo na corda + pequeno corpo da caixa (ressonância grave)
    var hl = Math.floor(sr * 0.012), y1 = 0, tic = 0.35 * vp.tic;
    for (i = 0; i < hl; i++) { y1 = 0.55 * y1 + 0.45 * rnd(); out[i] += tic * y1 * Math.pow(1 - i / hl, 2); }
    var bw = 2 * Math.PI * (150 + 40 * Math.min(1, ref)) / sr, bd = Math.exp(-1 / (0.05 * sr));
    for (i = 0; i < Math.floor(sr * 0.25); i++) out[i] += 0.08 * Math.sin(bw * i) * Math.pow(bd, i);
    finish(out, sr, vp.gain, midi);
    return out;
  }

  function finish(out, sr, gain, midi) {
    var n = out.length, i, att = Math.floor(sr * 0.0018);
    for (i = 0; i < att; i++) out[i] *= i / att;
    var fade = Math.floor(sr * 0.25);
    for (i = 0; i < fade && i < n; i++) out[n - 1 - i] *= i / fade;
    var w = Math.min(n, Math.floor(sr * 0.3)), e = 0;
    for (i = 0; i < w; i++) e += out[i] * out[i];
    var rms = Math.sqrt(e / w) || 1;
    var g = (0.15 / rms) * gain;
    if (midi < 45) g *= 1.12;                         // graves um pouco mais presentes
    if (midi > 84) g *= 0.9;
    var pk = 0;
    for (i = 0; i < n; i++) { var a = Math.abs(out[i] * g); if (a > pk) pk = a; }
    if (pk > 0.9) g *= 0.9 / pk;
    for (i = 0; i < n; i++) out[i] *= g;
  }

  function renderNote(sr, midi, voice) {
    var vp = VOICES[voice] || VOICES.cauda;
    return vp.type === 'ep' ? renderEP(sr, midi, vp) : (vp.type === 'harp' ? renderHarp(sr, midi, vp) : renderPiano(sr, midi, vp));
  }

  // reverb de sala / igreja
  function makeImpulse(ctx, secs, decay) {
    var sr = ctx.sampleRate, len = Math.floor(sr * secs), pre = Math.floor(sr * 0.016);
    var ir = ctx.createBuffer(2, len, sr);
    var early = [0.021, 0.033, 0.047, 0.062, 0.081, 0.104];
    for (var c = 0; c < 2; c++) {
      var d = ir.getChannelData(c), r = rng(1234 + c * 77), lp = 0, i;
      for (i = pre; i < len; i++) {
        var u = (i - pre) / (len - pre);
        var k = 0.62 - 0.5 * Math.min(1, u * 2.2);
        lp = k * lp + (1 - k) * r();
        d[i] = lp * Math.pow(1 - u, decay) * (i - pre < 400 ? (i - pre) / 400 : 1) * 1.6;
      }
      early.forEach(function (t, q) {
        var p = Math.floor(sr * (t + c * 0.0035));
        if (p < len) d[p] += (q % 2 ? -1 : 1) * 0.55 * Math.pow(0.82, q);
      });
    }
    return ir;
  }

  /* ------------------------------------------------------------------ */
  function Synth() { this.ctx = null; this.voice = 'cauda'; this.cache = {}; this.keys = {}; this.live = []; this.samples = {}; this.sgain = {}; this.sampleFail = false; this.loading = {}; }

  Synth.prototype.init = function () {
    if (this.ctx) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    try { this.ctx = new AC({ latencyHint: 'playback' }); } catch (e) { this.ctx = new AC(); }  // 'playback' = buffer maior, menos estalos no Android
    var ctx = this.ctx;
    this.bus = ctx.createGain(); this.bus.gain.value = 0.75;
    this.f1 = ctx.createBiquadFilter(); this.f1.type = 'peaking';
    this.f2 = ctx.createBiquadFilter(); this.f2.type = 'peaking';
    this.f3 = ctx.createBiquadFilter(); this.f3.type = 'highshelf';
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.knee.value = 20; this.comp.ratio.value = 3; this.comp.attack.value = 0.004; this.comp.release.value = 0.25;
    this.master = ctx.createGain(); this.master.gain.value = 0.85;
    this.rev = ctx.createConvolver();
    this.irs = { cauda: makeImpulse(ctx, 1.6, 2.4), suave: makeImpulse(ctx, 2.4, 1.9), eletrico: makeImpulse(ctx, 1.0, 2.6), harpa: makeImpulse(ctx, 2.2, 2.0), harpa_celta: makeImpulse(ctx, 1.7, 2.2) };
    this.rev.buffer = this.irs.cauda;
    this.wet = ctx.createGain(); this.dry = ctx.createGain();
    this.bus.connect(this.f1); this.f1.connect(this.f2); this.f2.connect(this.f3); this.f3.connect(this.comp);
    this.comp.connect(this.dry); this.comp.connect(this.rev); this.rev.connect(this.wet);
    this.dry.connect(this.master); this.wet.connect(this.master); this.master.connect(ctx.destination);
    this.setVoice(this.voice);
  };

  Synth.prototype.setVoice = function (v) {
    this.voice = v;
    if (!this.ctx) return;
    this.rev.buffer = this.irs[v] || this.irs.cauda;
    if (v === 'suave') {
      this.f1.frequency.value = 180; this.f1.gain.value = 1.5; this.f1.Q.value = 0.9;
      this.f2.frequency.value = 900; this.f2.gain.value = 0.5; this.f2.Q.value = 0.9;
      this.f3.frequency.value = 3500; this.f3.gain.value = -4;
      this.wet.gain.value = 0.7; this.dry.gain.value = 0.82;
    } else if (v === 'harpa' || v === 'harpa_celta') {
      this.f1.frequency.value = 220; this.f1.gain.value = 0.8; this.f1.Q.value = 0.9;
      this.f2.frequency.value = 2600; this.f2.gain.value = v === 'harpa' ? 1.0 : 0.2; this.f2.Q.value = 0.9;
      this.f3.frequency.value = 6000; this.f3.gain.value = v === 'harpa' ? -1.0 : -3.0;
      this.wet.gain.value = 0.55; this.dry.gain.value = 0.85;
    } else if (v === 'eletrico') {
      this.f1.frequency.value = 140; this.f1.gain.value = 2.0; this.f1.Q.value = 1.0;
      this.f2.frequency.value = 2200; this.f2.gain.value = 1.5; this.f2.Q.value = 0.9;
      this.f3.frequency.value = 5000; this.f3.gain.value = -2;
      this.wet.gain.value = 0.38; this.dry.gain.value = 0.9;
    } else {
      this.f1.frequency.value = 200; this.f1.gain.value = 1.0; this.f1.Q.value = 0.9;
      this.f2.frequency.value = 2800; this.f2.gain.value = 0.5; this.f2.Q.value = 0.9;
      this.f3.frequency.value = 6500; this.f3.gain.value = 0.0;
      this.wet.gain.value = 0.5; this.dry.gain.value = 0.86;
    }
  };

  Synth.prototype.usesSamples = function () { return !!SAMPLE_VOICES[this.voice] && !this.sampleFail; };
  // devolve {buf, rate} — amostra real (com mudança de altura) ou nota sintetizada
  Synth.prototype.buffer = function (midi) {
    if (this.usesSamples()) {
      var sm = sampleMidi(midi), sb = this.samples[sm];
      if (sb) return { buf: sb, rate: Math.pow(2, (midi - sm) / 12), g: this.sgain[sm] || 1 };
    }
    var key = this.voice + ':' + midi, b = this.cache[key];
    if (!b) {
      var data = renderNote(this.ctx.sampleRate, midi, this.voice === 'suave' || this.voice === 'cauda' ? this.voice : this.voice);
      b = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
      b.copyToChannel(data, 0);
      this.cache[key] = b;
    }
    return { buf: b, rate: 1, g: 1 };
  };
  Synth.prototype.has = function (midi) {
    if (this.usesSamples()) return !!this.samples[sampleMidi(midi)] || !!this.cache[this.voice + ':' + midi];
    return !!this.cache[this.voice + ':' + midi];
  };
  Synth.prototype.loadSample = function (sm) {
    var self = this;
    if (this.samples[sm]) return Promise.resolve();
    if (this.loading[sm]) return this.loading[sm];
    var p = fetch(sampleUrl(sm)).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); })
      .then(function (ab) {
        return new Promise(function (ok, no) { var pr = self.ctx.decodeAudioData(ab, ok, no); if (pr && pr.then) pr.then(ok, no); });
      })
      .then(function (buf) {
        var d = buf.getChannelData(0), n = Math.min(d.length, Math.floor(buf.sampleRate * 0.6)), e = 0, i;
        for (i = 0; i < n; i++) e += d[i] * d[i];
        var rms = Math.sqrt(e / n) || 0.05;
        self.sgain[sm] = Math.max(0.5, Math.min(6, 0.16 / rms));
        self.samples[sm] = buf;
        delete self.loading[sm];
      });
    this.loading[sm] = p;
    return p;
  };

  // prepara os sons sem travar a tela: amostras (decodificação nativa) ou síntese aos poucos
  Synth.prototype.prewarm = function (midis, onProgress, done) {
    var self = this, token = this._tok = (this._tok || 0) + 1, seen = {}, list = [], i = 0;
    if (this.usesSamples()) {
      midis.forEach(function (m) { var sm = sampleMidi(m); if (!seen[sm] && !self.samples[sm]) { seen[sm] = 1; list.push(sm); } });
      var total = list.length, finished = 0, idx = 0, active = 0, failed = false, fin = false;
      if (!total) { if (done) done(); return; }
      (function pump() {
        if (self._tok !== token) return;
        while (active < 3 && idx < list.length) {
          active++;
          self.loadSample(list[idx++]).then(function () { active--; finished++; if (onProgress) onProgress(finished, total); }, function () { active--; failed = true; finished++; })
            .then(function () {
              if (self._tok !== token) return;
              if (finished >= total && !fin) {
                fin = true;
                if (failed) { self.sampleFail = true; self.prewarm(midis, onProgress, done); } else if (done) done();
              } else if (!fin) pump();
            });
        }
      })();
      return;
    }
    midis.forEach(function (m) { if (!seen[m] && !self.has(m)) { seen[m] = 1; list.push(m); } });
    (function step() {
      if (self._tok !== token) return;
      if (i >= list.length) { if (done) done(); return; }
      self.buffer(list[i++]);
      if (onProgress) onProgress(i, list.length);
      setTimeout(step, 0);
    })();
  };

  // toca uma nota: sustain (s) mantém a tecla/pedal; depois decai com constante rel (s).
  // Só 2 nós de áudio por nota (fonte + ganho) para aliviar celulares Android.
  Synth.prototype.note = function (midi, when, sustain, vel, rel) {
    var ctx = this.ctx, src = ctx.createBufferSource();
    var b = this.buffer(midi);
    src.buffer = b.buf;
    if (b.rate !== 1) src.playbackRate.value = b.rate;
    var g = ctx.createGain();
    var v = clamp((0.1 + 0.95 * vel * vel) * b.g, 0.05, 1.6);
    g.gain.setValueAtTime(v, when);
    var off = when + Math.max(0.05, sustain);
    g.gain.setValueAtTime(v, off);
    g.gain.setTargetAtTime(0.0001, off, rel);
    src.connect(g); g.connect(this.bus);
    var prev = this.keys[midi];
    if (prev && prev.end > when) {
      try {
        prev.g.gain.cancelScheduledValues(Math.max(ctx.currentTime, when - 0.01));
        prev.g.gain.setTargetAtTime(0.0001, Math.max(ctx.currentTime, when - 0.005), 0.025);
        prev.src.stop(when + 0.25);
      } catch (e) { }
    }
    src.start(when);
    var stopAt = Math.min(when + b.buf.duration / b.rate, off + rel * 7 + 0.1);
    try { src.stop(stopAt); } catch (e) { }
    var rec = { src: src, g: g, end: off + rel * 4 };
    this.keys[midi] = rec; this.live.push(rec);
    var self = this;
    src.onended = function () {
      try { g.disconnect(); } catch (e) { }
      var ix = self.live.indexOf(rec); if (ix >= 0) self.live.splice(ix, 1);
      if (self.keys[midi] === rec) delete self.keys[midi];
    };
    return rec;
  };

  Synth.prototype.stopAll = function () {
    var ctx = this.ctx; if (!ctx) return;
    this.live.forEach(function (r) {
      try { r.g.gain.cancelScheduledValues(0); r.g.gain.setValueAtTime(0.0001, ctx.currentTime); r.src.stop(ctx.currentTime + 0.05); } catch (e) { }
    });
    this.live = []; this.keys = {};
  };

  /* ------------------------------------------------------------------ */
  /* Sequência de execução (repetições, estrofes) */
  function buildSequence(h, verseMode) {
    var ms = h.ms, n = ms.length, V = h.V || 1, seq = [], i;
    var Bk = -1, aStart = -1, aEnd = -1, bStart = -1;
    for (i = 0; i < n; i++) {
      if (ms[i].r && ms[i].r.indexOf('b') >= 0 && Bk < 0) Bk = i;
      if (ms[i].e && ms[i].e.t === 'start') {
        if (aStart < 0) aStart = i; else if (bStart < 0 && aEnd >= 0) bStart = i;
      }
      if (aStart >= 0 && aEnd < 0 && ms[i].r && ms[i].r.indexOf('b') >= 0) aEnd = i;
    }
    var hasRep = Bk >= 0 && aStart >= 0 && aEnd >= 0 && bStart >= 0;
    var verses = [];
    if (verseMode === 'all' || !verseMode) { for (i = 1; i <= V; i++) verses.push(i); }
    else verses.push(Math.min(V, parseInt(verseMode, 10) || 1));
    verses.forEach(function (v) {
      var j;
      if (!hasRep) { for (j = 0; j < n; j++) seq.push({ mi: j, verse: v }); return; }
      for (j = 0; j < aStart; j++) seq.push({ mi: j, verse: v });
      if (v < V) { for (j = aStart; j <= aEnd; j++) seq.push({ mi: j, verse: v }); }
      else { for (j = bStart; j < n; j++) seq.push({ mi: j, verse: v }); }
    });
    return seq;
  }

  function Player(synth) {
    this.synth = synth;
    this.rate = 1; this.playing = false; this.timeline = []; this.passes = [];
    this.songSec = 0; this.anchorCtx = 0; this.anchorSong = 0; this.nextIdx = 0; this.timer = null;
    this.onEnd = null; this.vol = 1; this.pedal = true; this.startPass = 0;
  }

  Player.prototype.load = function (arr, h, verseMode, opts) {
    opts = opts || {};
    this.pedal = arr.pedal !== false;
    var seq = buildSequence(h, verseMode);
    var info = arr.minfo;
    var fm = (h.fm || []).slice().sort(function (a, b) { return a[0] - b[0]; });
    var ferK = opts.fermata == null ? 0.9 : opts.fermata;
    var tl = [], passes = [], sec = 0;
    var byMeasure = info.map(function () { return []; });
    function mOf(t) {
      var lo = 0, hi = info.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (info[mid].t0 <= t + 0.5) lo = mid; else hi = mid - 1; }
      return lo;
    }
    arr.events.forEach(function (e) { byMeasure[mOf(e.mt)].push(e); });
    var tpOf = function (m) { return 60 / (m.tempo * 96); };
    seq.forEach(function (p, pi) {
      var m = info[p.mi], spt = tpOf(m);
      var fers = fm.filter(function (f) { return f[0] >= m.t0 - 0.5 && f[0] < m.t0 + m.len - 0.5; });
      function eff(t) {
        var x = t - m.t0;
        for (var q = 0; q < fers.length; q++) if (fers[q][0] + fers[q][1] <= t + 0.5) x += fers[q][1] * ferK;
        return x;
      }
      var start = sec;
      byMeasure[p.mi].forEach(function (e) {
        tl.push({ sec: start + eff(e.pt) * spt, end: start + eff(e.pt + e.pd) * spt, send: start + eff(e.pt + e.sd) * spt, e: e, pass: pi, verse: p.verse });
      });
      var extra = 0; fers.forEach(function (f) { extra += f[1] * ferK; });
      var len = (m.len + extra) * spt;
      passes.push({ mi: p.mi, verse: p.verse, start: start, len: len, spt: spt, t0: m.t0, mlen: m.len, eff: eff });
      sec += len;
    });
    tl.sort(function (a, b) { return a.sec - b.sec; });
    this.timeline = tl; this.passes = passes; this.total = sec + 1.5;
    this.nextIdx = 0; this.songSec = 0;
    this.midis = arr.events.map(function (e) { return e.midi; });
  };

  Player.prototype.passAt = function (sec) {
    var p = this.passes, lo = 0, hi = p.length - 1;
    if (!p.length) return -1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (p[mid].start <= sec) lo = mid; else hi = mid - 1; }
    return lo;
  };
  Player.prototype.now = function () {
    if (!this.synth.ctx || !this.playing) return this.songSec;
    return this.anchorSong + (this.synth.ctx.currentTime - this.anchorCtx) * this.rate;
  };
  Player.prototype.tickAt = function (sec) {
    var pi = this.passAt(sec); if (pi < 0) return { pass: -1, tick: 0 };
    var p = this.passes[pi], local = (sec - p.start) / p.spt;
    var lo = 0, hi = p.mlen;
    for (var it = 0; it < 24; it++) { var mid = (lo + hi) / 2; if (p.eff(p.t0 + mid) < local) lo = mid; else hi = mid; }
    return { pass: pi, tick: p.t0 + (lo + hi) / 2, local: local };
  };
  Player.prototype.findIdx = function (sec) {
    var tl = this.timeline, lo = 0, hi = tl.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (tl[mid].sec < sec - 1e-6) lo = mid + 1; else hi = mid; }
    return lo;
  };
  // notas "ativas" (tecla pressionada) no instante sec
  Player.prototype.activeAt = function (sec) {
    var tl = this.timeline, out = [], i = this.findIdx(sec - 8);
    for (; i < tl.length && tl[i].sec <= sec + 0.001; i++) if (tl[i].end > sec) out.push(tl[i]);
    return out;
  };

  // notas que foram tocadas há pouco (a corda da harpa continua vibrando depois que o dedo sai)
  Player.prototype.recentAt = function (sec, span) {
    var tl = this.timeline, out = [], i = this.findIdx(sec - span - 8);
    for (; i < tl.length && tl[i].sec <= sec + 0.001; i++) if (tl[i].sec > sec - span) out.push(tl[i]);
    return out;
  };

  Player.prototype.start = function (fromSec) {
    var s = this.synth; s.init();
    if (s.ctx.state === 'suspended') s.ctx.resume();
    var need = [], seen = {}, mm = this.midis || [];
    for (var q = 0; q < mm.length; q++) if (!seen[mm[q]] && !s.has(mm[q])) { seen[mm[q]] = 1; s.buffer(mm[q]); }   // o que faltar vira síntese (reserva)
    this.songSec = fromSec == null ? this.songSec : fromSec;
    if (this.songSec >= this.total - 1.0) this.songSec = 0;
    this.anchorCtx = s.ctx.currentTime + 0.25; this.anchorSong = this.songSec;
    this.startPass = this.passAt(this.songSec);
    this.nextIdx = this.findIdx(this.songSec - 0.2);
    this.playing = true;
    var self = this;
    clearInterval(this.timer);
    this.timer = setInterval(function () { self.pump(); }, 50);
    this.pump();
  };
  Player.prototype.pump = function () {
    if (!this.playing) return;
    var ctx = this.synth.ctx, now = this.now(), look = now + 1.2 * this.rate;   // agenda as notas com antecedência no relógio do áudio
    var tl = this.timeline;
    while (this.nextIdx < tl.length && tl[this.nextIdx].sec <= look) {
      var it = tl[this.nextIdx++];
      if (it.sec < this.anchorSong - 1e-6 && it.pass !== this.startPass) continue;
      var when = this.anchorCtx + (it.sec - this.anchorSong) / this.rate;
      if (when < ctx.currentTime - 0.05) continue;
      var e = it.e, w0 = Math.max(when, ctx.currentTime);
      var sus = Math.max(0.06, (it.send - it.sec) / this.rate);
      var rel = this.pedal ? (e.hand === 'L' ? 0.5 : 0.3) : (e.hand === 'L' ? 0.16 : 0.12);
      this.synth.note(e.midi, w0, sus, e.vel * this.vol, rel);
    }
    if (now >= this.total) { this.stop(true); if (this.onEnd) this.onEnd(); }
  };
  Player.prototype.pause = function () {
    if (!this.playing) return;
    this.songSec = this.now();
    this.playing = false; clearInterval(this.timer);
    this.synth.stopAll();
  };
  Player.prototype.stop = function (ended) {
    this.playing = false; clearInterval(this.timer);
    if (this.synth.ctx) this.synth.stopAll();
    this.songSec = ended ? this.total : 0;
  };
  Player.prototype.seek = function (sec) {
    var was = this.playing;
    if (was) { this.playing = false; clearInterval(this.timer); this.synth.stopAll(); }
    this.songSec = Math.max(0, sec);
    if (was) this.start(this.songSec);
  };
  Player.prototype.setRate = function (r) {
    var was = this.playing, sec = this.now();
    this.rate = r;
    if (was) { this.synth.stopAll(); this.start(sec); }
  };

  return { sampleMidi: sampleMidi, sampleUrl: sampleUrl, Synth: Synth, Player: Player, renderNote: renderNote, buildSequence: buildSequence, VOICES: VOICES };
});
