/* Ce que fait chaque scénario dans la fenêtre. Les vérifications sont dans fenetre.test.js. */
'use strict';
const saisir = (id, valeur) => { const e = document.getElementById(id); e.value = valeur; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
const cliquer = (sel) => document.querySelector(sel).click();

module.exports = {
  // Tout répond ; on change ensuite des réglages puis on ferme aussitôt
  normal: {
    async jouer(o) {
      await o.taille1366();
      const depart = await o.lire(); await o.capturer('1-tableau');
      await o.page(cliquer, 'tr[data-id="de10"] button'); await o.attendre(200);
      const graphique = await o.page(() => ({ chemin: document.querySelector('tr.d svg path')?.getAttribute('d').length || 0, texte: document.querySelector('.lect').textContent }));
      await o.capturer('2-graphique');
      await o.page(cliquer, 'tr[data-id="de10"] button');
      await o.page(cliquer, '#ouvrir'); await o.attendre(200); await o.capturer('3-reglages');
      const avant = o.demandes.length;
      await o.page(saisir, 's-actions-haut-1', '50');
      await o.page(cliquer, '[data-pal="daltonien"]');
      await o.page(cliquer, '#i-vix');
      await o.page(saisir, 'nasdaq', 'ndx');
      await o.attendre(100); await o.pret();
      await o.page(cliquer, '#fermer');
      await o.page(saisir, 'taille', '30');
      return { depart, graphique, nouvelles: o.demandes.slice(avant).map((d) => d.url), apres: await o.lire() };
    },
  },
  // Aucune connexion, avec les données laissées par le scénario précédent
  horsLigne: { panne: () => 'reseau', async jouer(o) { await o.taille1366(); const petit = await o.lire(); await o.page(cliquer, '#ajuster'); await o.attendre(200); const r = await o.lire(); await o.capturer('4-sans-internet'); return { petit, depart: r }; } },
  // Aucune connexion et aucune donnée enregistrée
  premierHorsLigne: { panne: () => 'reseau', async jouer(o) { await o.taille1366(); const r = await o.lire(); await o.capturer('5-premier-lancement-sans-internet'); return { depart: r }; } },
  // Deux sources en panne, les autres répondent
  partiel: { panne: (id) => id === 'de10' ? 503 : id === 'cuivre' ? 429 : 0, async jouer(o) { await o.taille1366(); return { depart: await o.lire() }; } },
  // Une nouvelle version est prête, mais l'installateur ne peut pas démarrer
  maj: {
    chercheur: { checkForUpdates: async () => ({ isUpdateAvailable: true, updateInfo: { version: '99.0.0' }, downloadPromise: Promise.resolve([require('node:path').join(__dirname, 'absent.exe')]) }) },
    async jouer(o) {
      const lire = () => o.page(() => ({ texte: document.getElementById('maj-etat').textContent, verifier: !document.getElementById('maj-verifier').hidden, boutons: [...document.querySelectorAll('[data-maj]')].map((b) => !b.hidden) }));
      await o.taille1366(); await o.attendre(200);
      const prete = await lire(), depart = await o.lire(); await o.capturer('6-mise-a-jour-prete');
      await o.page(cliquer, 'header [data-maj]'); await o.attendre(500);
      const refusee = await lire(); await o.page(cliquer, '#ouvrir'); await o.page(() => document.getElementById('maj-etat').scrollIntoView()); await o.attendre(200); await o.capturer('7-mise-a-jour-refusee');
      return { prete, refusee, depart };
    },
  },
  // Tentatives de sortir de la fenêtre
  securite: {
    async jouer(o) {
      const avant = o.fenetre.webContents.getURL();
      const ouverte = await o.page(() => window.open('file:///etc/hostname') === null);
      const distant = await o.page(() => fetch('https://query1.finance.yahoo.com/').then(() => 'autorisé', () => 'refusé'));
      const code = await o.page(() => { const s = document.createElement('script'); s.textContent = 'window.injecte=1'; document.body.append(s); return window.injecte === undefined; });
      await o.page(() => { location.href = 'data:text/html,x'; }); await o.attendre(300);
      return { avant, apres: o.fenetre.webContents.getURL(), ouverte, distant, code, preferences: o.fenetre.webContents.getLastWebPreferences?.() };
    },
  },
};
