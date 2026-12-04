import './style.css';
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { makeGenerator, DEFAULTS, PRESETS, ORIENT, C } from './generator.js';
import { triangles, toSTL, makeZip, download } from './export.js';
import { makeSplitter } from './split.js';
import { Viewer } from './viewer.js';
import * as THREE from 'three';
import { strToU8 } from 'fflate';

const $ = (s) => document.querySelector(s);
const form = $('#cfg');
const NUM = ['b', 't', 'h', 'recess', 'rear', 'bx', 'by', 'bz'];
const BOOL = ['gridfinity', 'openFloor', 'label', 'antiTip', 'tipFused', 'rearStop', 'split'];

// ---------- Zustand (inkl. Link-Hash) ----------
let p = { ...DEFAULTS };
try {
  const h = new URLSearchParams(location.hash.slice(1));
  for (const [k, v] of h) {
    if (!(k in DEFAULTS)) continue;
    if (BOOL.includes(k)) p[k] = v === '1';
    else if (NUM.includes(k) || k === 'count') p[k] = Number(v);
    else p[k] = v;
  }
} catch { /* ignoriert */ }

function hashOf(p) {
  const h = new URLSearchParams();
  for (const k of Object.keys(DEFAULTS)) h.set(k, BOOL.includes(k) ? (p[k] ? '1' : '0') : String(p[k]));
  return h.toString();
}

// ---------- Formular ----------
const sel = (name, items) => {
  const s = form.elements[name];
  s.innerHTML = Object.entries(items).map(([k, v]) => `<option value="${k}">${v.label}${v.x ? ` · ${v.x}×${v.y}×${v.z}` : ''}</option>`).join('');
};
sel('shelf', PRESETS.shelves);
sel('printer', PRESETS.printers);

const countRow = $('#countRow');
countRow.innerHTML = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join('');

function fill() {
  form.elements.shelf.value = p.shelf;
  form.elements.printer.value = p.printer;
  for (const k of NUM) form.elements[k].value = p[k];
  for (const k of BOOL) form.elements[k].checked = !!p[k];
  form.elements.units.value = p.units;
  for (const b of countRow.children) b.setAttribute('aria-pressed', String(Number(b.dataset.n) === p.count));
  for (const b of form.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === p.mode));
  countRow.hidden = p.mode !== 'count';
  $('#unitsRow').hidden = p.mode !== 'units';
  form.elements.openFloor.disabled = !p.gridfinity;
  form.elements.tipFused.disabled = !p.antiTip;
}

form.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.name) return;
  if (NUM.includes(el.name)) {
    const v = Number(el.value);
    if (!Number.isFinite(v) || v <= 0 && el.name !== 'recess' && el.name !== 'rear') return;
    p[el.name] = v;
    if (['b', 't', 'h'].includes(el.name)) { p.shelf = 'custom'; form.elements.shelf.value = 'custom'; }
    if (['bx', 'by', 'bz'].includes(el.name)) { p.printer = 'custom'; form.elements.printer.value = 'custom'; }
  } else if (BOOL.includes(el.name)) {
    p[el.name] = el.checked;
    form.elements.tipFused.disabled = !p.antiTip;
  } else if (el.name === 'units') {
    p.units = el.value;
  } else if (el.name === 'shelf') {
    p.shelf = el.value;
    const s = PRESETS.shelves[el.value];
    if (s.b) Object.assign(p, { b: s.b, h: s.h, t: s.t });
  } else if (el.name === 'printer') {
    p.printer = el.value;
    const s = PRESETS.printers[el.value];
    if (s.x) Object.assign(p, { bx: s.x, by: s.y, bz: s.z });
  }
  fill();
  schedule();
});
countRow.addEventListener('click', (e) => {
  const n = e.target.closest('[data-n]');
  if (!n) return;
  p.count = Number(n.dataset.n); fill(); schedule();
});
form.addEventListener('click', (e) => {
  const m = e.target.closest('[data-mode]');
  if (!m) return;
  p.mode = m.dataset.mode; fill(); schedule();
});

// ---------- Geometrie ----------
const status = $('#status');
const setStatus = (txt, busy) => { status.lastChild.textContent = txt; status.classList.toggle('busy', !!busy); };
setStatus('lädt Geometrie-Kern …', true);

