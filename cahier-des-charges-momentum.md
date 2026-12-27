# Momentum : cahier des charges du logiciel Windows

Ce document est destiné à Claude Code. Il accompagne `momentum-worker.js`, la version web déjà écrite, dont l'interface et les calculs sont à reprendre.

## 1. But

Un logiciel Windows qui affiche, sur un seul écran, le momentum à 1, 3, 6 et 12 mois de 13 lignes de marché, avec un code couleur paramétrable, des alertes et des mises à jour automatiques.

L'utilisateur final n'est pas développeur et n'a ni compte Claude, ni compte GitHub. Il doit pouvoir installer et utiliser le logiciel sans aide. Toute l'interface est en français.

## 2. Décisions déjà prises

| Sujet | Décision |
|---|---|
| Système | Windows 10 version 1809 ou plus récente, 64 bits (x64). Pas de version Mac ni téléphone |
| Technique | Electron, electron-builder (cible NSIS), electron-updater. JavaScript simple, sans framework d'interface |
| Données | Yahoo Finance et Deutsche Bundesbank, interrogées directement par le logiciel, sans clé ni serveur intermédiaire |
| Installation | Pour l'utilisateur courant, sans droits d'administrateur |
| Signature | Aucune. L'alerte SmartScreen à la première installation est acceptée et expliquée dans la notice |
| Distribution | Dépôt GitHub public, versions publiées dans GitHub Releases, fabriquées par GitHub Actions |
| Usage | Personnel. Ni vente, ni diffusion large : l'accès à Yahoo n'est pas officiel |

Demander avant de changer une de ces décisions.

## 3. Ce qui existe dans `momentum-worker.js`

Le fichier contient un serveur Cloudflare et, dans la constante `PAGE`, l'application complète.

**À reprendre sans changer le comportement**
- Côté données : `yahoo`, `lireYahoo`, `bund`, `lireBund`, `champs`, `enSerie`.
- Côté calcul : `ACTIFS`, `FAM`, `DEF`, `reculer`, `auPlusTard`, `serie`, `calcul`, `classe`.
- Côté interface : tableau, graphique, panneau de réglages, curseur « Taille des lignes », bouton « Tout voir ».

**À retirer**
- Le bloc `export default`, le manifeste web et l'en-tête de sécurité propre à Cloudflare.
- L'appel à `/api/cours`, remplacé par un appel au processus principal.
- Le chargement de Google Fonts : embarquer la police Archivo dans le logiciel.

