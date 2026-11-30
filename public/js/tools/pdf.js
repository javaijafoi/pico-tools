import { pdfThumb, h, panel, row, field, btn, input, select, check, fmtBytes, baseName, download, dlBtn, loadImage, canvasBlob, dropzone, fileList, loadPdfLib, loadPdfJs, loadJSZip, loadMupdf, status, setStatus, progress, sleep } from '../lib.js';

const ENC_MSG = 'Este PDF tem proteção contra edição. Use a ferramenta "Comprimir PDF": ela consegue abrir e gerar uma cópia sem a trava.';
const isEnc = e => /encrypt/i.test(e?.constructor?.name + ' ' + e?.message);

// "1-3, 7, 9-" → índices (0-based). Aceita "fim"/"last".
export function parseRanges(spec, total) {
  const out = [];
  for (let part of spec.split(/[,;\s]+/).filter(Boolean)) {
    part = part.toLowerCase().replace(/fim|last|ultima|última/g, String(total));
    const m = part.match(/^(\d*)-(\d*)$/) || part.match(/^(\d+)$/);
    if (!m) throw new Error(`Não entendi "${part}". Use algo como 1-3, 7, 10-`);
    let a, b;
    if (m.length === 2) a = b = +m[1];
    else { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : total; }
    if (a < 1 || b < 1 || a > total || b > total) throw new Error(`A página ${a > total || a < 1 ? a : b} não existe (o PDF tem ${total}).`);
    if (a <= b) for (let i = a; i <= b; i++) out.push(i - 1); else for (let i = a; i >= b; i--) out.push(i - 1);
  }
  return out;
}

async function openPdf(PDFLib, file, tolerateEnc = false) {
  const buf = await file.arrayBuffer();
  try { return await PDFLib.PDFDocument.load(buf, tolerateEnc ? { ignoreEncryption: true, updateMetadata: false } : undefined); }
  catch (e) { if (isEnc(e)) throw new Error(ENC_MSG); throw new Error('Não consegui abrir este PDF (arquivo corrompido?).'); }
}

// Painel de saída com lista de arquivos gerados
function outputs() {
  const ul = h('ul', { class: 'files', id: 'results' });
  const made = [];
  const zipBtn = btn('BAIXAR TUDO (ZIP)', async () => {
    const JSZip = await loadJSZip(); const z = new JSZip(); made.forEach(m => z.file(m.name, m.blob));
    download(await z.generateAsync({ type: 'blob' }), 'pdf-partes.zip');
  }, 'g', { id: 'zipBtn', hidden: true });
  const shareBtn = btn('COMPARTILHAR PARTES', () => navigator.share({ files: made.map(m => new File([m.blob], m.name, { type: m.blob.type || 'application/pdf' })) }).catch(() => {}), '', { id: 'shareBtn', hidden: true });
  const api = {
    el: h('div', null, ul, zipBtn, shareBtn), made,
    reset() { ul.replaceChildren(); made.length = 0; zipBtn.hidden = true; shareBtn.hidden = true; },
    add(blob, name, info = '') {
      made.push({ blob, name });
      const isPdf = /pdf/.test(blob.type) || /\.pdf$/i.test(name); const prev = h('div', { class: 'cmp one' });
      ul.append(h('li', { class: 'res' }, h('div', { class: 'rh' }, h('span', { class: 'n', text: name }), h('span', { class: 's', text: fmtBytes(blob.size) + (info ? ' · ' + info : '') })), isPdf ? prev : null, h('div', { class: 'dl-row' }, dlBtn(blob, name))));
      if (isPdf && made.length <= 6) pdfThumb(blob).then(c => { if (c) prev.append(h('figure', null, c, h('figcaption', { text: 'PRÉVIA · pág. 1' }))); else prev.remove(); });
      else prev.remove();
      zipBtn.hidden = made.length < 2;
      try { const fs = made.map(m => new File([m.blob], m.name, { type: m.blob.type || 'application/pdf' })); shareBtn.hidden = !(made.length > 1 && navigator.canShare && navigator.canShare({ files: fs })); } catch { shareBtn.hidden = true; }
    },
  };
  return api;
}
const pdfBlob = bytes => new Blob([bytes], { type: 'application/pdf' });

