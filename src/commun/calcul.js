/* Calcul commun à la fenêtre et au processus principal. Aucune dépendance à Electron.
   Chargé par <script> dans la fenêtre (objet global Calcul) et par require() ailleurs. */
(function (racine) {
'use strict';

const H = [1, 3, 6, 12];
const FAM = {
  actions: { nom: 'Indices actions', u: '%' },
  mat: { nom: 'Matières premières', u: '%' },
  taux: { nom: 'Taux à 10 ans', u: 'pb' },
  dev: { nom: 'Devises', u: '%' },
  vol: { nom: 'Volatilité', u: '%' },
};
const ACTIFS = [
  { id: 'spx', nom: 'SP500', unite: 'points', fam: 'actions', dec: 0 },
  { id: 'nasdaq', nom: 'Nasdaq', unite: 'points', fam: 'actions', dec: 0 },
  { id: 'stoxx', nom: 'STOXX600', unite: 'points', fam: 'actions', dec: 1 },
  { id: 'cuivre', nom: 'Copper', unite: '$ la livre', fam: 'mat', dec: 2 },
  { id: 'brent', nom: 'Brent', unite: '$ le baril', fam: 'mat', dec: 2 },
  { id: 'or', nom: 'Gold ounce', unite: '$ l’once', fam: 'mat', dec: 0 },
  { id: 'cuor', nom: 'Copper/\u200bgold', unite: 'ratio × 1 000', fam: 'mat', dec: 3, ratio: ['cuivre', 'or'], k: 1000 },
  { id: 'us10', nom: 'US 10Y', unite: 'rendement', fam: 'taux', dec: 2, pc: 1 },
  { id: 'de10', nom: 'German 10Y', unite: 'rendement', fam: 'taux', dec: 2, pc: 1 },
  { id: 'dxy', nom: 'DXY', unite: 'indice dollar', fam: 'dev', dec: 2 },
  { id: 'usdjpy', nom: 'USD/JPY', unite: 'yens pour 1 $', fam: 'dev', dec: 2 },
  { id: 'usdeur', nom: 'USD/EUR', unite: 'euros pour 1 $', fam: 'dev', dec: 4 },
  { id: 'vix', nom: 'VIX', unite: 'points', fam: 'vol', dec: 2 },
];
const PAL = { classique: ['#5bbf86', '#f7d35c', '#ee7266'], daltonien: ['#6fb1ea', '#f2ead0', '#e8873a'] };
const MIN = 22, MAX = 76; // hauteur d'une ligne, en pixels
const DEF = () => ({
  taille: 'auto', coul: [...PAL.classique], nasdaq: 'ixic', inv: [],
  seuils: {
    actions: { bas: [-2, -4, -6, -8], haut: [2, 4, 6, 8] },
    mat: { bas: [-3, -6, -9, -12], haut: [3, 6, 9, 12] },
    taux: { bas: [-10, -20, -30, -40], haut: [10, 20, 30, 40] },
    dev: { bas: [-1, -2, -3, -4], haut: [1, 2, 3, 4] },
    vol: { bas: [-10, -15, -20, -25], haut: [10, 15, 20, 25] },
  },
});

/* --- dates --- */
const reculer = (iso, m) => {
  let [a, mo, j] = iso.split('-').map(Number);
  mo -= m; while (mo < 1) { mo += 12; a--; }
  const max = new Date(Date.UTC(a, mo, 0)).getUTCDate();
  return a + '-' + String(mo).padStart(2, '0') + '-' + String(Math.min(j, max)).padStart(2, '0');
};
// Position de la dernière date inférieure ou égale à iso, -1 s'il n'y en a pas
const auPlusTard = (s, iso) => {
  let g = 0, d = s.d.length;
  while (g < d) { const m = (g + d) >> 1; s.d[m] <= iso ? g = m + 1 : d = m; }
  return g - 1;
};

/* --- calcul --- */
const source = (a, reg) => a.id === 'nasdaq' ? reg.nasdaq : a.id;
// Identifiants à demander aux sources, selon l'indice Nasdaq choisi
const sources = (reg) => ACTIFS.filter((a) => !a.ratio).map((a) => source(a, reg));

function serie(a, series, reg) {
  if (!a.ratio) return series[source(a, reg)] || null;
  const [x, y] = a.ratio.map((i) => series[i]); if (!x || !y) return null;
  const m = new Map(y.d.map((d, i) => [d, y.v[i]])), d = [], v = [];
  x.d.forEach((q, i) => { if (m.has(q)) { d.push(q); v.push(x.v[i] / m.get(q) * a.k); } });
  return d.length ? { d, v } : null;
}

// Retire le bruit des nombres à virgule : 3,30 − 3,20 donne 9,999999999999964 pb au lieu de 10,
// et une variation égale au seuil resterait neutre. Aucun arrondi visible : 9 décimales.
const net = (x) => +x.toFixed(9);
const variation = (a, fin, ref) => net(a.pc ? (fin - ref) * 100 : (fin / ref - 1) * 100);

function calcul(a, series, reg) {
  const s = serie(a, series, reg); if (!s || !s.d.length) return null;
  const n = s.d.length - 1, fin = s.v[n], date = s.d[n];
  const h = H.map((m) => {
    const cible = reculer(date, m), i = auPlusTard(s, cible);
    if (i < 0 || (Date.parse(cible) - Date.parse(s.d[i])) / 864e5 > 10) return null;
    return { i, x: variation(a, fin, s.v[i]) };
  });
  return { s, fin, date, h };
}

function classe(a, k, x, reg) {
  const s = reg.seuils[a.fam];
  let c = x >= s.haut[k] ? 1 : x <= s.bas[k] ? -1 : 0;
  if (reg.inv.includes(a.id)) c = -c;
  return c > 0 ? 'haut' : c < 0 ? 'bas' : 'neutre';
}

/* --- réglages --- */
// Part des réglages par défaut et n'accepte que les valeurs correctes : un fichier abîmé ne bloque rien.
function reglagesValides(brut) {
  const r = DEF(), b = brut && typeof brut === 'object' ? brut : {};
  if (Number.isFinite(b.taille) && b.taille >= MIN && b.taille <= MAX) r.taille = b.taille;
  if (Array.isArray(b.coul) && b.coul.length === 3 && b.coul.every((c) => /^#[0-9a-f]{6}$/i.test(c))) r.coul = [...b.coul];
  if (b.nasdaq === 'ndx') r.nasdaq = 'ndx';
  if (Array.isArray(b.inv)) r.inv = ACTIFS.map((a) => a.id).filter((id) => b.inv.includes(id));
  for (const f in FAM) H.forEach((_, k) => {
    const haut = b.seuils?.[f]?.haut?.[k], bas = b.seuils?.[f]?.bas?.[k];
    if (Number.isFinite(haut) && Number.isFinite(bas) && haut > bas) { r.seuils[f].haut[k] = haut; r.seuils[f].bas[k] = bas; }
  });
  return r;
}

const Calcul = { H, FAM, ACTIFS, PAL, MIN, MAX, DEF, reculer, auPlusTard, source, sources, serie, variation, calcul, classe, reglagesValides };
if (typeof module === 'object' && module.exports) module.exports = Calcul; else racine.Calcul = Calcul;
})(globalThis);
