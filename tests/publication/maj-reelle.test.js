/* Essai réel, par internet : une version publiée sur GitHub s'installe, puis se met à jour seule.
   MOMENTUM_ANCIENNE : version installée au départ ; MOMENTUM_ATTENDUE : version que GitHub propose. */
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { couperSources, texteMaj, installateursFinis, inscrite, poserTaille, permis, jusqua, processus, installer, ouvrir, programme } = require('../installateur/outils.js');

const { MOMENTUM_ANCIENNE: ancienne, MOMENTUM_ATTENDUE: attendue } = process.env;
let retablir;
before(() => { if (permis) retablir = couperSources(); });
after(() => retablir?.());

test('la version publiée se met à jour seule depuis GitHub', { skip: permis ? false : 'réservé à GitHub Actions sous Windows', timeout: 600000 }, async (t) => {
  assert.ok(ancienne && attendue); t.diagnostic(`de ${ancienne} à ${attendue}`);
  installer(path.join(__dirname, `../../publiee/Momentum-Setup-${ancienne}.exe`)); await inscrite(ancienne);
  const dans = await ouvrir(programme, true); await poserTaille(dans, 33);
  const fin = ancienne === attendue ? 'Le logiciel est à jour.' : `La version ${attendue} est prête.`;
  let texte, relance = Date.now(); // GitHub peut mettre un moment à annoncer la nouvelle version
  try {
    await jusqua(async () => {
      texte = await dans(texteMaj);
      if (Date.now() - relance > 15000) { relance = Date.now(); await dans("document.getElementById('maj-verifier').click()"); }
      return texte.includes(fin);
    }, 'mise à jour', 300);
  } finally { t.diagnostic(texte + ' ' + await dans("document.getElementById('maj-etat').title")); }
  dans('window.close()'); await jusqua(() => processus() === 0, 'le logiciel ne se ferme pas');
  await inscrite(attendue); await installateursFinis();
  const apres = await ouvrir(programme, true);
  assert.ok((await apres(texteMaj)).startsWith(`Version ${attendue}.`));
  assert.equal(await apres("document.getElementById('taille').value"), '33', 'réglages conservés');
  apres('window.close()'); await jusqua(() => processus() === 0, 'le logiciel ne se ferme pas'); // resté ouvert, il empêche l'essai de se terminer
});
