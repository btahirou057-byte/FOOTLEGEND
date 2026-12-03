# FOOT LEGEND

Jeu de football 3D pour mobile (navigateur), écrit de zéro avec three.js.
Aucune installation : la page `index.html` charge tout (hébergée sur GitHub Pages).

**Jouer :** https://btahirou057-byte.github.io/FOOTLEGEND/ (téléphone en mode paysage)

## Installer sur le téléphone (jouable hors ligne)

Android (Chrome) : ouvre le jeu, puis appuie sur **INSTALLER** dans le menu
(ou menu ⋮ → « Installer l'application » / « Ajouter à l'écran d'accueil »).
iPhone (Safari) : bouton Partager → « Sur l'écran d'accueil ».
Après une première ouverture avec Internet, le jeu fonctionne sans connexion.

## Modes de jeu

- **Match rapide** : choisis les deux équipes et joue un match.
- **Tournoi** : 8 équipes en 2 groupes de 4 (3 journées, classement avec points,
  différence de buts), demi-finales (1A-2B, 1B-2A) puis finale, **tirs au but**
  en cas d'égalité. Tes matchs se jouent en 3D, les autres sont simulés.
  La progression est sauvegardée sur l'appareil.

## Ce qui est jouable (étape 1 : gameplay complet)

- **Match rapide 11 contre 11** sur un terrain aux vraies dimensions (105 × 68 m),
  2 mi-temps avec changement de côté, chronomètre, écran de mi-temps et de fin de match.
- **Ballon physique** : gravité, frottement de l'air, effet (Magnus), rebonds,
  poteaux et barre, filets.
- **Actions** : passe courte, passe longue lobée, centre, tir puissant (jauge) ou tir placé
  enroulé, reprise de volée et tête, conduite de balle serrée, crochet,
  tacle debout, tacle glissé, interception, gardien contrôlable (plongeon).
- **Arbitrage** : fautes, cartons jaunes/rouges (2e jaune, dernier défenseur),
  coups francs avec mur, penalties (tir visé / plongeon du gardien),
  corners, touches, six mètres.
- **IA** : bloc équipe qui suit le ballon, pressing, couverture, marquage,
  appels en profondeur, choix passe / tir / centre / dribble selon la situation,
  gardiens qui se placent, plongent, sortent et relancent. 3 niveaux de difficulté.
- **Équipes** : 8 clubs fictifs avec maillots, notes et joueur vedette ; 3 formations
  (4-3-3, 4-4-2, 4-2-3-1).
- **Ambiance** : stade avec tribunes et supporters animés, panneaux LED, projecteurs,
  météo (clair, nuageux, pluie, nuit), sons synthétisés (sifflet, frappes, foule),
  commentaires en français (texte + voix optionnelle).
- **Interface** : score et chrono en direct, mini-carte, statistiques
  (possession, tirs, passes, arrêts, fautes, cartons…), homme du match,
  réglages sauvegardés sur l'appareil.
- **Performance** : 3 niveaux de graphismes + mode auto qui baisse la résolution
  si le téléphone ralentit.

## Commandes

| Tactile | Clavier | En attaque | En défense |
|---|---|---|---|
| Joystick (gauche) | Flèches / ZQSD | Déplacer | Déplacer |
| SPRINT | Maj | Courir vite | Courir vite |
| PASSE | K ou E | Appui court : passe au sol · long : lobée | Changer de joueur (maintenir : gardien) |
| TIR | Espace ou J | Maintenir : puissance · appui bref : tir placé | Tacle glissé |
| LOBÉE / TACLE | L ou Q | Passe longue / centre | Tacle debout |
| DRIBBLE / PRESSING | I ou R | Maintenir : conduite serrée · appui bref : crochet | Presser le porteur |

Sur coup de pied arrêté : le joystick oriente la flèche de visée.
Penalty : le joystick vise dans le but, maintiens TIR pour la puissance.

## Structure du code

```
index.html          page, importmap three.js
manifest.webmanifest, sw.js, icons/   installation et mode hors ligne
                    (ajouter tout nouveau fichier à la liste de sw.js
                    et changer VERSION à chaque mise à jour)
css/style.css       interface mobile
src/main.js         démarrage, boucle de jeu à pas fixe, liaison des modules
src/config.js       dimensions, équipes, formations, difficulté
src/game/           ball.js (physique), player.js, team.js, ai.js,
                    actions.js (passes, tirs, tacles), match.js (règles),
                    human.js (contrôle du joueur)
src/render/         scene.js, stadium.js, playerModel.js, ballModel.js, camera.js
src/ui/             menu.js, hud.js, input.js
src/audio.js        sons
src/commentary.js   commentaires
src/tournament.js   tournoi : calendrier, classements, phase finale, sauvegarde
```

## Pas encore fait (étapes suivantes)

Modes carrière et ligue ; multijoueur local/en ligne ;
création et personnalisation d'équipes, transferts, progression des joueurs ;
ralentis ; paquet Android (APK) pour le Play Store ; modèles de joueurs plus détaillés et animations
capturées.
