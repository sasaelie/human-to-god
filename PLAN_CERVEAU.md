# Human to God • Apprentissage et Illumination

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
2. Sélectionner Naïa, près du centre de l’île principale, puis passer à ×10. Ne donner aucune révélation.
3. Mettre en pause vers 10 h le premier jour et ouvrir **Fiche → Mémoire**. À la 14ᵉ seconde simulée, Naïa a une expérience de l’eau douce. À la 42ᵉ, elle la réexamine pendant son sommeil. L’effet prévu dans cette situation passe de 0,69 à 0,73. L’eau consommée et l’âge du souvenir ne changent pas.
4. Le test `tests/sleepLearning.test.ts` compare aussi deux versions du même individu après un repas. Les signaux corporels, les connaissances explicites et les observations restent identiques. Une fois les souvenirs courts et moyens expirés, les poids ajustés pendant le sommeil peuvent encore faire basculer une décision serrée entre boire et manger.

### Limites du modèle de langage

L’installation se lance uniquement dans la préversion ouverte avec `?laboratoire=smol`. Après avoir donné l’Illumination, rouvrir **Fiche → Mémoire → Charger et observer**. La première installation utilise jusqu’à 155 Mo, avec 137 Mo de poids. Le téléchargement contacte Hugging Face pour les fichiers publics. Les informations de la partie restent sur l’appareil. Le modèle est sous licence Apache 2.0. Les révisions, tailles et empreintes des fichiers sont dans [assets.ts](src/lab/assets.ts).

Pour exécuter le modèle dans le navigateur, le projet utilise directement les composants [Hugging Face Tokenizers](https://github.com/huggingface/tokenizers.js) et [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) en WASM, avec un seul fil de calcul. La simulation ne fait aucun appel réseau de prédiction. La PWA et la sauvegarde restent disponibles indépendamment du cache du laboratoire. Après trois avis périmés consécutifs, un changement de monde, la mort du pilote ou la mise en arrière-plan, le laboratoire s’arrête. Le modèle n’apprend pas pendant la partie. Les poids qui évoluent appartiennent au petit réseau propre à chaque habitant.

### Retour au chantier

Le trajet d’une personne chargée peut prendre fin par une livraison. L’intention doit désigner le chantier et sa case. L’objet doit encore être tenu et le moteur doit y transférer de la matière. La pose d’une pierre au foyer et l’incorporation de bois à une cabane ou à la coque d’une pirogue sont des résultats distincts. Un passage devant le site, un dépôt ordinaire, un geste refusé, une action d’un voisin ou une perte de l’objet n’attestent aucune livraison.

Une pose confirmée peut départager deux chemins praticables menant au même chantier. Vérifier ce choix avec et sans livraison réelle, puis changer le but, le lieu, l’état du corps et les obstacles. La trace d’une livraison n’augmente ni la valeur des baies ni celle de l’eau. Les ressources et la durée du trajet restent celles de la simulation physique.

Le test [deliveryLearning.test.ts](tests/deliveryLearning.test.ts) impose à deux individus identiques le même détour en quatre étapes autour d’un obstacle puis interroge le planificateur de cabane avec les mêmes perceptions de départ. Le village dispose de 450 g de bois avant la livraison et de 900 g après. Deux étapes sont réévaluées à la réception. Le point de reprise du calcul est sauvegardé. Trois secondes de sommeil permettent de remonter deux étapes supplémentaires si la chronologie, la destination et les situations se correspondent encore. Après cette révision, le trajet par le sud prend l’avantage sur le nord. Dans les variantes sans consolidation ou avec un objet manquant, le choix reste au nord. Changer de chantier, fermer le passage ou imposer une soif critique empêche cette préférence d’agir.

La valeur de 1 attribuée à une livraison accomplie représente le succès du transport pour le site. Elle est distincte de la masse livrée et de l’avancement de la construction. L’effet sur le classement entre parcours comparables est borné au quart d’une case par candidat. Une étape dont le résultat suivant est constaté directement reçoit davantage de poids dans la réévaluation (0,8) qu’une estimation indirecte (0,36). Ces coefficients restent des paramètres du jeu.
