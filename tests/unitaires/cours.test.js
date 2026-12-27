'use strict';
const { test, describe, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { creerCours } = require('../../src/principal/cours.js');
const { creerStockage } = require('../../src/principal/stockage.js');

const T0 = Date.parse('2026-12-24T18:00Z'), MIN = 60000;
const serie = (v) => ({ d: ['2026-12-23', '2026-12-24'], v: [1, v] });
const pas = () => new Promise((r) => setImmediate(r));

describe('suivi des cours', () => {
  beforeEach(() => mock.timers.enable({ apis: ['Date'], now: T0 }));
  afterEach(() => mock.timers.reset());

  test('4 demandes à la fois au maximum, chaque ligne une seule fois', async () => {
    let actives = 0, max = 0; const vus = [];
    const c = creerCours({ ids: () => [...'abcdefghijkl'], chercher: async (id) => { vus.push(id); max = Math.max(max, ++actives); await pas(); actives--; return serie(2); } });
    await c.actualiser();
    assert.equal(max, 4); assert.deepEqual(vus.sort(), [...'abcdefghijkl']);
    assert.equal(c.etat().enCours, false); assert.equal(c.etat().heure, T0);
  });

  test('échec : la dernière valeur, sa date et l’heure restent, et l’échec est signalé', async () => {
    const sauves = [];
    const c = creerCours({ ids: () => ['a', 'b'], gardes: { heure: T0 - 60 * MIN, series: { a: serie(5), b: serie(6) } }, sauver: (x) => sauves.push(x),
      chercher: async () => { throw new Error('Yahoo 429'); } });
    await c.actualiser();
    const e = c.etat();
    assert.deepEqual(e.series, { a: serie(5), b: serie(6) }); assert.equal(e.heure, T0 - 60 * MIN);
    assert.deepEqual(e.echecs, [{ id: 'a', raison: 'Yahoo 429' }, { id: 'b', raison: 'Yahoo 429' }]);
    assert.equal(e.demandes, 2); assert.equal(sauves.length, 0);
  });

  test('échec sans valeur connue : rien n’est inventé', async () => {
    const c = creerCours({ ids: () => ['a'], chercher: async () => { throw new Error('x'); } });
    await c.actualiser();
    assert.deepEqual(c.etat().series, {}); assert.equal(c.etat().heure, null);
  });

  test('un échec disparaît à l’actualisation réussie suivante', async () => {
    let panne = true;
    const c = creerCours({ ids: () => ['a'], chercher: async () => { if (panne) throw new Error('x'); return serie(3); } });
    await c.actualiser(); assert.equal(c.etat().echecs.length, 1);
    panne = false; await c.actualiser();
    assert.equal(c.etat().echecs.length, 0); assert.deepEqual(c.etat().series.a, serie(3));
  });

  test('un cours reçu depuis moins de 5 minutes n’est pas redemandé', async () => {
    let n = 0;
    const c = creerCours({ ids: () => ['a'], chercher: async () => { n++; return serie(n); } });
    await c.actualiser(); mock.timers.tick(4 * MIN); await c.actualiser(); assert.equal(n, 1);
    assert.equal(c.etat().heure, T0, 'l’heure affichée est celle de la réception');
    mock.timers.tick(MIN); await c.actualiser(); assert.equal(n, 2); assert.equal(c.etat().heure, T0 + 5 * MIN);
  });

  test('deux demandes en même temps : une seule actualisation', async () => {
    let n = 0;
    const c = creerCours({ ids: () => ['a'], chercher: async () => { n++; await pas(); return serie(1); } });
    await Promise.all([c.actualiser(), c.actualiser()]); assert.equal(n, 1);
  });

  test('changement d’indice Nasdaq pendant une actualisation : le nouvel indice est chargé', async () => {
    let ids = ['ixic', 'a'];
    const c = creerCours({ ids: () => ids, chercher: async (id) => { await pas(); if (id === 'a') ids = ['ndx', 'a']; await pas(); return serie(1); } });
    await c.actualiser(); assert.ok(c.etat().series.ndx);
  });

  test('fichier de cours abîmé : seules les séries correctes sont reprises', () => {
    const c = creerCours({ ids: () => [], chercher: null, gardes: { heure: 'hier', series: { a: serie(1), b: { d: ['2026-12-24'], v: [] }, c: { d: ['x'], v: [1] }, d: null, e: { d: ['2026-12-24'], v: [null] } } } });
    assert.deepEqual(Object.keys(c.etat().series), ['a']); assert.equal(c.etat().heure, null);
    for (const gardes of [null, 3, {}, { series: null }]) assert.deepEqual(creerCours({ ids: () => [], gardes }).etat().series, {});
  });
});

describe('enregistrement', () => {
  let dossier;
  beforeEach(() => { dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'momentum-')); });
  afterEach(() => fs.rmSync(dossier, { recursive: true, force: true }));

  test('écrit, relit, et ne laisse pas de fichier provisoire', () => {
    const s = creerStockage(path.join(dossier, 'nouveau'));
    s.ecrire('reglages', { a: 'é' }); s.ecrire('reglages', { a: 'è' });
    assert.deepEqual(creerStockage(path.join(dossier, 'nouveau')).lire('reglages'), { a: 'è' });
    assert.deepEqual(fs.readdirSync(path.join(dossier, 'nouveau')), ['reglages.json']);
  });
  test('fichier absent ou abîmé : null', () => {
    fs.writeFileSync(path.join(dossier, 'cours.json'), '{"heure":12,"ser');
    const s = creerStockage(dossier); assert.equal(s.lire('cours'), null); assert.equal(s.lire('rien'), null);
  });
  test('fermeture juste après un changement : le réglage est écrit', () => {
    const s = creerStockage(dossier);
    s.ecrireBientot('reglages', { n: 1 }); s.ecrireBientot('reglages', { n: 2 });
    assert.equal(s.lire('reglages'), null);
    s.finir(); assert.deepEqual(s.lire('reglages'), { n: 2 });
  });
});
