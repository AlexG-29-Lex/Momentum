/* Lance le vrai logiciel dans Electron, avec des réponses de test à la place d'internet.
   Usage : electron tests/fenetre/simulateur.js <scénario> <dossier de données> [dossier des captures]
   Rien ici n'est utilisé par le logiciel livré. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { app, protocol, session, BrowserWindow } = require('electron');
const { YAHOO } = require('../../src/principal/sources.js');

const [scenario, donnees, captures] = process.argv.slice(process.argv.findIndex((a) => a.endsWith('simulateur.js')) + 1);
const scenarios = require('./scenarios.js');
const reponses = path.join(__dirname, '../reponses');

app.setPath('userData', donnees);
app.setName('Momentum');
// Les réponses de test s'arrêtent au 24/12/2026 : le logiciel croit être ce jour-là
const reel = Date.now.bind(Date), depart = reel(), faux = Date.parse('2026-12-24T18:05:00Z');
Date.now = () => faux + reel() - depart;

// Le logiciel se croit installé, avec un faux electron-updater
if (scenarios[scenario].chercheur) {
  Object.defineProperty(app, 'isPackaged', { get: () => true });
  const autoUpdater = Object.assign(new (require('node:events'))(), scenarios[scenario].chercheur);
  const nom = require.resolve('electron-updater'); require.cache[nom] = { id: nom, filename: nom, loaded: true, exports: { autoUpdater } };
}

const demandes = []; // adresses demandées par le logiciel
function repondre(requete) {
  const url = new URL(requete.url), panne = scenarios[scenario].panne || (() => false);
  demandes.push({ url: requete.url, agent: requete.headers.get('user-agent'), accept: requete.headers.get('accept') });
  const symbole = decodeURIComponent(url.pathname.split('/').pop());
  const id = url.host === 'api.statistiken.bundesbank.de' ? 'de10' : /^query[12]\.finance\.yahoo\.com$/.test(url.host) ? Object.keys(YAHOO).find((k) => YAHOO[k] === symbole) : null;
  const p = id ? panne(id) : 'reseau';
  if (p === 'reseau') return Response.error();
  if (p) return new Response('erreur', { status: p });
  const fichier = id === 'de10' ? 'bundesbank.csv' : `yahoo/${id}.json`;
  return new Response(fs.readFileSync(path.join(reponses, fichier)), { headers: { 'Content-Type': id === 'de10' ? 'application/vnd.sdmx.data+csv' : 'application/json' } });
}

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
function outils(fenetre) {
  const page = (f, ...args) => fenetre.webContents.executeJavaScript(`(${f})(...${JSON.stringify(args)})`, true);
  return {
    fenetre, page, attendre, demandes,
    async pret() {
      for (let i = 0; i < 200; i++) {
        if (await page(() => document.querySelectorAll('tr.l').length === 13 && !document.getElementById('maj').disabled)) return;
        await attendre(50);
      }
      throw new Error('le tableau ne s’est pas affiché');
    },
    // Zone utile d'une fenêtre Windows de 1366 × 640 : barre de titre et bordures retirées
    async taille1366() { fenetre.setContentSize(1350, 600); await attendre(400); },
    async capturer(nom) { if (!captures) return; await attendre(250); fs.writeFileSync(path.join(captures, nom + '.png'), (await fenetre.webContents.capturePage()).toPNG()); },
    lire: () => page(() => ({
      etat: document.getElementById('etat').textContent,
      avis: document.getElementById('avis').hidden ? '' : document.getElementById('avis').textContent,
      detail: document.getElementById('avis').title,
      lignes: [...document.querySelectorAll('tr.l')].map((l) => ({
        id: l.dataset.id, nom: l.querySelector('b').textContent.replace('\u200b', ''), unite: l.querySelector('.unite').textContent,
        date: l.querySelector('td.der small')?.textContent || '', valeur: l.querySelector('td.der').firstChild.textContent,
        cases: [...l.querySelectorAll('td.c')].map((c) => [c.textContent.replace(/\s/g, ' '), c.className.slice(2)]),
      })),
      largeur: [innerWidth, document.documentElement.scrollWidth], hauteur: [innerHeight, document.documentElement.scrollHeight],
      ligne: document.querySelector('tr.l').getBoundingClientRect().height,
      police: document.fonts.check('16px Archivo') && [...document.fonts].some((f) => f.family === 'Archivo' && f.status === 'loaded'),
      couleur: getComputedStyle(document.documentElement).getPropertyValue('--haut').trim(),
      node: typeof require + typeof process, api: Object.keys(window.momentum).sort(),
    })),
  };
}

const finir = (resultat) => { fs.writeFileSync(path.join(donnees, 'resultat.json'), JSON.stringify(resultat)); };
const telechargements = []; // Chromium cherche son dictionnaire chez Google si le correcteur n'est pas coupé
app.whenReady().then(() => {
  protocol.handle('https', repondre);
  session.defaultSession.on('spellcheck-dictionary-download-begin', (_e, langue) => telechargements.push(langue));
});
app.on('browser-window-created', (_e, fenetre) => fenetre.webContents.once('did-finish-load', async () => {
  const erreurs = [];
  fenetre.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') erreurs.push(e.message); });
  try {
    const o = outils(fenetre);
    await o.pret();
    const resultat = await scenarios[scenario].jouer(o);
    finir({ ...resultat, demandes, erreurs, telechargements, fenetres: BrowserWindow.getAllWindows().length });
    if (!fenetre.isDestroyed()) fenetre.close(); // comme un clic sur la croix : le logiciel doit s'arrêter seul
  } catch (e) { finir({ plantage: e.stack }); app.exit(1); }
}));
setTimeout(() => { finir({ plantage: 'délai dépassé' }); app.exit(2); }, 40000);

require('../../src/principal/main.js');
