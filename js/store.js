// Stockage local chiffré : toute la base est un seul bloc AES-GCM dans IndexedDB.
// La clé est dérivée du code (PBKDF2) et n'est jamais enregistrée.

const DB = 'bilans-kine', STORE = 'kv', ITER = 600000;
const enc = new TextEncoder(), dec = new TextDecoder();
let key = null, salt = null, chain = Promise.resolve();

export let data = null;

export const uid = () => crypto.randomUUID();

export function emptyData() {
  return {
    v: 1,
    profile: { name: '', title: 'Masseur-kinésithérapeute', cabinet: '', address: '', phone: '', email: '', rpps: '' },
    templates: {}, patients: [], bilans: [],
    lastBackup: null, reminderDays: 7,
  };
}

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

async function derive(secret, s, iterations = ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: s, iterations, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function seal(k, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(obj)));
  return { iv, buf: new Uint8Array(buf) };
}

async function unseal(k, { iv, buf }) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, k, buf);
  return JSON.parse(dec.decode(plain));
}

export async function hasVault() {
  return !!(await idb('readonly', s => s.get('vault')));
}

export async function createVault(code) {
  salt = crypto.getRandomValues(new Uint8Array(16));
  key = await derive(code, salt);
  data = emptyData();
  await save();
  navigator.storage?.persist?.();
}

export async function unlock(code) {
  const vault = await idb('readonly', s => s.get('vault'));
  const k = await derive(code, vault.salt);
  try {
    data = await unseal(k, vault);
  } catch {
    return false;
  }
  key = k;
  salt = vault.salt;
  return true;
}

export function lock() {
  return chain.finally(() => { key = salt = data = null; });
}

// Les écritures sont sérialisées pour qu'une ancienne version n'écrase pas la nouvelle.
export function save() {
  if (!key) return chain;
  const k = key, s = salt, snapshot = structuredClone(data);
  chain = chain.catch(() => {}).then(async () => {
    const sealed = await seal(k, snapshot);
    await idb('readwrite', st => st.put({ salt: s, ...sealed }, 'vault'));
  });
  return chain;
}

export function wipe() {
  key = salt = data = null;
  return idb('readwrite', s => s.delete('vault'));
}

const b64 = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// Fichiers échangés (sauvegarde ou dossier patient), chiffrés par mot de passe.
export async function encryptFile(kind, payload, password) {
  const s = crypto.getRandomValues(new Uint8Array(16));
  const { iv, buf } = await seal(await derive(password, s), payload);
  return JSON.stringify({ app: DB, kind, v: 1, salt: b64(s), iv: b64(iv), data: b64(buf) });
}

export async function decryptFile(text, password) {
  let f;
  try { f = JSON.parse(text); } catch { throw new Error('Ce fichier n\'est pas une sauvegarde Bilans kiné.'); }
  if (f?.app !== DB || f.v !== 1) throw new Error('Ce fichier n\'est pas une sauvegarde Bilans kiné.');
  try {
    const k = await derive(password, unb64(f.salt));
    return { kind: f.kind, payload: await unseal(k, { iv: unb64(f.iv), buf: unb64(f.data) }) };
  } catch {
    throw new Error('Mot de passe incorrect ou fichier abîmé.');
  }
}

export function replaceData(next) {
  data = { ...emptyData(), ...next };
  return save();
}

// Import d'un dossier patient : ajoute, et garde la version la plus récente en cas de doublon.
export function mergeDossier({ patient, bilans }) {
  const upsert = (list, item) => {
    const i = list.findIndex(x => x.id === item.id);
    if (i < 0) list.push(item);
    else if ((item.updated || '') > (list[i].updated || '')) list[i] = item;
  };
  upsert(data.patients, patient);
  bilans.forEach(b => upsert(data.bilans, b));
  return save();
}