const wasm = await Module({ locateFile: () => wasmUrl });
wasm.setup();
const gen = makeGenerator(wasm);
const splitter = makeSplitter(wasm);
const viewer = new Viewer($('#canvas'));

let model = null;      // letztes Ergebnis
let parts = [];        // Teileliste
let viewMode = 'assembled';
let selected = null;
let timer = null;
let framed = '';

function schedule() {
  clearTimeout(timer);
  setStatus('rechnet …', true);
  timer = setTimeout(rebuild, 180);
}

function slug(s) { return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); }

function rebuild() {
  const t0 = performance.now();
  const err = $('#lvError');
  err.hidden = true;
  try {
    model = gen.build(p);
  } catch (e) {
    err.textContent = 'Geometrie konnte nicht erzeugt werden: ' + e.message;
    err.hidden = false;
    setStatus('Fehler', true);
    return;
  }
  const { lv, d } = model;
  if (lv.error) { err.textContent = lv.error; err.hidden = false; }

  // Teile sammeln
  parts = [];
  const add = (name, qty, man, orient) => parts.push({ name, qty, man, orient });
  add('Seitenwand links', 1, model.wallL, 'lieLeft');
  add('Seitenwand rechts', 1, model.wallR, 'lieRight');
  const byTh = new Map(), byTray = new Map();
  lv.list.forEach((L, i) => {
    const k = L.th.toFixed(1);
    if (!byTh.has(k)) byTh.set(k, { th: L.th, idx: [] });
    byTh.get(k).idx.push(i);
    const t = model.trays[i];
    if (!byTray.has(t)) byTray.set(t, { k, et: [] });
    byTray.get(t).et.push(i + 1);
  });
  const multi = byTh.size > 1, multiTray = byTray.size > 1;
  const tipTxt = p.antiTip && p.tipFused ? ' + Kippschutz' : '';
  for (const [t, v] of byTray) {
    const sfx = !multiTray ? '' : byTray.size === byTh.size ? ` · ${v.k} mm hoch` : ` · Etage ${v.et.join(', ')}`;
    add(`Wanne${tipTxt}${sfx}`, v.et.length, t, 'asIs');
  }
  const byTip = new Map();
  lv.list.forEach((L, i) => {
    const tip = model.tips[i];
    if (!tip) return;
    const k = `${L.sd.toFixed(1)}`;
    if (!byTip.has(k)) byTip.set(k, { tip, et: [] });
    byTip.get(k).et.push(i + 1);
  });
  const multiTip = byTip.size > 1;
  for (const [, v] of byTip) {
    const sfx = multiTip ? ` · Etage ${v.et.join(', ')}` : '';
    add(`Kippschutz links${sfx}`, v.et.length, v.tip, 'lieLeft');
    add(`Kippschutz rechts${sfx}`, v.et.length, v.tip.mirror([1, 0, 0]), 'lieRight');
  }
  if (d.hasLabel) for (const [k, v] of byTh) add(`Schild${multi ? ` · ${k} mm` : ''}`, v.idx.length, gen.label(d, v.th), 'frontDown');

  // Maße in Drucklage; zu große Teile optional in druckbare Stücke teilen
  const bed = [p.bx, p.by, p.bz];
  const fitsBed = ([x, y, z]) => ((x <= p.bx && y <= p.by) || (x <= p.by && y <= p.bx)) && z <= p.bz;
  const splitCache = new Map();
  const out = [];
  let splitCount = 0;
  for (const pt of parts) {
    const { tris, size } = triangles(pt.man, ORIENT[pt.orient]);
    if (fitsBed(size) || !p.split) { out.push({ ...pt, tris, size }); continue; }
    if (!splitCache.has(pt.man)) splitCache.set(pt.man, splitter.split(pt.man, pt.orient, bed));
    const res = splitCache.get(pt.man);
    if (res.pieces.length < 2) { out.push({ ...pt, tris, size }); continue; }
    splitCount++;
    res.pieces.forEach((piece, k) => {
      const t = triangles(piece);
      out.push({ name: `${pt.name} · Teil ${k + 1}/${res.pieces.length}`, qty: pt.qty, man: piece, orient: 'asIs', tris: t.tris, size: t.size, piece: true });
    });
  }
  parts = out;

  let total = 0, tooBig = 0;
  for (const pt of parts) {
    pt.g = pt.man.volume() * C.pla / 1000;
    pt.fit = fitsBed(pt.size);
    if (!pt.fit) tooBig++;
    total += pt.g * pt.qty;
  }
  model.splitCount = splitCount;
  renderParts(total, tooBig);
  renderLevels();
  renderChips(tooBig);
  history.replaceState(null, '', '#' + hashOf(p));
  if (selected != null && selected >= parts.length) selected = null;
  draw();
  setStatus(`berechnet · ${((performance.now() - t0) / 1000).toFixed(1).replace('.', ',')} s`);
}

