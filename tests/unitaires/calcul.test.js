'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../src/commun/calcul.js');

const actif = (id) => C.ACTIFS.find((a) => a.id === id);
const S = (o) => ({ d: Object.keys(o).sort(), v: Object.keys(o).sort().map((k) => o[k]) });
const reg = C.DEF();
const h = (id, series, r = reg) => C.calcul(actif(id), series, r).h;

describe('règle 1 : date de référence', () => {
  for (const [de, mois, attendu] of [
    ['2026-12-24', 1, '2026-11-24'], ['2026-12-24', 12, '2025-12-24'],
    ['2026-02-15', 3, '2025-11-15'], ['2026-01-10', 1, '2025-12-10'], ['2026-06-30', 6, '2025-12-30'],
    ['2026-12-31', 1, '2026-11-30'], ['2026-03-31', 1, '2026-02-28'], ['2026-08-31', 6, '2026-02-28'],
    ['2028-03-31', 1, '2028-02-29'], ['2028-02-29', 12, '2027-02-28'], ['2028-02-29', 1, '2028-01-29'], ['2029-02-28', 12, '2028-02-28'],
  ]) test(`${de} moins ${mois} mois = ${attendu}`, () => assert.equal(C.reculer(de, mois), attendu));
});

describe('règle 2 : cours de référence', () => {
  test('la clôture du jour même est prise si elle existe', () => {
    const [un] = h('spx', { spx: S({ '2026-11-23': 90, '2026-11-24': 100, '2026-11-25': 200, '2026-12-24': 110 }) });
    assert.equal(un.i, 1); assert.equal(un.x, 10);
  });
  test('sinon la dernière clôture qui précède, jamais la suivante', () => {
    const [un] = h('spx', { spx: S({ '2026-11-20': 100, '2026-11-25': 200, '2026-12-24': 105 }) });
    assert.equal(un.i, 0); assert.equal(un.x, 5);
  });
  test('10 jours d’écart : accepté ; 11 jours : pas de valeur', () => {
    assert.equal(h('spx', { spx: S({ '2026-11-14': 100, '2026-12-24': 105 }) })[0].x, 5);
    assert.equal(h('spx', { spx: S({ '2026-11-13': 100, '2026-12-24': 105 }) })[0], null);
  });
  test('série trop courte : pas de valeur', () => {
    assert.deepEqual(h('spx', { spx: S({ '2026-12-23': 100, '2026-12-24': 105 }) }), [null, null, null, null]);
  });
  test('aucun cours : pas de calcul', () => assert.equal(C.calcul(actif('spx'), {}, reg), null));
});

describe('règle 3 : variation', () => {
  test('en pourcentage', () => assert.equal(h('or', { or: S({ '2026-11-24': 80, '2026-12-24': 60 }) })[0].x, -25));
  test('des taux, en points de base', () => {
    const x = h('de10', { de10: S({ '2025-12-23': 2.86, '2026-11-23': 3.30, '2026-12-23': 3.24 }) });
    assert.equal(x[0].x, -6); assert.equal(x[3].x, 38);
  });
});

describe('règle 4 : ratio cuivre/or', () => {
  test('uniquement les jours où les deux cours existent, multiplié par 1 000', () => {
    const series = { cuivre: S({ '2026-12-21': 4, '2026-12-22': 5, '2026-12-24': 6 }), or: S({ '2026-12-21': 2000, '2026-12-23': 2500, '2026-12-24': 3000 }) };
    assert.deepEqual(C.serie(actif('cuor'), series, reg), { d: ['2026-12-21', '2026-12-24'], v: [2, 2] });
  });
  test('rien si l’un des deux manque ou s’ils n’ont aucun jour commun', () => {
    assert.equal(C.serie(actif('cuor'), { cuivre: S({ '2026-12-24': 6 }) }, reg), null);
    assert.equal(C.serie(actif('cuor'), { cuivre: S({ '2026-12-24': 6 }), or: S({ '2026-12-23': 3000 }) }, reg), null);
  });
});

describe('règle 5 : seuils et valeur exacte', () => {
  test('1,96 % s’affiche 2,0 % mais reste neutre ; 2 % est en hausse', () => {
    assert.equal(C.classe(actif('spx'), 0, 1.96, reg), 'neutre');
    assert.equal(C.classe(actif('spx'), 0, 2, reg), 'haut');
    assert.equal(C.classe(actif('spx'), 0, -1.96, reg), 'neutre');
    assert.equal(C.classe(actif('spx'), 0, -2, reg), 'bas');
  });
  test('un taux qui varie d’exactement 10, 20, 30 ou 40 pb atteint toujours le seuil', () => {
    const a = actif('de10');
    for (let r = 50; r <= 600; r++) C.H.forEach((_, k) => {
      const s = reg.seuils.taux.haut[k];
      assert.equal(C.classe(a, k, C.variation(a, (r + s) / 100, r / 100), reg), 'haut', `${r / 100} + ${s} pb`);
      assert.equal(C.classe(a, k, C.variation(a, (r - s) / 100, r / 100), reg), 'bas', `${r / 100} - ${s} pb`);
      assert.equal(C.classe(a, k, C.variation(a, (r + s - 1) / 100, r / 100), reg), 'neutre');
    });
  });
  test('chaque durée a son propre seuil', () => {
    assert.deepEqual([0, 1, 2, 3].map((k) => C.classe(actif('spx'), k, 5, reg)), ['haut', 'haut', 'neutre', 'neutre']);
  });
  test('couleurs inversées', () => {
    const r = { ...reg, inv: ['vix'] };
    assert.equal(C.classe(actif('vix'), 0, 30, r), 'bas');
    assert.equal(C.classe(actif('vix'), 0, -30, r), 'haut');
    assert.equal(C.classe(actif('vix'), 0, 0, r), 'neutre');
  });
});

describe('réglages', () => {
  test('13 lignes, 12 cours à demander, Nasdaq au choix', () => {
    assert.equal(C.ACTIFS.length, 13);
    assert.deepEqual(C.sources(reg), ['spx', 'ixic', 'stoxx', 'cuivre', 'brent', 'or', 'us10', 'de10', 'dxy', 'usdjpy', 'usdeur', 'vix']);
    assert.equal(C.sources({ ...reg, nasdaq: 'ndx' })[1], 'ndx');
  });
  test('des réglages corrects sont conservés tels quels', () => {
    const r = C.DEF(); r.taille = 40; r.coul = ['#111111', '#222222', '#333333']; r.nasdaq = 'ndx'; r.inv = ['us10', 'vix']; r.seuils.vol.haut[2] = 21.5;
    assert.deepEqual(C.reglagesValides(JSON.parse(JSON.stringify(r))), r);
  });
  test('des réglages abîmés reviennent aux valeurs par défaut, sans perdre le reste', () => {
    for (const x of [null, 3, 'x', [], {}]) assert.deepEqual(C.reglagesValides(x), C.DEF());
    const r = C.reglagesValides({ taille: 900, coul: ['rouge'], nasdaq: 'autre', inv: ['inconnu', 'vix'], seuils: { vol: { haut: [1, 15, null, 25], bas: [5, -15, -20, -25] }, dev: { haut: [3], bas: [-3] } } });
    const attendu = C.DEF(); attendu.inv = ['vix']; attendu.seuils.dev.haut[0] = 3; attendu.seuils.dev.bas[0] = -3;
    assert.deepEqual(r, attendu);
  });
});
