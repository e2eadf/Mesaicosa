// Jeux de carte génériques : reliefs et étendues d'eau (sur le planisphère) et focus pays
// (France, États-Unis, Togo : régions, départements, États, villes). Exercices « Où est… ? »,
// « Qu'est-ce que c'est ? » et exploration libre.
import { geoNaturalEarth1, geoPath, geoArea, zoom, zoomIdentity, zoomTransform, select } from '../../vendor/geo.js';
import { loadWorld } from '../geodata.js';
import { bannerHTML, coachCSS } from '../coach.js';

const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const nf = new Intl.NumberFormat('fr-FR');
const fetchJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

// liste d'entiers en différences → coordonnées (divisées par k)
function dec(arr, k) { const out = []; let x = 0, y = 0; for (let i = 0; i < arr.length; i += 2) { x += arr[i]; y += arr[i + 1]; out.push([x / k, y / k]); } return out; }
function closeRing(r) { const a = r[0], b = r[r.length - 1]; if (a[0] !== b[0] || a[1] !== b[1]) r.push([a[0], a[1]]); return r; }

// --- jeux de données
export const RELIEF_CATS = [
  ['ocean', 'Océans'], ['mer', 'Mers'], ['golfe', 'Golfes, baies et détroits'], ['fleuve', 'Fleuves'], ['lac', 'Lacs'],
  ['montagne', 'Chaînes de montagnes'], ['sommet', 'Sommets'], ['desert', 'Déserts'], ['fosse', 'Fosses océaniques'], ['tout', 'Tout mélangé'],
];
const TYPE_LABEL = { ocean: 'Océan', mer: 'Mer', golfe: 'Golfe, baie ou détroit', fleuve: 'Fleuve', lac: 'Lac', montagne: 'Chaîne de montagnes', sommet: 'Sommet', desert: 'Désert', fosse: 'Fosse océanique' };

let reliefCache = null;
async function loadReliefs() {
  if (reliefCache) return reliefCache;
  const [eaux, terres, world] = await Promise.all([fetchJSON('data/reliefs-eaux.json'), fetchJSON('data/reliefs-terres.json'), loadWorld()]);
  const raw = [...eaux, ...terres];
  const items = raw.map((r, i) => {
    let geo, kind;
    if (r.p) { kind = 'p'; geo = { type: 'Point', coordinates: r.p }; }
    else if (r.l) { kind = 'l'; geo = { type: 'MultiLineString', coordinates: r.l.map(c => dec(c, 10)) }; }
    else {
      kind = 'a';
      // sens des anneaux attendu par le moteur de carte (sinon le polygone couvrirait tout le globe)
      const polys = r.a.map(c => { const ring = closeRing(dec(c, 10)); const g = { type: 'Polygon', coordinates: [ring] }; if (geoArea(g) > 2 * Math.PI) ring.reverse(); return [ring]; });
      geo = { type: 'MultiPolygon', coordinates: polys };
    }
    const extra = r.h == null ? '' : r.t === 'fosse' ? `Profondeur : ${nf.format(Math.abs(r.h))} m` : `Altitude : ${nf.format(r.h)} m`;
    return { id: 'r:' + r.n, n: r.n, t: r.t, kind, geo, info: [TYPE_LABEL[r.t], extra].filter(Boolean).join(' · ') };
  });
  reliefCache = { items, world, planar: false };
  return reliefCache;
}

export const catalogReliefs = async () => (await loadReliefs()).items;
export const catalogFocus = async code => (await loadFocus(code)).items;

