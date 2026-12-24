// Rester connecté quand on recharge la page (même onglet, même fenêtre de l'app).
// - L'identifiant et le mot de passe sont chiffrés avec une clé aléatoire, créée à chaque connexion et
//   rangée dans le navigateur (IndexedDB) de façon non lisible par le code (clé non exportable).
// - Le texte chiffré est gardé dans le stockage de session : il disparaît quand on ferme l'onglet ou l'app.
// - Après 10 minutes sans activité, il n'est plus utilisé : le verrouillage habituel s'applique.
// - Verrouiller l'app efface tout.
const DB = 'mesaicosa-session', SK = 'mesaicosa.session', TK = 'mesaicosa.session.t';
const MAX_IDLE = 10 * 60 * 1000;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('k', mode), req = fn(tx.objectStore('k'));
    tx.oncomplete = () => { d.close(); res(req?.result); }; tx.onerror = () => { d.close(); rej(tx.error); };
  });
}
const ss = { get: k => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { } }, del: k => { try { sessionStorage.removeItem(k); } catch { } } };

export async function remember(user, pass) {
  try {
    const w = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await idb('readwrite', s => s.put(w, 'w'));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, w, enc.encode(JSON.stringify({ user, pass })));
    ss.set(SK, JSON.stringify({ iv: b64(iv), ct: b64(ct) }));
    touch(true);
  } catch { /* navigateur sans IndexedDB : on redemandera le mot de passe */ }
}

let lastTouch = 0;
export function touch(now = false) {
  if (!now && Date.now() - lastTouch < 20000) return;
  lastTouch = Date.now(); ss.set(TK, String(lastTouch));
}

export async function recall() {
  const raw = ss.get(SK), t = Number(ss.get(TK) || 0);
  if (!raw) return null;
  if (Date.now() - t > MAX_IDLE) { await forget(); return null; }
  try {
    const w = await idb('readonly', s => s.get('w'));
    if (!w) return null;
    const box = JSON.parse(raw);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, w, unb64(box.ct));
    return JSON.parse(dec.decode(pt));
  } catch { await forget(); return null; }
}

export async function forget() {
  ss.del(SK); ss.del(TK);
  try { await idb('readwrite', s => s.delete('w')); } catch { }
}