function fmt(n, dig = 0) { return n.toLocaleString('de-DE', { minimumFractionDigits: dig, maximumFractionDigits: dig }); }

function renderParts(total, tooBig) {
  const ul = $('#parts');
  ul.innerHTML = parts.map((pt, i) => `
    <li data-i="${i}" class="${selected === i ? 'sel' : ''}${pt.piece ? ' piece' : ''}" title="In Drucklage anzeigen">
      <span class="q">${pt.qty}×</span>
      <span class="n">${pt.name}<small>${pt.size.map((v) => fmt(v, v < 10 ? 1 : 0)).join(' × ')} · ${fmt(pt.g)} g</small></span>
      <span class="fit ${pt.fit ? 'ok' : 'no'}">${pt.fit ? 'passt' : 'zu groß'}</span>
      <button type="button" data-dl="${i}" aria-label="${pt.name} als STL herunterladen">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16"/></svg>
      </button>
    </li>`).join('');
  $('#total').textContent = `≈ ${fmt(total / 1000, 2)} kg`;
}

function renderLevels() {
  const { lv } = model;
  $('#levels').innerHTML = lv.list.map((L) => `
    <li class="${L.maxU < 3 ? 'low' : ''}"><span>Etage ${L.i + 1}</span>
    <span>max. <b>${Math.max(0, L.maxU)}u</b> · ${fmt(L.space)} mm</span></li>`).join('');
  $('#gfInfo').textContent = model.d.nx ? `(${model.d.nx} × ${model.d.ny})` : '';
}

function renderChips(tooBig) {
  const { lv, d } = model;
  const pitch = lv.list.length > 1 && p.mode === 'count' ? `Etagenabstand <b>${fmt(lv.list[0].H, 1)} mm</b>` : `Etagen <b>${lv.list.length}</b>`;
  $('#chips').innerHTML = [
    p.gridfinity ? `<span>Raster <b>${d.nx} × ${d.ny}</b></span>` : '',
    `<span>${pitch}</span>`,
    `<span>Seitenwand-Tiefe <b>${fmt(d.T)} mm</b></span>`,
    model.splitCount ? `<span><b>${model.splitCount}</b> Teil(e) geteilt · Puzzle-Laschen verkleben</span>` : '',
    tooBig ? `<span style="border-color:var(--bad)">${tooBig} Teil(e) zu groß für ${p.bx}×${p.by}×${p.bz}</span>` : `<span>alle Teile passen aufs Bett</span>`,
  ].join('');
}

// ---------- 3D ----------
const geoCache = new WeakMap();
const geo = (m) => { if (!geoCache.has(m)) geoCache.set(m, Viewer.geometry(m)); return geoCache.get(m); };

