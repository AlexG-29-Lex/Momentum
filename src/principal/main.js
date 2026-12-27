/* Processus principal : cours, réglages, fenêtre. */
'use strict';
const path = require('node:path');
const { app, BrowserWindow, Menu, ipcMain, nativeTheme, net, screen, session, shell } = require('electron');
const { sources, reglagesValides } = require('../commun/calcul.js');
const { chercher } = require('./sources.js');
const { creerCours } = require('./cours.js');
const { creerStockage } = require('./stockage.js');

const TOUTES_LES = 15 * 60 * 1000; // 15 minutes entre deux relevés
let fenetre = null;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!fenetre) return;
    if (fenetre.isMinimized()) fenetre.restore();
    fenetre.show(); fenetre.focus();
  });
  app.whenReady().then(demarrer);
}

function demarrer() {
  const stockage = creerStockage(app.getPath('userData'));
  let reglages = reglagesValides(stockage.lire('reglages'));
  const cours = creerCours({
    ids: () => sources(reglages),
    chercher: (id) => chercher(id, (url, options) => net.fetch(url, options)),
    gardes: stockage.lire('cours'),
    surChange: (etat) => { if (fenetre) fenetre.webContents.send('cours', etat); },
    sauver: (donnees) => stockage.ecrire('cours', donnees),
  });

  const deLaFenetre = (evenement) => !!fenetre && evenement.senderFrame === fenetre.webContents.mainFrame;
  ipcMain.handle('demarrer', (e) => deLaFenetre(e) ? { reglages, cours: cours.etat() } : null);
  ipcMain.on('actualiser', (e) => { if (deLaFenetre(e)) cours.actualiser(); });
  ipcMain.on('reglages', (e, recus) => {
    if (!deLaFenetre(e)) return;
    const avant = reglages.nasdaq;
    reglages = reglagesValides(recus);
    stockage.ecrireBientot('reglages', reglages);
    if (reglages.nasdaq !== avant) cours.actualiser();
  });

  app.on('before-quit', () => stockage.finir());
  app.on('window-all-closed', () => app.quit());

  Menu.setApplicationMenu(null);
  session.defaultSession.setSpellCheckerLanguages([]); // sinon Chromium télécharge un dictionnaire chez Google
  session.defaultSession.setPermissionRequestHandler((_contenu, _permission, repondre) => repondre(false));
  ouvrirFenetre(() => stockage.finir());

  cours.actualiser();
  setInterval(() => cours.actualiser(), TOUTES_LES);
}

function ouvrirFenetre(avantFinDeSession) {
  const ecran = screen.getPrimaryDisplay().workAreaSize;
  fenetre = new BrowserWindow({
    width: Math.min(1120, ecran.width), height: Math.min(780, ecran.height), minWidth: 720, minHeight: 420,
    title: 'Momentum', icon: path.join(__dirname, '../assets/icone.png'), show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1317' : '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // La fenêtre n'affiche que ses propres fichiers ; un lien s'ouvre dans le navigateur
  const dehors = (url) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); };
  fenetre.webContents.setWindowOpenHandler(({ url }) => { dehors(url); return { action: 'deny' }; });
  fenetre.webContents.on('will-navigate', (e) => { e.preventDefault(); dehors(e.url); });

  fenetre.once('ready-to-show', () => fenetre.show());
  fenetre.on('session-end', avantFinDeSession); // arrêt de Windows : before-quit n'est pas émis
  fenetre.on('closed', () => { fenetre = null; });
  fenetre.loadFile(path.join(__dirname, '../fenetre/index.html'));
}
