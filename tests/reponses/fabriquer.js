/* Fabrique les réponses de test. Usage : node tests/reponses/fabriquer.js. Voir LISEZMOI.md. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Hasard reproductible : les fichiers sont identiques à chaque fabrication
const hasard = (graine) => () => { graine = (graine * 1664525 + 1013904223) >>> 0; return graine / 2 ** 32; };
const JOUR = 86400;
const sec = (iso) => Date.parse(iso + 'T00:00Z') / 1000;
const enIso = (s) => new Date(s * 1000).toISOString().slice(0, 10);

// Décalage horaire réel d'une place à un instant donné, en secondes
function decalage(fuseau, s) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuseau, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(new Date(s * 1000)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / 1000 - s;
}
const instant = (jour, heure, fuseau) => { const s = sec(jour) + heure * 3600; return s - decalage(fuseau, s); };

const NY = 'America/New_York', LON = 'Europe/London', BER = 'Europe/Berlin';
// fichier : symbole, fuseau, heure de datation des séances, heure du dernier cours, premier cours, dernier cours, agitation, dernier cours réel (partie 8)
const LIGNES = {
  spx: ['^GSPC', NY, 9.5, 13, 5900, 7430.93, .008, true],
  ixic: ['^IXIC', NY, 9.5, 13, 19300, 25187.15, .011, true],
  ndx: ['^NDX', NY, 9.5, 13, 21200, 27640.2, .011, false],
  stoxx: ['^STOXX', BER, 9, 14, 505, 658.61, .007, true],
  cuivre: ['HG=F', NY, 0, 13, 4.1, 5.5125, .013, true],
  brent: ['BZ=F', NY, 0, 13, 73, 87.94, .018, true],
  or: ['GC=F', NY, 0, 13, 2650, 3651.5, .01, true],
  us10: ['^TNX', 'America/Chicago', 7.3334, 13, 4.55, 5.028, .009, true],
  dxy: ['DX-Y.NYB', NY, 0, 13, 107, 98.42, .004, false],
  usdjpy: ['JPY=X', LON, 0, 21, 156, 151.37, .005, false],
  usdeur: ['EUR=X', LON, 0, 21, .96, .8712, .004, false],
  vix: ['^VIX', 'America/Chicago', 8.5, 13, 17, 18.64, .05, false],
};
const FERMES = new Set(['2025-01-01', '2025-04-18', '2025-07-04', '2025-11-27', '2025-12-25', '2026-01-01', '2026-04-03', '2026-07-03', '2026-11-26']);
const PREMIER = '2024-12-24', DERNIER = '2026-12-24';
const jours = [];
for (let s = sec(PREMIER); s <= sec(DERNIER); s += JOUR) { const j = new Date(s * 1000).getUTCDay(); if (j && j < 6) jours.push(enIso(s)); }

// Marche au hasard qui part de la première valeur et arrive exactement sur la dernière
function marche(n, de, a, agitation, alea) {
  const pas = [0]; for (let i = 1; i < n; i++) pas.push(pas[i - 1] + (alea() + alea() + alea() - 1.5) * 2 * agitation);
  return pas.map((p, i) => Math.exp(Math.log(de) + p + (Math.log(a / de) - pas[n - 1]) * i / (n - 1)));
}

fs.mkdirSync(path.join(__dirname, 'yahoo'), { recursive: true });
Object.entries(LIGNES).forEach(([id, [symbole, fuseau, hSeance, hDernier, de, a, agitation]], n) => {
  const bourse = hSeance > 0, dates = bourse ? jours.filter((j) => !FERMES.has(j)) : jours;
  const v = marche(dates.length, de, a, agitation, hasard(1000 + n));
  const fin = instant(DERNIER, hDernier, fuseau);
  // Contrats à terme et devises : clôture vide les jours fériés, comme le fait Yahoo
  const close = v.map((x, i) => !bourse && FERMES.has(dates[i]) ? null : i === v.length - 1 ? a : +x.toPrecision(9));
  const reponse = { chart: { result: [{
    meta: { symbol: symbole, dataGranularity: '1d', range: '2y', exchangeTimezoneName: fuseau, gmtoffset: decalage(fuseau, fin), regularMarketTime: fin, regularMarketPrice: a },
    timestamp: dates.map((j) => Math.round(instant(j, hSeance, fuseau))),
    indicators: { quote: [{ close }] },
  }], error: null } };
  fs.writeFileSync(path.join(__dirname, 'yahoo', id + '.json'), JSON.stringify(reponse) + '\n');
});

// Bundesbank : trois valeurs réelles, le reste relié entre elles
const REELLES = [['2025-10-01', 2.71], ['2025-12-23', 2.86], ['2026-11-23', 3.30], ['2026-12-23', 3.24]];
const alea = hasard(77), taux = new Map();
for (let k = 1; k < REELLES.length; k++) {
  const [d0, v0] = REELLES[k - 1], [d1, v1] = REELLES[k], entre = jours.filter((j) => j >= d0 && j <= d1);
  marche(entre.length, v0, v1, .009, alea).forEach((x, i) => taux.set(entre[i], x.toFixed(2)));
}
const TITRE = '"Yields, derived from the term structure, on listed Federal securities, daily data"';
const lignes = ['DATAFLOW,FREQ,TITLE,TIME_PERIOD,OBS_VALUE,OBS_STATUS,OBS_COMMENT'];
for (const [j, v] of taux) lignes.push(`BBK:BBSSY(1.0),D,${TITRE},${j},${FERMES.has(j) ? ',K,"No value, public holiday"' : v + ',A,'}`);
fs.writeFileSync(path.join(__dirname, 'bundesbank.csv'), '\uFEFF' + lignes.join('\r\n') + '\r\n');
