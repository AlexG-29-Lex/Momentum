/* Seules fonctions accessibles depuis la fenêtre. */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('momentum', {
  demarrer: () => ipcRenderer.invoke('demarrer'),
  actualiser: () => ipcRenderer.send('actualiser'),
  garderReglages: (reglages) => ipcRenderer.send('reglages', reglages),
  verifierMaj: () => ipcRenderer.send('verifier-maj'),
  installerMaj: () => ipcRenderer.send('installer-maj'),
  surMaj: (fonction) => { ipcRenderer.on('maj', (_evenement, etat) => fonction(etat)); },
  surCours: (fonction) => { ipcRenderer.on('cours', (_evenement, etat) => fonction(etat)); },
});
