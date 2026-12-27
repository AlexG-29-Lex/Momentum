'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { creerMajs } = require('../../src/principal/majs.js');

// Faux electron-updater : "reponse" décide de ce que trouve la recherche
function monter({ reponse, notes = {}, lancer, version = '1.0.0' }) {
  const j = { lances: [], quittes: 0, etapes: [], recherches: 0, notes };
  const chercheur = Object.assign(new EventEmitter(), { checkForUpdates: async () => { j.recherches++; return reponse(); } });
  j.chercheur = chercheur;
  j.majs = creerMajs({
    version, chercheur, surChange: (e) => j.etapes.push(e.etape), quitter: () => j.quittes++,
    stockage: { lire: (n) => notes[n] ?? null, ecrire: (n, v) => { notes[n] = v; } },
    lancer: lancer || (async (...a) => { j.lances.push(a); }),
  });
  return j;
}
const trouvee = () => ({ isUpdateAvailable: true, updateInfo: { version: '1.0.1' }, downloadPromise: Promise.resolve(['C:\\maj.exe']) });
const refus = async () => { throw new Error('spawn UNKNOWN'); };

describe('mises à jour', () => {
  test('nouvelle version : téléchargée, puis installée sans bruit à la fermeture, une seule fois', async () => {
    const j = monter({ reponse: trouvee }); await j.majs.verifier();
    assert.deepEqual(j.etapes, ['verification', 'telechargement', 'prete']);
    assert.deepEqual(j.majs.etat(), { version: '1.0.0', etape: 'prete', nouvelle: '1.0.1', raison: '', refusee: false });
    j.majs.fermeture(); j.majs.fermeture();
    assert.deepEqual(j.lances, [['C:\\maj.exe', ['--updated', '/S']]]);
  });
  test('bouton : installation, réouverture demandée, et rien de plus à la fermeture', async () => {
    const j = monter({ reponse: trouvee }); await j.majs.verifier(); await j.majs.installer(); j.majs.fermeture();
    assert.deepEqual(j.lances, [['C:\\maj.exe', ['--updated', '--force-run']]]); assert.equal(j.quittes, 1);
  });
  test('Windows refuse l’installateur : le logiciel reste ouvert et ne réessaie pas à la fermeture', async () => {
    const j = monter({ reponse: trouvee, lancer: refus }); await j.majs.verifier(); await j.majs.installer();
    assert.equal(j.quittes, 0); assert.equal(j.majs.etat().refusee, true); assert.equal(j.majs.etat().raison, 'spawn UNKNOWN');
    const k = monter({ reponse: trouvee, notes: j.notes }); await k.majs.verifier(); k.majs.fermeture();
    assert.deepEqual(k.lances, []); await k.majs.installer(); assert.equal(k.lances.length, 1, 'le bouton reste utilisable');
  });
  test('deux échecs à la fermeture : on arrête, jusqu’à la version suivante', async () => {
    const notes = {};
    for (const attendu of [1, 1, 0]) { const j = monter({ reponse: trouvee, notes }); await j.majs.verifier(); j.majs.fermeture(); assert.equal(j.lances.length, attendu); }
    const j = monter({ notes, reponse: () => ({ ...trouvee(), updateInfo: { version: '1.0.2' } }) });
    await j.majs.verifier(); assert.equal(j.majs.etat().refusee, false); j.majs.fermeture(); assert.equal(j.lances.length, 1);
  });
  test('déjà à jour, sans réponse, ou téléchargement interrompu : rien n’est installé, on peut revérifier', async () => {
    const pannes = [[() => ({ isUpdateAvailable: false }), 'a-jour'], [() => null, 'a-jour'], [() => { throw new Error('net::ERR\ndétail'); }, 'echec'],
      [() => ({ ...trouvee(), downloadPromise: Promise.reject(new Error('sha512 checksum mismatch')) }), 'echec']];
    for (const [reponse, etape] of pannes) {
      const j = monter({ reponse }); await j.majs.verifier(); assert.equal(j.majs.etat().etape, etape);
      j.majs.fermeture(); await j.majs.installer(); assert.deepEqual(j.lances, []);
      await j.majs.verifier(); assert.equal(j.recherches, 2);
    }
  });
  test('une seule recherche à la fois, et plus de recherche quand une version est prête', async () => {
    const j = monter({ reponse: trouvee }); await Promise.all([j.majs.verifier(), j.majs.verifier()]); await j.majs.verifier();
    assert.equal(j.recherches, 1);
  });
  test('une erreur signalée par electron-updater n’arrête pas le logiciel ; aucun identifiant envoyé', () => {
    const j = monter({ reponse: trouvee }); j.chercheur.emit('error', new Error('x'));
    assert.deepEqual(j.chercheur.requestHeaders, { 'x-user-staging-id': '0' }); assert.equal(j.chercheur.autoInstallOnAppQuit, false);
  });
  test('en développement : inactif', async () => {
    const m = creerMajs({ version: '1.0.0', chercheur: null }); await m.verifier(); m.fermeture(); assert.equal(m.etat().etape, 'inactif');
  });
});
