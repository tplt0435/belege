// Persönliche Begrüßung nach der lokalen Gerätezeit (ohne Internet). Aktualisiert sich selbst beim Wechsel der Tageszeit.
import { useState, useEffect } from './kern.js';

// 04:30–10:59 Morgen · 11:00–17:59 Tag · 18:00–22:59 Abend · 23:00–04:29 Nacht
export function grussFuer(d) {
  const m = d.getHours() * 60 + d.getMinutes();
  if (m >= 4 * 60 + 30 && m < 11 * 60) return 'Guten Morgen';
  if (m >= 11 * 60 && m < 18 * 60) return 'Guten Tag';
  if (m >= 18 * 60 && m < 23 * 60) return 'Guten Abend';
  return 'Gute Nacht';
}
// Vorname aus „Inhaber/in“ der Unternehmensdaten (Einstellungen) – kein Name fest im Programm
export const vorname = inhaber => String(inhaber || '').trim().split(/\s+/)[0] || '';

// Liefert die aktuelle Zeit; neu gezeichnet wird nur, wenn sich Begrüßung oder Datum ändern
export function useTageszeit() {
  const [jetzt, setJetzt] = useState(() => new Date());
  useEffect(() => {
    const schluessel = d => grussFuer(d) + d.toDateString();
    let zuletzt = schluessel(new Date());
    const pruefen = () => { const d = new Date(); const k = schluessel(d); if (k !== zuletzt) { zuletzt = k; setJetzt(d); } };
    const t = setInterval(pruefen, 30000);
    const sichtbar = () => { if (!document.hidden) pruefen(); };
    document.addEventListener('visibilitychange', sichtbar);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', sichtbar); };
  }, []);
  return jetzt;
}
