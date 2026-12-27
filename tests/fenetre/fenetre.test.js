/* Essais du logiciel complet dans Electron, sans réseau.
   MOMENTUM_CAPTURES=<dossier> enregistre les captures d'écran. */
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const electron = require('electron');

const captures = process.env.MOMENTUM_CAPTURES || '';
const racine = process.platform === 'linux' && process.getuid() === 0; // Chromium refuse sinon de démarrer
let base;
before(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'momentum-fenetre-')); if (captures) fs.mkdirSync(captures, { recursive: true }); });
after(() => fs.rmSync(base, { recursive: true, force: true }));

function lancer(scenario, nom) {
  const donnees = path.join(base, nom); fs.mkdirSync(donnees, { recursive: true });
  const r = spawnSync(electron, [...(racine ? ['--no-sandbox'] : []), path.join(__dirname, 'simulateur.js'), scenario, donnees, ...(captures ? [path.resolve(captures)] : [])], { encoding: 'utf8', timeout: 60000 });
  const fichier = path.join(donnees, 'resultat.json');
  assert.ok(fs.existsSync(fichier), 'pas de résultat : ' + r.stderr);
  const resultat = JSON.parse(fs.readFileSync(fichier, 'utf8')); fs.rmSync(fichier);
  assert.equal(resultat.plantage, undefined); assert.equal(r.status, 0, 'le logiciel doit s’arrêter à la fermeture de la fenêtre');
  assert.deepEqual(resultat.erreurs, []);
  assert.deepEqual(resultat.telechargements, [], 'seuls Yahoo et la Bundesbank doivent être contactés');
  return resultat;
}
const sansDefilement = (v) => { assert.ok(v.hauteur[1] <= v.hauteur[0], `hauteur ${v.hauteur}`); assert.ok(v.largeur[1] <= v.largeur[0], `largeur ${v.largeur}`); };
const ligne = (v, id) => v.lignes.find((l) => l.id === id);
const espaces = (s) => s.replace(/\s/g, ' ');

test('cours affichés, réglages conservés, puis sans internet', async (t) => {
  const un = lancer('normal', 'suite');
  await t.test('les 13 lignes affichent un cours et sa date', () => {
    assert.equal(un.depart.lignes.length, 13); assert.equal(un.depart.avis, '');
    for (const l of un.depart.lignes) { assert.match(l.valeur, /\d/, l.nom); assert.equal(l.date, l.id === 'de10' ? '23 déc.' : '24 déc.', l.nom); assert.ok(l.cases.every((c) => /\d/.test(c[0])), l.nom); }
    assert.equal(espaces(ligne(un.depart, 'spx').valeur), '7 431'); assert.equal(ligne(un.depart, 'cuivre').valeur, '5,51');
    assert.equal(espaces(ligne(un.depart, 'de10').valeur), '3,24 %');
    assert.match(un.depart.etat, /^Mis à jour le 24 décembre à \d\d:\d\d$/);
  });
  await t.test('German 10Y : −6 pb à 1 mois et +38 pb à 12 mois', () => {
    const c = ligne(un.depart, 'de10').cases; assert.deepEqual([c[0], c[3]], [['−6 pb', 'neutre'], ['+38 pb', 'neutre']]);
  });
  await t.test('tout tient dans une fenêtre de 1366 × 640, police embarquée chargée', () => { sansDefilement(un.depart); assert.equal(un.depart.police, true); });
  await t.test('le graphique s’ouvre', () => { assert.ok(un.graphique.chemin > 1000); assert.match(un.graphique.texte, /3,24 %/); });
  await t.test('12 demandes au premier chargement, puis seulement le Nasdaq 100', () => {
    assert.equal(un.demandes.length, 13); assert.equal(un.nouvelles.length, 1); assert.match(un.nouvelles[0], /%5ENDX/);
    for (const d of un.demandes) assert.match(d.agent, /^Mozilla\/5\.0 \(Windows/);
  });
  await t.test('la fenêtre n’a pas accès à Node, seulement aux 7 fonctions prévues', () => {
    assert.equal(un.depart.node, 'undefinedundefined'); assert.deepEqual(un.depart.api, ['actualiser', 'demarrer', 'garderReglages', 'installerMaj', 'surCours', 'surMaj', 'verifierMaj']);
  });

  const deux = lancer('horsLigne', 'suite');
  await t.test('les réglages sont conservés après fermeture', () => {
    assert.equal(ligne(deux.petit, 'nasdaq').unite, 'Nasdaq 100, points'); assert.equal(deux.petit.couleur, '#6fb1ea'); assert.equal(deux.petit.ligne, 30);
    assert.deepEqual(deux.petit.lignes, un.apres.lignes);
  });
  await t.test('sans internet : dernières valeurs, leur date et un message clair, sans défilement', () => {
    assert.deepEqual(deux.depart.lignes.map((l) => [l.valeur, l.date, l.cases]), un.apres.lignes.map((l) => [l.valeur, l.date, l.cases]));
    assert.match(deux.depart.avis, /n’ont pas pu être mis à jour.*connexion à internet.*dernières valeurs connues restent affichées/);
    assert.equal(deux.depart.etat, un.apres.etat); sansDefilement(deux.depart);
  });

  const trois = lancer('partiel', 'suite');
  await t.test('source en panne : la ligne est nommée, le ratio qui en dépend aussi', () => {
    assert.equal(trois.depart.avis, 'Pas de mise à jour pour : Copper, Copper/gold, German 10Y. La dernière valeur connue reste affichée, avec sa date.');
    assert.equal(trois.depart.detail, 'cuivre : Yahoo 429\nde10 : Bundesbank 503'); assert.equal(ligne(trois.depart, 'de10').date, '23 déc.');
  });
});

test('premier lancement sans internet : aucun chiffre inventé', () => {
  const v = lancer('premierHorsLigne', 'vide').depart;
  assert.equal(v.lignes.length, 13);
  for (const l of v.lignes) { assert.equal(l.valeur, '–'); assert.deepEqual(l.cases, Array(4).fill(['–', 'vide'])); }
  assert.match(v.avis, /Aucun cours n’est encore enregistré/); assert.equal(v.etat, 'Cours non chargés'); sansDefilement(v);
});

test('mise à jour prête puis refusée : le logiciel reste ouvert et le dit', () => {
  const v = lancer('maj', 'maj');
  assert.match(v.prete.texte, /^Version \S+\. La version 99\.0\.0 est prête\. Elle s’installera à la fermeture/);
  assert.deepEqual([v.prete.verifier, v.prete.boutons], [false, [true, true]]); sansDefilement(v.depart);
  assert.match(v.refusee.texte, /99\.0\.0 n’a pas pu s’installer.*continue de fonctionner/); assert.deepEqual(v.refusee.boutons, [false, true]);
});

test('la fenêtre reste sur ses propres fichiers', () => {
  const donnees = path.join(base, 'securite'); fs.mkdirSync(donnees);
  const r = spawnSync(electron, [...(racine ? ['--no-sandbox'] : []), path.join(__dirname, 'simulateur.js'), 'securite', donnees], { encoding: 'utf8', timeout: 60000 });
  const v = JSON.parse(fs.readFileSync(path.join(donnees, 'resultat.json'), 'utf8'));
  assert.equal(v.plantage, undefined, r.stderr); assert.equal(r.status, 0);
  assert.match(v.avant, /^file:.*index\.html$/); assert.equal(v.apres, v.avant);
  assert.equal(v.fenetres, 1); assert.equal(v.ouverte, true); assert.equal(v.distant, 'refusé'); assert.equal(v.code, true);
});
