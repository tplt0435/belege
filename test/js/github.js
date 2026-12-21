// Zentrale Ablage: ein PRIVATES GitHub-Repository des Inhabers (kostenlos, ohne Ablaufdatum, mit Versionsverlauf).
// Zugriff über die offizielle REST-API mit einem fein eingeschränkten Zugangsschlüssel (nur dieses Repository,
// nur „Contents: Read and write“). Es werden ausschließlich verschlüsselte Dateien übertragen.

import { zuB64, ausB64 } from './krypto.js';

export class AblageFehler extends Error {
  constructor(text, art, status) { super(text); this.name = 'AblageFehler'; this.art = art; this.status = status; }
}

export function ablage({ owner, repo, token, api }) {
  const basis = (api || 'https://api.github.com').replace(/\/$/, '');
  const pfadUrl = p => `${basis}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${p.split('/').map(encodeURIComponent).join('/')}`;

  async function anfrage(url, opt = {}) {
    let r;
    try {
      r = await fetch(url, {
        method: opt.method || 'GET', cache: 'no-store',
        headers: Object.assign({ Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, opt.body ? { 'Content-Type': 'application/json' } : {}),
        body: opt.body ? JSON.stringify(opt.body) : undefined,
      });
    } catch (e) {
      throw new AblageFehler('Keine Verbindung zur zentralen Ablage.', 'offline');
    }
    if (r.ok) return r.status === 204 ? null : r.json();
    let info = {};
    try { info = await r.json(); } catch (e) { /* keine Details */ }
    const msg = String(info.message || '');
    if (r.status === 401) throw new AblageFehler('Der Zugangsschlüssel ist ungültig oder abgelaufen. Bitte unter Einstellungen → Synchronisierung einen neuen eintragen.', 'zugang', 401);
    if (r.status === 404 && opt.leer404) return null;
    if (r.status === 404) throw new AblageFehler('Repository nicht gefunden oder der Zugangsschlüssel hat keinen Zugriff darauf.', 'nichtgefunden', 404);
    if (r.status === 409 || (r.status === 422 && /sha/i.test(msg))) throw new AblageFehler('Die Daten wurden gleichzeitig auf einem anderen Gerät geändert.', 'konflikt', r.status);
    if (r.status === 403 && /rate limit/i.test(msg)) throw new AblageFehler('Zu viele Anfragen – der Abgleich wird später automatisch wiederholt.', 'limit', 403);
    if (r.status === 403) throw new AblageFehler('Der Zugangsschlüssel darf dieses Repository nicht ändern (Berechtigung „Contents: Read and write“ fehlt).', 'recht', 403);
    if (r.status >= 500) throw new AblageFehler('Die zentrale Ablage ist vorübergehend nicht erreichbar.', 'offline', r.status);
    throw new AblageFehler('Fehler der zentralen Ablage (' + r.status + (msg ? ': ' + msg : '') + ').', 'unbekannt', r.status);
  }

  return {
    // Repository prüfen: existiert, privat, Schreibrecht
    async pruefen() {
      const info = await anfrage(`${basis}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
      return { privat: !!info.private, schreiben: !info.permissions || !!(info.permissions.push || info.permissions.admin), name: info.full_name, standardZweig: info.default_branch };
    },
    // Datei lesen → { sha, bytes } oder null (fehlt)
    async lesen(pfad, ref) {
      const info = await anfrage(pfadUrl(pfad) + (ref ? '?ref=' + encodeURIComponent(ref) : ''), { leer404: true });
      if (!info) return null;
      if (Array.isArray(info)) throw new AblageFehler('Unerwarteter Ordner in der Ablage: ' + pfad, 'unbekannt');
      let b64 = info.content;
      if ((!b64 || info.encoding === 'none') && info.size > 0) {
        const blob = await anfrage(`${basis}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${info.sha}`);
        b64 = blob.content;
      }
      return { sha: info.sha, bytes: ausB64(b64 || '') };
    },
    // Datei schreiben (nur wenn sie noch dem Stand „sha“ entspricht) → neuer sha
    async schreiben(pfad, bytes, sha, nachricht) {
      const body = { message: nachricht || 'Derletal', content: zuB64(bytes) };
      if (sha) body.sha = sha;
      const r = await anfrage(pfadUrl(pfad), { method: 'PUT', body });
      return r.content.sha;
    },
    // Datei entfernen (nur wenn sie noch dem Stand „sha“ entspricht) – v3.3: PDFs endgültig gelöschter Belege
    async entfernen(pfad, sha, nachricht) {
      await anfrage(pfadUrl(pfad), { method: 'DELETE', body: { message: nachricht || 'Derletal', sha } });
    },
    // Dateinamen eines Ordners
    async ordner(pfad) {
      const l = await anfrage(pfadUrl(pfad), { leer404: true });
      return Array.isArray(l) ? l.filter(x => x.type === 'file').map(x => x.name) : [];
    },
    // Versionsverlauf einer Datei
    async verlauf(pfad, anzahl = 40) {
      const l = await anfrage(`${basis}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?path=${encodeURIComponent(pfad)}&per_page=${anzahl}`);
      return (l || []).map(c => ({ sha: c.sha, zeit: (c.commit && (c.commit.committer || c.commit.author) || {}).date, text: c.commit ? c.commit.message : '' }));
    },
  };
}