function draw() {
  viewer.clear();
  if (!model) return;
  if (viewMode === 'part') {
    const i = selected ?? 2;
    const pt = parts[i];
    if (!pt) return;
    viewer.addBed(p.bx, p.by);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pt.tris, 3));
    g.computeVertexNormals();
    viewer.addPart(g, { color: pt.fit ? '#2a3b2a' : '#3b2424', edge: pt.fit ? '#C6FF3D' : '#FF6B6B' });
    const key = `part${i}-${p.bx}-${p.by}`;
    if (framed !== key) { viewer.frame([0, 0, pt.size[2] / 2], Math.max(p.bx, p.by) * 1.75, [0.35, -0.9, 1.6]); framed = key; }
    return;
  }
  const { lv, d } = model;
  viewer.addCell(p.b, p.t, p.h);
  viewer.addPart(geo(model.wallL), { color: '#18222e', edge: '#3a4a5c' });
  viewer.addPart(geo(model.wallR), { color: '#18222e', edge: '#3a4a5c' });
  const pull = Number($('#pull').value) / 100 * (d.yb - d.yf) * 0.85;
  lv.list.forEach((L, i) => {
    const top = i === lv.list.length - 1;
    const dy = top ? -pull : 0;
    viewer.addPart(geo(model.trays[i]), { color: top ? '#5b7f34' : '#2a3b50', edge: top ? '#C6FF3D' : '#4a5d72', pos: [0, dy, L.z0] });
    const tip = model.tips[i];
    if (tip) {
      viewer.addPart(geo(tip), { color: '#1d3442', edge: '#5AD8FF', pos: [0, dy, L.z0] });
      tip.__r ??= tip.mirror([1, 0, 0]);
      viewer.addPart(geo(tip.__r), { color: '#1d3442', edge: '#5AD8FF', pos: [0, dy, L.z0] });
    }
  });
  const key = `asm-${p.b}-${p.t}-${p.h}`;
  if (framed !== key) { viewer.frame([0, p.t / 2 - 80, p.h / 2], Math.max(p.b, p.h, p.t) * 1.7, [0.55, -1.7, 0.95]); framed = key; }
}

$('#pull').addEventListener('input', () => viewMode === 'assembled' && draw());
document.querySelector('.viewbar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]');
  if (!b) return;
  viewMode = b.dataset.view;
  for (const x of document.querySelectorAll('[data-view]')) x.setAttribute('aria-pressed', String(x === b));
  framed = '';
  draw();
});
$('#parts').addEventListener('click', (e) => {
  const dl = e.target.closest('[data-dl]');
  if (dl) {
    const pt = parts[Number(dl.dataset.dl)];
    download(toSTL(pt.tris, pt.name), `${pt.qty}x_${slug(pt.name)}.stl`, 'model/stl');
    return;
  }
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  selected = Number(li.dataset.i);
  viewMode = 'part';
  for (const x of document.querySelectorAll('[data-view]')) x.setAttribute('aria-pressed', String(x.dataset.view === 'part'));
  for (const x of $('#parts').children) x.classList.toggle('sel', x === li);
  framed = '';
  draw();
});

$('#zip').addEventListener('click', () => {
  if (!parts.length) return;
  const files = {};
  const lines = ['ShelfForge – Stückliste', `Fach ${p.b} × ${p.t} × ${p.h} mm · Drucker ${p.bx} × ${p.by} × ${p.bz} mm`, ''];
  for (const pt of parts) {
    const fn = `${pt.qty}x_${slug(pt.name)}.stl`;
    files[fn] = toSTL(pt.tris, pt.name);
    lines.push(`${pt.qty}× ${pt.name}  (${pt.size.map((v) => v.toFixed(1)).join(' × ')} mm, ${pt.g.toFixed(0)} g${pt.fit ? '' : ', ZU GROSS für das Druckbett'})`);
  }
  if (parts.some((pt) => pt.piece)) lines.push('', 'Geteilte Teile („Teil x/y“): Stücke an den Puzzle-Laschen zusammenstecken und verkleben (z. B. Sekundenkleber oder 2K-Epoxid).');
  lines.push('', `Konfiguration: ${location.href}`);
  files['stueckliste.txt'] = strToU8(lines.join('\n'));
  files['config.json'] = strToU8(JSON.stringify({ generator: 'shelfforge', version: '0.1', params: p }, null, 2));
  download(makeZip(files), `shelfforge_${p.b}x${p.t}x${p.h}_${model.lv.list.length}fach.zip`, 'application/zip');
});

$('#share').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href); $('#share').textContent = 'Link kopiert ✓'; }
  catch { $('#share').textContent = location.href; }
  setTimeout(() => { $('#share').textContent = 'Link zu dieser Konfiguration kopieren'; }, 2500);
});

fill();
rebuild();
