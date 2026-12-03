# Animations Mixamo

Mets ici les animations téléchargées sur [Mixamo](https://www.mixamo.com)
(gratuit, il faut un compte Adobe). Le jeu les charge automatiquement.
Si un fichier manque, le jeu utilise une animation de remplacement.

## Fichiers attendus

| Fichier          | Moment dans le jeu                  | Recherche sur Mixamo         |
|------------------|-------------------------------------|------------------------------|
| `kick.fbx`       | Tir                                 | `soccer kick` / `penalty kick` |
| `pass.fbx`       | Passe                               | `soccer pass`                |
| `tackle.fbx`     | Tacle réussi de l'IA                | `soccer tackle`              |
| `dive.fbx`       | Arrêt du gardien (plongeon)         | `goalkeeper diving save`     |
| `celebrate.fbx`  | Le buteur célèbre                   | `victory` / `cheering`       |

Les noms exacts sur Mixamo peuvent changer : tape les mots-clés et choisis
l'animation qui te plaît, puis renomme le fichier comme dans le tableau.

## Réglages de téléchargement sur Mixamo

1. Choisis n'importe quel personnage (le squelette Mixamo est le même partout).
2. Coche **In Place** si la case existe (le joueur ne doit pas avancer tout seul).
3. Clique **Download** avec :
   - Format : **FBX Binary (.fbx)**
   - Skin : **Without Skin** (fichier plus léger, seule l'animation compte)
   - Frames per Second : **30**
4. Renomme le fichier (ex. `kick.fbx`) et mets-le dans ce dossier.

## Ajuster une animation

Tout se règle en haut du fichier `animations.js`, dans `ANIMATIONS` :

- `start` : saute le début du clip (en secondes). Le ballon part dès que tu
  appuies : si le pied touche le ballon à 0,6 s dans le clip, essaie `start: 0.4`.
- `speed` : vitesse de lecture (1 = normale).
- `maxDuration` : coupe le clip s'il est trop long.
- `clipSide` (plongeon) : mets `-1` si le gardien plonge du mauvais côté.
