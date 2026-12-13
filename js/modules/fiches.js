// Fiches pays (Géographie) : bibliothèque avec carte, lecture d'une fiche, quiz, cartes de révision.
// Les fiches sont des données publiques publiées dans le dossier pays/ du dépôt (une par pays, code ISO2).
// Ce que l'utilisateur en fait (fiches lues, scores) est enregistré, chiffré, dans l'appareil.
import { geoNaturalEarth1, geoPath, zoom, zoomIdentity, select } from '../../vendor/geo.js';
import { loadWorld } from '../geodata.js';

export const SECTIONS = [
  ['identite', "Fiche d'identité"], ['geo', 'Géographie et climat'], ['histoire', 'Histoire'],
  ['politique', 'Politique et institutions'], ['economie', 'Économie'], ['societe', 'Population et société'],
  ['culture', 'Culture et traditions'], ['lieux', 'Lieux incontournables'], ['defis', 'Les principaux défis'],
  ['essentiel', "L'essentiel en 30 secondes"],
];
const REGIONS = ['Tous', 'Europe', 'Afrique', 'Asie', 'Amérique du Nord et centrale', 'Amérique du Sud', 'Océanie'];

const fetchJSON = url => fetch(url, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
let indexCache = null, indexAt = 0;
export async function loadIndex() {
  if (indexCache && Date.now() - indexAt < 10 * 60e3) return indexCache;
  try { indexCache = await fetchJSON('pays/index.json'); indexAt = Date.now(); }
  catch { indexCache = indexCache || { pays: {} }; }
  return indexCache;
}
const loadFiche = code => fetchJSON(`pays/${code}.json`);
export async function hasFiche(i2) { if (!i2) return false; const ix = await loadIndex(); return !!ix.pays?.[i2.toUpperCase()]; }

const lu = (S, code) => S.getMap('paysLu', code, null);

// Mise en forme minimale : paragraphes, listes « - », **gras**
function md(text, esc) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  return String(text || '').split(/\n{2,}/).map(block => {
    const lines = block.split('\n').filter(l => l.trim());
    if (lines.length && lines.every(l => /^\s*[-•]\s+/.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}
const table = (rows, esc) => rows?.length ? `<table class="fp-tab">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : '';

function css() {
  if (document.getElementById('fp-css')) return;
  document.head.insertAdjacentHTML('beforeend', `<style id="fp-css">
    .fp-head{display:flex;gap:14px;align-items:center;margin-bottom:6px}.fp-head img{height:54px;border:1px solid var(--line);border-radius:4px}
    .fp-head h2{margin:0;font-size:24px}.fp-toc{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 4px}
    .fp-toc a{font-size:12px;padding:3px 9px;border-radius:999px;background:var(--accent-bg);color:var(--accent);text-decoration:none}
    .fp-sec{scroll-margin-top:12px}.fp-sec h3{margin:18px 0 6px;font-size:17px;color:var(--proj)}
    .fp-sec p{margin:0 0 9px;line-height:1.6}.fp-sec ul{margin:0 0 9px;padding-left:20px;line-height:1.55}.fp-sec li{margin-bottom:4px}
    .fp-ess{background:var(--accent-bg);border-radius:12px;padding:12px 14px}.fp-ess h3{margin-top:0}
    .fp-tab{border-collapse:collapse;width:100%;font-size:14px;margin:4px 0 10px}.fp-tab th{text-align:left;font-weight:400;color:var(--muted);padding:4px 10px 4px 0;vertical-align:top;width:42%}
    .fp-tab td{padding:4px 0;font-weight:500}.fp-tab tr+tr{border-top:1px solid var(--line)}
    .fp-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:6px}
    .fp-item{display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid var(--line);border-radius:10px;background:var(--card);cursor:pointer;text-align:left;font:inherit;color:inherit}
    .fp-item[disabled]{opacity:.45;cursor:default}.fp-item .st{margin-left:auto;font-size:12px}
    .map-wrap path.land.fp-dispo{fill:color-mix(in srgb,var(--accent) 45%,var(--card))}.map-wrap path.land.fp-lu{fill:var(--ok)}
    .fp-q{margin-bottom:14px}.fp-q .choices{margin-top:6px}
  </style>`);
}

// ---------------------------------------------------------------- bibliothèque
export function mountLibrary(el, api, back) {
  const { esc, S } = api; css();
  const nav = window.mesaNav?.active() ? window.mesaNav : null;
  nav?.push(back);
  const goBack = () => nav ? nav.back() : back();
  let region = 'Tous', q = '', data = null, idx = null;

  async function draw() {
    [data, idx] = await Promise.all([loadWorld(), loadIndex()]);
    const dispo = idx.pays || {};
    // les 197 pays (membres de l'ONU + Vatican, Palestine, Kosovo, Taïwan) ; territoires exclus
    const all = data.feats.filter(f => (f.info.u || ['VA', 'PS', 'XK', 'TW'].includes((f.info.i2 || '').toUpperCase())) && f.info.i2)
      .map(f => ({ f, code: f.info.i2.toUpperCase() })).sort((a, b) => a.f.info.n.localeCompare(b.f.info.n, 'fr'));
    const nLu = all.filter(x => dispo[x.code] && lu(S, x.code)).length, nDispo = all.filter(x => dispo[x.code]).length;
    el.innerHTML = `
      <div class="spread" style="margin-bottom:8px"><button class="btn small" id="fp-back">‹ Géographie</button>
        <span class="small muted">${nLu} lue${nLu > 1 ? 's' : ''} · ${nDispo} disponible${nDispo > 1 ? 's' : ''} sur ${all.length}</span></div>
      <div class="progress" style="margin-bottom:10px"><span style="width:${Math.round(100 * nLu / all.length)}%;background:var(--ok)"></span></div>
      <div class="map-wrap" id="fp-mw"><svg id="fp-map" role="img" aria-label="Carte des fiches pays"></svg>
        <div class="map-tools"><button class="btn" id="zi" aria-label="Zoomer">+</button><button class="btn" id="zo" aria-label="Dézoomer">−</button><button class="btn" id="zr" aria-label="Recentrer">⤾</button></div></div>
      <p class="tiny muted">Touche un pays pour ouvrir sa fiche. Bleu : fiche disponible · vert : fiche lue. Les fiches arrivent par lots chaque nuit.</p>
      <div class="row" style="gap:8px;margin:8px 0 10px"><input type="text" id="fp-q" placeholder="Chercher un pays" value="${esc(q)}" style="flex:1;min-width:160px" aria-label="Chercher un pays">
        <select id="fp-reg" style="width:auto">${REGIONS.map(r => `<option ${r === region ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      <div class="fp-list" id="fp-list"></div>`;
    el.querySelector('#fp-back').onclick = goBack;
    const list = () => {
      const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      const items = all.filter(x => (region === 'Tous' || x.f.info.r === region) && (!q || norm(x.f.info.n).includes(norm(q))))
        .sort((a, b) => (!!dispo[b.code] - !!dispo[a.code]) || a.f.info.n.localeCompare(b.f.info.n, 'fr'));
      el.querySelector('#fp-list').innerHTML = items.map(x => {
        const l = lu(S, x.code), d = dispo[x.code];
        return `<button class="fp-item" data-code="${x.code}" ${d ? '' : 'disabled'}>${esc(x.f.info.n)}
          <span class="st ${l ? 'feedback-ok' : 'muted'}">${l ? '✓ lue' : d ? 'à lire' : 'bientôt'}</span></button>`;
      }).join('') || '<p class="small muted">Aucun pays.</p>';
      el.querySelectorAll('.fp-item[data-code]').forEach(b => b.onclick = () => open(b.dataset.code));
    };
    el.querySelector('#fp-q').oninput = e => { q = e.target.value; list(); };
    el.querySelector('#fp-reg').onchange = e => { region = e.target.value; list(); };
    list();
    // carte
    const svg = el.querySelector('#fp-map'), W = 960, H = 500;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const path = geoPath(geoNaturalEarth1().fitExtent([[8, 8], [W - 8, H - 8]], { type: 'Sphere' }));
    const ns = 'http://www.w3.org/2000/svg', g = document.createElementNS(ns, 'g'); svg.appendChild(g);
    const p = (d, cls) => { const e = document.createElementNS(ns, 'path'); e.setAttribute('d', d || ''); e.setAttribute('class', cls); g.appendChild(e); return e; };
    p(path({ type: 'Sphere' }), 'sea');
    for (const f of data.feats) {
      const code = (f.info.i2 || '').toUpperCase(), d = dispo[code];
      const e = p(path(f), 'land' + (d ? (lu(S, code) ? ' fp-lu' : ' fp-dispo') : ''));
      const t = document.createElementNS(ns, 'title'); t.textContent = f.info.n + (d ? '' : ' · fiche à venir'); e.appendChild(t);
      if (d) e.addEventListener('click', () => open(code));
    }
    const sel = select(svg), zm = zoom().scaleExtent([1, 60]).translateExtent([[-200, -200], [W + 200, H + 200]]).on('zoom', ev => g.setAttribute('transform', ev.transform));
    sel.call(zm).on('dblclick.zoom', null);
    el.querySelector('#zi').onclick = () => sel.call(zm.scaleBy, 2);
    el.querySelector('#zo').onclick = () => sel.call(zm.scaleBy, .5);
    el.querySelector('#zr').onclick = () => sel.call(zm.transform, zoomIdentity);
  }
  const open = code => showFiche(el, code, api, () => { draw(); });
  draw().catch(() => { el.innerHTML = '<p class="muted">Fiches indisponibles (pas de réseau ?). Réessaie plus tard.</p><button class="btn" id="fp-back">‹ Géographie</button>'; el.querySelector('#fp-back').onclick = goBack; });
}

// ---------------------------------------------------------------- une fiche
export async function showFiche(el, code, api, back) {
  const { esc, S, toast } = api; css();
  const nav = window.mesaNav?.active() ? window.mesaNav : null;
  nav?.push(back);
  const goBack = () => nav ? nav.back() : back();
  el.innerHTML = '<p class="muted">Chargement de la fiche…</p>';
  let f, world;
  try { [f, world] = await Promise.all([loadFiche(code), loadWorld().catch(() => null)]); }
  catch { el.innerHTML = '<p class="muted">Fiche indisponible (pas de réseau ?).</p><button class="btn" id="fp-back">‹ Retour</button>'; el.querySelector('#fp-back').onclick = goBack; return; }
  const flag = world?.flags?.[code.toLowerCase()];
  const s = f.sections || {};
  const sec = ([id, title]) => {
    if (!s[id] && !(id === 'identite' && f.identite) && !(id === 'economie' && f.chiffres)) return '';
    const body = (id === 'identite' ? table(f.identite, esc) : '') + md(s[id], esc) + (id === 'economie' ? table(f.chiffres, esc) : '');
    return `<section class="fp-sec ${id === 'essentiel' ? 'fp-ess' : ''}" id="fp-${id}"><h3>${esc(title)}</h3>${body}</section>`;
  };
  const render = () => {
    const l = lu(S, code);
    el.innerHTML = `
      <div class="spread" style="margin-bottom:10px"><button class="btn small" id="fp-back">‹ Fiches</button>
        <span class="tiny muted">Mise à jour : ${esc((f.maj || '').split('-').reverse().join('/'))}</span></div>
      <div class="fp-head">${flag ? `<img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(flag)}" alt="Drapeau : ${esc(f.nom)}">` : ''}<h2>${esc(f.nom)}</h2></div>
      <nav class="fp-toc" aria-label="Rubriques">${SECTIONS.map(([id, t]) => `<a href="#" data-go="${id}">${esc(t)}</a>`).join('')}${f.quiz?.length ? '<a href="#" data-go="quiz">Quiz</a>' : ''}</nav>
      ${SECTIONS.map(sec).join('')}
      ${f.sources?.length ? `<details class="small" style="margin-top:14px"><summary class="muted">Sources</summary><ul>${f.sources.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a></li>`).join('')}</ul></details>` : ''}
      <div class="card" style="margin-top:16px;display:grid;gap:8px">
        <div class="row" style="gap:8px"><button class="btn ${l ? '' : 'primary'}" id="fp-lu">${l ? `✓ Lue le ${esc(l.date.split('-').reverse().join('/'))}` : "J'ai lu cette fiche"}</button>
          ${f.quiz?.length ? '<button class="btn" id="fp-quiz">Faire le quiz</button>' : ''}</div>
        <div class="tiny muted">${l ? 'Touche à nouveau pour la remettre « à lire ».' : `Marquer la fiche comme lue ajoute ${f.cartes?.length || 0} carte${(f.cartes?.length || 0) > 1 ? 's' : ''} au paquet « Fiches pays » des Cartes de révision.`}</div>
      </div>
      <div id="fp-qz"></div>`;
    el.querySelector('#fp-back').onclick = goBack;
    el.querySelectorAll('[data-go]').forEach(a => a.onclick = e => {
      e.preventDefault();
      if (a.dataset.go === 'quiz') { quiz(); return; }
      el.querySelector('#fp-' + a.dataset.go)?.scrollIntoView({ behavior: 'smooth' });
    });
    el.querySelector('#fp-lu').onclick = () => {
      if (lu(S, code)) { S.setMap('paysLu', code, null); toast('Fiche remise « à lire »'); render(); return; }
      S.setMap('paysLu', code, { date: S.isoDate(new Date()) });
      (f.cartes || []).forEach((c, i) => {
        const id = `pays-${code}-${i + 1}`;
        if (!S.get().cards.find(x => x.id === id && !x.deleted)) S.upsert('cards', { id, deck: 'pays', front: c.f, back: c.b, hint: f.nom });
      });
      toast(f.cartes?.length ? `Fiche lue · ${f.cartes.length} cartes ajoutées` : 'Fiche lue'); render();
    };
    el.querySelector('#fp-quiz')?.addEventListener('click', quiz);
    (api.scrollRoot || window).scrollTo({ top: 0 });
  };

  function quiz() {
    const box = el.querySelector('#fp-qz'), qs = f.quiz || [];
    let done = 0, ok = 0;
    box.innerHTML = `<h3 style="margin-top:18px">Quiz · ${esc(f.nom)}</h3>` + qs.map((q, i) => `<div class="fp-q card" data-q="${i}">
      <div><b>${i + 1}.</b> ${esc(q.q)}</div>
      <div class="choices">${q.a.map((a, j) => `<button class="btn choice" data-a="${j}">${esc(a)}</button>`).join('')}</div>
      <div class="small" data-x style="margin-top:6px"></div></div>`).join('') + '<div id="fp-res" style="text-align:center"></div>';
    box.querySelectorAll('.fp-q').forEach(card => {
      const q = qs[card.dataset.q];
      card.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
        if (card.dataset.done) return; card.dataset.done = 1;
        const good = Number(b.dataset.a) === q.c; if (good) ok++; done++;
        card.querySelectorAll('[data-a]').forEach(x => { if (Number(x.dataset.a) === q.c) x.classList.add('ok'); });
        if (!good) b.classList.add('ko');
        card.querySelector('[data-x]').innerHTML = `<span class="${good ? 'feedback-ok' : 'feedback-ko'}">${good ? 'Exact.' : 'Non.'}</span> ${esc(q.x || '')}`;
        if (done === qs.length) {
          const pct = Math.round(100 * ok / qs.length);
          api.save(pct, '%', { mode: 'fiche', pays: code, ok, n: qs.length });
          box.querySelector('#fp-res').innerHTML = `<div class="card" style="border-color:var(--ok)"><b>${ok} / ${qs.length} · ${pct} %</b>
            <div class="small muted">Score enregistré dans les statistiques de Géographie.</div></div>`;
        }
      });
    });
    box.scrollIntoView({ behavior: 'smooth' });
  }
  render();
}

// Fiche ouverte par-dessus un exercice en cours (sans l'interrompre)
export function openOverlay(code, api) {
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:60;background:var(--bg);overflow:auto;padding:16px 16px 90px';
  const inner = document.createElement('div'); inner.style.cssText = 'max-width:760px;margin:0 auto';
  ov.appendChild(inner); document.body.appendChild(ov);
  const y = window.scrollY, close = () => { ov.remove(); window.scrollTo({ top: y }); };
  showFiche(inner, code, { ...api, scrollRoot: ov }, close);
}
