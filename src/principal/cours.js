/* Suivi des cours : actualise les séries, garde la dernière connue et dit ce qui a échoué.
   Sans dépendance à Electron. */
'use strict';

const MEMOIRE = 5 * 60 * 1000; // un cours reçu il y a moins de 5 minutes n'est pas redemandé
const SIMULTANEES = 4;

const serieValide = (s) => !!s && Array.isArray(s.d) && Array.isArray(s.v) && s.d.length > 0 && s.d.length === s.v.length
  && s.d.every((j) => /^\d{4}-\d\d-\d\d$/.test(j)) && s.v.every(Number.isFinite);

/* ids()        identifiants à demander, selon les réglages du moment
   chercher(id) promesse d'une série { d, v }
   gardes       contenu du fichier enregistré à la dernière utilisation
   surChange    appelé avec l'état à chaque changement
   sauver       appelé avec { heure, series } après une actualisation réussie */
function creerCours({ ids, chercher, gardes, surChange = () => {}, sauver = () => {} }) {
  const series = {}, recus = new Map();
  for (const [id, s] of Object.entries(gardes?.series || {})) if (serieValide(s)) series[id] = { d: s.d, v: s.v };
  let heure = Number.isFinite(gardes?.heure) ? gardes.heure : null; // dernière réception réelle d'un cours
  let echecs = [], enCours = null;

  const etat = () => ({ series, heure, enCours: !!enCours, demandes: ids().length, echecs });

  async function tour() {
    const essayes = new Set(); let recu = false;
    // La liste est relue à chaque pas : un changement d'indice Nasdaq pendant le tour est pris en compte
    const suivant = () => ids().find((id) => !essayes.has(id));
    const suite = async () => {
      let id;
      while ((id = suivant())) {
        essayes.add(id);
        if (Date.now() - recus.get(id) < MEMOIRE) continue;
        try {
          series[id] = await chercher(id);
          heure = Date.now(); recus.set(id, heure); recu = true;
        } catch (e) {
          echecs.push({ id, raison: String(e?.message || e) });
        }
        surChange(etat());
      }
    };
    await Promise.all(Array.from({ length: SIMULTANEES }, suite));
    if (recu) sauver({ heure, series });
  }

  function actualiser() {
    if (!enCours) {
      echecs = [];
      enCours = tour().finally(() => { enCours = null; surChange(etat()); });
      surChange(etat());
    }
    return enCours;
  }

  return { etat, actualiser };
}

module.exports = { creerCours };
