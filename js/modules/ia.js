// Comprendre l'IA : un cours en chapitres (parties → chapitres), avec schémas simples, « À retenir »,
// quiz et cartes de révision. Contenus publics : ia/index.json (plan) et ia/<id>.json (chapitres).
// Ce que l'utilisateur en fait (chapitres lus, scores) est enregistré, chiffré, dans l'appareil.
import { coachFor, pickThree, coachHTML, coachCSS } from '../coach.js';
const fetchJSON = url => fetch(url, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
const KEY = id => 'ia:' + id;   // chapitres lus : rangés avec les fiches lues (map paysLu), préfixe « ia: »

function md(text, esc) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*([^*\s][^*]*?)\*/g, '<i>$1</i>');
  return String(text || '').split(/\n{2,}/).map(block => {
    const lines = block.split('\n').filter(l => l.trim());
    if (lines.length && lines.every(l => /^\s*[-•]\s+/.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    if (lines.length && lines.every(l => /^\s*\d+[.)]\s+/.test(l))) return `<ol>${lines.map(l => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>`).join('')}</ol>`;
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}
// schéma en chaîne : [{t: "titre", d: "détail"}] ou ["étape", …]
const chain = (steps, esc) => `<div class="ia-chain">${steps.map((s, i) => `${i ? '<div class="ia-arrow" aria-hidden="true">↓</div>' : ''}<div class="ia-step"><b>${esc(s.t ?? s)}</b>${s.d ? `<div class="small muted">${esc(s.d)}</div>` : ''}</div>`).join('')}</div>`;
const table = (rows, esc) => `<table class="fp-tab">${rows.map(r => `<tr>${r.map((c, j) => j ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')}</table>`;

function css() {
  if (document.getElementById('ia-css')) return;
  document.head.insertAdjacentHTML('beforeend', `<style id="ia-css">
    .ia-part{margin:18px 0 6px;font-size:15px;color:var(--proj)}
    .ia-ch{display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--card);text-align:left;font:inherit;color:inherit;cursor:pointer;margin-bottom:6px}
    .ia-ch[disabled]{opacity:.5;cursor:default}.ia-ch .st{margin-left:auto;font-size:12px;white-space:nowrap}
    .ia-ch .num{font-weight:600;color:var(--muted);min-width:22px}
    .ia-sec h3{margin:20px 0 6px;font-size:17px;color:var(--proj)}.ia-sec p{margin:0 0 9px;line-height:1.6}.ia-sec ul,.ia-sec ol{margin:0 0 9px;padding-left:20px;line-height:1.55}
    .ia-intro{font-size:16px;line-height:1.6;color:var(--text)}
    .ia-chain{display:grid;gap:4px;margin:8px 0 12px;max-width:520px}
    .ia-step{border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:10px;padding:8px 10px;background:var(--card)}
    .ia-arrow{text-align:center;color:var(--muted);line-height:1}
    .ia-key{background:var(--accent-bg);border-radius:12px;padding:12px 14px;margin-top:16px}.ia-key h3{margin:0 0 6px;font-size:16px}
    .fp-tab{border-collapse:collapse;width:100%;font-size:14px;margin:4px 0 10px}.fp-tab th{text-align:left;font-weight:600;padding:4px 10px 4px 0;vertical-align:top}
    .fp-tab td{padding:4px 8px 4px 0;vertical-align:top}.fp-tab tr+tr{border-top:1px solid var(--line)}
  </style>`);
}

export function mount(el, api) {
  const { esc, S, toast } = api; css();
  const nav = () => window.mesaNav?.active() ? window.mesaNav : null;
  let index = null;

  async function home() {
    el.innerHTML = '<p class="muted">Chargement du cours…</p>';
    try { index = await fetchJSON('ia/index.json'); }
    catch { el.innerHTML = '<p class="muted">Le cours est indisponible (pas de réseau ?).</p>'; return; }
    const all = index.parties.flatMap(p => p.chapitres);
    const dispo = all.filter(c => c.dispo), lus = all.filter(c => S.getMap('paysLu', KEY(c.id), null));
    let n = 0;
    coachCSS();
    el.innerHTML = `
      <div id="ia-coach"></div>
      <p class="small muted" style="margin-top:0">${esc(index.intro || '')}</p>
      <div class="spread small" style="margin-bottom:6px"><span>${lus.length} lu${lus.length > 1 ? 's' : ''} · ${dispo.length} disponible${dispo.length > 1 ? 's' : ''} sur ${all.length} chapitres</span></div>
      <div class="progress" style="margin-bottom:6px"><span style="width:${Math.round(100 * lus.length / all.length)}%;background:var(--ok)"></span></div>
      ${index.parties.map(p => `<h2 class="ia-part">${esc(p.titre)}</h2>${p.chapitres.map(c => {
        n++; const l = S.getMap('paysLu', KEY(c.id), null);
        return `<button class="ia-ch" data-id="${esc(c.id)}" ${c.dispo ? '' : 'disabled'}><span class="num">${n}</span><span><b>${esc(c.titre)}</b>${c.resume ? `<div class="small muted">${esc(c.resume)}</div>` : ''}</span>
          <span class="st ${l ? 'feedback-ok' : 'muted'}">${l ? '✓ lu' : c.dispo ? 'à lire' : 'bientôt'}</span></button>`;
      }).join('')}`).join('')}`;
    el.querySelectorAll('.ia-ch[data-id]').forEach(b => b.onclick = () => !b.disabled && chapter(b.dataset.id));
    coachFor('ia', S).then(all => {
      const box = el.querySelector('#ia-coach'); if (!box) return;
      const three = pickThree(all); box.innerHTML = coachHTML(three, esc);
      box.querySelectorAll('[data-coach]').forEach(b => b.onclick = () => { const q = three[b.dataset.coach].preset; chapter(q.chapter, q.quiz); });
    });
  }

  async function chapter(id, openQuiz = false) {
    const nv = nav(); nv?.push(home);
    const goBack = () => nv ? nv.back() : home();
    el.innerHTML = '<p class="muted">Chargement du chapitre…</p>';
    let c;
    try { c = await fetchJSON(`ia/${id}.json`); } catch { el.innerHTML = '<p class="muted">Chapitre indisponible (pas de réseau ?).</p><button class="btn" id="b">‹ Sommaire</button>'; el.querySelector('#b').onclick = goBack; return; }
    const all = index.parties.flatMap(p => p.chapitres), pos = all.findIndex(x => x.id === id), next = all.slice(pos + 1).find(x => x.dispo);
    const render = () => {
      const l = S.getMap('paysLu', KEY(id), null);
      el.innerHTML = `
        <div class="spread" style="margin-bottom:10px"><button class="btn small" id="b">‹ Sommaire</button><span class="tiny muted">Chapitre ${pos + 1} · mis à jour le ${esc((c.maj || '').split('-').reverse().join('/'))}</span></div>
        <h2 style="margin:0 0 8px">${esc(c.titre)}</h2>
        ${c.intro ? `<div class="ia-intro">${md(c.intro, esc)}</div>` : ''}
        ${(c.sections || []).map(s => `<section class="ia-sec">${s.t ? `<h3>${esc(s.t)}</h3>` : ''}${md(s.md, esc)}${s.chaine ? chain(s.chaine, esc) : ''}${s.tableau ? table(s.tableau, esc) : ''}${s.apres ? md(s.apres, esc) : ''}</section>`).join('')}
        ${c.retenir?.length ? `<div class="ia-key"><h3>À retenir</h3><ul>${c.retenir.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
        ${c.sources?.length ? `<details class="small" style="margin-top:14px"><summary class="muted">Sources et pour aller plus loin</summary><ul>${c.sources.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a></li>`).join('')}</ul></details>` : ''}
        <div class="card" style="margin-top:16px;display:grid;gap:8px">
          <div class="row" style="gap:8px"><button class="btn ${l ? '' : 'primary'}" id="lu">${l ? `✓ Lu le ${esc(l.date.split('-').reverse().join('/'))}` : "J'ai lu ce chapitre"}</button>
            ${c.quiz?.length ? '<button class="btn" id="qz">Faire le quiz</button>' : ''}${next ? `<button class="btn" id="nx">Chapitre suivant ›</button>` : ''}</div>
          <div class="tiny muted">${l ? 'Touche à nouveau pour le remettre « à lire ».' : `Marquer le chapitre comme lu ajoute ${c.cartes?.length || 0} cartes au paquet « Comprendre l'IA » des Cartes de révision.`}</div>
        </div><div id="qbox"></div>`;
      el.querySelector('#b').onclick = goBack;
      el.querySelector('#lu').onclick = () => {
        if (S.getMap('paysLu', KEY(id), null)) { S.setMap('paysLu', KEY(id), null); render(); return; }
        S.setMap('paysLu', KEY(id), { date: S.isoDate(new Date()) });
        (c.cartes || []).forEach((k, i) => { const cid = `ia-${id}-${i + 1}`; if (!S.get().cards.find(x => x.id === cid && !x.deleted)) S.upsert('cards', { id: cid, deck: 'ia', front: k.f, back: k.b, hint: c.titre }); });
        toast(c.cartes?.length ? `Chapitre lu · ${c.cartes.length} cartes ajoutées` : 'Chapitre lu'); render();
      };
      el.querySelector('#qz')?.addEventListener('click', quiz);
      el.querySelector('#nx')?.addEventListener('click', () => { if (nv) { nv.back(); setTimeout(() => chapter(next.id), 50); } else chapter(next.id); });
      window.scrollTo({ top: 0 });
    };
    function quiz() {
      const box = el.querySelector('#qbox'), qs = c.quiz;
      let done = 0, ok = 0;
      box.innerHTML = `<h3 style="margin-top:18px">Quiz</h3>` + qs.map((q, i) => `<div class="card" data-q="${i}" style="margin-bottom:12px"><div><b>${i + 1}.</b> ${esc(q.q)}</div>
        <div class="choices" style="margin-top:6px">${q.a.map((a, j) => `<button class="btn choice" data-a="${j}">${esc(a)}</button>`).join('')}</div><div class="small" data-x style="margin-top:6px"></div></div>`).join('') + '<div id="res" style="text-align:center"></div>';
      box.querySelectorAll('[data-q]').forEach(card => {
        const q = qs[card.dataset.q];
        card.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
          if (card.dataset.done) return; card.dataset.done = 1;
          const good = Number(b.dataset.a) === q.c; if (good) ok++; done++;
          card.querySelectorAll('[data-a]').forEach(x => { if (Number(x.dataset.a) === q.c) x.classList.add('ok'); });
          if (!good) b.classList.add('ko');
          card.querySelector('[data-x]').innerHTML = `<span class="${good ? 'feedback-ok' : 'feedback-ko'}">${good ? 'Exact.' : 'Non.'}</span> ${esc(q.x || '')}`;
          if (done === qs.length) {
            const pct = Math.round(100 * ok / qs.length);
            api.save(pct, '%', { mode: 'chapitre', id, ok, n: qs.length });
            box.querySelector('#res').innerHTML = `<div class="card" style="border-color:var(--ok)"><b>${ok} / ${qs.length} · ${pct} %</b><div class="small muted">Score enregistré dans les statistiques.</div></div>`;
          }
        });
      });
      box.scrollIntoView({ behavior: 'smooth' });
    }
    render();
    if (openQuiz && c.quiz?.length) quiz();
  }

  const P = api.preset?.preset;
  home().then(() => { if (P?.chapter && index) chapter(P.chapter, P.quiz); });
}
