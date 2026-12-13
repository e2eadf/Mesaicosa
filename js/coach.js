// « Proposé pour toi » : des séances précises, calculées dans l'appareil à partir des séances et des
// statistiques enregistrées (chiffrées). Le code ne contient que les règles ; aucune donnée personnelle
// n'y est écrite et rien n'est envoyé.
//
// Trois types de proposition :
//   faible    : se concentrer sur ce qui est souvent raté ;
//   fort      : consolider ce qui est déjà bien maîtrisé (exercice plus exigeant ou objectif plus haut) ;
//   decouvrir : explorer ce qui n'a encore jamais été travaillé.
import { loadWorld } from './geodata.js';

// Plusieurs résultats d'un coup, une seule écriture chiffrée : [[id, nbJustes, nbFaux], …]
// (même registre additif que la géographie : il se fusionne entre appareils)
export function markMany(S, list) {
  const st = S.get(), dev = st.deviceId;
  for (const [id, ok, ko] of list) {
    if (!ok && !ko) continue;
    const per = st.geo2[id] ||= {}, r = per[dev] || { ok: 0, ko: 0 };
    per[dev] = { ok: r.ok + ok, ko: r.ko + ko };
  }
  S.save();
}

export const KINDS = { faible: ['Point faible', '🎯'], fort: ['À consolider', '💪'], decouvrir: ['À découvrir', '🧭'] };
export const COACHED = ['typing', 'geo', 'ia'];

