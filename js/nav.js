// Touche retour du téléphone (ou du navigateur) dans une activité du Gymnase : on revient à l'écran
// précédent de l'activité (fiche → bibliothèque, séance → menu de l'exercice) ; depuis le menu de
// l'activité, au Gymnase. Deux appuis rapides ramènent directement au Gymnase, d'où que l'on soit.
// Une entrée d'historique « garde » est ajoutée en entrant dans une activité : la touche retour la consomme,
// et l'on décide ici quoi afficher. Les modules peuvent empiler leurs propres retours (window.mesaNav.push).
const nav = { hash: null, stack: [], home: null, body: null, last: 0 };
const toGym = () => { nav.body = null; location.replace('#gymnase'); };

function enter() {
  if (!location.hash.startsWith('#ex/')) { nav.hash = null; return; }
  const body = document.getElementById('ex-body');
  if (!body || body === nav.body) return;
  nav.hash = location.hash; nav.body = body; nav.stack = []; nav.home = null;
  // l'écran « menu » de l'activité : celui affiché au premier toucher (ou au bout de 1,5 s)
  const mark = () => { if (!nav.home && body.isConnected && !body.querySelector(':scope > p.muted:only-child')) nav.home = body.firstElementChild; };
  body.addEventListener('pointerdown', mark, { capture: true });
  setTimeout(mark, 1500);
  if (!history.state?.exGuard) history.pushState({ exGuard: true }, '', location.hash);
}

// chaque affichage d'une activité (depuis le Gymnase, un créneau du jour, l'adresse directe…)
new MutationObserver(() => { const b = document.getElementById('ex-body'); if (b && b !== nav.body) enter(); })
  .observe(document.getElementById('view'), { childList: true });

window.addEventListener('popstate', e => {
  if (e.state?.exGuard || !nav.hash || location.hash !== nav.hash || !nav.body?.isConnected) return;
  const now = Date.now(), double = now - nav.last < 700; nav.last = now;
  if (double) toGym();
  else if (nav.stack.length) {
    nav.stack.pop()();
    if (!nav.stack.length) nav.home = nav.body.firstElementChild;
    history.pushState({ exGuard: true }, '', location.hash);
  } else if (nav.home && nav.body.firstElementChild !== nav.home) {
    nav.body = null;   // l'activité est réaffichée depuis son menu (le routeur remet l'entrée « garde »)
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else toGym();
});

window.mesaNav = { push: fn => { if (nav.body) nav.stack.push(fn); }, back: () => history.back(), active: () => !!nav.body?.isConnected };
