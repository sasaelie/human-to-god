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
