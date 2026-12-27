# Momentum

Logiciel Windows qui affiche le momentum à 1, 3, 6 et 12 mois de 13 lignes de marché. Outil d'information, pas un conseil en investissement.

État : étape 2 du [cahier des charges](cahier-des-charges-momentum.md) (installateur Windows). Il n'y a pas encore de mises à jour automatiques.

## Développement

Il faut Node.js 22 ou plus récent.

| Commande | Effet |
|---|---|
| `npm ci` | installe les outils |
| `npm start` | lance le logiciel, avec les vrais cours |
| `npm test` | calculs, lecture des sources, enregistrement ; sans réseau |
| `npx install-electron` | télécharge le programme Electron, à faire avant `test:fenetre` |
| `npm run test:fenetre` | logiciel complet dans Electron, avec des [réponses de test](tests/reponses/LISEZMOI.md) |
| `npm run installateur` | fabrique `dist/Momentum-Setup-x.y.z.exe`, sous Windows |
| `npm run test:installateur` | installe, ouvre, réinstalle et désinstalle ; seulement sur GitHub Actions |

- `src/commun/calcul.js` : calcul unique, utilisé par la fenêtre et par le processus principal
- `src/principal/` : cours, enregistrement, fenêtre, `preload`
- `src/fenetre/` : interface, police Archivo embarquée (licence OFL)
- `momentum-worker.js` : version web d'origine, gardée comme référence et non utilisée par le logiciel
- `electron-builder.yml` et `installateur/` : contenu et comportement de l'installateur

## Publier une version

1. Changer `version` dans `package.json` et `package-lock.json` (`npm version x.y.z --no-git-tag-version`), puis fusionner dans `main`.
2. Créer sur `main` l'étiquette `vx.y.z`, identique à cette version.

GitHub Actions lance les tests sous Windows, fabrique l'installateur, l'essaie, puis publie la version. Si un essai échoue, rien n'est publié. Une pull request déclenche les mêmes essais, sans publication ; l'installateur obtenu est joint à l'exécution pendant 14 jours.

L'installateur n'est pas signé. Désinstaller efface aussi les réglages et les cours enregistrés ; installer une version par-dessus une autre les garde.