// Estrutura: um PDF de entrada, mostra nº de páginas, roda uma ação
function single(root, { title = 'PDF', options = [], action, actionLabel = 'GERAR', needPdfLib = true, auto = false, tolerateEnc = false }) {
  const st = status(), prog = progress(), outp = outputs();
  let file = null, PDFLib = null, pages = 0;
  const info = h('p', { class: 'note', id: 'info' });
  const run = btn(actionLabel, async () => {
    if (!file) return;
    outp.reset(); run.disabled = true;
    try { setStatus(st, 'Trabalhando…'); await action({ file, PDFLib, pages, st, prog, outp }); if (outp.made.length) setStatus(st, 'Pronto! Baixe abaixo.', 'ok'); }
    catch (e) { setStatus(st, e.message, 'bad'); }
    prog.hide(); run.disabled = false;
  }, 'g', { id: 'goBtn' });
  const dz = dropzone({ accept: 'application/pdf,.pdf', label: 'ESCOLHER PDF', onFiles: async ([f]) => {
    file = f; outp.reset(); info.textContent = ''; setStatus(st, 'Lendo…');
    try {
      if (needPdfLib) { PDFLib = await loadPdfLib(); pages = (await openPdf(PDFLib, f, tolerateEnc)).getPageCount(); }
      else { const pj = await loadPdfJs(); const d = await pj.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise.catch(e => { if (e.name === 'PasswordException') return null; throw e; }); pages = d ? d.numPages : 0; d?.destroy?.(); }
      info.textContent = `${f.name} · ${fmtBytes(f.size)}${pages ? ' · ' + pages + ' páginas' : ''}`; setStatus(st, '');
      pdfThumb(f).then(c => { if (c && file === f) info.append(h('div', { class: 'cmp one' }, h('figure', null, c, h('figcaption', { text: 'ENTRADA · pág. 1' })))); });
      document.dispatchEvent(new CustomEvent('pdfloaded', { detail: { pages } }));
      if (auto) run.click();
    } catch (e) { file = null; setStatus(st, e.message, 'bad'); }
  } });
  root.append(panel(title, dz, info), options.length ? panel('AJUSTES', ...options) : '', panel('RESULTADO', row(run), st, prog, outp.el));
}

