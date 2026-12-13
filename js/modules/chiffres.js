// Chiffres du monde (Géographie) : chiffres clés sur l'état du monde, par thème, avec quiz et cartes de révision.
// Données publiques : data/chiffres.json (valeur, année, source, lien, et trois leurres pour le quiz).
import { bannerHTML, coachCSS } from '../coach.js';
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function css() {
  if (document.getElementById('ch-css')) return;
  document.head.insertAdjacentHTML('beforeend', `<style id="ch-css">
    .ch-cats{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}
    .ch-cat{padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--card);text-align:left;font:inherit;color:inherit;cursor:pointer}
    .ch-cat b{display:block;margin-bottom:2px}
    .ch-list{display:grid;gap:8px}
    .ch-item{padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--card)}
    .ch-item .v{font-size:20px;font-weight:600;color:var(--proj);margin:2px 0}
    .ch-item .src{font-size:12px;color:var(--muted)}
  </style>`);
}

export function mountChiffres(el, api, back, prop = null) {
  const { esc, S, toast } = api; css();
  const nav = window.mesaNav?.active() ? window.mesaNav : null;
  nav?.push(back);
  const goBack = () => nav ? nav.back() : back();
  let data;

  async function home() {
    el.innerHTML = '<p class="muted">Chargement…</p>';
    try { data = data || await fetch('data/chiffres.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.json(); }); }
    catch { el.innerHTML = `<div class="spread" style="margin-bottom:8px"><button class="btn small" id="ch-back">‹ Géographie</button></div><p class="muted">Les chiffres du monde arrivent bientôt (ou pas de réseau).</p>`; el.querySelector('#ch-back').onclick = goBack; return; }
    const n = cat => data.items.filter(i => !cat || i.cat === cat).length;
    el.innerHTML = `
      <div class="spread" style="margin-bottom:8px"><button class="btn small" id="ch-back">‹ Géographie</button><span class="tiny muted">${data.items.length} chiffres · mis à jour le ${esc((data.maj || '').split('-').reverse().join('/'))}</span></div>
      ${prop ? bannerHTML(prop, esc) : ''}
      <div class="ch-cats">${data.cats.map(([k, l]) => `<button class="ch-cat" data-cat="${k}"><b>${esc(l)}</b><span class="small muted">${n(k)} chiffres</span></button>`).join('')}
        <button class="ch-cat" data-cat=""><b>Tous les chiffres</b><span class="small muted">${n()} chiffres</span></button></div>
      <div class="card" style="margin-top:12px"><b>Quiz des ordres de grandeur</b><div class="small muted" style="margin:4px 0 8px">10 chiffres tirés au sort, 4 propositions à chaque fois.</div>
        <button class="btn primary" id="ch-quiz">Lancer le quiz</button></div>`;
    el.querySelector('#ch-back').onclick = goBack;
    el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => list(b.dataset.cat));
    el.querySelector('#ch-quiz').onclick = () => quiz('');
    if (prop) {
      const p = prop.preset;
      el.querySelector('#cb-go').onclick = () => quiz(p.cat || '', p.ids, prop.kind);
      el.querySelector('#cb-no').onclick = () => { prop = null; home(); };
    }
  }

  function list(cat) {
    nav?.push(home);
    const its = data.items.filter(i => !cat || i.cat === cat);
    const label = cat ? data.cats.find(c => c[0] === cat)[1] : 'Tous les chiffres';
    el.innerHTML = `
      <div class="spread" style="margin-bottom:8px"><button class="btn small" id="ch-b2">‹ Chiffres du monde</button><span class="small muted">${esc(label)}</span></div>
      <div class="row" style="gap:8px;margin-bottom:10px"><button class="btn primary" id="ch-q">Quiz sur ce thème</button><button class="btn" id="ch-cards">Ajouter aux cartes de révision</button></div>
      <div class="ch-list">${its.map(i => `<div class="ch-item"><div class="small">${esc(i.q)}</div><div class="v">${esc(i.v)}</div>
        ${i.x ? `<div class="small muted">${esc(i.x)}</div>` : ''}<div class="src">${esc(i.an || '')}${i.src ? ' · ' : ''}${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.src)}</a>` : esc(i.src || '')}</div></div>`).join('')}</div>`;
    el.querySelector('#ch-b2').onclick = () => nav ? nav.back() : home();
    el.querySelector('#ch-q').onclick = () => quiz(cat);
    el.querySelector('#ch-cards').onclick = () => {
      let k = 0;
      for (const i of its) { const id = 'chiffre-' + i.id; if (!S.get().cards.find(c => c.id === id && !c.deleted)) { S.upsert('cards', { id, deck: 'chiffres', front: i.q + ' ?', back: `${i.v} (${[i.an, i.src].filter(Boolean).join(', ')})` }); k++; } }
      toast(k ? `${k} carte${k > 1 ? 's' : ''} ajoutée${k > 1 ? 's' : ''} au paquet « Chiffres du monde »` : 'Ces chiffres sont déjà dans tes cartes');
    };
    window.scrollTo({ top: 0 });
  }

  // ids : quiz ciblé (chiffres souvent ratés, jamais vus…) proposé par le coach
  function quiz(cat, ids, kind) {
    nav?.push(home);
    const st = S.geoStats();
    const pool = data.items.filter(i => (ids ? ids.includes('ch:' + i.id) : !cat || i.cat === cat) && i.f?.length >= 3);
    // hors séance ciblée : les chiffres ratés ou jamais vus sortent plus souvent
    const w = i => { const r = st['ch:' + i.id]; return !r ? 2 : 1 + 3 * r.ko / (r.ok + r.ko + 1); };
    const qs = ids ? shuffle(pool) : pool.map(i => [i, Math.random() * w(i)]).sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 10);
    let k = 0, ok = 0;
    const show = () => {
      const q = qs[k], opts = shuffle([q.v, ...q.f.slice(0, 3)]);
      el.innerHTML = `<div class="spread small" style="margin-bottom:6px"><span>Question ${k + 1} / ${qs.length}</span><span>${ok} juste(s)</span><button class="btn small ghost" id="ch-stop">Arrêter</button></div>
        <div class="q-banner">${esc(q.q)} ?</div>
        <div class="choices">${opts.map(o => `<button class="btn choice" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>
        <div id="fb" class="small" style="text-align:center;min-height:22px;margin-top:10px"></div><div id="nx" style="text-align:center"></div>`;
      el.querySelector('#ch-stop').onclick = () => end(k);
      el.querySelectorAll('.choice').forEach(b => b.onclick = () => {
        if (el.querySelector('#nx').innerHTML) return;
        const good = b.dataset.v === q.v; if (good) ok++;
        S.geoMark('ch:' + q.id, good);
        el.querySelectorAll('.choice').forEach(x => { if (x.dataset.v === q.v) x.classList.add('ok'); });
        if (!good) b.classList.add('ko');
        el.querySelector('#fb').innerHTML = `<span class="${good ? 'feedback-ok' : 'feedback-ko'}">${good ? 'Exact.' : 'Non : ' + esc(q.v) + '.'}</span> <span class="tiny muted">${esc([q.an, q.src].filter(Boolean).join(' · '))}</span>${q.x ? `<div class="tiny muted">${esc(q.x)}</div>` : ''}`;
        el.querySelector('#nx').innerHTML = `<button class="btn primary" id="nx-go" style="margin-top:6px">${k + 1 < qs.length ? 'Question suivante' : 'Voir le résultat'}</button>`;
        el.querySelector('#nx-go').onclick = () => { k++; k < qs.length ? show() : end(k); };
      });
    };
    const end = n => {
      if (!n) { home(); return; }
      const pct = Math.round(100 * ok / n);
      api.save(pct, '%', { mode: 'chiffres', cat, ok, n, ...(ids ? { cible: kind || 1 } : {}) });
      el.innerHTML = `<div class="card" style="text-align:center;border-color:var(--ok)"><h3>${ok} / ${n} · ${pct} %</h3>
        <button class="btn primary" id="again">Rejouer</button> <button class="btn" id="menu">Retour aux chiffres</button></div>`;
      el.querySelector('#again').onclick = () => quiz(cat, ids, kind); el.querySelector('#menu').onclick = home;
    };
    if (!qs.length) { toast('Pas encore de quiz pour ce thème'); home(); return; }
    show();
  }
  coachCSS();
  home();
}
