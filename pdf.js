/* pdf.js — baixa o hino executado em PDF (A4 paisagem), com marca d'água.
 * Sem bibliotecas: cada página da partitura (SVG) é desenhada num canvas, recebe a
 * marca d'água e vira JPEG; os JPEGs são empacotados num PDF escrito à mão.
 * Funciona offline. Depende de Sheet (sheet.js) e do hino aberto (objeto "cur" do app.js).
 */
(function (root) {
  'use strict';

  var MARK = 'Wesley Capucho';
  var PW = 2339, PH = 1654;             // A4 paisagem a ~200 dpi
  var PT_W = 841.89, PT_H = 595.28;     // A4 paisagem em pontos
  var SERIF = 'Georgia, "Times New Roman", "DejaVu Serif", serif';
  var SANS = '"Trebuchet MS", "DejaVu Sans", Verdana, sans-serif';
  var INK = '#3a2713', INK2 = '#6b4a2b', ACCENT = '#a3361a', PAGE_BG = '#fbf7ee';
  var INK_RGB = '58,39,19';
  var APP = '';   // nome do app no rodapé (definido em run)

  function pause() { return new Promise(function (r) { setTimeout(r, 0); }); }

  function newCanvas() {
    var c = document.createElement('canvas');
    c.width = PW; c.height = PH;
    var x = c.getContext('2d');
    x.fillStyle = PAGE_BG; x.fillRect(0, 0, PW, PH);
    return { c: c, x: x };
  }

  /* ---------- SVG da partitura -> imagem ---------- */
  function cleanSvg(svg) {
    var ph = svg.querySelector('.playhead'); if (ph && ph.parentNode) ph.parentNode.removeChild(ph);
    Array.prototype.forEach.call(svg.querySelectorAll('.on'), function (n) { n.classList.remove('on'); });
    svg.setAttribute('width', '1920'); svg.setAttribute('height', '1080');
    svg.setAttribute('viewBox', '0 0 1920 1080');
    if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }

  function svgToImage(svg) {
    var xml = new XMLSerializer().serializeToString(svg);
    var url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () { res({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Falha ao desenhar a partitura')); };
      img.src = url;
    });
  }

  /* ---------- marca d'água ---------- */
  // várias marcas diagonais, quase transparentes, espalhadas pela página toda
  function diagonalMarks(x) {
    x.save();
    x.fillStyle = 'rgba(' + INK_RGB + ',0.075)';
    x.font = 'italic bold 64px ' + SERIF;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    var stepX = 640, stepY = 330, row = 0;
    for (var y = 110; y < PH + stepY; y += stepY, row++) {
      for (var px = (row % 2 ? stepX / 2 : 0); px < PW + stepX; px += stepX) {
        x.save();
        x.translate(px, y); x.rotate(-0.44);
        x.fillText(MARK, 0, 0);
        x.restore();
      }
    }
    x.restore();
  }

  // marca pequena no rodapé + identificação e numeração da página
  function footer(x, h, pageNo, total) {
    x.save();
    x.textBaseline = 'alphabetic';
    x.textAlign = 'center';
    x.fillStyle = 'rgba(' + INK_RGB + ',0.62)';
    x.font = '28px ' + SANS;
    x.fillText(MARK, PW / 2, PH - 62);
    x.font = '22px ' + SANS;
    x.fillStyle = 'rgba(' + INK_RGB + ',0.5)';
    x.textAlign = 'left';
    x.fillText(('00' + h.n).slice(-3) + ' — ' + h.t + '  ·  ' + (APP ? APP + ' · ' : '') + 'DigitaHinos', 70, PH - 62);
    x.textAlign = 'right';
    x.fillText('Página ' + pageNo + ' de ' + total, PW - 70, PH - 62);
    x.restore();
  }

  function decorate(x, h, pageNo, total) {
    diagonalMarks(x);
    footer(x, h, pageNo, total);
  }

  /* ---------- letra completa (todas as estrofes + coro) ---------- */
  function lyricBlocks(cur, S) {
    var sheet = cur.sheet, arr = cur.arr, h = cur.h;
    var V = h.V || 1, verses = [], i;
    if (S.verse === 'all' || !S.verse) { for (i = 1; i <= V; i++) verses.push(i); }
    else verses.push(Math.min(V, parseInt(S.verse, 10) || 1));
    var nm = arr.minfo.length, coroMi = -1;
    h.ms.forEach(function (m, k) { if (coroMi < 0 && k > 0 && m.lb && /coro/i.test(m.lb)) coroMi = k; });
    var stanzaEnd = coroMi > 0 ? coroMi : nm;
    var mel = arr.events.filter(function (e) { return e.role === 'mel' && e.ly; }).sort(function (a, b) { return a.t - b.t; });

    function lines(verse, from, to) {
      var out = [], line = '';
      mel.forEach(function (e) {
        var mi = e.mi_; if (mi == null || mi < from || mi >= to) return;
        var s = sheet.verseText(e, verse, mi); if (!s) return;
        var txt = s.replace(/-$/, '');
        // pontuação no fim da sílaba sempre encerra a palavra (mesmo que o dado traga "-" sobrando)
        var hy = /-$/.test(s) && !/[.;:!?,…]["”')]*$/.test(txt);
        line += txt + (hy ? '' : ' ');
        if (!hy) {
          if (/[.;:!?…]["”')]*$/.test(txt) || (/,$/.test(txt) && line.length >= 34)) { out.push(line.trim()); line = ''; }
        }
      });
      if (line.trim()) out.push(line.trim());
      return out;
    }

    var blocks = [];
    verses.forEach(function (v, k) {
      var l = lines(v, 0, stanzaEnd);
      if (l.length) blocks.push({ label: v + '.', lines: l });
      if (k === 0 && coroMi > 0) {
        var c = lines(v, coroMi, nm);
        if (c.length) blocks.push({ label: 'Coro', lines: c, chorus: true });
      }
    });
    return blocks;
  }

  function wrap(m, text, maxW) {
    var words = text.split(' '), out = [], cur = '';
    words.forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (cur && m.measureText(t).width > maxW) { out.push(cur); cur = w; } else cur = t;
    });
    if (cur) out.push(cur);
    return out;
  }

  var FS = 42, LH = 62, GAP = 42, MX = 120, COLGAP = 100, INDENT = 130;

  function layoutLyrics(blocks) {
    var m = document.createElement('canvas').getContext('2d');
    m.font = FS + 'px ' + SERIF;
    var colW = (PW - 2 * MX - COLGAP) / 2;
    var bottom = PH - 190, pages = [], pg, col, y;
    function newPage(first) { pg = { first: first, items: [] }; pages.push(pg); col = 0; y = first ? 340 : 150; }
    newPage(true);
    blocks.forEach(function (b) {
      var lines = [];
      b.lines.forEach(function (l) { wrap(m, l, colW - INDENT).forEach(function (w) { lines.push(w); }); });
      var hgt = lines.length * LH;
      if (y + hgt > bottom) {
        if (col === 0) { col = 1; y = pg.first ? 340 : 150; } else newPage(false);
      }
      pg.items.push({ b: b, lines: lines, x: MX + col * (colW + COLGAP), y: y });
      y += hgt + GAP;
    });
    return pages;
  }

  function drawLyricsPage(x, h, pg, arr) {
    x.save();
    x.textBaseline = 'alphabetic'; x.textAlign = 'left';
    if (pg.first) {
      x.fillStyle = INK; x.font = 'bold 66px ' + SERIF;
      x.fillText(('00' + h.n).slice(-3) + ' — ' + h.t, MX, 170);
      x.fillStyle = INK2; x.font = 'italic 32px ' + SERIF;
      var info = [];
      if (h.c) info.push(h.c);
      info.push('Hinário nº 5');
      x.fillText(info.join('   •   '), MX + 2, 224);
      x.fillStyle = ACCENT; x.font = 'bold 30px ' + SANS;
      x.fillText('LETRA', MX + 2, 292);
      x.strokeStyle = 'rgba(' + INK_RGB + ',0.35)'; x.lineWidth = 2;
      x.beginPath(); x.moveTo(MX, 312); x.lineTo(PW - MX, 312); x.stroke();
    }
    pg.items.forEach(function (it) {
      x.fillStyle = ACCENT; x.font = 'bold ' + (it.b.chorus ? 32 : FS) + 'px ' + SERIF;
      x.fillText(it.b.label, it.x, it.y + FS);
      x.fillStyle = INK;
      x.font = (it.b.chorus ? 'italic ' : '') + FS + 'px ' + SERIF;
      it.lines.forEach(function (l, k) { x.fillText(l, it.x + INDENT, it.y + FS + k * LH); });
    });
    x.restore();
  }

  /* ---------- JPEG + PDF ---------- */
  function toJpeg(canvas) {
    return new Promise(function (res, rej) {
      canvas.toBlob(function (b) {
        if (!b) { rej(new Error('Falha ao gerar a imagem')); return; }
        var fr = new FileReader();
        fr.onload = function () { res(new Uint8Array(fr.result)); };
        fr.onerror = function () { rej(new Error('Falha ao ler a imagem')); };
        fr.readAsArrayBuffer(b);
      }, 'image/jpeg', 0.92);
    });
  }

  function hex16(s) {
    var o = 'FEFF';
    for (var i = 0; i < s.length; i++) o += ('0000' + s.charCodeAt(i).toString(16)).slice(-4);
    return o.toUpperCase();
  }

  function makePdf(pages, title) {
    var enc = new TextEncoder(), chunks = [], offs = [], pos = 0, n = pages.length;
    function push(u8) { chunks.push(u8); pos += u8.length; }
    function str(s) { push(enc.encode(s)); }
    push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    offs[1] = pos; str('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    var kids = [], i;
    for (i = 0; i < n; i++) kids.push((3 + 3 * i) + ' 0 R');
    offs[2] = pos; str('2 0 obj\n<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>\nendobj\n');
    pages.forEach(function (p, k) {
      var po = 3 + 3 * k, co = po + 1, io = po + 2;
      offs[po] = pos;
      str(po + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PT_W + ' ' + PT_H + '] /Resources << /XObject << /Im0 ' + io + ' 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ' + co + ' 0 R >>\nendobj\n');
      var cs = 'q ' + PT_W + ' 0 0 ' + PT_H + ' 0 0 cm /Im0 Do Q';
      offs[co] = pos;
      str(co + ' 0 obj\n<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream\nendobj\n');
      offs[io] = pos;
      str(io + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.bytes.length + ' >>\nstream\n');
      push(p.bytes);
      str('\nendstream\nendobj\n');
    });
    var infoId = 3 + 3 * n;
    offs[infoId] = pos;
    str(infoId + ' 0 obj\n<< /Title <' + hex16(title) + '> /Creator (DigitaHinos) /Producer (DigitaHinos) >>\nendobj\n');
    var xref = pos, size = infoId + 1;
    var x = 'xref\n0 ' + size + '\n0000000000 65535 f \n';
    for (i = 1; i < size; i++) x += ('0000000000' + offs[i]).slice(-10) + ' 00000 n \n';
    x += 'trailer\n<< /Size ' + size + ' /Root 1 0 R /Info ' + infoId + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    str(x);
    return new Blob(chunks, { type: 'application/pdf' });
  }

  function fileName(h) {
    var t = h.t.replace(/[\\\/:*?"<>|]/g, '').replace(/[.\s]+$/, '').trim();
    return 'Hino ' + ('00' + h.n).slice(-3) + ' - ' + t + '.pdf';
  }

  function save(blob, name) {
    var isIOSApp = (navigator.standalone === true) && /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIOSApp && navigator.canShare && root.File) {
      var f = new File([blob], name, { type: 'application/pdf' });
      if (navigator.canShare({ files: [f] })) {
        return navigator.share({ files: [f], title: name }).catch(function () { });
      }
    }
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    return Promise.resolve();
  }

  /* ---------- principal ---------- */
  // cur: hino aberto no app ({h, arr, sheet, ...}); S: configurações; onProgress(i, n)
  function run(cur, S, onProgress, opts) {
    APP = (opts && opts.app) || '';
    var sheet = cur.sheet, h = cur.h;
    var verse = (S.verse === 'all' || !S.verse) ? 1 : Math.min(h.V || 1, parseInt(S.verse, 10) || 1);
    var lpages = layoutLyrics(lyricBlocks(cur, S));
    if (lpages.length === 1 && !lpages[0].items.length) lpages = [];
    var total = sheet.pages.length + lpages.length, out = [], idx = 0;

    function finish(cv) {
      return toJpeg(cv.c).then(function (bytes) {
        out.push({ bytes: bytes, w: PW, h: PH });
        cv.c.width = 1; cv.c.height = 1; // libera memória
        idx++; if (onProgress) onProgress(idx, total);
        return pause();
      });
    }

    var chain = pause();
    sheet.pages.forEach(function (p, i) {
      chain = chain.then(function () {
        var svg = p.svg.cloneNode(true);
        cleanSvg(svg);
        var lyr = svg.querySelector('.lyr');
        if (lyr) {
          // altura da linha da letra: lida da própria folha (varia de um app para outro)
          var t0 = lyr.querySelector('text'), ly = t0 ? parseFloat(t0.getAttribute('y')) : NaN;
          sheet.drawLyrics(lyr, { a: p.a, b: p.b }, p.cx, p.lay, verse, isNaN(ly) ? 436 : ly);
        }
        return svgToImage(svg).then(function (io) {
          var cv = newCanvas(), w = PW - 120, hh = Math.round(w * 9 / 16);
          cv.x.imageSmoothingQuality = 'high';
          cv.x.drawImage(io.img, 60, 130, w, hh);
          URL.revokeObjectURL(io.url);
          decorate(cv.x, h, i + 1, total);
          return finish(cv);
        });
      });
    });
    lpages.forEach(function (lp, j) {
      chain = chain.then(function () {
        var cv = newCanvas();
        drawLyricsPage(cv.x, h, lp, cur.arr);
        decorate(cv.x, h, sheet.pages.length + j + 1, total);
        return finish(cv);
      });
    });
    return chain.then(function () {
      var title = ('00' + h.n).slice(-3) + ' — ' + h.t;
      return save(makePdf(out, title), fileName(h));
    });
  }

  root.PdfExport = { run: run, MARK: MARK };
})(typeof window !== 'undefined' ? window : this);