export const FOCUS = {
  FR: { nom: 'France', file: 'data/focus-fr.json', cats: [['regions', 'Régions'], ['departements', 'Départements'], ['numeros', 'Numéros des départements'], ['villes', 'Villes principales']], note: 'France métropolitaine (13 régions, 96 départements). Les points dans les départements indiquent leur chef-lieu (préfecture).' },
  US: { nom: 'États-Unis', file: 'data/focus-us.json', cats: [['etats', 'États'], ['villes', 'Villes principales']], note: '50 États et le district de Columbia (Alaska et Hawaï en encart).' },
  TG: { nom: 'Togo', file: 'data/focus-tg.json', cats: [['regions', 'Régions'], ['villes', 'Villes principales']], note: '5 régions et les principales villes.' },
};
const focusCache = {};
async function loadFocus(code) {
  if (focusCache[code]) return focusCache[code];
  const d = await fetchJSON(FOCUS[code].file);
  const items = [];
  const poly = a => ({ type: 'MultiPolygon', coordinates: a.map(c => [closeRing(dec(c, 1))]) });
  // chefs-lieux des départements (France) : [numéro, nom, x, y]
  const pref = Object.fromEntries((d.prefs || []).map(p => [p[0], p]));
  const numOf = n => (n.match(/\(([0-9AB]{2})\)$/) || [])[1];
  for (const [layer, feats] of Object.entries(d.layers)) {
    for (const f of feats) {
      const [n, reg] = f.n.split('|');
      const num = numOf(n), cl = num && pref[num]?.[1];
      const info = [cl ? `Chef-lieu : ${cl}` : '', reg ? `Région : ${reg}` : ''].filter(Boolean).join(' · ');
      items.push({ id: `${code}:${layer}:${n}`, n, t: layer, kind: 'a', geo: poly(f.a), info, reg, num });
      // exercice des numéros : le même département, désigné par son numéro
      if (layer === 'departements' && num) {
        const nom = n.replace(/ \([0-9AB]{2}\)$/, '');
        items.push({ id: `${code}:numeros:${num}`, n: num, num, t: 'numeros', kind: 'a', geo: poly(f.a), label: `${num} – ${nom}`,
          q: `le département n° ${num}`, info: [nom, cl ? `Chef-lieu : ${cl}` : '', reg ? `Région : ${reg}` : ''].filter(Boolean).join(' · ') });
      }
    }
  }
  // France : régions reconstituées à partir de leurs départements
  if (code === 'FR') {
    const byReg = {};
    for (const it of items.filter(i => i.t === 'departements')) (byReg[it.reg] ||= []).push(...it.geo.coordinates);
    for (const [r, coords] of Object.entries(byReg)) items.push({ id: `FR:regions:${r}`, n: r, t: 'regions', kind: 'a', geo: { type: 'MultiPolygon', coordinates: coords }, info: '' });
  }
  for (const [n, x, y, reg, dep] of d.villes) items.push({ id: `${code}:villes:${n}`, n, t: 'villes', kind: 'p', geo: { type: 'Point', coordinates: [x, y] },
    info: [dep ? `Département : ${dep}` : '', reg ? `${code === 'US' ? 'État' : 'Région'} : ${reg}` : ''].filter(Boolean).join(' · ') });
  focusCache[code] = { items, planar: true, W: d.W, H: d.H, prefs: d.prefs || [] };
  return focusCache[code];
}

// Taille des points (villes, sommets) en pixels d'écran : plus petits sur téléphone
const PT = window.matchMedia?.('(max-width: 600px)').matches ? 2.5 : 4;
const PREF = window.matchMedia?.('(max-width: 600px)').matches ? 1.5 : 2;
// Hauteur de la carte : elle tient dans l'écran, avec la question au-dessus et les boutons en dessous
// (une carte haute comme le Togo ne déborde plus : plus besoin de faire défiler la page)
function fit(svg, wrapW, reserve = 130) {
  const [, , w, h] = svg.getAttribute('viewBox').split(' ').map(Number);
  const tab = window.innerWidth < 900 ? 64 : 0;
  const avail = window.innerHeight - svg.getBoundingClientRect().top - tab - reserve;
  const H = Math.max(240, Math.min(avail, wrapW * h / w));
  svg.style.height = H + 'px';
}

