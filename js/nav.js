// Touche retour du téléphone (ou du navigateur) dans une activité du Gymnase :
// - on revient à l'écran précédent de l'activité (fiche → bibliothèque, séance → menu de l'exercice) ;
// - depuis le menu de l'activité, on revient au Gymnase ;
// - deux appuis rapides ramènent directement au Gymnase.
// Chaque écran dans lequel on entre d'un toucher (commencer une séance, ouvrir une fiche…) ajoute une
// entrée d'historique, créée pendant ce toucher : Android ignore à la touche retour les entrées ajoutées
// sans geste de l'utilisateur, ce qui faisait sortir de l'app.
const nav = { hash: null, body: null, home: null, stack: [], levels: [], last: 0, leaving: false };
const depth = () => history.state?.exSub || 0;

function enter() {
  const body = document.getElementById('ex-body');
  if (!location.hash.startsWith('#ex/') || !body) { nav.hash = null; nav.body = null; return; }
  if (body === nav.body) return;
  nav.hash = location.hash; nav.body = body; nav.home = null; nav.stack = []; nav.levels = []; nav.leaving = false;
  // l'écran « menu » de l'activité : celui affiché au premier toucher (ou au bout de 1,5 s)
  const mark = () => { if (!nav.home && body.isConnected && !body.querySelector(':scope > p.muted:only-child')) nav.home = body.firstElementChild; };
  body.addEventListener('pointerdown', mark, { capture: true });
  setTimeout(mark, 1500);
}
new MutationObserver(() => { const b = document.getElementById('ex-body'); if (b !== nav.body) enter(); })
  .observe(document.getElementById('view'), { childList: true });

// Après chaque toucher dans l'activité : si l'on est entré dans un nouvel écran, on ajoute une entrée
function afterTap() {
  if (!nav.body?.isConnected) return;
  const add = kind => { nav.levels.push(kind); history.pushState({ exSub: depth() + 1 }, '', location.hash); };
  const pending = nav.stack.length - nav.levels.filter(k => k === 'stack').length;
  for (let i = 0; i < pending; i++) add('stack');
  if (pending <= 0 && !nav.levels.length && nav.home && nav.body.firstElementChild !== nav.home) add('screen');
}
document.addEventListener('click', () => setTimeout(afterTap, 60), true);

const toGym = () => { nav.body = null; nav.hash = null; location.replace('#gymnase'); };

window.addEventListener('popstate', () => {
  const ex = nav.hash;
  if (!ex) return;
  // sortie de l'activité par la touche retour : on revient au Gymnase
  if (location.hash !== ex) { if (location.hash !== '#gymnase') toGym(); else nav.hash = null; return; }
  if (nav.leaving) { toGym(); return; }
  if (!nav.body?.isConnected) return;
  const now = Date.now(), double = now - nav.last < 700; nav.last = now;
  if (double) {
    const d = depth();
    if (d > 0) { nav.leaving = true; history.go(-d); }   // revient à l'entrée de l'activité, puis au Gymnase
    else toGym();
    return;
  }
  // on défait les écrans au-dessus de la profondeur atteinte
  while (nav.levels.length > depth()) {
    const kind = nav.levels.pop();
    if (kind === 'stack') { const fn = nav.stack.pop(); if (fn) fn(); }
    else { nav.body = null; window.dispatchEvent(new HashChangeEvent('hashchange')); return; }   // menu de l'activité
  }
  if (!nav.levels.length && !nav.stack.length) nav.home = nav.body.firstElementChild;
});

window.mesaNav = { push: fn => { if (nav.body) nav.stack.push(fn); }, back: () => history.back(), active: () => !!nav.body?.isConnected };
