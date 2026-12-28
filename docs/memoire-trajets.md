# Les souvenirs de trajet aident-ils à sortir d’une crise ?

Essai du 28 décembre 2026 sur la [version 0.25.0](https://github.com/sasaelie/human-to-god/tree/fb53fa0a12dff6d612eff2b7d9990ce34e8b261a). [Résultats par carte](memoire-trajets.csv).

**Le choix de direction change sur 49 des 64 cartes. La survie des fondateurs reste à 180 sur 256 après 150 secondes.** Dans les deux groupes, neuf enfants naissent. Huit sont encore en vie dans le groupe de référence, sept avec le réglage. Ces résultats justifient de garder l’essai séparé de la version en production.

## Ce que montre le code publié

La [prépublication d’Immertreu, Schilling, Kinfe et Krauss](https://arxiv.org/abs/2612.37772v1) étudie une mémoire récurrente de 64 unités entraînée par PPO. Les auteurs utilisent un environnement de survie simplifié. Dans leur [configuration de référence](https://github.com/MathisImm/world-models-in-rl-agents/blob/6a087164c266cffc27116c4bc9a835936a1f16ee/configs/mt2/sweep64/mt2_s64_structds_tiles0064_s1.yaml#L121-L128), le changement de santé est récompensé et le coefficient de la récompense d’exploration vaut zéro. Une urgence peut donc renforcer la mémoire du chemin sans rendre une excursion désirable.

Leur [analyse des trajectoires](https://github.com/MathisImm/world-models-in-rl-agents/blob/6a087164c266cffc27116c4bc9a835936a1f16ee/scripts/analysis/path_fade.py#L1-L28) distingue le maintien du cap, la rectitude d’un trajet et le retour sur une case récente. Leur [relecture des mêmes perceptions](https://github.com/MathisImm/world-models-in-rl-agents/blob/6a087164c266cffc27116c4bc9a835936a1f16ee/scripts/analysis/retention_replay.py#L1-L29) isole l’effet d’un besoin corporel. Sur les cinq entraînements du [tableau publié](https://zenodo.org/records/25533829) `figdata/act3/e_retention.csv`, la comparaison `gain_low > gain_high` pour `body=water` est favorable à une meilleure rétention du trajet récent (`past_offset_8`) dans 5 cas sur 5 et du lieu de boisson (`home_water`) dans 3 cas sur 5. Ce sont des mesures internes de mémoire, sans équivalence directe avec un pourcentage de survie dans le jeu.

Le [code de l’étude](https://github.com/MathisImm/world-models-in-rl-agents/tree/6a087164c266cffc27116c4bc9a835936a1f16ee) est sous [licence MIT](https://github.com/MathisImm/world-models-in-rl-agents/blob/6a087164c266cffc27116c4bc9a835936a1f16ee/LICENSE). L’adaptation TypeScript réutilise le principe et les mesures. Elle n’embarque ni leur code, ni leurs données, ni leurs poids et ne reproduit pas l’entraînement. Aucun téléchargement supplémentaire pour les joueurs.

## Le réglage testé

La version 0.25.0 enregistre déjà les passages. Quand la faim ou la soif atteint 90, elle masque ces compteurs en même temps que les primes de curiosité et de planification. L’essai sépare la lecture du souvenir de ces primes. Les 32 entrées personnelles existantes suffisent, avec huit directions par secteur de quatre cases de côté. Aucun emplacement de ressource inconnu ne devient visible.

1. Le cerveau ordinaire ou illuminé a déjà décidé d’explorer. Les actions de secours, les trajets vers une ressource et les destinations encore valides gardent leur priorité.
2. Le moteur calcule le trajet local habituel. Le souvenir intervient seulement si cette sortie a déjà été essayée, que la faim ou la soif atteint 90 et qu’il n’y a ni feu sous les pieds ni alerte respiratoire.
3. Il compare les autres sorties accessibles à ce premier trajet. Une alternative doit avoir moins d’essais, prendre au plus le même temps estimé et offrir au moins autant de terrain inconnu selon la mémoire locale. Les deux itinéraires doivent être sans coût de prédation estimé. Le premier mouvement proposé ne peut pas inverser le dernier déplacement réussi. Une information manquante sur les dangers reste une incertitude.
4. Si le choix change, la fiche indique **Souvenir** et explique le changement de passage. Seul un essai accepté alimente le compteur. Une marche en cours ne se pénalise pas elle-même.

La nouvelle option `survivalPassages` de `SimulationEngine` est active dans cette branche. La fixer à `false` masque les compteurs en situation de détresse tout en continuant à les enregistrer. L’option antérieure `curiosity: false` suspend aussi leur enregistrement, ce qui en ferait un mauvais témoin pour cet essai.

## 1. Comportement

Les cartes 3001 à 3064 alternent paysage et portrait. Chaque départ est cloné avec trois humains ordinaires et un seul illuminé, Kael. Les naissances sont libres. Les deux moteurs tournent à ×50 sans modèle de langage, par pas de 0,05 seconde simulée. La comparaison vérifie que les décisions, positions, jauges et états du générateur aléatoire enregistrés coïncident jusqu’au premier changement. Après celui-ci, les choix des voisins, les rencontres et les tirages peuvent aussi changer.

Chaque fondateur peut fournir une première crise de faim et une première crise de soif dans les 120 premières secondes. Une crise est soulagée si une consommation réelle réduit le besoin concerné sous 90 au plus tard 30 secondes après le constat. Les décès et les échecs restent dans le dénominateur. Le suivi s’arrête à 150 secondes au plus tard. Le nombre de crises peut lui-même changer.

| Mesure chez les fondateurs | 0.25.0 | Essai |
|---|---:|---:|
| Faim soulagée en 30 s | 49 / 200 | 48 / 199 |
| Soif soulagée en 30 s | 33 / 100 | 35 / 100 |
| Total | 82 / 300 (27,33 %) | 83 / 299 (27,76 %) |
| Encore en vie à 150 s | 180 / 256 | 180 / 256 |
| Morts attribuées au loup, au froid, à la soif, aux baies toxiques | 43, 31, 2, 0 | 43, 28, 4, 1 |

Quatre cartes comptent plus de crises soulagées, trois en comptent moins et 57 restent à égalité. L’écart global de **+0,43 point** est incertain. Un rééchantillonnage des 64 paires de cartes, avec remise, donne un intervalle indicatif à 95 % de **−1,22 à +2,04 points** (10 000 tirages de 64 paires, Python `random.Random(3017).choices`, différence des proportions recalculées sur les totaux). Les habitants d’une même île partagent leur environnement.

Les souvenirs changent directement 103 choix d’humains ordinaires de départ, 10 de Kael et 6 d’enfants. Seul le **premier changement par carte** bénéficie d’un historique commun garanti. Sur 49 cartes modifiées, 46 laissent 30 secondes de suivi après ce premier changement.

| Chez la personne qui change de cap en premier | 0.25.0 | Essai |
|---|---:|---:|
| Au moins un besoin alors critique soulagé dans les 30 s | 1 / 46 | 2 / 46 |
| Encore en vie 30 s après | 43 / 46 | 44 / 46 |
| Entrées sur une des 16 cases précédentes | 7 / 339 | 2 / 336 |
| Rectitude moyenne, de 0 à 1 | 0,626 | 0,620 |
| Progression moyenne dans le cap antérieur, de −1 à 1 | 0,432 | 0,424 |

Ces mesures de marche utilisent les huit premiers changements de case dans la fenêtre. Un ordre bloqué ou une attente ne crée aucun pas. Les diagonales comptent selon leur longueur euclidienne. La rectitude divise la distance nette par la longueur parcourue. Le cap s’appuie sur la position huit entrées de case plus tôt, exploitable pour 45 paires. Les retours sont rares et peuvent avoir un intérêt. Un recul du nombre de retours ne suffit donc pas à établir une meilleure navigation.

### Deux trajectoires vérifiées après le relevé

- **Carte 3028.** À 87 s, Ayo ne voit aucune baie. Le chemin retenu avec la mémoire lui permet d’en voir à 99 s et de manger à 107 s, contre 115 et 147 s dans la référence. Sa crise a commencé à 64 s. Les deux repas dépassent donc le délai de 30 s mesuré depuis le début de la crise.
- **Carte 3020.** À 66 s, Ayo peut boire sur place. Sa faim est à 100 et sa soif à 38,4. Il part chercher de la nourriture. À 109 s, il boit dans la référence. Dans l’essai, il perçoit encore de l’eau à 8,5 cases. La [prévision du coût du trajet](../src/engine/brain/provisionTravel.ts) estime le retour à 55,16 s et les dégâts à 68,8 pour 19,33 points de santé restants. Elle écarte cette destination. Il meurt de froid à 126,3 s au lieu de 140,5 s.

Les [trois parties historiques](observations-0.25.0.md) ont aussi été rejouées avec leurs départs, SmolLM2 à ×1 et un suivi jusqu’au décès du dernier fondateur. Cinq choix changent. Les douze fondateurs conservent leurs nombres de repas, de boissons et leurs causes de décès. La plus forte baisse de durée de vie est de 2 s pour Naïa sur la carte 2404.

## 2. Coût à ×50

Carte 871, 100 habitants dont un illuminé, Node.js 24.22.3 sur une machine partagée. Chaque ligne comprend quatre passages de 30 secondes simulées par version, après cinq secondes simulées d’échauffement. Les deux versions alternent. L’ordre de départ est inversé entre les séries. Chaque version reproduit le même monde au terme des quatre passages de sa série.

| Départ et série | Débit réel, référence → essai | 95ᵉ percentile d’un pas, ms | 95ᵉ percentile de 20 pas, ms |
|---|---:|---:|---:|
| Ordinaire 1 | ×5,18 → ×5,65 | 60,85 → 58,94 | 328,59 → 276,49 |
| Ordinaire 2 | ×6,51 → ×6,49 | 53,25 → 53,64 | 248,47 → 237,34 |
| Crise 1 | ×5,36 → ×5,10 | 58,02 → 53,56 | 353,20 → 397,48 |
| Crise 2 | ×9,43 → ×9,28 | 39,80 → 37,41 | 161,17 → 164,46 |

Le départ ordinaire finit à 128 habitants. Un contrôle hors chronomètre n’a relevé aucune exploration en crise sur 3 906 décisions. En crise, 50 habitants commencent à 95 de faim et 50 à 95 de soif. Il reste 97 habitants dans les deux versions. Sur 2 989 décisions dans l’essai, 1 811 explorations ont lieu en crise, 443 avec des compteurs disponibles et 19 changements de direction chez 13 humains.

Les deux séries en crise affichent un débit inférieur de 4,9 % et 1,6 % avec le réglage. Ces écarts incluent le coût des conséquences dans le monde et la variabilité de la machine. Un pas de physique dure 0,05 seconde simulée. Pour tenir ×50, le budget de calcul de 20 pas serait de 20 ms, affichage compris. Les deux versions sont loin de ce budget ici. Le test exclut le rendu, IndexedDB et le modèle de langage. Il ne chiffre ni les performances mobiles ni la batterie.

La capacité de mémoire par habitant et le format des sauvegardes sont inchangés. Le détail des quatre champs sérialisés par le banc de mesure occupe 403 065 octets avant et après en départ ordinaire. En crise il passe de 385 306 à 388 976 octets pour toute la population. La différence dépend des histoires effectivement vécues. Ces tailles JSON ne mesurent pas la mémoire vive.

## Reproduction

Les 64 relevés obtenus avec le moteur de référence compilé séparément sont identiques aux 64 relevés obtenus en désactivant le seul réglage dans la nouvelle compilation. Ce contrôle technique réutilise les mêmes départs. Il ne double pas la taille de l’échantillon.

Avec les dépendances du projet installées, compiler les tests puis exécuter les comparaisons depuis la racine. Le premier script accepte une liste de numéros de carte après `--control`. Sans liste, il compare les 64 départs. Le témoin utilise la même compilation avec `survivalPassages: false`. Un répertoire `src` compilé de 0.25.0 peut remplacer `--control` pour comparer les deux versions.

```sh
npm test
node scripts/compare-passage-memory.mjs --control 3020 3028
node scripts/compare-passage-memory.mjs --control > /tmp/htg-memoire.jsonl
npm run build
```

Pour comparer le coût à une compilation originale de 0.25.0, définir `REF` avec le chemin absolu de son dossier `src` produit par `tsc -p tsconfig.test.json`. Dans les deux séries, conserver les mêmes conditions d’exécution.

```sh
export POPULATIONS=100 SPEEDS=50 TIMED_TICKS=1
for REFERENCE_FIRST in 0 1; do
  for CRITICAL_NEEDS in 0 1; do
    REFERENCE_FIRST="$REFERENCE_FIRST" CRITICAL_NEEDS="$CRITICAL_NEEDS" \
      node scripts/measure-load.mjs node_modules/.cache/human-to-god-tests/src 30 4 "$REF"
  done
done
```

**Prochaine hypothèse à vérifier.** Quand deux sorties semblent équivalentes, l’humain peut-il tenir compte de sa capacité à revenir à une ressource qu’il a déjà identifiée et utilisée avant que le second besoin ne devienne critique ? Mesurer les crises simultanées et les retours devenus trop coûteux sur de nouvelles cartes permettrait de le vérifier sans prescrire où l’humain doit aller.
