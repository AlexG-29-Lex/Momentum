/* Lecture des sources : Yahoo Finance et Deutsche Bundesbank.
   Fonctions reprises de momentum-worker.js. "aller" est la fonction fetch à utiliser. */
'use strict';

const YAHOO = {
  spx: '^GSPC', ixic: '^IXIC', ndx: '^NDX', stoxx: '^STOXX',
  cuivre: 'HG=F', brent: 'BZ=F', or: 'GC=F',
  us10: '^TNX', dxy: 'DX-Y.NYB', usdjpy: 'JPY=X', usdeur: 'EUR=X', vix: '^VIX',
};
// Rendement quotidien de l'obligation fédérale allemande à 10 ans la plus récente
const BUND = 'https://api.statistiken.bundesbank.de/rest/data/BBSSY/D.REN.EUR.A630.000000WT1010.A';

const JOURS_GARDES = 430;
const NAVIGATEUR = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const iso = (secondes) => new Date(secondes * 1000).toISOString().slice(0, 10);
const debut = () => iso(Date.now() / 1000 - JOURS_GARDES * 86400);

async function yahoo(symbole, aller) {
  let erreur;
  for (const hote of ['query1', 'query2']) {
    try {
      const r = await aller(
        `https://${hote}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbole)}?range=2y&interval=1d`,
        { headers: { 'User-Agent': NAVIGATEUR, Accept: 'application/json' }, cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('Yahoo ' + r.status);
      return lireYahoo(await r.json());
    } catch (e) { erreur = e; }
  }
  throw erreur;
}

function lireYahoo(json) {
  const x = json.chart.result[0], m = x.meta, clotures = x.indicators.quote[0].close;
  const depuis = debut(), parJour = new Map();
  // +3 h : une séance datée de minuit garde son jour malgré le changement d'heure
  x.timestamp.forEach((t, i) => {
    if (clotures[i] == null) return;
    const jour = iso(t + m.gmtoffset + 10800);
    if (jour >= depuis) parJour.set(jour, clotures[i]);
  });
  // Dernier cours connu, éventuellement en séance
  if (m.regularMarketPrice != null && m.regularMarketTime) {
    const fin = iso(m.regularMarketTime + m.gmtoffset);
    for (const j of parJour.keys()) if (j > fin) parJour.delete(j);
    parJour.set(fin, m.regularMarketPrice);
  }
  return enSerie(parJour);
}

async function bund(aller) {
  const r = await aller(`${BUND}?lang=en&startPeriod=${debut()}`, {
    headers: { 'User-Agent': NAVIGATEUR, Accept: 'application/vnd.sdmx.data+csv;version=1.0.0' },
    cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Bundesbank ' + r.status);
  return lireBund(await r.text());
}

function champs(ligne, sep) {
  const out = []; let c = '', q = false;
  for (const k of ligne) {
    if (k === '"') q = !q; else if (k === sep && !q) { out.push(c); c = ''; } else c += k;
  }
  out.push(c); return out;
}

function lireBund(texte) {
  const lignes = texte.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = lignes[0].split(';').length > lignes[0].split(',').length ? ';' : ',';
  const tete = champs(lignes[0], sep), iJour = tete.indexOf('TIME_PERIOD'), iVal = tete.indexOf('OBS_VALUE');
  const parJour = new Map();
  for (const l of lignes) {
    const c = champs(l, sep);
    const jour = c[iJour < 0 ? 0 : iJour], brut = c[iVal < 0 ? 1 : iVal];
    if (!/^\d{4}-\d\d-\d\d$/.test(jour || '') || !/^-?\d+([.,]\d+)?$/.test(brut || '')) continue;
    parJour.set(jour, Number(brut.replace(',', '.')));
  }
  return enSerie(parJour);
}

function enSerie(parJour) {
  const d = [...parJour.keys()].sort();
  if (d.length < 20) throw new Error('série vide');
  return { d, v: d.map((j) => +parJour.get(j).toPrecision(8)) };
}

// Va chercher la série d'un identifiant (spx, ixic, de10…)
const chercher = (id, aller) => id === 'de10' ? bund(aller) : yahoo(YAHOO[id], aller);

module.exports = { YAHOO, lireYahoo, lireBund, champs, enSerie, yahoo, bund, chercher };