export const tools = {
  'juntar-pdf'(root) {
    const files = []; const st = status(), prog = progress(), outp = outputs();
    const list = fileList(files, () => { go.disabled = files.length < 2; });
    const go = btn('JUNTAR', async () => {
      outp.reset(); go.disabled = true;
      try {
        const PDFLib = await loadPdfLib(); const merged = await PDFLib.PDFDocument.create();
        for (let i = 0; i < files.length; i++) {
          setStatus(st, `Juntando ${i + 1}/${files.length}: ${files[i].name}`); prog.set(i / files.length); await sleep(0);
          let src; try { src = await openPdf(PDFLib, files[i]); } catch (e) { throw new Error(files[i].name + ': ' + e.message); }
          (await merged.copyPages(src, src.getPageIndices())).forEach(p => merged.addPage(p));
        }
        outp.add(pdfBlob(await merged.save()), 'juntado.pdf', merged.getPageCount() + ' páginas'); setStatus(st, 'Pronto!', 'ok');
      } catch (e) { setStatus(st, e.message, 'bad'); }
      prog.hide(); go.disabled = files.length < 2;
    }, 'g', { id: 'goBtn', disabled: true });
    root.append(panel('PDFs (use ▲▼ para ordenar)', dropzone({ accept: 'application/pdf,.pdf', multiple: true, label: 'ESCOLHER PDFs', onFiles: fs => { files.push(...fs); list.redraw(); go.disabled = files.length < 2; } }), list), panel('RESULTADO', row(go), st, prog, outp.el));
  },

  'dividir-pdf'(root) {
    const mode = select([['ranges', 'Por intervalos (1-3, 4-6…)'], ['every', 'A cada N páginas'], ['size', 'Por tamanho máximo (MB)'], ['each', 'Uma página por arquivo']], { id: 'mode' });
    const spec = input({ id: 'spec', placeholder: 'ex.: 1-3, 4-10, 11-', value: '' });
    const n = h('input', { type: 'number', id: 'n', value: 10, min: 1 });
    const mb = h('input', { type: 'number', id: 'mb', value: 20, min: 1 });
    const pw = input({ id: 'pw', type: 'password', placeholder: 'só se o PDF pedir senha para abrir' });
    const fSpec = field('Intervalos (cada vírgula vira um arquivo)', spec), fN = field('Páginas por arquivo', n), fMb = field('Tamanho máximo por arquivo (MB, aproximado)', mb);
    const sync = () => { fSpec.hidden = mode.value !== 'ranges'; fN.hidden = mode.value !== 'every'; fMb.hidden = mode.value !== 'size'; }; mode.addEventListener('change', sync); sync();
    // Motor 1: pdf-lib (rápido). Motor 2: mupdf (só carrega se o PDF for cifrado ou o pdf-lib sair com páginas em branco).
    let mu = null, muDoc = null, muKey = null;
    const getMu = async (file, st) => {
      if (!mu) { setStatus(st, 'Carregando o motor para PDFs protegidos (10 MB, só na primeira vez)…'); mu = await loadMupdf(); }
      if (muKey !== file) {
        muDoc?.destroy?.();
        muDoc = mu.Document.openDocument(new Uint8Array(await file.arrayBuffer()), 'application/pdf').asPDF(); muKey = file;
        if (muDoc.needsPassword() && !muDoc.authenticatePassword(pw.value || '')) { muDoc = null; muKey = null; throw new Error('Este PDF pede senha para abrir. Digite no campo de senha.'); }
      }
      return muDoc;
    };
    const muPart = async (file, st, idx) => {
      const d = await getMu(file, st), out = new mu.PDFDocument();
      for (const i of idx) out.graftPage(-1, d, i);
      const b = out.saveToBuffer('compress,garbage=2').asUint8Array().slice(); out.destroy?.(); return b;
    };
    // confere se a parte tem o nº certo de páginas e se o conteúdo (amostra) é legível
    const checkPart = async (PDFLib, bytes, cnt) => {
      try {
        const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
        if (doc.getPageCount() !== cnt) return false;
        for (const i of new Set([0, cnt >> 1, cnt - 1])) {
          const c = doc.getPage(i).node.Contents(); if (!c) continue;
          const list = c instanceof PDFLib.PDFArray ? c.asArray().map(r => doc.context.lookup(r)) : [c];
          for (const s of list) if (s && s.contents !== undefined) PDFLib.decodePDFRawStream(s).decode();
        }
        return true;
      } catch { return false; }
    };
    single(root, {
      options: [row(field('Como dividir', mode), fSpec, fN, fMb), row(field('Senha para abrir (opcional)', pw))], actionLabel: 'DIVIDIR', tolerateEnc: true,
      action: async ({ file, PDFLib, pages, st, prog, outp }) => {
        const buf = await file.arrayBuffer();
        const lib = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false });
        let engine = lib.context.trailerInfo.Encrypt ? 'mupdf' : 'pdflib'; const bad = [];
        const build = async idx => {
          const cnt = idx.length;
          if (engine === 'pdflib') {
            const d = await PDFLib.PDFDocument.create(); (await d.copyPages(lib, idx)).forEach(p => d.addPage(p));
            const b = await d.save({ useObjectStreams: true, addDefaultPage: false });
            if (await checkPart(PDFLib, b, cnt)) return b;
            engine = 'mupdf';
          }
          const b = await muPart(file, st, idx);
          if (!(await checkPart(PDFLib, b, cnt))) bad.push(`${idx[0] + 1}-${idx[cnt - 1] + 1}`);
          return b;
        };
        const base = baseName(file.name); let groups = [];
        if (mode.value === 'each') groups = Array.from({ length: pages }, (_, i) => [i]);
        else if (mode.value === 'every') { const k = Math.max(1, +n.value || 1); for (let i = 0; i < pages; i += k) groups.push(Array.from({ length: Math.min(k, pages - i) }, (_, j) => i + j)); }
        else if (mode.value === 'ranges') { if (!spec.value.trim()) throw new Error('Informe os intervalos, por exemplo: 1-3, 4-10.'); groups = spec.value.split(',').map(s => s.trim()).filter(Boolean).map(s => parseRanges(s, pages)); }
        const emit = (bytes, g, i, w) => { const a = g[0] + 1, b = g[g.length - 1] + 1; outp.add(pdfBlob(bytes), `${base}-parte-${String(i + 1).padStart(w, '0')}.pdf`, a === b ? `pág. ${a}` : `págs. ${a}-${b}`); };
        if (mode.value === 'size') {
          const max = Math.max(1, +mb.value || 20) * 1048576; let pos = 0, i = 0, guess = Math.max(1, Math.round(pages * max / file.size * 0.9));
          while (pos < pages) {
            let take = Math.min(guess, pages - pos); setStatus(st, `Parte ${i + 1} (páginas ${pos + 1}-${pos + take})…`); prog.set(pos / pages); await sleep(0);
            const rng = t => Array.from({ length: t }, (_, j) => pos + j); let bytes = await build(rng(take));
            while (bytes.length > max && take > 1) { take = Math.max(1, Math.floor(take * Math.max(0.3, Math.min(0.9, max / bytes.length * 0.95)))); bytes = await build(rng(take)); }
            guess = Math.max(1, Math.floor(take * (bytes.length < max * 0.7 ? 1.25 : 1)));
            emit(bytes, rng(take), i, 2); pos += take; i++;
          }
        } else {
          const w = String(groups.length).length;
          for (let i = 0; i < groups.length; i++) {
            setStatus(st, `Parte ${i + 1} de ${groups.length}…`); prog.set(i / groups.length); await sleep(0);
            emit(await build(groups[i]), groups[i], i, w);
          }
        }
        if (bad.length) throw new Error(`Atenção: as páginas ${bad.join(', ')} podem ter saído em branco. Não use essas partes.`);
      },
    });
  },

  'girar-pdf'(root) {
    const ang = select([['90', '90° horário'], ['180', '180°'], ['270', '90° anti-horário']], { id: 'ang' });
    const spec = input({ id: 'spec', placeholder: 'vazio = todas. Ex.: 1-3, 5' });
    single(root, {
      options: [row(field('Girar', ang), field('Páginas (opcional)', spec))], actionLabel: 'GIRAR',
      action: async ({ file, PDFLib, pages, outp }) => {
        const d = await openPdf(PDFLib, file); const idx = spec.value.trim() ? parseRanges(spec.value, pages) : d.getPageIndices();
        for (const i of new Set(idx)) { const p = d.getPage(i); p.setRotation(PDFLib.degrees((p.getRotation().angle + +ang.value) % 360)); }
        outp.add(pdfBlob(await d.save()), baseName(file.name) + '-girado.pdf', `${new Set(idx).size} página(s)`);
      },
    });
  },

  'comprimir-pdf'(root) {
    const mode = select([['raster', 'Máxima: vira imagem (perde texto selecionável)'], ['light', 'Leve: mantém texto, ganho pequeno']], { id: 'mode' });
    const dpi = select([['72', '72 dpi (menor)'], ['100', '100 dpi'], ['150', '150 dpi (melhor)']], { id: 'dpi' }); dpi.value = '100';
    const q = h('input', { type: 'range', id: 'q', min: 30, max: 90, value: 60 });
    const pw = input({ id: 'pw', placeholder: 'só se o PDF pedir senha para abrir', type: 'password' });
    single(root, {
      needPdfLib: false, actionLabel: 'COMPRIMIR',
      options: [row(field('Modo', mode), field('Resolução', dpi), field('Qualidade JPEG', q)), row(field('Senha para abrir (opcional)', pw))],
      action: async ({ file, st, prog, outp }) => {
        const PDFLib = await loadPdfLib(); const buf = await file.arrayBuffer();
        if (mode.value === 'light') {
          let d; try { d = await PDFLib.PDFDocument.load(buf); } catch (e) { if (isEnc(e)) throw new Error('Este PDF é protegido: use o modo "Máxima", que consegue abri-lo.'); throw e; }
          d.setTitle(''); d.setAuthor(''); d.setProducer(''); d.setCreator('');
          const bytes = await d.save({ useObjectStreams: true });
          outp.add(pdfBlob(bytes), baseName(file.name) + '-leve.pdf', bytes.length < file.size ? `-${Math.round((1 - bytes.length / file.size) * 100)}%` : 'sem ganho'); return;
        }
        const pj = await loadPdfJs();
        let doc; try { doc = await pj.getDocument({ data: new Uint8Array(buf), password: pw.value || undefined }).promise; } catch (e) { throw new Error(e.name === 'PasswordException' ? 'Este PDF pede senha para abrir. Digite no campo de senha.' : 'Não consegui abrir este PDF.'); }
        const out = await PDFLib.PDFDocument.create(); const scale = +dpi.value / 72; const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: false });
        for (let i = 1; i <= doc.numPages; i++) {
          setStatus(st, `Página ${i} de ${doc.numPages}…`); prog.set((i - 1) / doc.numPages); await sleep(0);
          const page = await doc.getPage(i); const vp1 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale });
          canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise; page.cleanup();
          const jpg = await canvasBlob(canvas, 'image/jpeg', +q.value / 100); const img = await out.embedJpg(await jpg.arrayBuffer());
          const p = out.addPage([vp1.width, vp1.height]); p.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        }
        canvas.width = canvas.height = 1; doc.destroy();
        const bytes = await out.save();
        if (bytes.length < file.size) { outp.add(pdfBlob(bytes), baseName(file.name) + '-comprimido.pdf', `-${Math.round((1 - bytes.length / file.size) * 100)}%`); return; }
        // Virar imagem só piora PDFs de texto: nesse caso entrega a versão leve (se ganhar algo) ou o próprio arquivo.
        try {
          const d = await PDFLib.PDFDocument.load(buf); d.setTitle(''); d.setAuthor(''); d.setProducer(''); d.setCreator('');
          const lb = await d.save({ useObjectStreams: true });
          if (lb.length < file.size) { outp.add(pdfBlob(lb), baseName(file.name) + '-leve.pdf', `-${Math.round((1 - lb.length / file.size) * 100)}% · já era leve, mantive o texto`); return; }
        } catch {}
        outp.add(file, file.name, 'já estava leve: sem ganho, mantive o original');
      },
    });
  },

  'imagem-para-pdf'(root) {
    const files = []; const st = status(), prog = progress(), outp = outputs();
    const size = select([['a4', 'A4'], ['letter', 'Carta'], ['fit', 'Do tamanho da imagem']], { id: 'size' });
    const orient = select([['auto', 'Automática'], ['p', 'Retrato'], ['l', 'Paisagem']], { id: 'orient' });
    const margin = select([['0', 'Sem margem'], ['24', 'Pequena'], ['48', 'Média']], { id: 'margin' }); margin.value = '24';
    const list = fileList(files, () => { go.disabled = !files.length; });
    const go = btn('CRIAR PDF', async () => {
      outp.reset(); go.disabled = true;
      try {
        const PDFLib = await loadPdfLib(); const d = await PDFLib.PDFDocument.create();
        for (let i = 0; i < files.length; i++) {
          setStatus(st, `Imagem ${i + 1}/${files.length}`); prog.set(i / files.length); await sleep(0);
          const f = files[i]; let emb;
          const bytes = await f.arrayBuffer();
          if (f.type === 'image/jpeg') emb = await d.embedJpg(bytes);
          else if (f.type === 'image/png') emb = await d.embedPng(bytes);
          else { const img = await loadImage(f); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0); emb = await d.embedJpg(await (await canvasBlob(c, 'image/jpeg', 0.92)).arrayBuffer()); }
          const m = +margin.value; let W, H;
          if (size.value === 'fit') { W = emb.width + m * 2; H = emb.height + m * 2; }
          else { [W, H] = size.value === 'a4' ? [595.28, 841.89] : [612, 792]; const land = orient.value === 'l' || (orient.value === 'auto' && emb.width > emb.height); if (land) [W, H] = [H, W]; }
          const page = d.addPage([W, H]); const k = Math.min((W - m * 2) / emb.width, (H - m * 2) / emb.height); const w = emb.width * k, h_ = emb.height * k;
          page.drawImage(emb, { x: (W - w) / 2, y: (H - h_) / 2, width: w, height: h_ });
        }
        outp.add(pdfBlob(await d.save()), 'imagens.pdf', files.length + ' página(s)'); setStatus(st, 'Pronto!', 'ok');
      } catch (e) { setStatus(st, 'Erro: ' + e.message, 'bad'); }
      prog.hide(); go.disabled = !files.length;
    }, 'g', { id: 'goBtn', disabled: true });
    root.append(panel('IMAGENS (ordem = ordem das páginas)', dropzone({ accept: 'image/*', multiple: true, label: 'ESCOLHER IMAGENS', onFiles: fs => { files.push(...fs.filter(f => f.type.startsWith('image/'))); list.redraw(); go.disabled = !files.length; } }), list), panel('AJUSTES', row(field('Página', size), field('Orientação', orient), field('Margem', margin))), panel('RESULTADO', row(go), st, prog, outp.el));
  },

  'pdf-para-imagem'(root) {
    const fmt = select([['png', 'PNG'], ['jpg', 'JPG']], { id: 'fmt' });
    const dpi = select([['72', '72 dpi (tela)'], ['120', '120 dpi'], ['150', '150 dpi'], ['200', '200 dpi'], ['300', '300 dpi (impressão)']], { id: 'dpi' }); dpi.value = '120';
    const spec = input({ id: 'spec', placeholder: 'vazio = todas. Ex.: 1-3, 8' });
    const pw = input({ id: 'pw', type: 'password', placeholder: 'se o PDF pedir' });
    const thumbs = h('div', { class: 'thumbs', id: 'thumbs' });
    single(root, {
      needPdfLib: false, actionLabel: 'CONVERTER',
      options: [row(field('Formato', fmt), field('Resolução', dpi), field('Páginas', spec), field('Senha', pw))],
      action: async ({ file, st, prog, outp }) => {
        thumbs.replaceChildren(); const pj = await loadPdfJs(); let doc;
        try { doc = await pj.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password: pw.value || undefined }).promise; } catch (e) { throw new Error(e.name === 'PasswordException' ? 'Este PDF pede senha para abrir.' : 'Não consegui abrir este PDF.'); }
        const idx = spec.value.trim() ? parseRanges(spec.value, doc.numPages) : Array.from({ length: doc.numPages }, (_, i) => i);
        const scale = +dpi.value / 72; const c = document.createElement('canvas'); const ctx = c.getContext('2d'); const base = baseName(file.name); const w = String(doc.numPages).length;
        for (let k = 0; k < idx.length; k++) {
          setStatus(st, `Página ${idx[k] + 1} (${k + 1}/${idx.length})`); prog.set(k / idx.length); await sleep(0);
          const page = await doc.getPage(idx[k] + 1); const vp = page.getViewport({ scale }); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); await page.render({ canvasContext: ctx, viewport: vp }).promise; page.cleanup();
          const blob = await canvasBlob(c, fmt.value === 'png' ? 'image/png' : 'image/jpeg', 0.92);
          const name = `${base}-p${String(idx[k] + 1).padStart(w, '0')}.${fmt.value}`; outp.add(blob, name, `${c.width}×${c.height}`);
          if (k < 12) thumbs.append(h('figure', null, h('img', { src: URL.createObjectURL(blob), alt: 'página ' + (idx[k] + 1) }), 'pág. ' + (idx[k] + 1)));
        }
        doc.destroy();
      },
    });
    root.append(panel('PRÉVIA', thumbs));
  },

  'extrair-paginas-pdf'(root) {
    const spec = input({ id: 'spec', placeholder: 'ex.: 1-3, 7, 5   (a ordem digitada vale)' });
    const mode = select([['keep', 'Manter só estas páginas (na ordem digitada)'], ['drop', 'Remover estas páginas']], { id: 'mode' });
    const hintEl = h('p', { class: 'note', id: 'hint' });
    document.addEventListener('pdfloaded', e => { hintEl.textContent = `O PDF tem ${e.detail.pages} páginas. Dica: "3-" vai da 3 até o fim; "fim" é a última; "5-2" inverte.`; });
    single(root, {
      options: [row(field('O que fazer', mode), field('Páginas', spec)), hintEl], actionLabel: 'GERAR PDF',
      action: async ({ file, PDFLib, pages, outp }) => {
        if (!spec.value.trim()) throw new Error('Informe as páginas, por exemplo: 1-3, 7.');
        const src = await openPdf(PDFLib, file); let idx = parseRanges(spec.value, pages);
        if (mode.value === 'drop') { const s = new Set(idx); idx = src.getPageIndices().filter(i => !s.has(i)); if (!idx.length) throw new Error('Isso removeria todas as páginas.'); }
        const d = await PDFLib.PDFDocument.create(); (await d.copyPages(src, idx)).forEach(p => d.addPage(p));
        outp.add(pdfBlob(await d.save()), baseName(file.name) + '-editado.pdf', idx.length + ' página(s)');
      },
    });
  },

  'numerar-paginas-pdf'(root) {
    const what = select([['num', 'Numerar páginas'], ['mark', 'Marca d’água de texto'], ['both', 'As duas coisas']], { id: 'what' });
    const fmt = select([['n', '1, 2, 3…'], ['nt', '1 / 10'], ['pg', 'Página 1 de 10']], { id: 'fmt' });
    const pos = select([['bc', 'Embaixo, centro'], ['br', 'Embaixo, direita'], ['bl', 'Embaixo, esquerda'], ['tc', 'Em cima, centro'], ['tr', 'Em cima, direita']], { id: 'pos' });
    const start = h('input', { type: 'number', id: 'start', value: 1 });
    const text = input({ id: 'text', value: 'CONFIDENCIAL' });
    const op = h('input', { type: 'range', id: 'op', min: 5, max: 60, value: 20 });
    single(root, {
      options: [row(field('Aplicar', what)), row(field('Formato do número', fmt), field('Posição', pos), field('Começar em', start)), row(field('Texto da marca d’água', text), field('Opacidade', op))], actionLabel: 'APLICAR',
      action: async ({ file, PDFLib, pages, outp }) => {
        const d = await openPdf(PDFLib, file); const font = await d.embedFont(PDFLib.StandardFonts.Helvetica); const bold = await d.embedFont(PDFLib.StandardFonts.HelveticaBold);
        const { rgb, degrees } = PDFLib; const doNum = what.value !== 'mark', doMark = what.value !== 'num';
        try {
          d.getPages().forEach((p, i) => {
            const { width: W, height: H } = p.getSize();
            if (doNum) {
              const n = (+start.value || 1) + i, tot = pages + (+start.value || 1) - 1;
              const s = fmt.value === 'n' ? String(n) : fmt.value === 'nt' ? `${n} / ${tot}` : `Página ${n} de ${tot}`;
              const sz = 10, tw = font.widthOfTextAtSize(s, sz); const [v, hh] = pos.value;
              p.drawText(s, { x: hh === 'c' ? (W - tw) / 2 : hh === 'r' ? W - tw - 28 : 28, y: v === 'b' ? 20 : H - 28, size: sz, font, color: rgb(0.1, 0.1, 0.1) });
            }
            if (doMark && text.value.trim()) {
              const t = text.value.trim(); const sz = Math.min(90, (Math.min(W, H) * 0.9) / (t.length * 0.62)); const tw = bold.widthOfTextAtSize(t, sz);
              const a = Math.atan2(H, W) * 0.75; const cx = W / 2, cy = H / 2;
              p.drawText(t, { x: cx - (tw / 2) * Math.cos(a), y: cy - (tw / 2) * Math.sin(a) - sz * 0.3, size: sz, font: bold, color: rgb(0.5, 0.5, 0.5), opacity: +op.value / 100, rotate: degrees(a * 180 / Math.PI) });
            }
          });
        } catch (e) { throw new Error('Algum caractere do texto não é suportado (use letras latinas, números e acentos comuns).'); }
        outp.add(pdfBlob(await d.save()), baseName(file.name) + '-marcado.pdf', pages + ' páginas');
      },
    });
  },
};
