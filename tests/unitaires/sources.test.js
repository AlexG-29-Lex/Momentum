'use strict';
const { test, describe, before, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { YAHOO, lireYahoo, lireBund, champs, chercher } = require('../../src/principal/sources.js');
const C = require('../../src/commun/calcul.js');

const dossier = path.join(__dirname, '../reponses');
const yahooEnregistre = (id) => JSON.parse(fs.readFileSync(path.join(dossier, 'yahoo', id + '.json'), 'utf8'));
const csvEnregistre = () => fs.readFileSync(path.join(dossier, 'bundesbank.csv'), 'utf8');
const s = (iso) => Date.parse(iso) / 1000;

// 25 séances de remplissage : une série de moins de 20 jours est refusée
const passe = Array.from({ length: 25 }, (_, i) => s('2026-05-01T14:00Z') + i * 86400);
function reponse(points, meta) {
  return { chart: { error: null, result: [{ meta: { gmtoffset: 0, ...meta },
    timestamp: [...passe, ...points.map((p) => s(p[0]))], indicators: { quote: [{ close: [...passe.map(() => 1), ...points.map((p) => p[1])] }] } }] } };
}
const fin = (serie, n) => serie.d.slice(-n).map((d, i) => [d, serie.v.slice(-n)[i]]);

before(() => mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T12:00Z') }));
after(() => mock.timers.reset());

describe('Yahoo', () => {
  test('séances datées de minuit à New York, lues en hiver : été et hiver gardent leur jour', () => {
    // Le décalage reçu est celui d'hiver (−5 h), même pour les séances d'été (−4 h)
    const r = lireYahoo(reponse([['2026-07-15T04:00Z', 10], ['2026-07-16T04:00Z', 11], ['2026-12-15T05:00Z', 12], ['2026-12-16T05:00Z', 13]], { gmtoffset: -18000 }));
    assert.deepEqual(fin(r, 4), [['2026-07-15', 10], ['2026-07-16', 11], ['2026-12-15', 12], ['2026-12-16', 13]]);
  });
  test('séances datées de minuit à New York, lues en été', () => {
    const r = lireYahoo(reponse([['2026-07-15T04:00Z', 10], ['2026-12-15T05:00Z', 12]], { gmtoffset: -14400 }));
    assert.deepEqual(fin(r, 2), [['2026-07-15', 10], ['2026-12-15', 12]]);
  });
  test('devises datées de minuit à Londres, été et hiver', () => {
    const points = [['2026-07-14T23:00Z', 10], ['2026-12-15T00:00Z', 12]];
    for (const gmtoffset of [0, 3600]) assert.deepEqual(fin(lireYahoo(reponse(points, { gmtoffset })), 2), [['2026-07-15', 10], ['2026-12-15', 12]]);
  });
  test('clôtures vides ignorées', () => {
    const r = lireYahoo(reponse([['2026-12-15T14:00Z', 10], ['2026-12-16T14:00Z', null], ['2026-12-17T14:00Z', undefined], ['2026-12-18T14:00Z', 12]]));
    assert.deepEqual(fin(r, 2), [['2026-12-15', 10], ['2026-12-18', 12]]);
    assert.ok(r.v.every(Number.isFinite));
  });
  test('le dernier point est le cours actuel, pas la dernière clôture', () => {
    const r = lireYahoo(reponse([['2026-12-23T14:30Z', 10], ['2026-12-24T14:30Z', 11]], { gmtoffset: -18000, regularMarketPrice: 11.5, regularMarketTime: s('2026-12-24T17:00Z') }));
    assert.deepEqual(fin(r, 2), [['2026-12-23', 10], ['2026-12-24', 11.5]]);
  });
  test('cours actuel d’un jour sans clôture : il est ajouté', () => {
    const r = lireYahoo(reponse([['2026-12-23T14:30Z', 10], ['2026-12-24T14:30Z', null]], { gmtoffset: -18000, regularMarketPrice: 11.5, regularMarketTime: s('2026-12-24T17:00Z') }));
    assert.deepEqual(fin(r, 2), [['2026-12-23', 10], ['2026-12-24', 11.5]]);
  });
  test('430 jours gardés au maximum', () => assert.equal(lireYahoo(yahooEnregistre('spx')).d[0] >= '2025-10-23', true));
  test('réponse d’erreur, réponse sans cours : refusées', () => {
    assert.throws(() => lireYahoo({ chart: { result: null, error: { code: 'Not Found' } } }));
    assert.throws(() => lireYahoo({ chart: { error: null, result: [{ meta: { gmtoffset: 0 }, timestamp: [s('2026-12-24T14:30Z')], indicators: { quote: [{ close: [1] }] } }] } }), /série vide/);
  });
});

describe('Bundesbank', () => {
  const remplissage = Array.from({ length: 20 }, (_, i) => `A,"Titre, avec virgules",2026-11-${String(i + 1).padStart(2, '0')},3.10,A`);
  test('virgules entre guillemets', () => {
    assert.deepEqual(champs('a,"b, c, d",2026-12-23,3.24', ','), ['a', 'b, c, d', '2026-12-23', '3.24']);
    const r = lireBund(['CLE,TITRE,TIME_PERIOD,OBS_VALUE,ETAT', ...remplissage, 'A,"Un, deux, trois",2026-12-23,3.24,A'].join('\r\n'));
    assert.deepEqual(fin(r, 1), [['2026-12-23', 3.24]]);
  });
  test('valeur manquante ignorée, quelle que soit son écriture', () => {
    const r = lireBund(['CLE,TITRE,TIME_PERIOD,OBS_VALUE,ETAT', ...remplissage, 'A,"x, y",2026-12-22,,K', 'A,"x, y",2026-12-23,.,K', 'A,"x, y",2026-12-24,NaN,K'].join('\n'));
    assert.equal(r.d.at(-1), '2026-11-20');
  });
  test('variante avec points-virgules, virgule décimale et marque d’ordre des octets', () => {
    const r = lireBund('\uFEFF' + ['CLE;TIME_PERIOD;OBS_VALUE', ...Array.from({ length: 20 }, (_, i) => `A;2026-11-${String(i + 1).padStart(2, '0')};3,1`), 'A;2026-12-23;3,24'].join('\r\n'));
    assert.deepEqual(fin(r, 1), [['2026-12-23', 3.24]]);
  });
  test('page d’erreur à la place du CSV : refusée', () => assert.throws(() => lireBund('<html><body>Service unavailable</body></html>'), /série vide/));
  test('valeurs de contrôle : −6 pb à 1 mois et +38 pb à 12 mois au 23/12/2026', () => {
    const r = C.calcul(C.ACTIFS.find((a) => a.id === 'de10'), { de10: lireBund(csvEnregistre()) }, C.DEF());
    assert.equal(r.date, '2026-12-23'); assert.equal(r.fin, 3.24);
    assert.equal(r.h[0].x, -6); assert.equal(r.h[3].x, 38);
  });
});

describe('valeurs de contrôle de la partie 8, dernier cours', () => {
  for (const [id, v] of Object.entries({ spx: 7430.93, ixic: 25187.15, stoxx: 658.61, cuivre: 5.5125, brent: 87.94, or: 3651.5, us10: 5.028 }))
    test(id, () => assert.deepEqual(fin(lireYahoo(yahooEnregistre(id)), 1), [['2026-12-24', v]]));
});

describe('demandes', () => {
  const ok = (corps, texte) => ({ ok: true, status: 200, json: async () => corps, text: async () => texte });
  test('adresse et en-tête de navigateur pour Yahoo', async () => {
    const vus = [];
    await chercher('spx', async (url, o) => { vus.push([url, o.headers['User-Agent']]); return ok(yahooEnregistre('spx')); });
    assert.equal(vus.length, 1);
    assert.equal(vus[0][0], 'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=2y&interval=1d');
    assert.match(vus[0][1], /^Mozilla\/5\.0/);
  });
  test('Yahoo : le second serveur est essayé si le premier échoue', async () => {
    const hotes = [];
    const r = await chercher('or', async (url) => { hotes.push(new URL(url).host); return hotes.length === 1 ? { ok: false, status: 429 } : ok(yahooEnregistre('or')); });
    assert.deepEqual(hotes, ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']); assert.equal(r.v.at(-1), 3651.5);
  });
  test('Yahoo : erreur transmise si les deux échouent', () => assert.rejects(chercher('or', async () => ({ ok: false, status: 429 })), /Yahoo 429/));
  test('Bundesbank : adresse, format demandé et erreur', async () => {
    let vu;
    await chercher('de10', async (url, o) => { vu = [url, o.headers.Accept]; return ok(null, csvEnregistre()); });
    assert.equal(vu[0], 'https://api.statistiken.bundesbank.de/rest/data/BBSSY/D.REN.EUR.A630.000000WT1010.A?lang=en&startPeriod=2025-10-23');
    assert.equal(vu[1], 'application/vnd.sdmx.data+csv;version=1.0.0');
    await assert.rejects(chercher('de10', async () => ({ ok: false, status: 503 })), /Bundesbank 503/);
  });
  test('les 12 lignes Yahoo du cahier des charges, Nasdaq 100 compris', () => assert.equal(Object.keys(YAHOO).length, 12));
});