// ---------------------------------------------------------------- écran d'un jeu
// cfg : { key, title, sub, cats, load, base }
export function mountCarto(el, api, cfg, back) {
  const { esc, S } = api;
  const nav = window.mesaNav?.active() ? window.mesaNav : null;
  nav?.push(back);
  const goBack = () => nav ? nav.back() : back();
  const saved = (api.history().filter(s => s.details?.mode === cfg.key).slice(-1)[0] || {}).details || {};
  let cat = cfg.cats.some(c => c[0] === saved.cat) ? saved.cat : cfg.cats[0][0];
  let mode = saved.jeu || 'ou', count = saved.count ?? 10;
  // séance proposée par le coach (points faibles, à consolider, à découvrir)
  let prop = cfg.preset || null, targetIds = null;
  if (prop) { const p = prop.preset; if (p.cat && cfg.cats.some(c => c[0] === p.cat)) cat = p.cat; if (p.jeu) mode = p.jeu; if (p.count != null) count = p.count; }
  let data, svgSel, gSel, zm, path, VW = 960, VH = 520, items, queue, idx, ok, answered, selected, lastTap;

  const seg = (name, list, cur) => `<div class="seg" role="group" aria-label="${name}" style="flex-wrap:wrap">${list.map(([k, l]) => `<button data-${name}="${k}" aria-pressed="${k === cur}">${l}</button>`).join('')}</div>`;

  function menu() {
    coachCSS();
    el.innerHTML = `
      <div class="spread" style="margin-bottom:8px"><button class="btn small" id="cx-back">‹ Géographie</button><span class="small muted">${esc(cfg.title)}</span></div>
      ${prop ? bannerHTML(prop, esc) : ''}
      <div class="card"><div style="display:grid;gap:14px">
        <div><div class="small muted" style="margin-bottom:6px">Catégorie</div>${seg('cat', cfg.cats, cat)}</div>
        <div><div class="small muted" style="margin-bottom:6px">Exercice</div>${seg('jeu', [['ou', 'Où est… ?'], ['nom', "Qu'est-ce que c'est ?"], ['explore', 'Explorer la carte']], mode)}</div>
        <div id="cnt-box" ${mode === 'explore' ? 'hidden' : ''}><div class="small muted" style="margin-bottom:6px">Nombre de questions</div>${seg('count', [[10, '10'], [20, '20'], [0, 'Tous']], count)}</div>
        <div><button class="btn primary" id="cx-go">Commencer</button></div>
      </div>${cfg.sub ? `<p class="tiny muted" style="margin-bottom:0">${esc(cfg.sub)}</p>` : ''}</div>
      <h2>Dernières séances</h2><div id="cx-hist" class="small muted">—</div>`;
    el.querySelector('#cx-back').onclick = goBack;
    el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { cat = b.dataset.cat; el.querySelectorAll('[data-cat]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
    el.querySelectorAll('[data-jeu]').forEach(b => b.onclick = () => { mode = b.dataset.jeu; el.querySelectorAll('[data-jeu]').forEach(x => x.setAttribute('aria-pressed', x === b)); el.querySelector('#cnt-box').hidden = mode === 'explore'; });
    el.querySelectorAll('[data-count]').forEach(b => b.onclick = () => { count = Number(b.dataset.count); el.querySelectorAll('[data-count]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
    el.querySelector('#cx-go').onclick = () => { targetIds = null; start(); };
    if (prop) {
      el.querySelector('#cb-go').onclick = () => { targetIds = prop.preset.ids || null; start(); };
      el.querySelector('#cb-no').onclick = () => { prop = null; menu(); };
    }
    const h = api.history().filter(s => s.details?.mode === cfg.key).slice(-5).reverse();
    if (h.length) el.querySelector('#cx-hist').innerHTML = `<table class="hist"><tr><th>Date</th><th>Catégorie</th><th>Score</th></tr>${h.map(s => `<tr><td>${esc(s.date)}</td><td>${esc((cfg.cats.find(c => c[0] === s.details.cat) || [, ''])[1])}</td><td>${s.details.ok}/${s.details.n} · ${s.score} %</td></tr>`).join('')}</table>`;
  }

  function weighted(pool, n) {
    const st = S.geoStats();
    const w = pool.map(f => { const r = st[f.id] || { ok: 0, ko: 0 }; return 1 + 3 * r.ko / (r.ok + r.ko + 1) + (r.ok + r.ko === 0 ? 1 : 0); });
    const out = [], used = new Set();
    while (out.length < Math.min(n, pool.length)) {
      let tot = 0; pool.forEach((f, i) => { if (!used.has(i)) tot += w[i]; });
      let x = Math.random() * tot;
      for (let i = 0; i < pool.length; i++) { if (used.has(i)) continue; x -= w[i]; if (x <= 0 || i === pool.length - 1) { used.add(i); out.push(pool[i]); break; } }
    }
    return out;
  }

  let inEx = false;
  async function start() {
    if (!inEx && nav) { nav.push(() => { inEx = false; menu(); }); inEx = true; }
    el.innerHTML = '<p class="muted">Chargement de la carte…</p>';
    try { data = await cfg.load(); } catch { el.innerHTML = '<p class="muted">Carte indisponible (pas de réseau ?).</p>'; return; }
    items = data.items.filter(i => cat === 'tout' || i.t === cat);
    const target = targetIds ? shuffle(items.filter(i => targetIds.includes(i.id))) : [];
    queue = mode === 'explore' ? [] : target.length ? target : weighted(items, count || items.length); idx = 0; ok = 0;
    el.innerHTML = `
      <div class="spread small" style="margin-bottom:6px">${mode === 'explore' ? `<span>${esc((cfg.cats.find(c => c[0] === cat) || [, ''])[1])} · touche un élément</span>` : `<span>Question <b id="qn">1</b> / ${queue.length}</span><span><b id="okn">0</b> juste(s)</span>`}
        <button class="btn small ghost" id="stop">${mode === 'explore' ? 'Fermer' : 'Arrêter'}</button></div>
      <div class="q-banner" id="qb" aria-live="polite" style="padding-bottom:2px"></div>
      <div class="map-wrap" id="mw"><svg id="map" role="img" aria-label="Carte"></svg>
        <div class="map-tools"><button class="btn" id="zi" aria-label="Zoomer">+</button><button class="btn" id="zo" aria-label="Dézoomer">−</button><button class="btn" id="zr" aria-label="Recentrer">⤾</button></div></div>
      <div id="choices" class="choices" style="margin-top:10px"></div>
      <div id="fb" class="small" style="text-align:center;min-height:22px;margin-top:8px"></div>
      <div id="nx" style="text-align:center"></div>`;
    el.querySelector('#stop').onclick = () => (mode === 'explore' || !(idx > 0 || answered) ? menu() : end());
    window.scrollTo(0, 0);
    draw();
    if (mode === 'explore') el.querySelector('#qb').textContent = 'Explorer : touche un élément pour voir son nom';
    else ask();
  }

  function draw() {
    const mw = el.querySelector('#mw'), wrapW = mw.clientWidth || 700, svg = el.querySelector('#map');
    const ns = 'http://www.w3.org/2000/svg';
    if (data.planar) { VW = data.W; VH = data.H; path = geoPath(null); }
    else {
      VW = 960; VH = 500;
      path = geoPath(geoNaturalEarth1().fitExtent([[8, 8], [VW - 8, VH - 8]], { type: 'Sphere' }));
    }
    svg.setAttribute('viewBox', `0 0 ${VW} ${VH}`);
    fit(svg, wrapW, mode === 'nom' ? 200 : mode === 'explore' ? 70 : 130);
    svgSel = select(svg); gSel = svgSel.append('g');
    const g = gSel.node();
    const add = (d, cls, parent = g) => { const e = document.createElementNS(ns, 'path'); e.setAttribute('d', d || ''); e.setAttribute('class', cls); parent.appendChild(e); return e; };
    const pts = [];
    if (!data.planar) {
      add(path({ type: 'Sphere' }), 'sea');
      // eaux (sous les terres) puis terres, puis les autres éléments
      for (const it of items.filter(i => ['ocean', 'mer', 'golfe'].includes(i.t))) shape(it);
      for (const f of data.world.feats) add(path(f), 'land off cx-base');
      for (const it of items.filter(i => !['ocean', 'mer', 'golfe'].includes(i.t))) shape(it);
    } else {
      // fond : toutes les surfaces du pays (pour les villes, les régions ou États servent de fond)
      const base = data.items.filter(i => i.kind === 'a' && i.t === (data.items.some(x => x.t === 'departements') && cat !== 'regions' ? 'departements' : data.items.find(x => x.kind === 'a').t));
      if (cat === 'villes') for (const b of base) add(path(b.geo), 'land off cx-base');
      for (const it of items) shape(it);
      // chefs-lieux (préfectures) : petits points, qui ne gênent pas le toucher
      if (['departements', 'numeros'].includes(cat)) for (const [num, nom, x, y] of data.prefs || []) {
        const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('class', 'cx-pref'); c.dataset.r = PREF; c.dataset.num = num;
        const t = document.createElementNS(ns, 'title'); t.textContent = nom; c.appendChild(t); g.appendChild(c);
      }
    }
    function shape(it) {
      const cls = { a: 'cx-a', l: 'cx-l', p: 'cx-p' }[it.kind] + ' cx-' + it.t;
      let e;
      if (it.kind === 'p') {
        const [x, y] = data.planar ? it.geo.coordinates : path.centroid(it.geo);
        e = document.createElementNS(ns, 'circle'); e.setAttribute('cx', x); e.setAttribute('cy', y); e.setAttribute('class', cls); e.dataset.r = PT; g.appendChild(e);
        const hit = document.createElementNS(ns, 'circle'); hit.setAttribute('cx', x); hit.setAttribute('cy', y); hit.setAttribute('class', 'cx-hit'); hit.dataset.r = 14; g.appendChild(hit);
        pts.push([x, y, hit]);
        hit.addEventListener('click', ev => { ev.stopPropagation(); tap(it); });
      } else {
        e = add(path(it.geo), cls);
        if (it.kind === 'l') { const hit = add(path(it.geo), 'cx-lhit'); hit.addEventListener('click', ev => { ev.stopPropagation(); tap(it); }); }
      }
      e.dataset.id = it.id; it.el = e;
      e.addEventListener('click', ev => { ev.stopPropagation(); tap(it); });
    }
    // villes très proches (Lomé et ses voisines…) : la zone de toucher s'arrête à mi-chemin de la voisine
    for (const [x, y, hit] of pts) {
      let m = Infinity; for (const [a, b] of pts) { const r = Math.hypot(a - x, b - y); if (r > 1e-6 && r < m) m = r; }
      if (m < Infinity) hit.dataset.half = m / 2;
    }
    zm = zoom().scaleExtent([1, data.planar ? 30 : 200]).translateExtent([[-200, -200], [VW + 200, VH + 200]])
      .on('zoom', ev => { gSel.attr('transform', ev.transform); size(ev.transform.k); });
    svgSel.call(zm).on('dblclick.zoom', null);
    size(1);
    el.querySelector('#zi').onclick = () => svgSel.call(zm.scaleBy, 2);
    el.querySelector('#zo').onclick = () => svgSel.call(zm.scaleBy, .5);
    el.querySelector('#zr').onclick = () => svgSel.call(zm.transform, zoomIdentity);
  }
  function size(k = zoomTransform(svgSel.node()).k) {
    const f = VW / (svgSel.node().getBoundingClientRect().width || VW) / k;
    gSel.selectAll('circle').attr('r', function () { const r = (this.dataset.r || PT) * f; return this.dataset.half ? Math.max(Math.min(r, +this.dataset.half), PT * f) : r; });
  }
  // cadre l'élément au centre de la carte (petit élément : zoom plus fort)
  function zoomTo(it) {
    let [[x0, y0], [x1, y1]] = it.kind === 'p' ? (() => { const [x, y] = data.planar ? it.geo.coordinates : path.centroid(it.geo); return [[x - 20, y - 20], [x + 20, y + 20]]; })() : path.bounds(it.geo);
    const w = Math.max(x1 - x0, VW / 14), h = Math.max(y1 - y0, VH / 14);
    const k = Math.max(1, Math.min(data.planar ? 6 : 12, 0.45 / Math.max(w / VW, h / VH)));
    const t = zoomIdentity.translate(VW / 2 - k * (x0 + x1) / 2, VH / 2 - k * (y0 + y1) / 2).scale(k);
    svgSel.call(zm.transform, t);
  }
  const mark = (it, cls, on = true) => it?.el?.classList.toggle(cls, on);
  const clearMarks = () => items.forEach(i => { ['sel', 'good', 'bad', 'target'].forEach(c => mark(i, c, false)); });

  function ask() {
    answered = false; selected = null; lastTap = 0; clearMarks(); prefOn(null);
    if (mode === 'ou') svgSel.call(zm.transform, zoomIdentity);
    const it = queue[idx];
    el.querySelector('#qn').textContent = idx + 1;
    el.querySelector('#fb').innerHTML = ''; el.querySelector('#nx').innerHTML = '';
    const ch = el.querySelector('#choices');
    if (mode === 'ou') {
      el.querySelector('#qb').textContent = `Où est ${it.q || ': ' + it.n} ?`;
      ch.innerHTML = '<button class="btn primary" id="val" disabled>Valider</button>';
      el.querySelector('#val').onclick = () => selected && answer(selected === it, selected);
    } else {
      el.querySelector('#qb').textContent = it.t === 'numeros' ? 'Quel est le numéro de ce département ?' : "Qu'est-ce que c'est ?";
      mark(it, 'target'); zoomTo(it);
      const pool = items.filter(x => x !== it && x.t === it.t);
      const opts = shuffle([it, ...shuffle(pool.slice()).slice(0, 3)]);
      ch.innerHTML = opts.map(o => `<button class="btn choice" data-id="${esc(o.id)}">${esc(o.n)}</button>`).join('');
      ch.querySelectorAll('.choice').forEach(b => b.onclick = () => answer(b.dataset.id === it.id, items.find(x => x.id === b.dataset.id), b));
    }
  }
  function tap(it) {
    if (mode === 'explore') {
      clearMarks(); mark(it, 'target');
      el.querySelector('#qb').textContent = it.label || it.n;
      el.querySelector('#fb').innerHTML = `<span class="muted">${esc(it.info || '')}</span>`;
      return;
    }
    if (mode !== 'ou' || answered) return;
    const now = Date.now();
    if (selected === it && now - lastTap < 600) { answer(it === queue[idx], it); return; }
    if (selected) mark(selected, 'sel', false);
    selected = it; lastTap = now; mark(it, 'sel');
    const v = el.querySelector('#val'); if (v) { v.disabled = false; v.textContent = 'Valider'; }
  }
  // chef-lieu du département de la question, mis en évidence après la réponse
  function prefOn(num) {
    gSel.selectAll('circle.cx-pref').each(function () { const on = !!num && this.dataset.num === num; this.classList.toggle('pref-on', on); this.dataset.r = on ? PT : PREF; });
    size();
  }
  function answer(good, picked, btn) {
    if (answered) return; answered = true;
    const it = queue[idx];
    prefOn(it.num);
    S.geoMark(it.id, good); if (good) ok++;
    el.querySelector('#okn').textContent = ok;
    if (picked) mark(picked, 'sel', false);
    mark(it, 'good');
    if (!good && picked && mode === 'ou') { mark(picked, 'bad'); zoomTo(it); }
    if (mode === 'nom') {
      el.querySelectorAll('.choice').forEach(b => { if (b.dataset.id === it.id) b.classList.add('ok'); });
      if (!good && btn) btn.classList.add('ko');
    }
    el.querySelector('#fb').innerHTML = (good ? `<span class="feedback-ok">Exact : ${esc(it.label || it.n)}.</span>` : `<span class="feedback-ko">${mode === 'ou' ? `Tu as choisi ${esc(picked?.label || picked?.n || '—')}. ` : ''}C'était ${esc(it.label || it.n)} (en vert).</span>`)
      + (it.info ? `<div class="tiny muted">${esc(it.info)}</div>` : '');
    const v = el.querySelector('#val'); if (v) v.remove();
    el.querySelector('#nx').innerHTML = `<button class="btn primary" id="nx-go" style="margin-top:6px">${idx + 1 < queue.length ? 'Question suivante' : 'Voir le résultat'}</button>`;
    el.querySelector('#nx-go').onclick = () => { idx++; idx < queue.length ? ask() : end(); };
  }
  function end() {
    const n = Math.min(queue.length, idx + (answered ? 1 : 0));
    if (!n) { menu(); return; }
    const pct = Math.round(100 * ok / n);
    api.save(pct, '%', { mode: cfg.key, cat, jeu: mode, ok, n, count, ...(targetIds ? { cible: prop?.kind || 1 } : {}) });
    el.innerHTML = `<div class="card" style="text-align:center;border-color:var(--ok)"><h3>${ok} / ${n} · ${pct} %</h3>
      <p class="small muted">${pct === 100 ? 'Sans faute.' : 'Les éléments manqués reviendront plus souvent.'}</p>
      <button class="btn primary" id="again">Rejouer</button> <button class="btn" id="menu">Changer d'exercice</button></div>`;
    el.querySelector('#again').onclick = start; el.querySelector('#menu').onclick = menu;
  }
  css();
  menu();
}

function css() {
  if (document.getElementById('cx-css')) return;
  document.head.insertAdjacentHTML('beforeend', `<style id="cx-css">
    .map-wrap .cx-a{fill:color-mix(in srgb,var(--accent) 22%,transparent);stroke:var(--accent);stroke-width:.6;vector-effect:non-scaling-stroke;cursor:pointer}
    .map-wrap .cx-ocean,.map-wrap .cx-mer,.map-wrap .cx-golfe,.map-wrap .cx-lac{fill:color-mix(in srgb,#2f7fd0 30%,transparent);stroke:#2f7fd0}
    .map-wrap .cx-montagne{fill:color-mix(in srgb,#9a6a3a 40%,transparent);stroke:#9a6a3a}
    .map-wrap .cx-desert{fill:color-mix(in srgb,#e0b24a 45%,transparent);stroke:#c2922a}
    .map-wrap .cx-l{fill:none;stroke:#2f7fd0;stroke-width:2;vector-effect:non-scaling-stroke;pointer-events:none}
    .map-wrap .cx-fosse{stroke:#1c3f8f;stroke-dasharray:4 3}
    .map-wrap .cx-lhit{fill:none;stroke:transparent;stroke-width:16;vector-effect:non-scaling-stroke;cursor:pointer}
    .map-wrap .cx-p{fill:var(--accent);stroke:var(--card);stroke-width:1.5;vector-effect:non-scaling-stroke}
    .map-wrap .cx-sommet{fill:#9a6a3a}
    .map-wrap .cx-hit{fill:transparent;cursor:pointer}
    .map-wrap .cx-pref{fill:var(--text,#222);opacity:.75;pointer-events:none}
    .map-wrap .cx-pref.pref-on{fill:#d35400;opacity:1}
    .map-wrap .cx-base{pointer-events:none}
    .map-wrap .sel{fill:var(--accent) !important;stroke:var(--accent) !important;stroke-width:3 !important}
    .map-wrap .cx-l.sel,.map-wrap .cx-l.good,.map-wrap .cx-l.bad,.map-wrap .cx-l.target{fill:none !important;stroke-width:4 !important}
    .map-wrap .good{fill:var(--ok) !important;stroke:var(--ok) !important}
    .map-wrap .bad{fill:var(--ko, #c0392b) !important;stroke:var(--ko, #c0392b) !important}
    .map-wrap .target{fill:#f39c12 !important;stroke:#d35400 !important;stroke-width:2.5 !important}
    .map-wrap circle.target,.map-wrap circle.good,.map-wrap circle.bad,.map-wrap circle.sel{stroke-width:1px !important}
    .map-wrap .cx-l.good{stroke:var(--ok) !important}.map-wrap .cx-l.bad{stroke:var(--ko,#c0392b) !important}.map-wrap .cx-l.target{stroke:#e67e22 !important}
  </style>`);
}

export const reliefConfig = { key: 'relief', title: "Reliefs et étendues d'eau", cats: RELIEF_CATS, load: loadReliefs,
  sub: 'Océans, mers, golfes, fleuves, lacs, chaînes de montagnes, sommets, déserts et fosses océaniques. Fosses : tracé schématique. Sources des tracés : Natural Earth.' };
export const focusConfig = code => ({ key: 'focus-' + code.toLowerCase(), title: `Focus ${FOCUS[code].nom}`, cats: FOCUS[code].cats, load: () => loadFocus(code), sub: FOCUS[code].note });
