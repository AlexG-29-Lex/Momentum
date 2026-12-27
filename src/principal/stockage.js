/* Fichiers JSON dans le dossier de données de l'application. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function creerStockage(dossier) {
  const attente = new Map(); // écritures groupées : nom -> { valeur, minuteur }
  const chemin = (nom) => path.join(dossier, nom + '.json');

  // null si le fichier n'existe pas ou n'est pas lisible
  function lire(nom) {
    try { return JSON.parse(fs.readFileSync(chemin(nom), 'utf8')); } catch { return null; }
  }

  // Écrit à côté puis remplace : une coupure ne laisse jamais un fichier à moitié écrit
  function ecrire(nom, valeur) {
    clearTimeout(attente.get(nom)?.minuteur); attente.delete(nom);
    const texte = JSON.stringify(valeur), cible = chemin(nom);
    try {
      fs.mkdirSync(dossier, { recursive: true });
      fs.writeFileSync(cible + '.tmp', texte);
      try { fs.renameSync(cible + '.tmp', cible); }
      catch { fs.writeFileSync(cible, texte); } // fichier retenu un instant, par un antivirus par exemple
    } catch (e) { console.error('Enregistrement impossible :', nom, e.message); }
  }

  // Pour les réglages, qui changent en continu quand on déplace un curseur
  function ecrireBientot(nom, valeur, delai = 300) {
    clearTimeout(attente.get(nom)?.minuteur);
    attente.set(nom, { valeur, minuteur: setTimeout(() => ecrire(nom, valeur), delai) });
  }

  // À appeler avant de quitter
  function finir() { for (const [nom, { valeur }] of [...attente]) ecrire(nom, valeur); }

  return { lire, ecrire, ecrireBientot, finir };
}

module.exports = { creerStockage };
