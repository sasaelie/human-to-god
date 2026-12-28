# Human to God • Apprentissage et Illumination

L’[essai de mémoire des trajets en situation critique](docs/memoire-trajets.md) compare une variante de la version 0.25.0 à la version de référence. Les résultats distinguent les changements de direction, le soulagement des besoins et le coût du moteur à ×50.

Ce document retrace la version 0.22.0 et son premier essai en observation. La [version 0.23.0](PILOTAGE.md) ajoute une évaluation indépendante de chaque projet et permet au joueur de confier certains choix au modèle pour une session. Le mode par défaut reste entièrement local sans installation.

Référence de comparaison [0.21.0](https://github.com/sasaelie/human-to-god/tree/809d4c33ceb82cdc356daa3514a117429118d129).

## Propriété de l’expérience

Chaque humain commence avec des traits biologiques et une mémoire vierge. Le joueur peut donner des connaissances générales et des mots à un illuminé. Le don ne révèle ni la carte cachée ni les ressources disponibles à distance. Le moteur reçoit des intentions, décide des effets physiques et les attribue à la bonne tentative. La pensée affichée, l’avis d’un modèle et le témoignage d’un voisin ne sont jamais des preuves d’une conséquence personnelle.

## Ordre et conditions du chantier

1. **Suivre le geste.** Relier la perception, la provenance, l’intention et l’issue, y compris les déplacements interrompus. Vérifier la parité avec le suivi désactivé, les sauvegardes et le générateur aléatoire.
2. **Explorer.** Adapter [ActionBonus de MiniGrid](https://github.com/Farama-Foundation/Minigrid/blob/v3.3.0/minigrid/wrappers.py#L104-L132) aux secteurs et directions réellement tentés. Conserver les trajets utiles, les engagements et la priorité aux dangers.
3. **Anticiper.** Adapter [Dyna-Q+](https://github.com/ShangtongZhang/reinforcement-learning-an-introduction/blob/96bc203617a70eba6b7784a8f876aaf218b2c914/chapter08/maze.py#L200-L246) à une mémoire individuelle bornée. Distinguer une valeur estimée d’un résultat physique. Ne jamais augmenter l’intérêt d’une substance dangereuse par simple oubli.
4. **Consolider en dormant.** À partir de sommeil réellement écoulé, réactiver quelques épisodes vécus et réévaluer les transitions. Ne pas reconstituer des expériences oubliées ni antidater des souvenirs. Le nombre d’expériences, la confiance déclarée et les jauges ne sont pas des compteurs de répétitions mentales. Interrompre la consolidation au réveil. Un enfant ne reçoit pas les souvenirs de ses parents.
5. **Comparer les avis.** Un seul illuminé volontairement désigné sert de pilote au [modèle local SmolLM2-135M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct). Commencer en observation. Un modèle indisponible ne doit jamais retarder une décision ni empêcher le jeu hors ligne.
6. **Conditionner l’influence.** Comparer les résultats à ceux du cerveau local sur les mêmes situations, avec permutation des options. L’influence sur les projets reste fermée tant que les résultats ne montrent pas un bénéfice sans dégrader la survie. Une suggestion acceptée doit être revalidée au moment du geste. L’initiative ne crée ni matière ni technique absente de la simulation.

## Fiche de conception du sommeil

Le sommeil est une activité du corps, mesurée en secondes simulées, de jour comme de nuit. L’effet déjà présent est la récupération mesurée par la physiologie. L’effet ajouté est une modification limitée des estimations personnelles. La récupération, la consolidation et le témoignage sont trois événements différents. Seule la personne qui a vécu l’épisode peut le réactiver. Le joueur peut en voir la trace dans sa fiche. Comparer à durée égale un sommeil continu, un réveil précoce, une pause, une sauvegarde et une reprise.

La réactivation d’expériences est inspirée de [Rasch et Born, 2013](https://doi.org/10.1152/physrev.00032.2012) et de l’étude de [Wilson et McNaughton, 1994](https://doi.org/10.1126/science.8036517) sur des rats. La fréquence, les paramètres d’apprentissage et les limites sont des choix de simulation. Le jeu ne simule ni les phases cérébrales réelles ni un entraînement de SmolLM2 pendant le sommeil.

## Vérifications

À chaque lot, exécuter les tests ciblés, la suite et le build TypeScript. Mesurer les boucles stériles séparément des livraisons. Étudier l’effet de chaque module activé seul et en combinaison. Les objectifs proposés sont 20 % de boucles inutiles en moins sur 30 cartes, un surcoût local limité à 5 % au 95ᵉ percentile et, avant influence du modèle de langage, 90 % de stabilité après permutation sur au moins 100 situations inédites avec davantage de projets terminés sans perte de survie. Comparer en temps simulé et relever la vitesse effectivement tenue. Des mesures en émulation ne qualifient pas un téléphone physique.

## Implémentation de la préversion 0.22.0

| Fonction | Règle | Où la vérifier |
| --- | --- | --- |
| Suivi d’un geste | Propriétaire et instant identifient la tentative. Les quatre dernières décisions retiennent l’intention, la provenance et le résultat. Les options retenue et écartée figurent ensemble quand deux projets sont comparés. | Fiche → Mémoire → Du choix au résultat |
| Curiosité | Jusqu’à 32 sorties de secteurs de 4 cases de côté. Le premier pas accepté détermine la direction. La traversée continue d’un même secteur ne multiplie pas les essais. L’attrait de l’inconnu décroît avec les tentatives. | `routeLearning.ts`, tests de bifurcations et de demi-tours |
| Anticipation | Jusqu’à 64 transitions par personne. Des secteurs de 2 cases de côté, le besoin dominant et la charge distinguent les situations. Un blocage coûte, une consommation ou une livraison confirmée peut valoriser le chemin parcouru. Une réévaluation utilise au plus deux transitions et ne modifie aucun fait vécu. | Fiche → Mémoire → Anticipation des trajets |
| Sommeil | Un épisode personnel encore accessible à 3, 7 puis 11 secondes de sommeil ininterrompu. Le cerveau conserve une révision uniquement si elle réduit l’erreur d’estimation de cet épisode. Deux réévaluations de trajet au plus depuis une nouvelle marche. | Fiche → Mémoire → Apprentissage pendant le sommeil |
| Aide à la décision | Un Web Worker compagnon compare deux projets réels en anglais avec SmolLM2, puis permute leur ordre. Le cerveau du jeu agit immédiatement. Aucun avis du modèle ne commande un geste. | Laboratoire facultatif, un seul illuminé à ×1 |

La curiosité et la planification interviennent dans les deux parcours de décision. Le moteur suspend les primes quand le corps a un besoin critique, trop peu d’énergie, une charge thermique dangereuse, une santé trop basse ou une exposition au feu ou à la fumée. L’absence de nourriture ou de boisson connue ouvre une recherche. Comparer les coûts de cette recherche et d’un détour évite de privilégier automatiquement un lieu connu, même si le besoin correspondant est faible. Le coût d’une recherche est évalué sur un cinquième de journée simulée, sans certitude de succès.

La réévaluation s’inspire de Dyna-Q+. Elle réutilise des transitions effectivement vécues et applique une petite prime plafonnée aux trajets déjà productifs. Le coût d’une marche et la récompense d’un repas ou d’une boisson sont distincts. Une livraison confirmée est évaluée séparément pour le chantier concerné. Les chantiers restent soumis aux gestes, aux stocks et aux réserves de survie du moteur.

### Reproduire une consolidation sans donner de savoir

1. Ouvrir la préversion avec `?seed=920&layout=landscape` et commencer une nouvelle partie dans cet emplacement de test.
2. Mettre en pause et [sélectionner Naïa](docs/naia-carte-920.png), juste au sud du centre de l’île principale. Passer à ×10 sans lui donner de révélation.
3. Mettre en pause vers 10 h le premier jour et ouvrir [**Fiche → Mémoire**](docs/naia-sommeil-920.png). À la 14ᵉ seconde simulée, Naïa a une expérience de l’eau douce. À la 42ᵉ, elle la réexamine pendant son sommeil. L’effet prévu dans cette situation passe de 0,69 à 0,73. L’eau consommée et l’âge du souvenir ne changent pas.
4. Le test `tests/sleepLearning.test.ts` compare aussi deux versions du même individu après un repas. Les signaux corporels, les connaissances explicites et les observations restent identiques. Une fois les souvenirs courts et moyens expirés, les poids ajustés pendant le sommeil peuvent encore faire basculer une décision serrée entre boire et manger.

Un second contrôle présente quatre expériences suffisamment marquantes à un humain avant le sommeil. Les trois premières révisions ont lieu après 3, 7 et 11 secondes ininterrompues. Prolonger ce même sommeil ne donne aucune révision supplémentaire. Après un réveil puis une nouvelle sieste, le quatrième souvenir peut être repris. Les quatre expériences gardent leur date et leurs conséquences d’origine.

### Limites du modèle de langage

L’installation se lance uniquement dans la préversion ouverte avec `?laboratoire=smol`. Après avoir donné l’Illumination, rouvrir **Fiche → Mémoire → Charger et observer**. La première installation utilise jusqu’à 155 Mo, avec 137 Mo de poids. Le téléchargement contacte Hugging Face pour les fichiers publics. Les informations de la partie restent sur l’appareil. Le modèle est sous licence Apache 2.0. Les révisions, tailles et empreintes des fichiers sont dans [assets.ts](src/lab/assets.ts).

Pour exécuter le modèle dans le navigateur, le projet utilise directement les composants [Hugging Face Tokenizers](https://github.com/huggingface/tokenizers.js) et [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) en WASM, avec un seul fil de calcul. La simulation ne fait aucun appel réseau de prédiction. La PWA et la sauvegarde restent disponibles indépendamment du cache du laboratoire. Après trois avis périmés consécutifs, un changement de monde, la mort du pilote ou la mise en arrière-plan, le laboratoire s’arrête. Le modèle n’apprend pas pendant la partie. Les poids qui évoluent appartiennent au petit réseau propre à chaque habitant.

### Retour au chantier

Le trajet d’une personne chargée peut prendre fin par une livraison. L’intention doit désigner le chantier et sa case. L’objet doit encore être tenu et le moteur doit y transférer de la matière. La pose d’une pierre au foyer et l’incorporation de bois à une cabane ou à la coque d’une pirogue sont des résultats distincts. Un passage devant le site, un dépôt ordinaire, un geste refusé, une action d’un voisin ou une perte de l’objet n’attestent aucune livraison.

Une pose confirmée peut départager deux chemins praticables menant au même chantier. Vérifier ce choix avec et sans livraison réelle, puis changer le but, le lieu, l’état du corps et les obstacles. La trace d’une livraison n’augmente ni la valeur des baies ni celle de l’eau. Les ressources et la durée du trajet restent celles de la simulation physique.

Le test [deliveryLearning.test.ts](tests/deliveryLearning.test.ts) impose à deux individus identiques le même détour en quatre étapes autour d’un obstacle puis interroge le planificateur de cabane avec les mêmes perceptions de départ. Le village dispose de 450 g de bois avant la livraison et de 900 g après. Deux étapes sont réévaluées à la réception. Le point de reprise du calcul est sauvegardé. Trois secondes de sommeil permettent de remonter deux étapes supplémentaires si la chronologie, la destination et les situations se correspondent encore. Après cette révision, le trajet par le sud prend l’avantage sur le nord. Dans les variantes sans consolidation ou avec un objet manquant, le choix reste au nord. Changer de chantier, fermer le passage ou imposer une soif critique empêche cette préférence d’agir.

La valeur de 1 attribuée à une livraison accomplie représente le succès du transport pour le site. Elle est distincte de la masse livrée et de l’avancement de la construction. L’effet sur le classement entre parcours comparables est borné au quart d’une case par candidat. Une étape dont le résultat suivant est constaté directement reçoit davantage de poids dans la réévaluation (0,8) qu’une estimation indirecte (0,36). Ces coefficients restent des paramètres du jeu.

## Bilan de la préversion

Ces mesures concernent le moteur [4d6a3a6](https://github.com/sasaelie/human-to-god/tree/4d6a3a6d2ce5a2981fc635482f53b56dc65f3f92) et la référence 0.21.0. Les deux versions ont joué les mêmes 90 mondes pendant 180 secondes simulées chacun. Chaque partie commence avec trois fondateurs, dont le premier reçoit le don à la création du monde. Le joueur n’intervient plus. Le modèle de langage reste déconnecté de la décision. Les cartes ont servi à chercher des défauts au cours du développement. Elles ne constituent plus un échantillon indépendant.

### Résultats sur les mêmes îles

| Indicateur | 0.21.0 | 0.22.0 |
| --- | ---: | ---: |
| Cases observées, cumulées par personne | 255 679 | 265 757 |
| Retours sans découverte pendant une exploration continue | 0 | 0 |
| Alternances A-B-A-B sans découverte, toutes recherches suivies | 111 | 8 |
| Somme des temps de vie sur la fenêtre, en secondes | 40 456 | 40 219 |
| Décès sur 270 fondateurs | 135 | 121 |
| Décès par froid / morsure / baie toxique / soif | 68 / 62 / 3 / 2 | 56 / 61 / 4 / 0 |
| Boissons / repas observés | 997 / 551 | 992 / 512 |
| Besoins atteignant 90 / soulagés avant la fin | 498 / 274 | 464 / 245 |
| Outils équipés / livraisons à la cabane | 144 / 29 | 143 / 26 |
| Cabanes / pirogues terminées | 0 / 0 | 0 / 0 |
| Souvenirs revus / étapes de trajet réévaluées en dormant | 0 / 0 | 170 / 228 |

**Les résultats varient selon l’île.** Il y a moins de morts sur 19 cartes, autant sur 60 et davantage sur 11. Un plus grand nombre de survivants à la fin peut coexister avec des décès plus précoces ailleurs. Les durées de vie sont comptées au début de chaque seconde et s’arrêtent à la fin de la fenêtre. La comparaison ne permet pas de conclure à un gain général d’espérance de vie.

**Le seuil de 20 % reste à démontrer.** Le compteur strict exige une exploration continue qui repasse par une des huit dernières cases sans découverte ni interaction. Il est à zéro dès la référence. Le diagnostic plus large compte chaque alternance entre deux cases, y compris les changements de besoin et la poursuite d’une cible mobile. Sur la seule carte 5116, une destination mal connue derrière un obstacle provoquait 101 alternances, désormais absentes. Une succession de 101 alternances ne représente pas 101 problèmes indépendants.

**La construction reste à améliorer.** Deux cartes expliquent les trois livraisons manquantes. Sur la carte 1470, le trajet vers une source prend le pas sur un cinquième apport de matière. Sur la carte 1459, une recherche d’eau modifie l’itinéraire du premier humain. Un loup le rattrape ensuite pendant son déplacement vers des baies. Le test contrôlé prouve que le souvenir d’une livraison peut changer le chemin. Les parties libres ne démontrent aucun gain de productivité des chantiers.

| Première graine des 30 cartes | Décès avant → après | Livraisons avant → après | Délai médian avant soulagement en secondes, avant → après |
| ---: | ---: | ---: | ---: |
| 915 | 44 → 38 | 10 → 10 | 10 → 12 |
| 1450 | 50 → 43 | 18 → 15 | 14 → 22 |
| 5100 | 41 → 40 | 1 → 1 | 18 → 15 |

Le délai commence à la première décision affichant au moins 90 de faim ou de soif. Il s’arrête au premier contact confirmé qui réduit le besoin. La médiane ne porte que sur les besoins soulagés. Une mort ou une fin de partie avant soulagement reste dans le dénominateur des besoins et ne produit aucun délai fictif.

### Effets des trois modules

Sur les cartes 915 à 944, les corrections de navigation et l’arbitrage des urgences sont identiques dans toutes les lignes. Les compteurs de passage, la planification et le sommeil sont activés séparément. La trace reste active. La première ligne conserve les apprentissages antérieurs du jeu.

| Modules activés | Cases observées | Alternances | Repas | Livraisons | Décès | Souvenirs revus | Étapes revues en dormant |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Aucun des trois | 82 724 | 2 | 176 | 10 | 39 | 0 | 0 |
| Curiosité | 83 933 | 1 | 177 | 10 | 38 | 0 | 0 |
| Anticipation | 82 724 | 2 | 176 | 10 | 39 | 0 | 0 |
| Sommeil | 82 724 | 2 | 176 | 10 | 39 | 56 | 0 |
| Ensemble | 84 385 | 1 | 176 | 10 | 38 | 49 | 66 |

La curiosité est le seul module qui modifie à lui seul ces indicateurs sur cet échantillon. Les tests de bifurcation, de livraison et de repas isolent les circonstances dans lesquelles les autres modules changent un choix. Le bénéfice global de la consolidation reste à mesurer sur davantage de retours au même endroit et plusieurs jours simulés.

### Résultat de SmolLM2

Le laboratoire a parcouru 42 cartes à partir de la graine 4101. Parmi elles, 39 ont fourni 100 comparaisons distinctes de projets réels. Chaque question a été posée en anglais dans les deux ordres, avec un choix contraint entre A et B. Dans 98 cas, le modèle a choisi la position A dans les deux ordres. Dans deux cas, il a retenu le même projet après permutation. Le taux de stabilité de 2 % est inférieur au seuil fixé à 90 %. C’est une mesure de sensibilité à l’ordre des réponses. Elle ne mesure pas un taux de bonnes décisions.

Les dix essais supplémentaires modifiant seulement l’information sur l’eau n’ont produit aucune paire stable dans les deux situations. Le premier geste du cerveau local a fait progresser son projet 98 fois. Deux résultats restaient indéterminés. Cela ne prouve pas l’achèvement d’un projet. Le jeu n’a appliqué aucun avis de SmolLM2.

Le processus Node de comparaison a atteint 858 Mio en mémoire résidente. Les deux inférences d’une comparaison ont pris ensemble 3,38 s en médiane et 6,78 s au 95ᵉ percentile sur le poste de test partagé avec les simulations. Ce chiffre inclut les contraintes de cette machine et ne prédit pas la durée sur un téléphone. La taille des fichiers téléchargés ne suffit pas à estimer la mémoire nécessaire à l’exécution.

### Contrôle sur 30 îles inédites

Après les correctifs, le même protocole a été exécuté sur les graines 8300 à 8329. Aucun changement de comportement n’a été fait à partir des résultats de cette série. Le [tableau des 120 îles](docs/comparaison-120-iles.csv) donne deux lignes par île et identifie la série. Il permet de retrouver aussi les mondes où la préversion fait moins bien.

| Indicateur sur les 30 nouvelles îles | 0.21.0 | 0.22.0 |
| --- | ---: | ---: |
| Cases observées, cumulées par personne | 83 868 | 89 227 |
| Distance cumulée, en cases arrondies par île | 10 533 | 10 352 |
| Retours sans découverte en exploration continue | 0 | 0 |
| Alternances A-B-A-B sans découverte | 2 | 0 |
| Décès sur les 90 fondateurs | 34 | 33 |
| Somme des temps de vie, en secondes | 13 538 | 13 463 |
| Boissons / repas observés | 328 / 178 | 340 / 176 |
| Besoins critiques / soulagés avant la fin | 151 / 79 | 142 / 70 |
| Délai médian avant soulagement, en secondes | 18 | 20 |
| Outils équipés / livraisons à la cabane | 56 / 8 | 56 / 8 |
| Cabanes / pirogues terminées | 0 / 0 | 0 / 0 |
| Souvenirs revus / étapes réévaluées en dormant | 0 / 0 | 64 / 86 |

**Les humains ont vu 6,4 % de cases supplémentaires** avec une distance totale légèrement inférieure. Les deux alternances observées précédemment sur les îles 8306 et 8316 ont disparu. Le nombre de décès baisse sur 6 îles, reste identique sur 19 et augmente sur 5. Les 75 secondes cumulées de présence en moins et le délai médian de soulagement plus long appellent à la prudence. Cette série ne démontre ni une meilleure survie générale, ni une amélioration des constructions, ni un effet du seul sommeil.

### Coût du moteur

Deux mesures indépendantes dans Node 24, sans affichage ni modèle de langage, sur un environnement partagé. La carte 871 accueille 1, 25 ou 100 humains au départ, avec un seul illuminé. Chaque série comprend un échauffement puis deux passages de 30 secondes simulées à chacune des trois vitesses ×1, ×10 et ×50. La référence et la préversion alternent leur ordre d’exécution. Pour chaque vitesse, le chronomètre mesure le temps nécessaire au moteur pour faire 20 pas de physique, soit une seconde de jeu. Le 95ᵉ percentile est le temps que 95 % des 180 mesures ne dépassent pas. Le débit est le nombre de secondes simulées par seconde réelle sur l’ensemble de la série. Ce débit exclut le rendu, les sauvegardes et les commandes du joueur.

| Habitants au départ | Série | 95ᵉ percentile en ms, 0.21 → 0.22 | Débit moyen, 0.21 → 0.22 |
| ---: | ---: | ---: | ---: |
| 1 | 1 | 45,15 → 32,34 | ×44,88 → ×52,01 |
| 1 | 2 | 33,53 → 36,58 | ×52,52 → ×48,49 |
| 25 | 1 | 60,59 → 86,86 | ×23,31 → ×18,81 |
| 25 | 2 | 55,79 → 64,19 | ×26,03 → ×25,18 |
| 100 | 1 | 162,55 → 179,15 | ×8,03 → ×7,61 |
| 100 | 2 | 214,04 → 203,02 | ×7,29 → ×7,30 |

**L’objectif de surcoût maximal de 5 % reste hors d’atteinte sur ces mesures.** Avec 25 humains, le coût au 95ᵉ percentile augmente de 43 % puis de 15 %. Les deux autres populations donnent des résultats contradictoires. Les décisions changent entre les versions et les chiffres incluent les conséquences des choix sur la charge du monde. Ils ne mesurent pas le prix du seul sommeil. Pour tenir ×50, le moteur et l’affichage disposent ensemble de 20 ms par seconde simulée. La préversion dépasse ce budget dès 25 habitants sur ce poste. Choisir ×50 n’enlève aucun pas de physique. Les mondes obtenus aux trois vitesses sont identiques au sein de chaque version pour la même durée simulée.

Le profil situe les plus gros coûts dans les perceptions, les tests de visibilité du relief et le suivi des ressources. Trois essais isolés ont réduit des copies, des allocations ou des calculs de visibilité. Ils reproduisent les mêmes mondes au terme des 30 secondes, sans gain régulier de vitesse. Ces modifications ont été écartées.

Les quatre champs de suivi et d’apprentissage sérialisés séparément en JSON occupent au total 3 996, 73 867 et 381 184 octets pour les trois populations à la fin de ces mesures. Cette projection regroupe les décisions, passages, transitions et révisions du sommeil. Elle exclut le reste du monde, les poids neuronaux et les métadonnées des épisodes. Elle ne mesure ni la taille réelle d’IndexedDB ni la mémoire vive utilisée par le jeu.

### État des vérifications et de la publication

- 726 tests réussis, aucune erreur TypeScript. La compilation PWA réussit. Vite signale la taille du fichier JavaScript principal (997 ko avant compression, 345 ko avec gzip).
- Sur Chromium et WebKit sous Linux en format tactile 390 × 844, la carte 920 donne la même révision pour Naïa, puis la sauvegarde se rouvre hors ligne sans télécharger le laboratoire.
- Sur Chromium, l’essai séparé du laboratoire a chargé les fichiers vérifiés, comparé deux choix pour un illuminé et redémarré hors ligne. La suppression des fichiers du modèle laisse disponibles le jeu et la sauvegarde.
- Les cartes 920 et 1459 ont fait l’aller-retour de 0.21 à 0.22, puis vers 0.21 et à nouveau 0.22. Les quatre chargements utilisent les contrôles de validité de chaque version.
- La préversion reste sur une branche dédiée. La validation sur téléphone physique, le budget de calcul et l’amélioration des projets restent ouverts. Le modèle de langage reste observateur. Aucune mise en production sur Vercel à ce stade.

### Refaire les vérifications

Utiliser Node 24 et deux copies du dépôt, l’une au commit de référence et l’autre sur la branche de préversion. Dans chacune, exécuter `npm ci`, `npm test` puis `npm run build`. La compilation des tests produit le dossier `src` utilisé ci-dessous. Dans les commandes suivantes, l’ancienne copie se trouve dans `../reference`. Pour mesurer le coût de deux variantes fonctionnellement identiques, ajouter `VERIFY_EQUIVALENCE=1` devant la commande `measure-load.mjs`. Le contrôle compare alors aussi les états finaux entre les deux variantes. Ne pas l’activer entre 0.21 et 0.22, dont le comportement diffère. Le modèle de langage est facultatif. Pour le tester, placer dans `../SmolLM2` les trois fichiers publics de la révision indiquée dans [assets.ts](src/lab/assets.ts), en gardant le sous-répertoire `onnx`. Le programme vérifie leurs empreintes SHA-256. Dans le navigateur, le lecteur vérifie aussi la taille pendant le téléchargement.

```bash
ancien=../reference/node_modules/.cache/human-to-god-tests/src
nouveau=node_modules/.cache/human-to-god-tests/src
node scripts/check-upgrade.mjs "$ancien"
for premiere in 915 1450 5100 8300
do
  node scripts/measure-exploration.mjs "$ancien" 30 180 "$premiere"
  node scripts/measure-exploration.mjs "$nouveau" 30 180 "$premiere"
done
TRACE_REVERSALS=1 node scripts/measure-exploration.mjs "$ancien" 1 180 5116
LEARNING='{"curiosity":false,"planning":false,"consolidation":true}' node scripts/measure-exploration.mjs "$nouveau" 30 180 915
node scripts/measure-load.mjs "$nouveau" 30 2 "$ancien"
node scripts/compare-smol.mjs ../SmolLM2 100 4101 10
```

Le contrôle de reprise utilise une base IndexedDB en mémoire. Il vérifie une partie commencée sans don et une avec don, un aller-retour entre versions puis une nouvelle sauvegarde relue par le moteur récent. La branche de préversion reste séparée de la version publique. En cas de retour en arrière, la version antérieure cesse de mettre à jour les nouveaux souvenirs.

Pour vérifier l’interface, démarrer `npm run preview` dans un autre terminal et utiliser les navigateurs de test Playwright installés. Le script touche la carte et les commandes de l’interface. Il ne modifie ni l’horloge du jeu ni les données de sauvegarde.

```bash
node scripts/check-sleep.mjs http://127.0.0.1:4173/
BROWSER=webkit node scripts/check-sleep.mjs http://127.0.0.1:4173/
```