const tot = r => r ? r.ok + r.ko : 0;
const seen = r => tot(r) > 0;
const errRate = r => tot(r) ? r.ko / tot(r) : 0;
const mastery = r => ((r?.ok || 0) + 1) / (tot(r) + 2);           // estimation prudente de la maîtrise
const weakness = r => (r?.ko || 0) * (1 - mastery(r));           // souvent raté et pas encore rattrapé
const pct = x => Math.round(100 * x);
const names = (a, n = 4) => a.slice(0, n).join(', ') + (a.length > n ? '…' : '');
export const dayIdx = () => Math.floor((Date.now() - 4 * 3600e3) / 864e5);
const rot = (arr, k = 0) => arr.length ? arr[(dayIdx() + k) % arr.length] : null;
const fetchJSON = url => fetch(url, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

// ---------------------------------------------------------------- Dactylographie
const TYPE_CHARS = [...'azertyuiopqsdfghjklmwxcvbnéèàçù', ',', '.', "'", '?', ';', ':', '!', '-'];
const TYPE_EX = [['texte', 'Textes'], ['syll:bi', 'Bigrammes'], ['syll:tri', 'Trigrammes'], ['syll:mots', 'Mots et élisions'],
  ['syll:ponct', 'Ponctuation et chiffres'], ['lettres', 'Lettres éclair']];

function coachTyping(S) {
  const st = S.geoStats(), hist = S.sessionsOf('typing'), out = [];
  const keys = pre => Object.entries(st).filter(([k]) => k.startsWith(pre)).map(([k, r]) => ({ c: k.slice(pre.length), r }));
  // touches souvent fausses (textes et syllabes)
  const ks = keys('k:').filter(x => tot(x.r) >= 12 && x.c.trim());
  const nAll = ks.reduce((a, x) => a + tot(x.r), 0), avg = nAll ? ks.reduce((a, x) => a + x.r.ko, 0) / nAll : 0;
  const weak = ks.filter(x => errRate(x.r) >= Math.max(0.04, avg * 1.6)).sort((a, b) => errRate(b.r) - errRate(a.r)).slice(0, 5);
  if (weak.length) {
    const w = weak.reduce((a, x) => a + x.r.ko, 0) / weak.reduce((a, x) => a + tot(x.r), 0);
    out.push({ mod: 'typing', kind: 'faible', score: 2 + w, title: `Touches à travailler : ${weak.map(x => x.c).join('  ')}`,
      why: `${pct(w)} % d'erreurs sur ces touches, contre ${pct(avg)} % en moyenne. Une série de mots qui les contiennent.`,
      preset: { mode: 'syll', drill: 'cible', focus: weak.map(x => x.c) } });
  }
  // lettres trouvées lentement ou ratées (Lettres éclair)
  const ls = keys('l:').filter(x => tot(x.r) >= 3), lw = ls.filter(x => errRate(x.r) >= 0.34).sort((a, b) => errRate(b.r) - errRate(a.r)).slice(0, 6);
  if (lw.length) out.push({ mod: 'typing', kind: 'faible', score: 1.5, title: `Lettres éclair ciblées : ${lw.map(x => x.c).join('  ')}`,
    why: 'Les lettres que tu rates ou que tu trouves le plus lentement : elles sortiront plus souvent.', preset: { mode: 'lettres', focus: lw.map(x => x.c) } });
  // précision basse sur les textes
  const tx = hist.filter(s => (s.details.mode || 'texte') === 'texte' && s.details.acc != null).slice(-5);
  const accAvg = tx.length ? Math.round(tx.reduce((a, s) => a + s.details.acc, 0) / tx.length) : null;
  const wpmAvg = tx.length ? Math.round(tx.reduce((a, s) => a + s.score, 0) / tx.length) : null;
  if (tx.length >= 2 && accAvg < 92) out.push({ mod: 'typing', kind: 'faible', score: 1, title: 'Textes au ralenti : objectif 95 % de précision',
    why: `${accAvg} % de précision en moyenne sur tes derniers textes. Ralentis volontairement, la vitesse suivra.`, preset: { mode: 'texte', goal: { acc: 95 } } });
  // consolider : accélérer quand la précision est bonne
  if (tx.length >= 2 && accAvg >= 92) out.push({ mod: 'typing', kind: 'fort', score: accAvg / 100, title: `Textes : vise ${wpmAvg + 3} mots/min`,
    why: `${accAvg} % de précision et ${wpmAvg} mots/min en moyenne : tu peux accélérer un peu en gardant plus de 92 %.`, preset: { mode: 'texte', goal: { wpm: wpmAvg + 3, acc: 92 } } });
  const strong = ks.filter(x => tot(x.r) >= 40 && errRate(x.r) <= avg / 2).length;
  const lt = hist.filter(s => s.details.mode === 'lettres');
  if (lt.length) { const best = Math.max(...lt.map(s => s.score)); out.push({ mod: 'typing', kind: 'fort', score: 0.5, title: `Lettres éclair : bats ton record (${best} lettres/min)`, why: 'Les réflexes clavier se consolident en séances courtes et rapides.', preset: { mode: 'lettres', goal: { lpm: best + 1 } } }); }
  if (!tx.length && strong) out.push({ mod: 'typing', kind: 'fort', score: 0.4, title: 'Un texte complet', why: `${strong} touches déjà bien maîtrisées : mets-les en situation.`, preset: { mode: 'texte' } });
  // découvrir : exercices jamais faits, puis caractères encore jamais tapés
  const done = new Set(hist.map(s => s.details.mode === 'syll' ? 'syll:' + s.details.drill : (s.details.mode || 'texte')));
  TYPE_EX.filter(([k]) => !done.has(k)).forEach(([k, l], i) => out.push({ mod: 'typing', kind: 'decouvrir', score: 1 - i / 10, title: `Essayer : ${l}`,
    why: "Un exercice que tu n'as encore jamais fait.", preset: k.startsWith('syll:') ? { mode: 'syll', drill: k.slice(5) } : { mode: k } }));
  if (ks.length) {
    const never = TYPE_CHARS.filter(c => tot(st['k:' + c]) < 5);
    if (never.length) out.push({ mod: 'typing', kind: 'decouvrir', score: 0.5, title: `Caractères peu pratiqués : ${never.slice(0, 6).join('  ')}`,
      why: 'Tu ne les as presque jamais tapés : une série pour les apprivoiser.', preset: { mode: 'syll', drill: 'cible', focus: never.slice(0, 6) } });
  }
  return out;
}

// ---------------------------------------------------------------- Géographie
const REGIONS = ['Europe', 'Afrique', 'Asie', 'Amérique du Nord et centrale', 'Amérique du Sud', 'Océanie'];
const ATLAS_MODES = [['ou', 'Où est… ?'], ['nom', 'Quel est ce pays ?'], ['cap', 'Capitales'], ['drap', 'Drapeaux']];
const lc = s => s.charAt(0).toLowerCase() + s.slice(1);

async function geoGroups() {
  const groups = [];   // { space, label, preset, items: [{id, n}] }
  const tasks = [
    loadWorld().then(w => {
      for (const r of REGIONS) groups.push({ space: 'atlas', label: r, base: { space: 'atlas', region: r },
        items: w.feats.filter(f => f.info.u && f.info.r === r).map(f => ({ id: String(f.id), n: f.info.n })) });
    }),
    import('./modules/carto.js').then(async C => {
      const rel = await C.catalogReliefs();
      for (const [k, l] of C.RELIEF_CATS.filter(c => c[0] !== 'tout'))
        groups.push({ space: 'reliefs', label: l, base: { space: 'reliefs', cat: k }, items: rel.filter(i => i.t === k) });
      for (const code of Object.keys(C.FOCUS)) {
        const its = await C.catalogFocus(code);
        for (const [k, l] of C.FOCUS[code].cats)
          groups.push({ space: 'focus', label: `${C.FOCUS[code].nom} · ${l}`, base: { space: 'focus', code, cat: k }, items: its.filter(i => i.t === k) });
      }
    }),
    fetchJSON('data/chiffres.json').then(d => {
      for (const [k, l] of d.cats) groups.push({ space: 'chiffres', label: l, base: { space: 'chiffres', cat: k },
        items: d.items.filter(i => i.cat === k).map(i => ({ id: 'ch:' + i.id, n: i.q })) });
    }),
  ];
  await Promise.allSettled(tasks);
  return groups;
}

const SPACE = { atlas: 'Atlas', reliefs: 'Reliefs et eaux', focus: 'Focus', chiffres: 'Chiffres du monde' };
const UNIT = { atlas: 'pays', reliefs: 'éléments', focus: 'lieux', chiffres: 'chiffres' };

async function coachGeo(S) {
  const st = S.geoStats(), hist = S.sessionsOf('geo'), out = [];
  const groups = await geoGroups();
  const lastAtlas = hist.filter(s => ATLAS_MODES.some(m => m[0] === s.details?.mode)).slice(-1)[0]?.details.mode || 'ou';

  // --- points faibles : un regroupement par espace (atlas, reliefs, chaque pays du focus, chiffres)
  const bySpace = {};
  for (const g of groups) {
    const key = g.space === 'focus' ? g.label : g.space;
    for (const it of g.items) {
      const r = st[it.id];
      if (!r || !r.ko || mastery(r) >= 0.7) continue;
      (bySpace[key] ||= { g, list: [] }).list.push({ ...it, w: weakness(r), cat: g.base.cat });
    }
  }
  for (const [key, { g, list }] of Object.entries(bySpace)) {
    let sel = list.sort((a, b) => b.w - a.w);
    // focus : une seule catégorie à la fois (on ne mélange pas villes et départements sur la carte)
    if (g.space === 'focus') { const c = sel[0].cat; sel = sel.filter(x => x.cat === c); }
    sel = sel.slice(0, 10);
    const base = g.space === 'atlas' ? { space: 'atlas', mode: lastAtlas, region: 'Tous les continents' }
      : g.space === 'reliefs' ? { space: 'reliefs', cat: 'tout', jeu: 'ou' }
      : g.space === 'focus' ? { ...groups.find(x => x.space === 'focus' && x.base.code === g.base.code && x.base.cat === sel[0].cat).base, jeu: 'ou' }
      : { space: 'chiffres' };
    const where = g.space === 'focus' ? key : SPACE[g.space];
    out.push({ mod: 'geo', kind: 'faible', score: sel.reduce((a, x) => a + x.w, 0), title: `${where} : ${sel.length} ${UNIT[g.space]} souvent ratés`,
      why: names(sel.map(x => x.n)), preset: { ...base, ids: sel.map(x => x.id) } });
  }

  // --- à découvrir : jamais vus (catégorie à moitié inexplorée au moins), puis exercices de l'atlas jamais faits
  const disc = [];
  for (const g of groups) {
    const un = g.items.filter(i => !seen(st[i.id]));
    if (!g.items.length || un.length / g.items.length < 0.5) continue;
    const first = un.length === g.items.length;
    const p = g.space === 'atlas' ? { ...g.base, mode: 'nom' } : g.space === 'chiffres' ? g.base : { ...g.base, jeu: 'nom' };
    disc.push({ mod: 'geo', kind: 'decouvrir', score: un.length / g.items.length, title: `${g.space === 'focus' ? 'Focus ' + g.label : g.space === 'atlas' ? 'Atlas · ' + g.label : g.space === 'chiffres' ? 'Chiffres du monde · ' + g.label : 'Reliefs · ' + g.label} : ${un.length} ${UNIT[g.space]} ${first ? 'jamais travaillés' : 'encore inconnus'}`,
      why: first ? 'Une catégorie que tu n\'as pas encore ouverte. On commence par le choix multiple.' : `Par exemple : ${names(un.slice(0, 3).map(x => x.n), 3)}`,
      preset: { ...p, ids: un.slice(0, 10).map(x => x.id) } });
  }
  const doneModes = new Set(hist.map(s => s.details?.mode));
  for (const [k, l] of ATLAS_MODES) if (!doneModes.has(k)) disc.push({ mod: 'geo', kind: 'decouvrir', score: 1, title: `Atlas : essayer « ${l} »`, why: "Un exercice de l'atlas que tu n'as encore jamais fait.", preset: { space: 'atlas', mode: k, region: 'Europe' } });
  // fiches pays disponibles et pas encore lues
  try {
    const ix = await (await import('./modules/fiches.js')).loadIndex(), codes = Object.keys(ix.pays || {}).filter(c => !S.getMap('paysLu', c, null));
    if (codes.length) { const c = rot(codes); disc.push({ mod: 'geo', kind: 'decouvrir', score: 0.6, title: `Lire la fiche : ${ix.pays[c]?.n || c}`, why: `${codes.length} fiche${codes.length > 1 ? 's' : ''} pays à lire.`, preset: { space: 'fiches', open: c } }); }
  } catch { }
  // on fait tourner les découvertes d'un jour à l'autre parmi les meilleures
  disc.sort((a, b) => b.score - a.score);
  const top = disc.filter(d => d.score >= (disc[0]?.score || 0) - 0.01);
  const start = top.length ? dayIdx() % top.length : 0;
  out.push(...top.slice(start), ...top.slice(0, start), ...disc.slice(top.length));

  // --- à consolider : catégorie bien maîtrisée → exercice plus exigeant
  for (const g of groups) {
    const s = g.items.filter(i => seen(st[i.id]));
    if (s.length < Math.max(3, g.items.length * 0.5)) continue;
    const m = s.reduce((a, i) => a + mastery(st[i.id]), 0) / s.length;
    if (m < 0.72) continue;
    let p, what;
    if (g.space === 'atlas') {
      const cnt = Object.fromEntries(ATLAS_MODES.map(([k]) => [k, hist.filter(h => h.details?.mode === k && h.details?.region === g.label).length]));
      const [k, l] = [...ATLAS_MODES].sort((a, b) => cnt[a[0]] - cnt[b[0]])[0];
      p = { ...g.base, mode: k, count: 25 }; what = `${g.label} en « ${l} »`;
    } else if (g.space === 'chiffres') { p = { ...g.base }; what = `Chiffres du monde · ${lc(g.label)}, sans faute visé`; }
    else { p = { ...g.base, jeu: 'ou', count: 20 }; what = `${g.space === 'focus' ? 'Focus ' + g.label : 'Reliefs · ' + g.label} en « Où est… ? »`; }
    out.push({ mod: 'geo', kind: 'fort', score: m, title: what, why: `Tu maîtrises environ ${pct(m)} % de cette catégorie : un exercice plus exigeant pour l'ancrer.`, preset: p });
  }
  return out;
}

// ---------------------------------------------------------------- Comprendre l'IA
async function coachIA(S) {
  const out = [];
  let ix; try { ix = await fetchJSON('ia/index.json'); } catch { return out; }
  const all = ix.parties.flatMap(p => p.chapitres), hist = S.sessionsOf('ia').filter(s => s.details?.mode === 'chapitre');
  const read = all.filter(c => c.dispo && S.getMap('paysLu', 'ia:' + c.id, null));
  const next = all.find(c => c.dispo && !S.getMap('paysLu', 'ia:' + c.id, null));
  if (next) out.push({ mod: 'ia', kind: 'decouvrir', score: 1, title: `Lire : ${next.titre}`, why: next.resume || 'Le prochain chapitre disponible du cours.', preset: { chapter: next.id } });
  for (const c of read) {
    const q = hist.filter(s => s.details.id === c.id), best = q.length ? Math.max(...q.map(s => s.score)) : null;
    if (best === null) out.push({ mod: 'ia', kind: 'fort', score: 0.8, title: `Quiz : ${c.titre}`, why: 'Chapitre lu, quiz pas encore fait : de quoi ancrer ce que tu as lu.', preset: { chapter: c.id, quiz: true } });
    else if (best < 70) out.push({ mod: 'ia', kind: 'faible', score: 1 - best / 100, title: `Revoir : ${c.titre}`, why: `Meilleur score au quiz : ${best} %.`, preset: { chapter: c.id, quiz: true } });
  }
  return out;
}

// ---------------------------------------------------------------- choix et affichage
export async function coachFor(mod, S) {
  try {
    if (mod === 'typing') return coachTyping(S);
    if (mod === 'geo') return await coachGeo(S);
    if (mod === 'ia') return await coachIA(S);
  } catch { }
  return [];
}

// Trois propositions : une de chaque type quand c'est possible, en variant les espaces
export function pickThree(props) {
  const out = [], used = new Set();
  for (const k of ['faible', 'fort', 'decouvrir']) {
    const c = props.filter(p => p.kind === k);
    if (k !== 'decouvrir') c.sort((a, b) => b.score - a.score);
    const p = c.find(x => !used.has(x.preset.space || x.mod)) || c[0];
    if (p) { out.push(p); used.add(p.preset.space || p.mod); }
  }
  return out;
}
// Une seule proposition (Aujourd'hui, Gymnase) : le type tourne d'un jour à l'autre, en privilégiant les points faibles
export function pickOne(props, k = 0) {
  const order = [['faible', 'decouvrir', 'fort'], ['decouvrir', 'faible', 'fort'], ['faible', 'fort', 'decouvrir'], ['fort', 'faible', 'decouvrir']][(dayIdx() + k) % 4];
  for (const kind of order) { const three = pickThree(props); const p = three.find(x => x.kind === kind); if (p) return p; }
  return null;
}

// Lancer une proposition depuis une autre page : l'activité la lit à son ouverture
export function launch(p) {
  window.mesaPreset = p;
  if (location.hash === '#ex/' + p.mod) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = '#ex/' + p.mod;
}

export function coachHTML(props, esc, active) {
  if (!props.length) return '';
  return `<div class="card coach"><div class="spread"><b>Proposé pour toi</b><span class="tiny muted">d'après tes résultats</span></div>
    ${props.map((p, i) => `<div class="coach-row ${active === p.title ? 'on' : ''}"><span class="pill coach-${p.kind}">${KINDS[p.kind][1]} ${KINDS[p.kind][0]}</span>
      <div class="coach-t"><div>${esc(p.title)}</div><div class="tiny muted">${esc(p.why)}</div></div>
      <button class="btn small ${i ? '' : 'primary'}" data-coach="${i}">${active === p.title ? 'En cours' : 'Lancer'}</button></div>`).join('')}</div>`;
}
export function coachCSS() {
  if (document.getElementById('coach-css')) return;
  document.head.insertAdjacentHTML('beforeend', `<style id="coach-css">
    .coach{margin-bottom:14px;display:grid;gap:10px}
    .coach-row{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center}
    .coach-row.on .coach-t{font-weight:600}
    .coach-row .pill{white-space:nowrap;font-size:11px}
    .coach-faible{background:color-mix(in srgb,var(--ko,#c0392b) 14%,transparent)}
    .coach-fort{background:color-mix(in srgb,var(--ok) 16%,transparent)}
    .coach-decouvrir{background:var(--accent-bg)}
    @media (max-width:520px){.coach-row{grid-template-columns:1fr auto}.coach-row .pill{grid-column:1/-1;justify-self:start}}
    .coach-link{display:block;font-size:12px;margin-top:4px;color:var(--accent);text-decoration:none}
    .coach-banner{border-color:var(--accent);margin-bottom:12px}
  </style>`);
}
// Bandeau d'une séance ciblée dans le menu d'un exercice
export function bannerHTML(p, esc) {
  return `<div class="card coach-banner"><span class="pill coach-${p.kind}">${KINDS[p.kind][1]} ${KINDS[p.kind][0]}</span>
    <div style="margin:6px 0 2px"><b>${esc(p.title)}</b></div><div class="small muted">${esc(p.why)}</div>
    <div class="row" style="gap:8px;margin-top:10px"><button class="btn primary" id="cb-go">Lancer cette séance</button><button class="btn ghost small" id="cb-no">Ignorer</button></div></div>`;
}
