// Neue Datensätze anlegen (aus Menü, Tab-Leiste, Befehlspalette und Seiten)
import { geheZu } from './kern.js';
import { fehlerToast } from './ui.js';
import { daten, laden } from './zustand.js';
import * as A from './aktionen.js';
import * as G from './geschaeft.js';
const c = () => daten.get().c;
export async function neu(art) {
  try {
    if (art === 'RE' || art === 'ANG') { const b = await A.neuerEntwurf(art); await laden(); geheZu((art === 'RE' ? 'rechnungen/' : 'angebote/') + b.id); }
    else if (art === 'kunde') { const k = A.neuerKunde(); await A.kundeSpeichern(k); await laden(); geheZu('kunden/' + k.id + '?neu=1'); }
    else if (art === 'vertrag') { const v = G.neuerVertrag(c()); await A.vertragSpeichern(v); await laden(); geheZu('vertraege/' + v.id + '?neu=1'); }
    else if (art === 'leistung') geheZu('leistungen?neu=1');
    else if (art === 'import') geheZu('rechnungen/import');
    else if (art === 'scan') geheZu('rechnungen/scan');
  } catch (e) { fehlerToast(e); }
}
export const NEU = [['RE', 'Rechnung', 'receipt-euro'], ['ANG', 'Angebot', 'file-pen-line'], ['kunde', 'Kunde', 'user-plus'], ['vertrag', 'Vertrag', 'repeat'], ['leistung', 'Leistung', 'list'], ['scan', 'Rechnung scannen', 'scan-line']];

