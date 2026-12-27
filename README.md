# Momentum

Logiciel Windows qui affiche le momentum à 1, 3, 6 et 12 mois de 13 lignes de marché. Outil d'information, pas un conseil en investissement.

État : étape 1 du [cahier des charges](cahier-des-charges-momentum.md) (interface et calculs dans Electron). Il n'y a pas encore d'installateur.

## Développement

Il faut Node.js 22 ou plus récent.

| Commande | Effet |
|---|---|
| `npm ci` | installe les outils |
| `npm start` | lance le logiciel, avec les vrais cours |
| `npm test` | calculs, lecture des sources, enregistrement ; sans réseau |
| `npm run test:fenetre` | logiciel complet dans Electron, avec des [réponses de test](tests/reponses/LISEZMOI.md) |

- `src/commun/calcul.js` : calcul unique, utilisé par la fenêtre et par le processus principal
- `src/principal/` : cours, enregistrement, fenêtre, `preload`
- `src/fenetre/` : interface, police Archivo embarquée (licence OFL)
- `momentum-worker.js` : version web d'origine, gardée comme référence et non utilisée par le logiciel
