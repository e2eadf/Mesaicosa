// Touche retour du téléphone (ou du navigateur) et flèche ‹ en haut d'une activité du Gymnase :
// on revient toujours au niveau précédent : écran précédent de l'activité (fiche → bibliothèque,
// séance → menu de l'exercice), puis, depuis le menu de l'activité, la page d'où l'on venait
// (Aujourd'hui, Gymnase…).
// Pendant une séance en cours, quitter (retour, flèche, onglet) demande une confirmation.
// Chaque écran dans lequel on entre d'un toucher (commencer une séance, ouvrir une fiche…) ajoute une
// entrée d'historique, créée pendant ce toucher : Android ignore à la touche retour les entrées ajoutées
// sans geste de l'utilisateur, ce qui faisait sortir de l'app.
const nav = { hash: null, body: null, home: null, stack: [], levels: [], hold: false, prev: null, force: false };
const depth = () => history.state?.exSub || 0;
const reroute = () => window.dispatchEvent(new Event('mesa-reroute'));

function enter() {
  const body = document.getElementById('ex-body');
  if (!location.hash.startsWith('#ex/') || !body) { nav.hash = null; nav.body = null; return; }
  if (body === nav.body) return;
  nav.hash = location.hash; nav.body = body; nav.home = null; nav.stack = []; nav.levels = [];
  nav.prev = window.mesaPrevRoute || null;   // page de l'app d'où l'on vient (sinon : ouverture directe)
  // l'écran « menu » de l'activité : celui affiché au premier toucher (ou au bout de 1,5 s)
  const mark = () => { if (!nav.home && body.isConnected && !body.querySelector(':scope > p.muted:only-child')) nav.home = body.firstElementChild; };
  body.addEventListener('pointerdown', mark, { capture: true });
  setTimeout(mark, 1500);
}
new MutationObserver(() => { const b = document.getElementById('ex-body'); if (b !== nav.body) enter(); })
  .observe(document.getElementById('view'), { childList: true });

// Après chaque toucher : si l'on est entré dans un nouvel écran, on ajoute une entrée d'historique
function afterTap() {
  if (!nav.body?.isConnected) return;
  const add = kind => { nav.levels.push(kind); history.pushState({ exSub: depth() + 1 }, '', location.hash); };
  const pending = nav.stack.length - nav.levels.filter(k => k === 'stack').length;
  for (let i = 0; i < pending; i++) add('stack');
  if (pending <= 0 && !nav.levels.length && nav.home && nav.body.firstElementChild !== nav.home) add('screen');
}
document.addEventListener('click', () => setTimeout(afterTap, 60), true);

// Une séance est-elle en cours ? (questions affichées, texte commencé, chrono lancé…)
function busy() {
  const b = nav.body;
  if (!b?.isConnected) return false;
  if (b.querySelector('#stop, #qz-stop, #ch-stop, #a.big-in')) return true;
  if (b.querySelector('#tt span.ok, #tt span.ko') && !b.querySelector('#again')) return true;
  const l = b.querySelector('#lch');
  return !!l && !['▶', '✓'].includes(l.textContent.trim());
}

let pendingQuit = null;
function confirmLeave(onQuit, onStay) {
  document.getElementById('leave-dlg')?.remove();
  pendingQuit = onQuit;
  document.body.insertAdjacentHTML('beforeend', `<div id="leave-dlg" role="dialog" aria-modal="true" aria-labelledby="leave-t"
    style="position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.45);display:grid;place-items:center;padding:16px">
    <div class="card" style="max-width:420px;width:100%">
      <h3 id="leave-t" style="margin-top:0">Quitter la séance ?</h3>
      <p class="small muted">La séance en cours n'est pas terminée : elle ne sera pas enregistrée.</p>
      <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px">
        <button class="btn" id="leave-stay">Continuer la séance</button><button class="btn primary" id="leave-go">Quitter</button></div></div></div>`);
  const dlg = document.getElementById('leave-dlg');
  const close = () => { dlg.remove(); pendingQuit = null; };
  const stay = () => { close(); onStay(); };
  dlg.querySelector('#leave-stay').onclick = stay;
  dlg.querySelector('#leave-go').onclick = () => { close(); onQuit(); };
  dlg.addEventListener('click', e => { if (e.target === dlg) stay(); });
  dlg.addEventListener('keydown', e => { if (e.key === 'Escape') stay(); });
  dlg.querySelector('#leave-stay').focus();
}

// Défait les écrans au-dessus de la profondeur d'historique atteinte
function undo() {
  while (nav.levels.length > depth()) {
    const kind = nav.levels.pop();
    if (kind === 'stack') { const fn = nav.stack.pop(); if (fn) fn(); }
    else { nav.body = null; reroute(); return; }   // retour au menu de l'activité
  }
  if (nav.body && !nav.levels.length && !nav.stack.length) nav.home = nav.body.firstElementChild;
}

// Quitter l'activité vers la page précédente de l'app (ou le Gymnase si l'activité a été ouverte directement)
function leave() {
  if (nav.prev) history.back(); else location.hash = '#gymnase';
}
// Niveau précédent (flèche ‹ de l'activité, boutons « ‹ … » des modules)
function back() {
  if (nav.levels.length) history.back();                                  // écran précédent de l'activité
  else if (nav.stack.length) { const fn = nav.stack.pop(); fn?.(); }      // écran pas encore dans l'historique
  else leave();                                                           // menu de l'activité → page précédente
}

window.addEventListener('popstate', () => {
  const ex = nav.hash;
  if (!ex) return;
  const force = nav.force; nav.force = false;   // sortie déjà confirmée
  // deuxième appui sur retour pendant la confirmation : on quitte
  if (pendingQuit) { const q = pendingQuit; document.getElementById('leave-dlg')?.remove(); pendingQuit = null; nav.force = true; q(); return; }
  if (location.hash !== ex) {
    // sortie de l'activité par la touche retour : vers la page d'où l'on venait
    if (!force && busy()) {
      nav.hold = true;   // le routeur attend la réponse
      confirmLeave(() => { nav.hold = false; nav.hash = null; nav.body = null; reroute(); },
        () => { nav.hold = false; history.pushState(null, '', ex); });   // créée pendant le toucher « Continuer »
      return;
    }
    nav.hash = null; nav.body = null;
    return;
  }
  if (!nav.body?.isConnected) return;
  if (!force && nav.levels.length > depth() && busy()) {
    // l'écran reste affiché ; « Continuer » recrée l'entrée d'historique (au toucher), « Quitter » défait l'écran
    const held = nav.levels.splice(depth());
    confirmLeave(() => { nav.levels.push(...held); undo(); }, () => { });
    return;
  }
  undo();
});

// Flèche ‹ de l'activité, onglets et autres liens hors de l'activité
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href^="#"]');
  if (!a || !nav.body?.isConnected || nav.body.contains(a)) return;
  const href = a.getAttribute('href'), isBack = !!a.closest('.ex-head');
  if (!isBack && href === nav.hash) return;
  e.preventDefault(); e.stopPropagation();
  const go = () => { if (isBack) back(); else location.hash = href; };
  if (busy()) confirmLeave(() => { nav.force = true; go(); }, () => { });
  else go();
}, true);

window.mesaNav = {
  push: fn => { if (nav.body) nav.stack.push(fn); },
  back,
  active: () => !!nav.body?.isConnected,
  holding: () => nav.hold,
};
