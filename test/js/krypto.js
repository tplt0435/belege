// Verschlüsselung auf dem Gerät (Web Crypto, keine Bibliothek): PBKDF2-SHA-256 → AES-GCM 256 Bit.
// Die zentrale Ablage erhält nur verschlüsselte Daten. Das Passwort verlässt das Gerät nie;
// gespeichert wird nur ein nicht exportierbarer Schlüssel in der lokalen Datenbank.

const enc = new TextEncoder(), dec = new TextDecoder();
export const ITERATIONEN = 310000;
const MAGIC = [0x44, 0x4C, 0x54, 0x31];   // "DLT1"

export const zufall = n => crypto.getRandomValues(new Uint8Array(n));

export function zuB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export const ausB64 = s => Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0));
const zuB64url = u8 => zuB64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ausB64url = s => ausB64(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4));

export async function schluessel(passwort, salt, iterationen = ITERATIONEN) {
  const basis = await crypto.subtle.importKey('raw', enc.encode(passwort.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iterationen }, basis, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function packen(u8) {
  if (typeof CompressionStream === 'undefined') return { daten: u8, gzip: false };
  const s = new Blob([u8]).stream().pipeThrough(new CompressionStream('gzip'));
  return { daten: new Uint8Array(await new Response(s).arrayBuffer()), gzip: true };
}
async function entpacken(u8) {
  const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

// Objekt → verschlüsselte Bytes: "DLT1" | Flags | IV(12) | Chiffrat
export async function verschluesseln(obj, key) {
  const { daten, gzip } = await packen(enc.encode(JSON.stringify(obj)));
  const iv = zufall(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, daten));
  const out = new Uint8Array(5 + 12 + ct.length);
  out.set(MAGIC, 0); out[4] = gzip ? 1 : 0; out.set(iv, 5); out.set(ct, 17);
  return out;
}
export class FalschesPasswort extends Error { constructor() { super('Das Passwort ist falsch oder die Daten sind beschädigt.'); this.name = 'FalschesPasswort'; } }
export async function entschluesseln(u8, key) {
  if (u8.length < 18 || MAGIC.some((b, i) => u8[i] !== b)) throw new Error('Unbekanntes Dateiformat');
  let klar;
  try { klar = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.subarray(5, 17) }, key, u8.subarray(17))); }
  catch (e) { throw new FalschesPasswort(); }
  if (u8[4] & 1) klar = await entpacken(klar);
  return JSON.parse(dec.decode(klar));
}

// Schlüsselbeschreibung für die zentrale Ablage (ohne Geheimnis): Salt, Iterationen, Prüfwert
export async function schluesselBeschreibung(passwort) {
  const salt = zufall(16);
  const key = await schluessel(passwort, salt);
  const pruef = await verschluesseln({ pruefung: 'derletal' }, key);
  return { key, beschreibung: { format: 'derletal-schluessel', version: 1, kdf: 'PBKDF2-SHA256', iterationen: ITERATIONEN, salt: zuB64(salt), pruefwert: zuB64(pruef) } };
}
export async function schluesselPruefen(passwort, b) {
  if (!b || b.format !== 'derletal-schluessel') throw new Error('Die Schlüsselbeschreibung in der Ablage fehlt oder ist ungültig.');
  const key = await schluessel(passwort, ausB64(b.salt), b.iterationen || ITERATIONEN);
  const p = await entschluesseln(ausB64(b.pruefwert), key);
  if (!p || p.pruefung !== 'derletal') throw new FalschesPasswort();
  return key;
}

// Einrichtungscode für ein weiteres Gerät: Zugangsdaten, mit dem Passwort verschlüsselt
export async function einrichtungscode(daten, passwort) {
  const salt = zufall(16);
  const key = await schluessel(passwort, salt, 150000);
  const ct = await verschluesseln(daten, key);
  const out = new Uint8Array(16 + ct.length); out.set(salt, 0); out.set(ct, 16);
  return 'DLT-' + zuB64url(out);
}
export async function einrichtungscodeLesen(code, passwort) {
  const s = String(code || '').replace(/\s/g, '');
  if (!s.startsWith('DLT-')) throw new Error('Das ist kein gültiger Einrichtungscode.');
  const u8 = ausB64url(s.slice(4));
  const key = await schluessel(passwort, u8.subarray(0, 16), 150000);
  return entschluesseln(u8.subarray(16), key);
}

export async function sha256(u8) {
  const h = await crypto.subtle.digest('SHA-256', u8);
  return Array.from(new Uint8Array(h)).map(x => x.toString(16).padStart(2, '0')).join('');
}
