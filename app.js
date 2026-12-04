/* app.js — telas, biblioteca, configurações e execução */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var DEF = { voice: 'cauda', tone: 'facil', level: 'arp1', orn: 'moderado', verse: 'all', fingers: true, names: false, pedal: true, speed: 100, last: 0,
    instrument: 'piano', harp: 'lever-eb-34', ornH: 'none', preset: true, pedalDiagram: true, noteNames: 'cifra' };
  var VOICES = ['cauda', 'suave', 'eletrico'], VNAME = { cauda: 'Cauda', suave: 'Suave', eletrico: 'Elétrico', harpa: 'Harpa', harpa_celta: 'Harpa' }, VLONG = { cauda: 'Piano de cauda', suave: 'Piano suave', eletrico: 'Piano elétrico' };
  var BARCOL = { cauda: '#2a1b10', suave: '#1d2630', eletrico: '#123533', harpa: '#2d1219', harpa_celta: '#15281d' };
  var THEMES = {
    cauda: { paper0: '#f4e5c4', paper1: '#e9d3a7', paper2: '#d5b785', border: '#9c7a45' },
    suave: { paper0: '#eee6d2', paper1: '#ddd0b2', paper2: '#c3b08a', border: '#7d6a4a' },
    eletrico: { paper0: '#ece6cf', paper1: '#dcd0aa', paper2: '#bfae80', border: '#6f6a48' },
    harpa: { paper0: '#f5e6d6', paper1: '#ead3bb', paper2: '#d6b697', border: '#a0714d' },
    harpa_celta: { paper0: '#eaead2', paper1: '#d9d9b3', paper2: '#bdbe8a', border: '#7a7d44' }
  };
  function isHarp() { return S.instrument === 'harp' && !!window.HarpEngine; }
  function harpCfg() { return HarpEngine.resolveCfg(S.harp); }
  function effVoice() { return isHarp() ? harpCfg().voice : S.voice; }
  function getOrn() { return isHarp() ? S.ornH : S.orn; }
  function appName() { return isHarp() ? 'Harpa dos Hinos' : 'Piano dos Hinos'; }
  var S = {};
  var DATA = null, hymns = [];
  var cur = null; // { h, arr, sheet, guitar, player, pageIdx, verse }
  var synth = null, raf = 0, manual = null;
  var KEYS = ['Dó', 'Réb', 'Ré', 'Mib', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Láb', 'Lá', 'Sib', 'Si'];

  function load() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem('hp-settings') || '{}'); } catch (e) { }
    S = Object.assign({}, DEF, o);
  }
  function save() { try { localStorage.setItem('hp-settings', JSON.stringify(S)); } catch (e) { } }

  /* ---------- navegação ---------- */
  function show(id) {
    document.querySelectorAll('.screen').forEach(function (s) { s.classList.toggle('active', s.id === id); });
    if (id !== 'player') leavePlayer();
  }
  function applyVoice() {
    var v = effVoice(), harp = isHarp();
    document.body.setAttribute('data-voice', v);
    var m = document.querySelector('meta[name=theme-color]');
    if (m) m.content = BARCOL[v] || '#2a1b10';
    document.querySelectorAll('#segVoice button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === S.voice); });
    document.querySelectorAll('#segInst button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-i') === (harp ? 'harp' : 'piano')); });
    $('btnVoice').textContent = harp ? harpCfg().short : VNAME[S.voice];
    $('btnHarp').hidden = !harp;
    $('harpOpts').hidden = !harp; $('voiceBlock').hidden = harp; $('rowPedal').hidden = harp;
    $('rowPedalDiag').hidden = !(harp && harpCfg().kind === 'pedal');
    if (harp) $('harpNote').textContent = harpCfg().label + ' · extensão ' + harpCfg().range + '. ' + (harpCfg().kind === 'pedal'
      ? 'Os 7 pedais (Ré Dó Si | Mi Fá Sol Lá) têm 3 posições (♭ ♮ ♯) e valem para todas as oitavas.'
      : 'Cada corda tem uma alavanca que sobe a nota meio tom. ' + (harpCfg().tuning === 'eb' ? 'Afinada em Mi♭ maior: serve a tons com bemóis e sustenidos.' : 'Afinada em Dó maior: só tons com sustenidos (Dó, Sol, Ré, Lá, Mi).'));
  }

  /* ---------- biblioteca ---------- */
  function norm(s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function buildList(filter) {
    var ul = $('list'), f = norm(filter || '').trim(), html = [];
    hymns.forEach(function (h) {
      var num = ('00' + h.n).slice(-3);
      if (f && num.indexOf(f) < 0 && String(h.n) !== f && norm(h.t).indexOf(f) < 0) return;
      var tonic = ((h.k * 7) % 12 + 12) % 12;
      html.push('<li data-n="' + h.n + '"><span class="n">' + num + '</span><span class="t">' + h.t.replace(/</g, '&lt;') + '</span><span class="k">' + KEYS[h.md ? (tonic + 9) % 12 : tonic] + (h.md ? ' m' : '') + '</span></li>');
    });
    ul.innerHTML = html.join('') || '<li style="cursor:default">Nenhum hino encontrado.</li>';
  }

  /* ---------- execução ---------- */
  function arrOpts() {
    var o = { mode: S.tone, level: S.level, orn: getOrn(), pedal: S.pedal };
    if (isHarp()) { o.harp = S.harp; o.preset = S.preset; }
    if (manual) { o.mode = 'manual'; o.T = manual.T; }
    return o;
  }

  function openHymn(n, keepSec) {
    var h = hymns[n - 1];
    if (!h) return;
    S.last = n; save();
    show('player');
    $('loading').classList.remove('hide');
    $('pTitle').textContent = ('00' + h.n).slice(-3) + ' · ' + h.t;
    document.title = h.t + ' — ' + appName();
    leavePlayer(true);
    // dá tempo da tela aparecer antes do cálculo pesado
    setTimeout(function () {
      var harp = isHarp(), voice = effVoice();
      var arr = harp ? HarpEngine.arrange(h, arrOpts()) : Arranger.arrange(h, arrOpts());
      if (!synth) synth = new PianoAudio.Synth();
      synth.voice = voice;
      var sheet = new Sheet({
        hymn: h, arr: arr, voiceLabel: harp ? harpCfg().label : VLONG[S.voice], showFingers: S.fingers, theme: THEMES[voice],
        instrument: harp ? 'harp' : 'piano', noteStyle: S.noteNames, pedalDiagram: S.pedalDiagram
      });
      var vlist = []; for (var i = 1; i <= (h.V || 1); i++) vlist.push(i);
      sheet.build(1, vlist);
      var view;
      if (harp) {
        var slo = 1e9, shi = -1;
        arr.events.forEach(function (e) { if (e.hs != null) { if (e.hs < slo) slo = e.hs; if (e.hs > shi) shi = e.hs; } });
        view = new HarpView($('pianoWrap'), voice, harpCfg(), { lo: slo, hi: shi }, { showNames: S.names, noteStyle: S.noteNames });
      } else view = new PianoView($('pianoWrap'), S.voice, arr.lo, arr.hi, { showNames: S.names, pedal: S.pedal });
      var player = new PianoAudio.Player(synth);
      player.rate = S.speed / 100;
      player.load(arr, h, S.verse);
      cur = { h: h, arr: arr, sheet: sheet, piano: view, harp: harp, player: player, pageIdx: -1, verse: 0 };
      buildTl();
      var sel = $('pVerse'); sel.innerHTML = '';
      var o = document.createElement('option'); o.value = 'all'; o.textContent = 'Todas'; sel.appendChild(o);
      for (i = 1; i <= (h.V || 1); i++) { o = document.createElement('option'); o.value = i; o.textContent = i + 'ª'; sel.appendChild(o); }
      sel.value = S.verse;
      $('pSpeed').value = S.speed; $('pSpeedOut').textContent = S.speed + '%';
      $('pLevel').value = S.level; $('pOrn').value = getOrn();
      updateToneLabel();
      $('bPlay').textContent = '▶';
      player.onEnd = function () { $('bPlay').textContent = '▶'; wakeOff(); };
      player.songSec = keepSec || 0;
      renderAt(player.songSec, true);
      cancelAnimationFrame(raf); loop();
      try { synth.init(); synth.setVoice(voice); } catch (e) { }
      if (synth.ctx) {
        $('loading').textContent = 'Preparando sons…';
        synth.prewarm(player.midis, function (k, n) { $('loading').textContent = 'Preparando sons… ' + k + '/' + n; }, function () { $('loading').classList.add('hide'); });
      } else $('loading').classList.add('hide');
    }, 30);
  }

  function updateToneLabel() {
    if (!cur) return;
    var a = cur.arr;
    $('toneLbl').textContent = a.keyNameShort;
  }

  function leavePlayer(soft) {
    cancelAnimationFrame(raf);
    if (cur && cur.player) { try { cur.player.stop(); } catch (e) { } }
    if (!soft) { cur = null; $('bPlay').textContent = '▶'; document.body.classList.remove('clean'); $('exitClean').hidden = true; }
  }

  function showPage(pi) {
    if (!cur || pi === cur.pageIdx || pi == null) return;
    var p = cur.sheet.pages[pi]; if (!p) return;
    var host = $('sheet');
    host.replaceChildren(p.svg);
    cur.pageIdx = pi;
    cur.sheet.setVerse(cur.verse || 1);
  }

  function renderAt(sec, force) {
    var c = cur; if (!c) return;
    var pl = c.player;
    var pi = pl.passAt(sec); if (pi < 0) return;
    var pass = pl.passes[pi];
    if (pass.verse !== c.verse) { c.verse = pass.verse; if (c.pageIdx >= 0) c.sheet.setVerse(c.verse); }
    var page = c.sheet.measurePage[pass.mi];
    if (page !== c.pageIdx) { if (c.pageIdx >= 0 && c.sheet.pages[c.pageIdx]) { var op = c.sheet.pages[c.pageIdx]; op._act = null; } showPage(page); }
    var tk = pl.tickAt(sec);
    c.sheet.updatePlayhead(c.sheet.pages[page], tk.tick);
    var chord = null, ch = c.arr.chords;
    for (var q = 0; q < ch.length; q++) { if (ch[q].t <= tk.tick + 0.5) chord = ch[q]; else break; }
    if (chord) chord.sub = chord.pcs.map(function (p) { return Arranger.ptName(p, c.arr.fifths); }).join(' · ');
    if (c.harp) {
      var look = 2.4 / pass.spt;                                   // avisos aparecem ~2,4 s antes
      c.piano.frame(pl.activeAt(sec), chord, {
        sec: sec, playing: pl.playing, recent: pl.recentAt(sec, 1.6), look: look, multiOct: c.arr.harp.multiOct,
        state: c.tl.stateAt(pi, tk.tick), upcoming: c.tl.upcoming(pi, tk.tick, look)
      });
    } else c.piano.frame(pl.activeAt(sec), chord);
  }
  function buildTl() {
    if (cur && cur.harp) cur.tl = HarpEngine.timeline(cur.arr.harp, cur.player.passes.map(function (p) { return p.mi; }));
  }

  var frameN = 0;
  function loop() {
    raf = requestAnimationFrame(loop);
    if (!cur) return;
    if ((frameN++ & 1) && cur.player.playing) return;   // ~30 quadros/s: poupa o processador no Android
    var sec = cur.player.now();
    if (cur.player.playing || cur._dirty) { renderAt(Math.min(sec, cur.player.total), false); cur._dirty = false; }
  }

  var wake = null;
  function wakeOn() { try { if (navigator.wakeLock && !wake) navigator.wakeLock.request('screen').then(function (w) { wake = w; w.addEventListener('release', function () { wake = null; }); }).catch(function () { }); } catch (e) { } }
  function wakeOff() { try { if (wake) { wake.release(); wake = null; } } catch (e) { } }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && cur && cur.player.playing) { cur.player.pause(); $('bPlay').textContent = '▶'; wakeOff(); }
  });

  function togglePlay() {
    if (!cur) return;
    var p = cur.player;
    if (p.playing) { p.pause(); $('bPlay').textContent = '▶'; wakeOff(); }
    else { p.start(); $('bPlay').textContent = '⏸'; wakeOn(); }
  }
  function seekPass(delta) {
    if (!cur) return;
    var p = cur.player, pi = p.passAt(p.now());
    var to = Math.max(0, Math.min(p.passes.length - 1, pi + delta));
    p.seek(p.passes[to].start + 0.001);
    cur._dirty = true; renderAt(p.passes[to].start + 0.001);
  }
  function restart() {
    if (!cur) return;
    cur.player.seek(0); cur._dirty = true; cur.pageIdx = -1; renderAt(0, true);
  }
  var pdfBusy = false;
  function exportPdf() {
    var c = cur, btn = $('btnPdf');
    if (!c || pdfBusy || !window.PdfExport || !$('loading').classList.contains('hide')) return;
    var old = '⬇ PDF';
    pdfBusy = true; btn.disabled = true; btn.textContent = 'Gerando…';
    PdfExport.run(c, S, function (i, n) { btn.textContent = 'Gerando ' + i + '/' + n; }, { app: appName() })
      .catch(function (e) { console.error(e); alert('Não foi possível gerar o PDF neste aparelho.'); })
      .then(function () { pdfBusy = false; btn.disabled = false; btn.textContent = old; });
  }
  function reopen() {
    if (!cur) return;
    var n = cur.h.n, was = cur.player.playing, sec = cur.player.now();
    openHymn(n, 0);
    // posição é perdida ao trocar tom/voz: recomeça
  }

  /* ---------- eventos ---------- */
  function bind() {
    $('btnSettings').onclick = function () { show('settings'); };
    $('btnContinue').onclick = function () { if (S.last) openHymn(S.last); };
    $('btnLibrary').onclick = function () { show('library'); buildList($('q').value); };
    document.querySelectorAll('[data-back]').forEach(function (b) { b.onclick = function () { show(b.getAttribute('data-back')); }; });
    $('pBack').onclick = function () { show('library'); };
    $('q').oninput = function () { buildList(this.value); };
    $('list').onclick = function (e) {
      var li = e.target.closest('li[data-n]'); if (li) { manual = null; openHymn(+li.getAttribute('data-n')); }
    };
    document.querySelectorAll('#segVoice button').forEach(function (b) {
      b.onclick = function () { S.voice = b.getAttribute('data-v'); save(); applyVoice(); };
    });
    $('selTone').onchange = function () { S.tone = this.value; save(); };
    $('selLevel').onchange = function () { S.level = this.value; save(); };
    $('selOrn').onchange = function () { if (isHarp()) S.ornH = this.value; else S.orn = this.value; save(); };
    $('chkNames').onchange = function () { S.names = this.checked; save(); };
    $('chkPedal').onchange = function () { S.pedal = this.checked; save(); };
    $('pLevel').onchange = function () { S.level = this.value; $('selLevel').value = S.level; save(); if (cur) openHymn(cur.h.n); };
    $('pOrn').onchange = function () { if (isHarp()) S.ornH = this.value; else S.orn = this.value; $('selOrn').value = getOrn(); save(); if (cur) openHymn(cur.h.n); };
    $('selVerse').onchange = function () { S.verse = this.value; save(); };
    $('chkFingers').onchange = function () { S.fingers = this.checked; save(); };
    $('rngSpeed').oninput = function () { S.speed = +this.value; $('outSpeed').textContent = this.value + '%'; save(); };

    $('btnPdf').onclick = exportPdf;
    $('bPlay').onclick = togglePlay;
    $('bRestart').onclick = restart;
    $('bPrev').onclick = function () { seekPass(-1); };
    $('bNext').onclick = function () { seekPass(1); };
    $('pSpeed').oninput = function () { S.speed = +this.value; $('pSpeedOut').textContent = this.value + '%'; save(); if (cur) cur.player.setRate(S.speed / 100); };
    $('pVerse').onchange = function () { S.verse = this.value; save(); if (cur) { cur.player.stop(); cur.player.load(cur.arr, cur.h, S.verse); buildTl(); cur.verse = 0; cur.pageIdx = -1; $('bPlay').textContent = '▶'; cur.player.songSec = 0; renderAt(0, true); } };
    $('btnVoice').onclick = function () {
      if (isHarp()) { var ids = HarpEngine.PRESET_IDS; S.harp = ids[(ids.indexOf(S.harp) + 1) % ids.length]; $('selHarp').value = S.harp; manual = null; }
      else S.voice = VOICES[(VOICES.indexOf(S.voice) + 1) % VOICES.length];
      save(); applyVoice(); if (cur) openHymn(cur.h.n);
    };
    document.querySelectorAll('#segInst button').forEach(function (b) {
      b.onclick = function () { S.instrument = b.getAttribute('data-i'); save(); applyVoice(); $('selOrn').value = getOrn(); };
    });
    $('selHarp').onchange = function () { S.harp = this.value; save(); applyVoice(); };
    $('chkPreset').onchange = function () { S.preset = this.checked; save(); };
    $('chkPedalDiag').onchange = function () { S.pedalDiagram = this.checked; save(); };
    $('selNames').onchange = function () { S.noteNames = this.value; save(); };
    $('btnHarp').onclick = openHarpPanel;
    $('hpClose').onclick = function () { $('harpPanel').classList.remove('open'); hpToken++; };
    $('tUp').onclick = function () { tone(1); };
    $('tDown').onclick = function () { tone(-1); };
    $('toneLbl').onclick = function () { manual = null; if (cur) openHymn(cur.h.n); };
    $('bFull').onclick = function () {
      document.body.classList.add('clean'); $('exitClean').hidden = false;
      var d = document.documentElement; if (d.requestFullscreen) d.requestFullscreen().catch(function () { });
    };
    $('exitClean').onclick = function () {
      document.body.classList.remove('clean'); $('exitClean').hidden = true;
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    };
    document.addEventListener('keydown', function (e) {
      if (!cur || !$('player').classList.contains('active')) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.code === 'ArrowRight') seekPass(1);
      else if (e.code === 'ArrowLeft') seekPass(-1);
    });
    $('sheet').onclick = function () { togglePlay(); };
    window.addEventListener('beforeunload', function () { try { cur && cur.player.stop(); } catch (e) { } });
  }

  /* ---------- painel da harpa: ajuste inicial · tom ideal · lista de trocas ---------- */
  var hpToken = 0;
  function esc(t) { return String(t).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function openHarpPanel() {
    if (!cur || !cur.harp) return;
    var c = cur, H = c.arr.harp, cfg = H.cfg, style = S.noteNames, tok = ++hpToken, body = $('hpBody'), h = c.h;
    var html = [];
    var ds = HarpEngine.describeSetup(H, style);
    html.push('<h3>Ajuste inicial antes de começar</h3><div class="hp-card"><b>' + esc(c.arr.keyName) + '</b>' + (c.arr.T ? ' (transposto ' + (c.arr.T > 0 ? '+' : '') + c.arr.T + ' semitons)' : ' (tom do hinário)') + '<br>' + esc(ds.text) +
      (H.keyInfeasible.length ? '<br><span class="hp-tag bad">este tom pede ' + H.keyInfeasible.map(function (L) { return HarpEngine.noteLabel(L, -1, style); }).join(', ') + ' que esta afinação não tem</span>' : '') + '</div>');
    var st = H.stats, warn = [];
    if (st.unplayable) warn.push(st.unplayable + ' nota(s) fora da extensão da harpa');
    if (st.dropped) warn.push(st.dropped + ' nota(s) do acompanhamento omitida(s) por conflito de ' + (cfg.kind === 'pedal' ? 'pedal' : 'alavanca'));
    if (st.conflicts) warn.push(st.conflicts + ' nota(s) em conflito');
    if (warn.length) html.push('<div class="hp-card warn">⚠ ' + esc(warn.join(' · ')) + '. Experimente outro tom na tabela abaixo.</div>');
    html.push('<h3>Tom ideal para a sua harpa</h3><div class="hp-card"><table class="hp-tbl" id="hpKeys"><tr><th>Tom</th><th>Trocas</th><th>Difíceis</th><th></th></tr></table><p class="note">Toque em um tom para usá-lo. ★ = menos trocas. Transpor custa afinação para quem canta: só vale se compensar.</p></div>');
    html.push('<h3>Trocas durante o hino (' + st.changes + ')</h3><div class="hp-card"><ul class="hp-list">');
    var ms = c.arr.minfo;
    if (!H.cues.length) html.push('<li>Nenhuma troca: toque do começo ao fim com o ajuste inicial.</li>');
    H.cues.forEach(function (q) {
      var hand = q.hand === 'R' ? ' · mão direita livre' : (q.hand === 'L' ? ' · mão esquerda livre' : '');
      html.push('<li class="' + (q.reset ? 'reset ' : '') + (q.hard ? 'hard' : '') + '">Compasso ' + (q.mi + 1) + ' — <b>' + esc(HarpEngine.cueText(q, H, style)) + '</b>' +
        (q.reset ? ' <span class="hp-tag">ao repetir a estrofe/refrão</span>' : '') + (q.hard ? ' <span class="hp-tag bad">difícil</span>' : '') + esc(hand) + '</li>');
    });
    html.push('</ul></div>');
    body.innerHTML = html.join('');
    $('harpPanel').classList.add('open');
    // compara os 12 tons, uma linha por vez (não trava o celular)
    var tbl = $('hpKeys'), rows = [], T = -6, base = { harp: S.harp, level: S.level, orn: getOrn(), preset: S.preset };
    (function step() {
      if (tok !== hpToken) return;
      if (T > 5) {
        var best = rows.reduce(function (a, b) { return b.score < a.score ? b : a; }, rows[0]);
        Array.prototype.forEach.call(tbl.querySelectorAll('tr[data-t]'), function (tr) { if (+tr.getAttribute('data-t') === best.T) tr.classList.add('best'); });
        return;
      }
      var r = HarpEngine.compareOne(h, T, base); rows.push(r);
      var tr = document.createElement('tr'); tr.className = 'pick' + (r.T === c.arr.T ? ' cur' : ''); tr.setAttribute('data-t', r.T);
      var obs = [];
      if (r.T === 0) obs.push('<span class="hp-tag">tom do hinário</span>');
      if (r.stats.unplayable || r.stats.conflicts) obs.push('<span class="hp-tag bad">notas impossíveis</span>');
      else if (r.stats.keyInfeasible) obs.push('<span class="hp-tag bad">pede bemol</span>');
      if (r.stats.presetDiff) obs.push('<span class="hp-tag">' + r.stats.presetDiff + ' pré-ajuste(s)</span>');
      tr.innerHTML = '<td>' + esc(r.key) + (r.T ? ' <small>(' + (r.T > 0 ? '+' : '') + r.T + ')</small>' : '') + '</td><td>' + r.stats.changes + '</td><td>' + r.stats.hard + '</td><td>' + obs.join('') + '</td>';
      tr.onclick = function () { $('harpPanel').classList.remove('open'); hpToken++; manual = { T: r.T }; openHymn(h.n); };
      tbl.appendChild(tr);
      T++; setTimeout(step, 0);
    })();
  }

  function tone(d) {
    if (!cur) return;
    manual = { T: cur.arr.T + d };
    openHymn(cur.h.n);
  }

  function initSettingsUi() {
    var sh = $('selHarp'); sh.innerHTML = '';
    if (window.HarpEngine) HarpEngine.PRESET_IDS.forEach(function (id) { var o = document.createElement('option'); o.value = id; o.textContent = HarpEngine.PRESETS[id].label; sh.appendChild(o); });
    sh.value = S.harp; $('chkPreset').checked = !!S.preset; $('chkPedalDiag').checked = !!S.pedalDiagram; $('selNames').value = S.noteNames;
    applyVoice();
    $('selTone').value = S.tone; $('selLevel').value = S.level; $('selOrn').value = getOrn(); $('chkNames').checked = !!S.names; $('chkPedal').checked = !!S.pedal; $('selVerse').value = S.verse;
    $('chkFingers').checked = !!S.fingers; $('rngSpeed').value = S.speed; $('outSpeed').textContent = S.speed + '%';
    if (S.last && hymns[S.last - 1]) {
      $('btnContinue').hidden = false;
      $('continueTitle').textContent = ('00' + S.last).slice(-3) + ' · ' + hymns[S.last - 1].t;
    }
  }

  function boot() {
    load(); bind();
    fetch('hinos.json').then(function (r) { return r.json(); }).then(function (d) {
      DATA = d; hymns = d.hinos; initSettingsUi(); buildList('');
    }).catch(function () {
      document.querySelector('.home-main .hint').textContent = 'Não foi possível carregar hinos.json. Abra o app por um servidor (GitHub Pages).';
    });
    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    }
  }
  boot();
})();
