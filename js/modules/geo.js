import { geoNaturalEarth1, geoPath, geoArea, zoom, zoomIdentity, zoomTransform, interpolateZoom, select } from '../../vendor/geo.js';
import { loadWorld } from '../geodata.js';
import { mountLibrary, openOverlay, hasFiche, loadIndex, showFiche as openFiche } from './fiches.js';
import { mountCarto, reliefConfig, focusConfig } from './carto.js';
import { mountChiffres } from './chiffres.js';
import { coachFor, pickThree, coachHTML, coachCSS, bannerHTML } from '../coach.js';

const nf = new Intl.NumberFormat('fr-FR');
const curName = code => { try { const n = new Intl.DisplayNames(['fr'], { type: 'currency' }).of(code); return n.charAt(0).toUpperCase() + n.slice(1); } catch { return code; } };
function speak(text) { try { const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR'; u.rate = 0.95; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { } }

const ALL = 'Tous les continents';
const REGIONS = [ALL, 'Europe', 'Afrique', 'Asie', 'Amérique du Nord et centrale', 'Amérique du Sud', 'Océanie'];
const MODES = [['ou', 'Où est… ?'], ['nom', 'Quel est ce pays ?'], ['cap', 'Capitales'], ['drap', 'Drapeaux']];
const FDIRS = [['mix', 'Les deux, en alternance'], ['f2n', 'Drapeau → pays'], ['n2f', 'Pays → drapeau']];
const COUNTS = [[10, '10'], [25, '25'], [0, 'Tous']];
const loadData = () => loadWorld();
// position des capitales (longitude, latitude), par pays
let capsP = null;
const loadCaps = () => capsP ||= fetch('data/capitales.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));

// plus grand polygone d'un pays (évite que la Guyane étire le cadrage de la France)
function mainPart(f) {
  if (f.geometry.type !== 'MultiPolygon') return f;
  let best = null, ba = -1;
  for (const coords of f.geometry.coordinates) {
    const g = { type: 'Feature', geometry: { type: 'Polygon', coordinates: coords } };
    const a = geoArea(g); if (a > ba) { ba = a; best = g; }
  }
  return best;
}
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const regionLabel = r => r === ALL ? 'Monde' : r;
const modeLabel = d => d.mode === 'fiche' ? 'Quiz de fiche' : d.mode === 'relief' ? 'Reliefs et eaux' : d.mode === 'chiffres' ? 'Chiffres du monde'
  : d.mode?.startsWith('focus-') ? 'Focus ' + ({ 'focus-fr': 'France', 'focus-us': 'États-Unis', 'focus-tg': 'Togo' }[d.mode] || '') : (MODES.find(m => m[0] === d.mode) || [, ''])[1];

export function mount(el, api) {
  const { esc, S } = api;
  const saved = (() => { const h = api.history().filter(s => MODES.some(m => m[0] === s.details?.mode)); return h.length ? h[h.length - 1].details : {}; })();
  let mode = saved.mode || 'ou';
  let region = REGIONS.includes(saved.region) ? saved.region : (saved.region === 'Monde' ? ALL : 'Europe');
  let count = saved.count ?? 10;
  let terr = saved.terr ?? true;   // territoires dépendants et États non membres de l'ONU
  let fdir = saved.fdir || 'mix';   // sens du quiz des drapeaux
  const inPool = i => i.u || (terr && i.t);
  let data, queue, idx, ok, answered, selected, lastClick, svgSel, gSel, zoomer, path, waiting = false, VW = 960, VH = 520, anim = 0, timeouts = [];
  let atlasProp = null, targetIds = null;   // séance de l'atlas proposée par le coach
  const later = (fn, ms) => timeouts.push(setTimeout(fn, ms));

  function weightedPick(pool, n) {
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

  const seg = (name, items, cur) => `<div class="seg" role="group" aria-label="${name}" style="flex-wrap:wrap">${items.map(([k, l]) => `<button data-${name}="${k}" aria-pressed="${k === cur}">${l}</button>`).join('')}</div>`;

  function intro() {
    const hist = api.history().slice(-6).reverse();
    el.innerHTML = `
      <div class="spread" style="margin-bottom:8px"><button class="btn small" id="at-back">‹ Géographie</button><span class="small muted">🗺 Atlas politique</span></div>
      ${atlasProp ? bannerHTML(atlasProp, esc) : ''}
      <div class="card">
        <div style="display:grid;gap:14px">
          <div><div class="small muted" style="margin-bottom:6px">Exercice</div>${seg('mode', MODES, mode)}</div>
          <div id="fdir-box" ${mode === 'drap' ? '' : 'hidden'}><div class="small muted" style="margin-bottom:6px">Sens</div>${seg('fdir', FDIRS, fdir)}</div>
          <div><label class="small muted" for="reg">Zone</label>
            <select id="reg">${REGIONS.map(r => `<option ${r === region ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
          <div><div class="small muted" style="margin-bottom:6px">Nombre de questions</div>${seg('count', COUNTS, count)}
            <div class="tiny muted" id="cnt-info" style="margin-top:4px"></div></div>
          <label class="row small" style="gap:8px;flex-wrap:nowrap;align-items:flex-start"><input type="checkbox" id="terr" ${terr ? 'checked' : ''} style="margin-top:3px">
            <span>Inclure les territoires et l'outre-mer (La Réunion, Guadeloupe, Groenland, Nouvelle-Calédonie, Porto Rico, Canaries…) et les États non membres de l'ONU (Vatican, Palestine, Kosovo, Taïwan)</span></label>
          <div><button class="btn primary" id="go">Commencer</button></div>
        </div>
        <p class="tiny muted" style="margin-bottom:0">Touche un pays pour le sélectionner, puis « Valider » (ou touche-le deux fois de suite). Les pays que tu rates reviennent plus souvent. Pince ou molette pour zoomer, glisse pour te déplacer.</p>
      </div>
      ${hist.length ? `<h2>Dernières séances</h2><table class="hist"><tr><th>Date</th><th>Exercice</th><th>Zone</th><th>Score</th></tr>
        ${hist.map(s => `<tr><td>${esc(s.date)}</td><td>${esc(modeLabel(s.details))}</td><td>${esc(s.details.mode === 'fiche' ? (s.details.pays || '') : s.details.region ? regionLabel(s.details.region) : (s.details.cat || ''))}</td><td>${s.details.ok}/${s.details.n} · ${s.score} %</td></tr>`).join('')}</table>` : ''}
      <h2>Focus pays</h2>
      <div class="card"><div class="small muted" style="margin-bottom:8px">Régions, départements, États et grandes villes.</div>
        <div class="row" style="gap:8px"><button class="btn" data-focus="FR">France</button><button class="btn" data-focus="US">États-Unis</button><button class="btn" data-focus="TG">Togo</button></div></div>
      <h2>Tes points faibles</h2><div id="weak" class="small muted">—</div>`;
    const info = () => {
      if (!data) return;
      const n = poolFor().length;
      el.querySelector('#cnt-info').textContent = `${n} pays${terr ? ' et territoires' : ''} dans cette zone${count && count < n ? ` · ${count} questions tirées au sort` : ''}`;
    };
    el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode; el.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', x === b)); el.querySelector('#fdir-box').hidden = mode !== 'drap'; info(); });
    el.querySelectorAll('[data-fdir]').forEach(b => b.onclick = () => { fdir = b.dataset.fdir; el.querySelectorAll('[data-fdir]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
    el.querySelectorAll('[data-count]').forEach(b => b.onclick = () => { count = Number(b.dataset.count); el.querySelectorAll('[data-count]').forEach(x => x.setAttribute('aria-pressed', x === b)); info(); });
    el.querySelector('#reg').onchange = e => { region = e.target.value; info(); };
    el.querySelector('#terr').onchange = e => { terr = e.target.checked; info(); };
    el.querySelector('#go').onclick = () => { targetIds = null; start(); };
    if (atlasProp) {
      el.querySelector('#cb-go').onclick = () => { targetIds = atlasProp.preset.ids || null; start(); };
      el.querySelector('#cb-no').onclick = () => { atlasProp = null; intro(); };
    }
    el.querySelector('#at-back').onclick = () => window.mesaNav?.active() ? window.mesaNav.back() : hub();
    el.querySelectorAll('[data-focus]').forEach(b => b.onclick = () => mountCarto(el, api, focusConfig(b.dataset.focus), intro));
    loadData().then(d => {
      data = d; info();
      const st = S.geoStats();
      const weak = Object.entries(st).filter(([id, r]) => r.ko > 0 && !id.includes(':')).sort((a, b) => (b[1].ko - b[1].ok) - (a[1].ko - a[1].ok)).slice(0, 10);
      const w = el.querySelector('#weak');
      if (w) w.innerHTML = weak.length ? weak.map(([id, r]) => `${esc(d.info[id]?.n || id)} <span class="tiny">(${r.ok}✓ ${r.ko}✗)</span>`).join(' · ') : 'Pas encore de données.';
    }).catch(() => { const w = el.querySelector('#weak'); if (w) w.textContent = 'Carte indisponible.'; });
  }

  function poolFor() {
    return data.feats.filter(f => inPool(f.info) && (region === ALL || f.info.r === region)
      && (mode !== 'cap' || (f.info.c && f.info.c !== '—'))
      && (mode !== 'drap' || (f.info.i2 && data.flags[f.info.i2])));
  }

  let inEx = false;   // touche retour pendant une séance : retour au menu de l'atlas
  async function start() {
    if (!inEx && window.mesaNav?.active()) { window.mesaNav.push(() => { inEx = false; intro(); }); inEx = true; }
    data = await loadData();
    const pool = poolFor();
    const target = targetIds ? shuffle(pool.filter(f => targetIds.includes(String(f.id)))) : [];
    queue = target.length ? target : weightedPick(pool, count || pool.length); idx = 0; ok = 0;
    if (mode === 'cap' || mode === 'drap') return quizChoice(pool);
    el.innerHTML = `
      <div class="spread small" style="margin-bottom:6px"><span>Question <b id="qn">1</b> / ${queue.length}</span><span><b id="okn">0</b> juste(s)</span>
        <button class="btn small ghost" id="stop">Arrêter</button></div>
      <div class="q-banner" id="qb" aria-live="polite" style="padding-bottom:2px"></div>
      ${mode === 'ou' ? '<div id="fb" class="small" style="text-align:center;min-height:20px;margin-bottom:6px"></div>' : ''}
      <div class="map-wrap" id="mw"><svg id="map" role="img" aria-label="Carte du monde"></svg>
        <div class="map-tools"><button class="btn" id="zi" aria-label="Zoomer">+</button><button class="btn" id="zo" aria-label="Dézoomer">−</button><button class="btn" id="zr" aria-label="Recentrer">⤾</button></div>
        ${mode === 'ou' ? `<div class="map-validate"><button class="btn primary" id="val" disabled>Valider</button></div>` : ''}</div>
      <div id="choices" class="choices" style="margin-top:12px"></div>
      ${mode !== 'ou' ? '<div id="fb" class="small" style="text-align:center;min-height:22px;margin-top:8px"></div>' : ''}`;
    el.querySelector('#stop').onclick = () => (idx > 0 || answered ? end() : intro());
    drawMap(pool);
    el.querySelector('#val')?.addEventListener('click', () => { if (selected) validate(selected); });
    ask();
  }

  function drawMap(pool) {
    // carte plus haute sur téléphone : on cadre la zone en largeur et on montre ce qu'il y a autour
    const mw = el.querySelector('#mw');
    widen(mw);
    const wrapW = mw.clientWidth || 700;
    const W = 960;
    const portrait = wrapW < 700;
    // hauteur disponible : de la carte jusqu'à la barre d'onglets, en gardant une marge
    const tab = window.innerWidth < 900 ? 64 : 0;
    const avail = window.innerHeight - mw.getBoundingClientRect().top - tab - (mode === 'ou' ? 16 : 250) - 12;
    const targetH = portrait ? Math.max(260, Math.min(avail, wrapW * 1.5)) : Math.max(320, Math.min(avail, wrapW * 0.6));
    const H = Math.round(W * targetH / wrapW);
    const svg = el.querySelector('#map');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    VW = W; VH = H;
    const inRegion = new Set(pool.map(f => f.id));
    const fitFeats = region === ALL ? { type: 'Sphere' }
      : { type: 'FeatureCollection', features: data.feats.filter(f => f.info.r === region && f.id !== '643').map(mainPart) };
    const proj = geoNaturalEarth1().fitExtent([[12, 12], [W - 12, H - 12]], fitFeats);
    path = geoPath(proj);
    svgSel = select(svg);
    gSel = svgSel.append('g');
    gSel.append('path').attr('class', 'sea').attr('d', path({ type: 'Sphere' }));
    gSel.selectAll('path.land').data(data.feats).enter().append('path')
      .attr('class', d => 'land' + (inRegion.has(d.id) || mode === 'nom' ? '' : ' off'))
      .attr('data-id', d => d.id).attr('d', path)
      .on('click', (ev, d) => onMapClick(d));
    if (mode === 'ou') {
      const small = pool.filter(f => (f.info.a || 1e9) < 15000).sort((a, b) => (b.info.a || 0) - (a.info.a || 0));
      gSel.selectAll('circle.mini').data(small).enter().append('circle')
        .attr('class', 'land mini').attr('data-id', d => d.id).attr('data-r', window.innerWidth < 600 ? 2 : 3)
        .attr('cx', d => path.centroid(mainPart(d))[0]).attr('cy', d => path.centroid(mainPart(d))[1])
        .attr('r', 6).attr('vector-effect', 'non-scaling-stroke').style('fill-opacity', .55)
        .on('click', (ev, d) => onMapClick(d));
      // micro-États (Vatican, Monaco, Saint-Marin…) : zone de sélection invisible plus large autour du point
      gSel.selectAll('circle.hit').data(small.filter(f => (f.info.a || 1e9) < 1000)).enter().append('circle')
        .attr('class', 'hit').attr('data-r', 16)
        .attr('cx', d => path.centroid(mainPart(d))[0]).attr('cy', d => path.centroid(mainPart(d))[1])
        .style('fill', 'transparent').style('cursor', 'pointer')
        .on('click', (ev, d) => onMapClick(d));
      // deux voisins très proches (Saint-Martin français et néerlandais) : chaque zone de sélection
      // s'arrête à mi-chemin du point voisin, pour qu'aucune ne recouvre l'autre
      const pts = small.map(d => path.centroid(mainPart(d)));
      gSel.selectAll('circle.hit').each(function (d) {
        const [x, y] = path.centroid(mainPart(d));
        let m = Infinity; pts.forEach(([a, b]) => { const r = Math.hypot(a - x, b - y); if (r > 1e-6 && r < m) m = r; });
        if (m < Infinity) this.dataset.half = m / 2;
      });
    }
    // capitales : un petit point dans chaque pays (il ne gêne pas le toucher)
    loadCaps().then(caps => {
      if (!gSel?.node()?.isConnected) return;
      const dots = data.feats.filter(f => caps[f.id]).map(f => ({ id: f.id, xy: proj(caps[f.id]) })).filter(d => d.xy);
      gSel.selectAll('circle.capdot').data(dots).enter().append('circle')
        .attr('class', 'capdot').attr('data-cap', d => d.id).attr('data-r', window.innerWidth < 600 ? 1.2 : 1.6)
        .attr('cx', d => d.xy[0]).attr('cy', d => d.xy[1])
        .style('fill', 'var(--text, #222)').style('opacity', .7).style('pointer-events', 'none');
      sizeCircles();
    });
    zoomer = zoom().scaleExtent([1, 1000]).translateExtent([[-300, -300], [W + 300, H + 300]])
      .on('zoom', ev => { gSel.attr('transform', ev.transform); sizeCircles(ev.transform.k); });
    svgSel.call(zoomer).on('dblclick.zoom', null);
    sizeCircles(1);
    svgSel.on('click.next', () => { if (waiting) next(); });
    el.querySelector('#zi').onclick = () => svgSel.call(zoomer.scaleBy, 2);
    el.querySelector('#zo').onclick = () => svgSel.call(zoomer.scaleBy, 1 / 2);
    el.querySelector('#zr').onclick = () => svgSel.call(zoomer.transform, zoomIdentity);
  }

  // Sur ordinateur, la carte sort de la colonne de texte et occupe toute la largeur disponible
  function widen(mw) {
    if (window.innerWidth < 900) return;
    const tb = document.querySelector('.tabbar')?.getBoundingClientRect();
    const leftEdge = tb && tb.height > tb.width ? tb.right : 0;
    const room = document.documentElement.clientWidth - leftEdge - 32;
    const parent = mw.parentElement.getBoundingClientRect();
    // pas plus large que ce que la hauteur de l'écran permet d'afficher (planisphère ≈ 2 fois plus large que haut)
    const W = Math.min(room, 1600, Math.max(parent.width, (window.innerHeight - mw.getBoundingClientRect().top - (mode === 'ou' ? 30 : 260)) * 2.05));
    if (W <= parent.width) return;
    mw.style.width = W + 'px';
    mw.style.marginLeft = (leftEdge + 16 + (room - W) / 2 - parent.left) + 'px';
  }

  // rayon des points en pixels d'écran, quel que soit le zoom et la taille de la carte (data-r = pixels)
  const px = () => VW / (svgSel.node().getBoundingClientRect().width || VW);
  function sizeCircles(k = zoomTransform(svgSel.node()).k) { const f = px() / k; gSel.selectAll('circle').attr('r', function () { const r = (this.dataset.r || 6) * f; return this.dataset.half ? Math.max(Math.min(r, +this.dataset.half), 2 * f) : r; }); }
  const marks = sel => gSel.selectAll(sel);
  function setClass(id, cls, on = true) { marks(`[data-id="${CSS.escape(id)}"]`).classed(cls, on); }
  function clearMarks() { marks('.good,.bad,.target,.sel').classed('good', false).classed('bad', false).classed('target', false).classed('sel', false); }

  function ask() {
    answered = false; selected = null; lastClick = null; clearMarks();
    const f = queue[idx];
    el.querySelector('#qn').textContent = idx + 1;
    el.querySelector('#fb').innerHTML = '';
    const val = el.querySelector('#val'); if (val) { val.disabled = true; val.textContent = 'Valider'; }
    const choices = el.querySelector('#choices');
    if (mode === 'ou') {
      el.querySelector('#qb').textContent = `Où est : ${f.info.n} ?`;
      choices.innerHTML = '';
    } else {
      el.querySelector('#qb').textContent = 'Quel est ce pays ?';
      setClass(f.id, 'target');
      const pool = data.feats.filter(x => inPool(x.info) && x.id !== f.id && (x.info.r === f.info.r));
      const opts = shuffle([f, ...shuffle(pool.slice()).slice(0, 3)]);
      choices.innerHTML = opts.map(o => `<button class="btn choice" data-id="${o.id}">${esc(o.info.n)}</button>`).join('');
      choices.querySelectorAll('button').forEach(b => b.onclick = () => answer(b.dataset.id === f.id, b));
      if ((f.info.a || 1e9) < 15000) {
        const [x, y] = path.centroid(mainPart(f));
        gSel.append('circle').attr('class', 'land target tmp').attr('cx', x).attr('cy', y).attr('data-r', window.innerWidth < 600 ? 3 : 4).attr('data-id', f.id).style('stroke-width', '1px');
        sizeCircles();
      }
    }
  }

  // 1er clic : sélection ; 2e clic sur le même pays (moins de 0,6 s) ou bouton « Valider » : réponse
  function onMapClick(d) {
    if (waiting || mode !== 'ou' || answered) return;
    const t = Date.now();
    if (selected && selected.id === d.id && lastClick && t - lastClick < 600) { validate(d); return; }
    if (selected) setClass(selected.id, 'sel', false);
    selected = d; lastClick = t;
    setClass(d.id, 'sel');
    const val = el.querySelector('#val'); val.disabled = false; val.textContent = 'Valider ce pays';
  }

  function validate(d) {
    if (answered) return;
    const f = queue[idx], good = d.id === f.id;
    setClass(d.id, 'sel', false);
    if (!good) setClass(d.id, 'bad');
    el.querySelector('#val').disabled = true;
    answer(good, null, d);
  }

  function answer(good, btn, clicked) {
    if (answered) return; answered = true;
    const f = queue[idx];
    S.geoMark(f.id, good);
    if (good) ok++;
    el.querySelector('#okn').textContent = ok;
    setClass(f.id, good ? 'good' : 'target');
    const fb = el.querySelector('#fb');
    if (mode === 'ou') fb.innerHTML = good ? `<span class="feedback-ok">Bien vu, ${esc(f.info.n)}.</span>`
      : `<span class="feedback-ko">Tu as choisi ${esc(clicked?.info?.n || 'la mer')}. ${esc(f.info.n)} est en bleu.</span>`;
    else {
      el.querySelectorAll('.choice').forEach(b => { if (b.dataset.id === f.id) b.classList.add('ok'); });
      if (!good && btn) btn.classList.add('ko');
      fb.innerHTML = good ? `<span class="feedback-ok">Exact.</span>` : `<span class="feedback-ko">C'était ${esc(f.info.n)}.</span>`;
    }
    showFiche(f, good);
  }

  // --- après chaque réponse : zoom sur le bon pays et fiche d'identité ; le clic suivant passe à la question suivante
  function animateTo(view, ms = 650) {
    cancelAnimationFrame(anim);
    const t = zoomTransform(svgSel.node());
    const from = [(VW / 2 - t.x) / t.k, (VH / 2 - t.y) / t.k, VW / t.k];
    const interp = interpolateZoom(from, view);
    const dur = Math.max(250, Math.min(ms, interp.duration * 0.5));
    const t0 = performance.now();
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const [x, y, w] = interp(e), k = VW / w;
      svgSel.call(zoomer.transform, zoomIdentity.translate(VW / 2 - x * k, VH / 2 - y * k).scale(k));
      if (p < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  function showFiche(f, good) {
    // activé juste après : le clic qui vient de répondre ne doit pas déjà passer à la suite
    setTimeout(() => { waiting = true; }, 60);
    // la capitale du pays est mise en évidence
    gSel.selectAll(`circle.capdot[data-cap="${CSS.escape(String(f.id))}"]`).classed('cap-on', true).attr('data-r', 3.5).style('opacity', 1).style('fill', '#d35400');
    sizeCircles();
    const [[x0, y0], [x1, y1]] = path.bounds(mainPart(f));
    const w = Math.min(VW * 1.2, Math.max(VW / 16, (x1 - x0) * 2.6, (y1 - y0) * 2.6 * VW / VH));
    // le pays apparaît dans la moitié haute, la fiche occupe le bas
    animateTo([(x0 + x1) / 2, (y0 + y1) / 2 + (w * VH / VW) * 0.2, w]);
    const i = f.info;
    const val = el.querySelector('.map-validate'); if (val) val.style.display = 'none';
    el.querySelector('#mw').insertAdjacentHTML('beforeend', `<div class="fiche ${good ? 'good' : 'bad'}" id="fiche" role="dialog" aria-label="Fiche ${esc(i.n)}">
      <div class="fiche-top">${i.i2 && data.flags[i.i2] ? `<img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.flags[i.i2])}" alt="Drapeau : ${esc(i.n)}" class="flag">` : ''}
        <button class="btn small" id="say" aria-label="Écouter la prononciation">🔊</button></div>
      <div class="fiche-name">${esc(i.n)}</div>
      <dl>
        ${i.st ? `<dt>Statut</dt><dd>${esc(i.st)}</dd>` : ''}
        ${i.c && i.c !== '—' ? `<dt>${i.om ? 'Chef-lieu' : 'Capitale'}</dt><dd>${esc(i.c)}${i.c2 ? `<div class="tiny muted">${esc(i.c2)}</div>` : ''}</dd>` : ''}
        ${i.p ? `<dt>Population</dt><dd>${i.pa ? '≈ ' : ''}${nf.format(i.p)}${i.py ? ` <span class="tiny muted">(${i.py})</span>` : ''}</dd>` : ''}
        ${i.a ? `<dt>Superficie</dt><dd>${nf.format(i.a)} km²</dd>` : ''}
        ${i.cur?.length ? `<dt>Monnaie</dt><dd>${i.cur.map(c => `${esc(curName(c))} (${esc(c)})`).join(', ')}</dd>` : ''}
        <dt>Continent</dt><dd>${esc(i.r)}</dd>
      </dl>
      <div class="tiny muted fiche-next">Touche la carte ou la fiche pour continuer</div></div>`);
    const fiche = el.querySelector('#fiche');
    fiche.addEventListener('click', e => { e.stopPropagation(); next(); });
    el.querySelector('#say').addEventListener('click', e => { e.stopPropagation(); speak(`${i.n}. ${i.om ? 'Chef-lieu' : 'Capitale'} : ${i.c || 'aucune'}.`); });
    hasFiche(i.i2).then(ok => {
      if (!ok || !fiche.isConnected) return;
      fiche.querySelector('.fiche-top').insertAdjacentHTML('beforeend', '<button class="btn small" id="full">📖 Fiche complète</button>');
      fiche.querySelector('#full').addEventListener('click', e => { e.stopPropagation(); openOverlay(i.i2.toUpperCase(), api); });
    });
    if (mode === 'nom') {
      el.querySelector('#choices').insertAdjacentHTML('beforeend', '<button class="btn primary" id="nxt">Suivant</button>');
      el.querySelector('#nxt').onclick = next;
    }
  }

  function next() {
    if (!waiting) return;
    waiting = false;
    el.querySelector('#fiche')?.remove();
    const val = el.querySelector('.map-validate'); if (val) val.style.display = '';
    gSel.selectAll('circle.tmp').remove();
    gSel.selectAll('circle.cap-on').classed('cap-on', false).attr('data-r', window.innerWidth < 600 ? 1.2 : 1.6).style('opacity', .7).style('fill', 'var(--text, #222)');
    idx++;
    if (idx >= queue.length) { end(); return; }
    animateTo([VW / 2, VH / 2, VW], 450);
    ask();
  }

  // Capitales et drapeaux : 4 choix ; après la réponse, chaque choix affiche sa correspondance,
  // et l'on passe à la question suivante d'un clic (pour apprendre aussi les autres réponses)
  const flagImg = (i, cls = 'qflag') => `<img class="${cls}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.flags[i.i2])}" alt="" style="${{ qflag: 'height:120px;max-width:100%;border:1px solid var(--line);border-radius:6px;display:block;margin:6px auto 2px', mflag: 'height:24px;border:1px solid var(--line);border-radius:3px;display:block;margin:2px auto 0' }[cls] || 'width:100%;aspect-ratio:3/2;object-fit:contain;display:block'}">`;
  function quizChoice(pool) {
    const others = f => {
      let cand = pool.filter(x => x.id !== f.id);
      if (cand.length < 3) cand = data.feats.filter(x => x.id !== f.id && inPool(x.info) && (mode !== 'drap' || (x.info.i2 && data.flags[x.info.i2])) && (mode !== 'cap' || (x.info.c && x.info.c !== '—')));
      return shuffle(cand.slice()).slice(0, 3);
    };
    const qs = queue.map(f => {
      const opts = shuffle([f, ...others(f)]);
      if (mode === 'cap') {
        const reverse = Math.random() < 0.4;
        return reverse ? { f, kind: 'c2n', q: `${esc(f.info.c)} est la capitale de…`, opts }
          : { f, kind: 'n2c', q: `Quelle est la capitale de : ${esc(f.info.n)} ?`, opts };
      }
      const k = fdir === 'mix' ? (Math.random() < 0.5 ? 'f2n' : 'n2f') : fdir;
      return k === 'f2n' ? { f, kind: 'f2n', q: `À quel pays appartient ce drapeau ?${flagImg(f.info)}`, opts }
        : { f, kind: 'n2f', q: `Quel est le drapeau de : ${esc(f.info.n)} ?`, opts };
    });
    const label = (it, o) => it.kind === 'n2c' ? esc(o.info.c) : it.kind === 'n2f' ? flagImg(o.info, 'oflag') : esc(o.info.n);
    // correspondance affichée après la réponse
    const match = (it, o) => it.kind === 'n2c' ? esc(o.info.n) : it.kind === 'c2n' ? esc(o.info.c) : it.kind === 'n2f' ? esc(o.info.n) : flagImg(o.info, 'mflag');
    const show = () => {
      const it = qs[idx]; answered = false; waiting = false;
      const grid = it.kind === 'n2f' ? 'grid-template-columns:repeat(2,1fr)' : '';
      el.innerHTML = `<div class="spread small" style="margin-bottom:6px"><span>Question ${idx + 1} / ${qs.length}</span><span>${ok} juste(s)</span><button class="btn small ghost" id="stop">Arrêter</button></div>
        <div class="q-banner">${it.q}</div>
        <div class="choices" style="${grid}">${it.opts.map(o => `<button class="btn choice" data-id="${o.id}" style="flex-direction:column;gap:4px;${it.kind === 'n2f' ? 'padding:8px' : ''}"><span>${label(it, o)}</span><span class="tiny muted" data-match></span></button>`).join('')}</div>
        <div id="fb" class="small" style="text-align:center;min-height:22px;margin-top:10px"></div>
        <div id="nx" style="text-align:center"></div>`;
      el.querySelector('#stop').onclick = () => (idx > 0 || answered ? end() : intro());
      el.querySelectorAll('.choice').forEach(b => b.onclick = () => {
        if (answered) { next2(); return; }
        answered = true;
        const good = b.dataset.id === it.f.id;
        S.geoMark(it.f.id, good); if (good) ok++;
        el.querySelectorAll('.choice').forEach(x => {
          const o = it.opts.find(y => y.id === x.dataset.id);
          if (x.dataset.id === it.f.id) x.classList.add('ok');
          const m = match(it, o); if (m) x.querySelector('[data-match]').innerHTML = (it.kind === 'n2f' || it.kind === 'f2n' ? '' : '→ ') + m;
        });
        if (!good) b.classList.add('ko');
        const right = it.kind === 'n2c' ? `${esc(it.f.info.n)} → ${esc(it.f.info.c)}` : esc(it.f.info.n);
        el.querySelector('#fb').innerHTML = (good ? '<span class="feedback-ok">Exact.</span>' : `<span class="feedback-ko">C'était : ${right}</span>`)
          + (it.f.info.c2 && mode === 'cap' ? `<div class="tiny muted">${esc(it.f.info.c2)}</div>` : '');
        el.querySelector('#nx').innerHTML = `<button class="btn primary" id="nx-go" style="margin-top:8px">${idx + 1 < qs.length ? 'Question suivante' : 'Voir le résultat'}</button>`;
        el.querySelector('#nx-go').onclick = next2;
        el.querySelector('#nx-go').focus({ preventScroll: true });
      });
    };
    const next2 = () => { idx++; idx < qs.length ? show() : end(); };
    show();
  }

  function end() {
    timeouts.forEach(clearTimeout); timeouts = [];
    waiting = false;
    const n = Math.min(queue.length, idx + (answered && idx < queue.length ? 1 : 0));
    if (!n) { intro(); return; }
    const pct = Math.round(100 * ok / n);
    api.save(pct, '%', { mode, region, ok, n, count, terr, total: queue.length, ...(mode === 'drap' ? { fdir } : {}), ...(targetIds ? { cible: atlasProp?.kind || 1 } : {}) });
    el.innerHTML = `<div class="card" style="text-align:center;border-color:var(--ok)">
      <h3>${ok} / ${n} · ${pct} %</h3>
      <p class="small muted">${n < queue.length ? `Séance arrêtée après ${n} questions sur ${queue.length}. ` : ''}${pct === 100 ? 'Sans faute. Passe à une autre zone ou un autre exercice.' : 'Les pays manqués reviendront plus souvent.'}</p>
      <button class="btn primary" id="again">Rejouer</button> <button class="btn" id="menu">Changer d'exercice</button></div>`;
    el.querySelector('#again').onclick = start;
    el.querySelector('#menu').onclick = intro;
  }

  // Accueil de la Géographie : quatre espaces
  async function hub() {
    const st = api.history();
    const last = k => { const h = st.filter(k).slice(-1)[0]; return h ? `Dernière séance : ${h.score} % le ${h.date.split('-').reverse().slice(0, 2).join('/')}` : ''; };
    coachCSS();
    el.innerHTML = `
      <div id="geo-coach"></div>
      <div class="geo-hub">
        <button class="geo-tile" data-go="fiches"><span class="ico">📖</span><b>Fiches pays</b><span class="small muted">Identité, histoire, politique, économie, culture… pays par pays</span><span class="tiny muted" id="hub-fiches"></span></button>
        <button class="geo-tile" data-go="atlas"><span class="ico">🗺</span><b>Atlas politique</b><span class="small muted">Pays, capitales, drapeaux · focus France, États-Unis, Togo</span><span class="tiny muted">${last(s => MODES.some(m => m[0] === s.details?.mode) || s.details?.mode?.startsWith('focus-'))}</span></button>
        <button class="geo-tile" data-go="reliefs"><span class="ico">⛰</span><b>Reliefs et étendues d'eau</b><span class="small muted">Océans, mers, fleuves, lacs, montagnes, déserts, fosses océaniques</span><span class="tiny muted">${last(s => s.details?.mode === 'relief')}</span></button>
        <button class="geo-tile" data-go="chiffres"><span class="ico">📊</span><b>Chiffres du monde</b><span class="small muted">Population, économie, climat, géographie : les ordres de grandeur</span><span class="tiny muted">${last(s => s.details?.mode === 'chiffres')}</span></button>
      </div>`;
    if (!document.getElementById('geo-hub-css')) document.head.insertAdjacentHTML('beforeend', `<style id="geo-hub-css">
      .geo-hub{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
      .geo-tile{display:flex;flex-direction:column;gap:4px;align-items:flex-start;text-align:left;padding:16px;border:1px solid var(--line);border-radius:16px;background:var(--card);font:inherit;color:inherit;cursor:pointer;min-height:150px}
      .geo-tile:hover{border-color:var(--accent)}.geo-tile .ico{font-size:30px;line-height:1;margin-bottom:6px}.geo-tile b{font-size:17px}</style>`);
    const go = { fiches: () => mountLibrary(el, api, hub), atlas: () => { window.mesaNav?.push(hub); intro(); }, reliefs: () => mountCarto(el, api, reliefConfig, hub), chiffres: () => mountChiffres(el, api, hub) };
    el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go[b.dataset.go]());
    coachFor('geo', S).then(props => {
      const box = el.querySelector('#geo-coach'); if (!box) return;
      const three = pickThree(props);
      box.innerHTML = coachHTML(three, esc);
      box.querySelectorAll('[data-coach]').forEach(b => b.onclick = () => apply(three[b.dataset.coach]));
    });
    loadIndex().then(ix => {
      const all = Object.keys(ix.pays || {}), lus = all.filter(c => S.getMap('paysLu', c, null)).length;
      const e = el.querySelector('#hub-fiches'); if (e) e.textContent = `${lus} lue${lus > 1 ? 's' : ''} · ${all.length} disponible${all.length > 1 ? 's' : ''}`;
    });
  }

  // ouvre l'espace concerné, avec la séance proposée prête à lancer
  function apply(p) {
    const q = p.preset;
    if (q.space === 'fiches') return openFiche(el, q.open, api, () => mountLibrary(el, api, hub));
    if (q.space === 'reliefs') return mountCarto(el, api, { ...reliefConfig, preset: p }, hub);
    if (q.space === 'focus') return mountCarto(el, api, { ...focusConfig(q.code), preset: p }, hub);
    if (q.space === 'chiffres') return mountChiffres(el, api, hub, p);
    atlasProp = p;
    if (q.mode) mode = q.mode;
    if (q.region) region = REGIONS.includes(q.region) ? q.region : ALL;
    if (q.count != null) count = q.count;
    window.mesaNav?.push(hub); intro();
  }

  if (api.preset) apply(api.preset); else hub();
  return () => { timeouts.forEach(clearTimeout); cancelAnimationFrame(anim); try { speechSynthesis.cancel(); } catch { } };
}
