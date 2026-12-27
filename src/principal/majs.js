/* Mises à jour du logiciel : recherche, téléchargement, installation.
   Sans dépendance à Electron : "chercheur" est l'autoUpdater d'electron-updater, qui contrôle l'empreinte du fichier reçu.
   L'installation est lancée ici, et non par electron-updater, qui ferme le logiciel même quand Windows refuse l'installateur. */
'use strict';
const { spawn } = require('node:child_process');

const ESSAIS = 2; // après deux échecs d'une même version, elle ne s'installe plus que par le bouton

// Démarre l'installateur sans l'attendre ; échoue si Windows refuse de le lancer
const demarrer = (fichier, options) => new Promise((ok, ko) => {
  const p = spawn(fichier, options, { detached: true, stdio: 'ignore' });
  p.once('error', ko); p.once('spawn', ok); p.unref();
});

/* version     version en cours d'utilisation
   chercheur   null si le logiciel n'est pas installé (développement)
   stockage    garde le nombre d'essais d'installation de la dernière version
   surChange   appelé avec l'état à chaque changement
   quitter     ferme le logiciel */
function creerMajs({ version, chercheur, stockage, surChange = () => {}, quitter = () => {}, lancer = demarrer }) {
  let etape = chercheur ? 'repos' : 'inactif', nouvelle = null, raison = '', fichier = null, lancee = false;
  if (chercheur) {
    chercheur.logger = null;
    chercheur.autoDownload = true;
    chercheur.autoInstallOnAppQuit = false;
    chercheur.disableWebInstaller = true;
    chercheur.requestHeaders = { 'x-user-staging-id': '0' }; // sinon un identifiant propre à l'ordinateur est envoyé
    chercheur.on('error', () => {}); // les erreurs arrivent aussi par les promesses
  }

  const essais = () => { const n = stockage.lire('maj'); return n && n.version === nouvelle && Number.isInteger(n.essais) ? n.essais : 0; };
  const noter = (n) => stockage.ecrire('maj', { version: nouvelle, essais: n });
  const etat = () => ({ version, etape, nouvelle, raison, refusee: etape === 'prete' && essais() >= ESSAIS });
  const poser = (e, r = '') => { etape = e; raison = r; surChange(etat()); };

  async function verifier() {
    if (!['repos', 'a-jour', 'echec'].includes(etape)) return; // en cours, ou déjà prête
    nouvelle = null; poser('verification');
    try {
      const r = await chercheur.checkForUpdates();
      if (!r?.isUpdateAvailable) return poser('a-jour');
      nouvelle = r.updateInfo.version; poser('telechargement');
      [fichier] = await r.downloadPromise;
      poser('prete');
    } catch (e) { poser('echec', String(e?.message || e).split('\n')[0]); }
  }

  // Bouton « Redémarrer pour mettre à jour » : le logiciel ne se ferme que si l'installateur a démarré
  async function installer() {
    if (etape !== 'prete' || lancee) return;
    lancee = true; noter(essais() + 1);
    try { await lancer(fichier, ['--updated', '--force-run']); quitter(); }
    catch (e) { lancee = false; noter(ESSAIS); poser('prete', String(e?.message || e)); }
  }

  // Fermeture du logiciel : installation silencieuse, sans le rouvrir
  function fermeture() {
    if (etape !== 'prete' || lancee || essais() >= ESSAIS) return;
    lancee = true; noter(essais() + 1);
    lancer(fichier, ['--updated', '/S']).catch(() => {});
  }

  return { etat, verifier, installer, fermeture };
}

module.exports = { creerMajs };