`PAGE` est une chaîne JavaScript : la lire en exécutant le module ou en annulant les échappements (`\\`, `` \` ``, `\${`), sans la recopier à la main.

## 4. Données

| Ligne affichée | Identifiant | Source | Variation |
|---|---|---|---|
| SP500 | `spx` | Yahoo `^GSPC` | % |
| Nasdaq | `ixic` ou `ndx`, au choix | Yahoo `^IXIC` ou `^NDX` | % |
| STOXX600 | `stoxx` | Yahoo `^STOXX` | % |
| Copper | `cuivre` | Yahoo `HG=F` | % |
| Brent | `brent` | Yahoo `BZ=F` | % |
| Gold ounce | `or` | Yahoo `GC=F` | % |
| Copper/gold | `cuor` | calculé : cuivre ÷ or × 1 000 | % |
| US 10Y | `us10` | Yahoo `^TNX` | points de base |
| German 10Y | `de10` | Bundesbank `BBSSY / D.REN.EUR.A630.000000WT1010.A` | points de base |
| DXY | `dxy` | Yahoo `DX-Y.NYB` | % |
| USD/JPY | `usdjpy` | Yahoo `JPY=X` | % |
| USD/EUR | `usdeur` | Yahoo `EUR=X` | % |
| VIX | `vix` | Yahoo `^VIX` | % |

**Règles de calcul**
1. La date de référence est la date du dernier cours, reculée de 1, 3, 6 ou 12 mois calendaires. Si le jour n'existe pas, prendre le dernier jour du mois.
2. Le cours de référence est la clôture de ce jour, sinon la dernière clôture qui précède. Au-delà de 10 jours d'écart, afficher « – ».
3. Variation en % : dernier ÷ référence − 1. Variation des taux : (dernier − référence) × 100, en points de base.
4. Le ratio cuivre/or n'utilise que les jours où les deux cours existent.
5. Les seuils comparent la valeur exacte, pas la valeur arrondie affichée.

**Pièges déjà rencontrés**
- Yahoo renvoie des clôtures vides (`null`), à ignorer.
- Des séances sont datées de minuit, heure locale : le changement d'heure peut les décaler d'un jour. Le décalage de 3 heures dans `lireYahoo` corrige ce point.
- Le dernier point doit être le cours actuel (`regularMarketPrice`), pas seulement la dernière clôture.
- Yahoo peut refuser les requêtes sans en-tête `User-Agent` de navigateur. Espacer les demandes : 4 à la fois au maximum, toutes les 15 minutes.
- La Bundesbank répond en CSV avec l'en-tête `Accept: application/vnd.sdmx.data+csv;version=1.0.0`. Les titres entre guillemets contiennent des virgules.
- **La lecture de la Bundesbank n'a jamais été testée sur une vraie réponse**, seulement sur un exemple reconstitué. C'est le premier point à vérifier.

## 5. Organisation

- **Processus principal** : récupère les cours, garde la dernière série connue et les réglages dans le dossier de données de l'application, évalue les alertes, gère la zone de notification et les mises à jour.
- **Fenêtre** : affiche seulement. Elle reçoit les cours et envoie les réglages par un `preload` qui n'expose que les fonctions nécessaires.
- **Module de calcul commun**, sans dépendance à Electron, utilisé par la fenêtre et par les alertes. Un seul calcul, donc jamais d'écart entre le tableau et une alerte.
- **Sécurité** : `contextIsolation` et `sandbox` activés, `nodeIntegration` désactivé, aucun contenu distant dans la fenêtre, liens externes ouverts dans le navigateur.
- Une seule instance du logiciel à la fois.
- Si une source échoue, garder la dernière valeur avec sa date et le dire. Ne jamais afficher un chiffre inventé ou un exemple.

## 6. Étapes

Une étape par demande de fusion (pull request). S'arrêter après chacune et indiquer quoi vérifier.

### Étape 1 : base
Interface et calculs repris dans Electron, cours réels, réglages conservés après fermeture.

**Terminé quand :**
- [ ] les 13 lignes affichent un cours réel et sa date ;
- [ ] les tests de la partie 8 passent ;
- [ ] le tableau tient sans défilement dans une fenêtre de 1366 × 640 ;
- [ ] sans internet, les dernières valeurs restent affichées avec un message clair.

### Étape 2 : installateur
GitHub Actions sur `windows-latest`, déclenché par une étiquette `v*` : tests, puis fabrication NSIS x64 et publication.

**Terminé quand :**
- [ ] un fichier `Momentum-Setup-x.y.z.exe` apparaît dans une version **publiée**, pas en brouillon ;
- [ ] il s'installe sans droits d'administrateur, avec icône, raccourci et désinstallation propre.

### Étape 3 : mises à jour automatiques
Vérification au démarrage puis toutes les 6 heures, téléchargement en arrière-plan, installation à la fermeture ou par un bouton « Redémarrer pour mettre à jour ». Numéro de version et bouton « Vérifier les mises à jour » dans les réglages.

**Terminé quand :**
- [ ] une version 1.0.0 installée passe seule en 1.0.1 ;
- [ ] les réglages et les alertes sont conservés ;
- [ ] un échec de mise à jour n'empêche pas d'utiliser le logiciel.

**Ne pas envoyer le logiciel à l'utilisateur final avant la fin de cette étape.**

### Étape 4 : alertes
Voir partie 7.

### Étape 5 : livraison
Notice d'une page en français : téléchargement, message « Windows a protégé votre ordinateur » (Informations complémentaires, puis Exécuter quand même), réglages, alertes, désinstallation.

**Limite à expliquer dans la notice : Windows 11 et le Contrôle intelligent des applications**

Cette protection de Windows 11 peut refuser un programme non signé. Windows 10 ne l'a pas. Ne jamais demander de la désactiver.

- **Désinstallation** : constaté le 27/12/2026 sur un PC Windows 11 avec la version 0.1.0, « Uninstall Momentum.exe » est bloqué. La marche à suivre reste à définir et à essayer sur un PC à l'étape 5.
- **Première installation ou mise à jour à la main** : constaté le 27/12/2026 sur le même PC, `Momentum-Setup-1.0.0.exe` est bloqué alors que celui de la 0.1.0 avait été accepté. Chaque version peut être acceptée ou refusée.
- **Ancien désinstallateur bloqué pendant une mise à jour** : la mise à jour se termine quand même.
- **Nouvel installateur bloqué** : la version en place continue de fonctionner et le dit dans les réglages. Après un refus, elle n'essaie plus d'installer cette version à la fermeture ; le bouton reste dans les réglages.
- **Nouveau logiciel bloqué après son installation** : Momentum ne s'ouvre plus et ne peut pas l'expliquer lui-même. Réinstaller par-dessus la version précédente, depuis GitHub Releases, le répare et garde les réglages, à condition que Windows accepte cette version.

Les trois derniers points ont été essayés sur une machine Windows de GitHub, avec une règle de blocage de Windows, pas avec le Contrôle intelligent des applications lui-même. Seule une signature du logiciel lèverait vraiment cette limite ; la décision actuelle est de ne pas signer (partie 2).

## 7. Alertes

**Deux types**
1. **Changement de couleur** d'une case choisie, par exemple SP500 à 3 mois qui passe du jaune au rouge.
2. **Niveau franchi** par un cours, à la hausse ou à la baisse, par exemple VIX au-dessus de 25.

**Règles**
- Aucune alerte active par défaut. L'utilisateur choisit les lignes et les durées.
- Changement de couleur : attendre deux relevés de suite avec la nouvelle couleur, puis une alerte par case et par jour au maximum.
- Niveau : une alerte au franchissement, puis plus rien tant que le cours n'est pas repassé de l'autre côté.
- Pas d'alerte au premier lancement, après un changement de seuil, de couleur ou d'indice Nasdaq, ni sur une donnée qui n'a pas pu être actualisée.
- Plus de 3 alertes en même temps : une seule notification groupée.
- Le texte donne l'actif, la durée, l'ancienne et la nouvelle couleur, et la variation. Un clic ouvre la ligne concernée.
- Historique des 50 dernières alertes dans le logiciel et bouton « Tester une notification ».

**Fonctionnement en arrière-plan**
- Fermer la fenêtre laisse le logiciel actif près de l'horloge. L'expliquer la première fois. « Quitter » est dans le menu de l'icône.
- Option « Lancer au démarrage de Windows », désactivée par défaut.
- Actualiser à la sortie de veille. Ordinateur éteint ou en veille, aucune alerte ne part : l'écrire dans les réglages.
- Définir l'`AppUserModelID`, sans quoi Windows n'affiche pas les notifications.

**Terminé quand :** des cours simulés déclenchent chaque type d'alerte une seule fois, et aucune des situations exclues n'en déclenche.

## 8. Tests

Les tests automatiques utilisent des réponses enregistrées, jamais le réseau. Couvrir au minimum :
- les règles de calcul 1 à 5, dont le 31 du mois et le 29 février ;
- une séance datée de minuit en été et en hiver ;
- des clôtures vides et une réponse en erreur ;
- la lecture du CSV de la Bundesbank, avec virgules entre guillemets et valeur manquante ;
- chaque règle d'alerte.

**Valeurs réelles pour contrôler la lecture des sources**

| Ligne | Date | Valeur |
|---|---|---|
| SP500 | 24/12/2026 | 7 430,93 |
| Nasdaq Composite | 24/12/2026 | 25 187,15 |
| STOXX600 | 24/12/2026 | 658,61 |
| Copper | 24/12/2026 | 5,5125 |
| Brent | 24/12/2026 | 87,94 |
| Gold ounce | 24/12/2026 | 3 651,50 |
| US 10Y | 24/12/2026 | 5,028 % |
| German 10Y | 23/12/2026 | 3,24 % |
| German 10Y | 23/11/2026 | 3,30 % |
| German 10Y | 23/12/2025 | 2,86 % |

Pour le taux allemand, au 23/12/2026, le tableau doit donc donner −6 pb à 1 mois et +38 pb à 12 mois. Yahoo peut corriger légèrement une clôture après coup.

## 9. Limites à respecter

- Aucun mot de passe, clé ou donnée personnelle dans le dépôt : il est public.
- Aucune collecte de données ni statistique d'usage.
- Garder la mention « Outil d'information, pas un conseil en investissement ».
- Ne pas ajouter de fonction hors de ce document sans demander.
- Ne jamais annoncer qu'un point fonctionne sous Windows sans essai réel : sinon, le signaler comme à vérifier.
