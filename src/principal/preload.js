/* Seules fonctions accessibles depuis la fenêtre. */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('momentum', {
  demarrer: () => ipcRenderer.invoke('demarrer'),
  actualiser: () => ipcRenderer.send('actualiser'),
  garderReglages: (reglages) => ipcRenderer.send('reglages', reglages),
  surCours: (fonction) => { ipcRenderer.on('cours', (_evenement, etat) => fonction(etat)); },
});
