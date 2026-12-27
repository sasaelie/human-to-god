# Corps, besoins et décisions

## Diagnostic de la version 0.23.1

Sur le monde 2403 en paysage, donner l’Illumination uniquement à Ayo, le troisième fondateur, au départ. Sans modèle externe ni autre intervention, avancer de 199,5 secondes simulées. La version d4db8bc reproduit la capture.

| Instant simulé | Observation dans le moteur |
| ---|--- |
| 179 s | Ayo mange une baie, ce qui lui rend notamment 10 points d’énergie. |
| 180 à 187 s | Il prend et repose trois fois l’objet 117 sur le chemin de l’eau. La protection théorique de 4,31 % s’applique seulement là où il le pose. Il repart aussitôt. |
| 193 s | Il boit. La soif diminue de 40. |
| 199,5 s | Santé 32,16, faim 97,85, soif 8,29, énergie 0, froid 72,82. Les prises ont eu lieu **avant** l’épuisement total. |

### Causes repérées avant modification

- **Présentation.** La santé et l’énergie augmentaient quand l’état s’améliorait. La faim et la soif évoluaient en sens inverse. La fiche et le suivi arrondissaient à des moments différents.
- **Physique.** La pluie, l’humidité, le vent, les abris et les vêtements influençaient déjà la charge thermique. Le froid augmentait les besoins en nourriture, la chaleur ceux en eau. En revanche, la vitesse et la force à âge et énergie identiques étaient les mêmes quelles que soient les blessures et les carences. Dormir à jeun rendait autant d’énergie qu’après un repas.
- **Prévision.** Le coût de la poursuite d’une proie disparaissait une fois la chasse commencée. Le choix du lieu de repos surestimait parfois le gain possible, y compris dans la fumée. L’estimation de certains trajets ignorait les dégâts thermiques. Une piste ancienne pouvait donc paraître accessible à un corps qui n’aurait plus le temps de l’atteindre.
- **Arbitrage.** Dans `illumination/deliberate.ts`, toute protection contre les intempéries pouvait interrompre un trajet non urgent. Dans `brain/shelterLearning.ts`, la fraction de pluie interceptée était valorisée indépendamment de la durée du séjour. L’énergie disponible ne suffisait parfois même pas à effectuer la séquence de gestes. Les priorités d’un humain ordinaire, des projets de l’illuminé et du modèle externe divergeaient.
- **Interprétation.** À charge constante de 73, les dégâts du froid valent 0,40 point de santé par seconde simulée. La privation alimentaire à saturation coûte environ 0,033 point et la déshydratation à saturation 0,375. La jauge la plus impressionnante ne désigne donc pas nécessairement la meilleure action.

## Bases et limites

[Keramati et Gutkin, eLife 2014](https://doi.org/10.7554/eLife.04811) modélisent la valeur d’un résultat en fonction du besoin qu’il réduit. [Sterling, 2012](https://doi.org/10.1016/j.physbeh.2011.06.004) propose une régulation prédictive. [Khalsa et coll., 2018](https://doi.org/10.1016/j.bpsc.2017.12.004) décrivent l’intégration des signaux du corps. Les perceptions internes ne révèlent pas la nature d’un aliment inconnu.

La [revue sur le froid](https://doi.org/10.1016/j.autneu.2016.02.009), la [revue sur l’hypohydratation](https://doi.org/10.1007/s40279-017-0738-7), le [consensus sur la faible disponibilité énergétique](https://doi.org/10.1136/bjsports-2023-106994) et [Van Dongen et coll. sur la restriction du sommeil](https://doi.org/10.1093/sleep/26.2.117) éclairent la direction des effets. Les études sportives ou de privation contrôlée ne fournissent aucune conversion en points de jeu. Tous les coefficients, les seuils et le temps comprimé sont des choix de simulation. Une blessure, la dénutrition et une nuit écourtée restent des simplifications.

Pour le choix d’action, [David Graham, Game AI Pro, chapitre 9](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter09_An_Introduction_to_Utility_Theory.pdf), en particulier la section 9.7 sur l’inertie, explique comment éviter deux décisions alternées. La persistance doit céder si le danger change, si le geste échoue ou si la ressource disparaît.

## Règles vérifiables en 0.24.0

| Signal | Effet sur le corps ou le choix |
| --- | --- |
| Santé | Une seule réserve de vie. Sous 55, la force et la vitesse diminuent progressivement. Sous 50, le sommeil rend aussi moins d’énergie. À 0, l’habitant meurt. |
| Nutrition | 100 moins la faim. Sous 25, les carences commencent à pénaliser l’effort et le sommeil. À 0, la privation coûte 4 points de santé par jour simulé. |
| Hydratation | 100 moins la soif. L’effort et la chaleur accélèrent sa baisse. Sous 30, pénalité de capacité et de récupération. À 0, la privation coûte 45 points de santé par jour simulé. |
| Énergie | La marche et la force s’affaiblissent sous 35. À 0, il reste 40 % du facteur d’effort avant les autres pénalités. Un geste exigeant une dépense immédiate doit être finançable. |
| Sommeil | Un jour éveillé ajoute 100 points de dette, un jour de sommeil en retire 200. La dette est bornée entre 0 et 100. Le besoin se manifeste à 75 et persiste pendant le sommeil jusqu’à moins de 40. Une urgence peut réveiller l’habitant. Les anciennes sauvegardes commencent avec une dette nulle. |
| Exposition | Dès que la valeur absolue de la charge thermique dépasse 55, l’exposition coûte de la santé. Le corps mouillé et le vent aggravent le froid. Une cavité enfumée peut être un mauvais refuge. |
| Récupération | Le sommeil rend de l’énergie même quand la guérison est impossible. La guérison exige notamment une nutrition et une hydratation supérieures à 60, peu de stress thermique et une respiration suffisamment saine. |

La fiche signale une santé critique à 25 ou moins et une autre réserve critique à 10 ou moins. Elle montre jusqu’à trois alertes à la fois. Seul un zéro réel s’affiche comme zéro. La couleur et les réactions sont calculées sur la mesure avant arrondi.

### Choisir une action

1. Le moteur calcule les coûts réels de chaque intervalle simulé. La perception transmet les besoins, les indices sensoriels, les gestes possibles et les souvenirs personnels. Le signal de faim ne révèle ni l’identité d’une plante comestible ni sa position.
2. En présence de plusieurs privations, l’humain ordinaire pondère les effets appris par le délai avant dommage. La comparaison à court terme porte sur les huit prochaines secondes simulées. Une expérience nouvelle peut encore renverser sa préférence. Un repos ou une exploration ne remplace pas un soulagement déjà connu à portée.
3. L’Illuminé estime la durée des déplacements terrestres en tenant compte de la fatigue croissante. Les blessures prévisibles s’additionnent pendant les intervalles concernés. Il écarte une piste ancienne estimée mortelle. Une occasion vue peut rester un dernier recours. À chaque perception, une chasse doit encore laisser assez d’énergie pour atteindre la proie et tenter la capture.
4. La comparaison des refuges porte sur quinze secondes de sommeil hypothétique et utilise la même visibilité que le repérage des lieux. Le geste peut être interrompu dès la décision suivante. Un petit gain de confort en passant et un vrai arrêt pour récupérer ont des valeurs différentes. En exposition dangereuse, aucune attente prolongée ne se justifie pour un gibier hypothétique. Une récupération courte peut rendre une prise ou une protection à portée accessible.
5. Les projets de construction, d’exploration volontaire et de rencontre peuvent reprendre lorsque le corps le permet. L’alerte, la protection des proches et l’évitement du danger gardent leurs propres conditions. La navigation tient compte de l’épuisement et des destinations d’approvisionnement encore atteignables. Il faut débarquer pour dormir.

Les estimations de trajet prolongent les conditions ressenties. Le terrain, la météo, la vitesse d’une proie ou l’arrivée d’un prédateur peuvent invalider la prévision. Il n’y a aucune garantie de survie. Cette version concerne les humains. Les animaux conservent leurs propres mécanismes physiologiques.

## Vérifications et limites observées

- **Même monde au même instant.** Après compilation des tests, lancer `node scripts/check-vitals.mjs <ancien-src-compilé>` avec le répertoire compilé de d4db8bc. Les deux moteurs reçoivent une copie du même monde à 180 s. Ils utilisent le même état aléatoire de départ et les mêmes souvenirs. Les six manipulations disparaissent. Ayo boit à 186 s au lieu de 193 s. À 199,5 s sa santé passe de 32,16 à 32,94 et sa charge de froid de 72,82 à 70,94. Il reste épuisé et presque à jeun. Il a eu sept secondes supplémentaires pour consommer l’eau bue.
- **Nouvelle partie complète.** Sur 2403 en paysage, avec l’Illumination d’Ayo dès le départ, les choix changent bien avant 180 s. Il boit, mange, chasse et se couvre d’une peau de cerf. Elle amortit une attaque puis se déchire. Une morsure de loup le tue vers 187 s. Ce parcours ne sert pas à comparer deux états identiques.
- **Apprentissage ordinaire.** Dans les vingt micro-mondes de `tests/shelterLearning.test.ts`, six essais aboutissent à une découverte. Sur un nouveau terrain, cinq reconstructions avec le souvenir et zéro en retirant uniquement ce souvenir. Ces cas déterministes vérifient un mécanisme. Ils ne mesurent pas la probabilité de survie dans toutes les îles.
- **Contrôles ciblés.** Les suites `bodyReserves`, `sleepDebt`, `vitalDecisions` et `canoeVitals` comparent les choix, les capacités et les effets physiques. `scripts/check-upgrade.mjs` vérifie la reprise, le retour à l’ancienne version et une nouvelle lecture sur deux cartes dans une base de test isolée.

## De la perception à l’action en 0.25.0

L’objectif est de comparer des décisions que le corps peut encore exécuter. Ces durées sont des paramètres du jeu. Elles ne constituent pas une estimation médicale de la survie au froid.

1. **Observer.** Un humain ordinaire apprend les effets d’un aliment, du repos ou d’un objet. La révélation fournit des connaissances, sans donner la position des ressources cachées. Les emplacements proviennent du champ de vision, de la mémoire et des échanges. L’observation enregistre un soulagement thermique effectivement ressenti. La mémoire des refuges contient au plus six lieux, avec date, confiance, conditions et motif éventuel d’invalidation.
2. **Comparer.** Pour l’Illuminé, `brain/outlook.ts` fait avancer les deux options sur les mêmes quinze secondes simulées. Il estime les pertes liées à la température, à la soif et à la faim, les dépenses de marche et les forces récupérées. Pour une halte, le calcul réserve le temps pour rejoindre l’eau. La nourriture à découvrir reste une incertitude. Une chasse peut échouer. Un détour ponctuel n’obtient pas le bénéfice de quinze secondes au chaud.
3. **Vérifier l’effort.** La durée de marche suit le ralentissement dû à la fatigue. Une ressource immobile peut justifier une courte récupération avant le prélèvement. Le calcul inclut le coût du prochain geste, le temps nécessaire et les dégâts prévus pendant l’attente. Une dépouille qui impose encore du repos peut motiver une recherche de nourriture. Elle ne sert pas à garantir les réserves d’une autre expédition. Seul le moteur retire une portion ou allume un foyer lorsque les objets, la force et les conditions sont réellement réunis. Au bord du feu, le temps de chauffe prévu est borné par le combustible observé. La chaleur ne protège pas du contact avec les flammes.
4. **Suivre le déplacement.** L’intention en cours décrit un geste accepté. La perception d’une autre cible pendant un détour ne remplace pas le trajet suspendu. Un refuge déjà en approche est favorisé si la distance praticable diminue, si le besoin persiste et si le trajet reste réalisable. Une alerte urgente peut l’interrompre. Pour un trajet vital déjà engagé, le calcul estime le gain maximal d’un détour en tenant compte de la capacité de la réserve et du temps de marche supplémentaire. Si même un plein ne couvre pas le retour mais que l’aller reste sûr, l’humain peut poursuivre sa piste. Une ressource à portée et un changement de météo sont réévalués à chaque décision. Un indice hors de vue dont l’aller seul épuiserait entièrement l’autre réserve même au départ avec une jauge pleine est réexaminé à la prochaine perception. Il ne justifie ni un plein impossible ni la suppression du souvenir. Les ressources actuellement visibles restent évaluées séparément. La comparaison de fuite ne porte que sur le même poursuivant visible. Un déplacement bloqué ou deux fuites sans gain peuvent conduire à essayer une autre issue. La défense requiert la portée, l’énergie et un objet utilisable.
5. **Évaluer le résultat.** Dans `bodyHealth.ts`, les pertes simultanées sont réparties au prorata jusqu’au décès. Les sommes réellement retirées, les soins et la perte du dernier intervalle restent consultables après la mort. Une sauvegarde ancienne ne permet pas de reconstituer des dégâts antérieurs. Les prières ne peuvent employer que les mots disponibles. Le sommeil rend parfois de l’énergie sans permettre la consolidation. La fiche conserve le bilan du repos en cours et du précédent.
6. **Partager.** L’alerte tient compte des témoins directs de la même attaque. Une rencontre nécessite deux gestes récents, un passage praticable, la compatibilité et le maintien des conditions physiques. Un adulte peut se retirer. Une proposition sans réponse au contact entraîne une pause avant une nouvelle tentative envers cette personne. Aucune naissance n’est déclenchée par le simple voisinage.

Les estimations supposent que les conditions ressenties persistent pendant le trajet. Elles sont révisées à chaque perception. Ni l’arrivée d’un prédateur ni la disparition d’une ressource hors de vue ne sont connues d’avance. Une fuite reste inefficace tant que le poursuivant observé est à portée de morsure. Franchir la limite de contact compte comme un progrès, même de peu. Déjà à distance, il faut gagner plus de 0,05 case pour distinguer une amélioration des petites fluctuations. Après un essai de détour, la variation de distance est ramenée à la durée du pas, même en cas d’interruption. Si la vitesse de rapprochement diminue suffisamment, le cerveau peut conserver la direction tant qu’elle reste libre. Sinon il retrouve le choix normal du trajet. Un obstacle réel peut relancer un essai. La mémoire conserve une seule mesure de fuite avec sa vitesse de référence et un trajet de refuge en cours par personne. Ces données restent dans le moteur local et ne sont pas ajoutées aux requêtes de SmolLM2.

### Contrôles de régression

- `vitalDecisions`, `illuminationWaterSurvival` et `refugeMemory` vérifient les trajets interrompus, la disponibilité effective d’un feu ou d’une protection, les repas, les observations et les sauvegardes.
- `collective` vérifie le changement de direction, le choix du témoin et la défense après un ramassage réel.
- `humanCourtship` et `startingDate` isolent l’effet de la date, de la distance et de la disponibilité de chacun.
- `bodyHealth` et les tests de sommeil distinguent les dégâts cumulés, la dernière perte, le repos et les souvenirs révisés.

Ces tests s’exécutent avec `npm test`. La comparaison en partie suit séparément les quatre fondateurs, les naissances, les décisions et les effets physiques. Les essais qui modifient la date ou reprennent une situation avant une décision doivent être présentés à part.

### Du choix au déplacement

Le budget d’énergie limite la distance d’une promenade. Quand une réserve atteint le seuil critique et qu’il n’y a pas de meilleur geste, la prospection peut continuer vers une frontière praticable dont le chemin ne présente aucun danger identifié. Le prochain pas garde sa durée et sa vitesse réelles. Un obstacle, une capacité d’accueil épuisée ou la perte de vue du passage empêchent toujours le déplacement. Le moteur contrôle ces contraintes pour tous les motifs de marche, y compris le retour vers un refuge mémorisé par un humain sans illumination.

Une halte peut soulager sans suffire. Après un intervalle complet d’attente, si le corps continue de subir des dégâts thermiques et que le faible progrès mesuré ne le ferait pas sortir de la zone dangereuse dans les quinze secondes suivantes, l’habitant réévalue ce lieu. Il écarte l’attente suggérée par ce souvenir, conserve la position de l’abri et peut réviser son avis en éprouvant un nouveau soulagement. Une simple traversée et le passage de quelqu’un d’autre ne lui donnent aucune conclusion.

Pour contrôler l’ensemble sur d’autres cartes, lancer `node scripts/compare-survival.mjs <ancien-src-compilé>` après `npm test`. Le script compare le premier jour de douze paires d’îles sur des copies du même état initial, avec trois humains ordinaires et un illuminé, le cerveau local et la reproduction naturelle. Les mesures d’attente sont des relevés à la seconde. La santé et la survie à la fin de ce premier jour ne préjugent pas de la durée de vie complète.

### Portée et calcul numérique

La marche vise le rayon de contact défini par les lois du monde. Pour comparer une distance à cette limite, la perception et l’exécution tolèrent un écart de 10⁻¹¹ case sur l’eau, les baies et les contacts avec la faune. La marge compense l’arrondi de coordonnées après déplacement. Elle est inférieure au seuil d’arrêt de la marche de 10⁻⁸ case. La ligne de passage, les obstacles, la disponibilité de la ressource et le coût du geste restent contrôlés.

### Du contact au choix d'une réponse

Une morsure a un lieu, un instant et une victime. Pendant une marche, le moteur recalcule où se trouvent les témoins à cet instant. Voir la scène et pouvoir encore s’appeler sont deux conditions différentes. Une personne peut avoir été témoin sans être assez proche pour donner l’alerte. La victime fait partie des personnes déjà au courant. Un avertissement ne peut être confirmé par le fait antérieur qui l’a motivé.

Si une protection absorbe la morsure, son porteur peut réagir au choc sans subir de blessure. Pendant huit secondes au maximum, le signal baisse progressivement et concerne uniquement l’individu reconnu. Il ne révèle pas les coordonnées du prédateur hors de vue. La peur apprise d’une espèce dépend toujours des expériences de la personne. Le choix de fuir, la possibilité de se défendre, la disponibilité pour une rencontre et l’évaluation de la tentative de fuite utilisent la même distinction.

Pour estimer si le repli fonctionne, la première question est de savoir si l’assaillant peut encore mordre. Un pas bloqué ou deux replis insuffisants permettent d’essayer une autre direction praticable. Tant que le même poursuivant est observé, l’humain peut conserver cette direction si la distance se dégrade moins vite. Les obstacles et la vitesse des deux corps restent déterminants. Une nouvelle tentative n’assure pas la survie.

Les vérifications sur les états de jeu conservés et les limites observées figurent dans [le suivi des fondateurs](docs/observations-0.25.0.md).

### Une recherche encore possible malgré la fatigue

La recherche libre intervient après les réponses aux dangers immédiats, les protections, les provisions accessibles et le repos justifié. Elle reste possible en cas de privation critique pour les deux réserves. Passer sous 35 points d’énergie réduit la vitesse de marche. La recherche de nourriture reste disponible au même titre que celle d’eau. La connaissance d’une piste, le risque du trajet et la capacité physique à exécuter le geste restent propres à la personne. Les tests de `vitalDecisions` couvrent les deux côtés du seuil ainsi que le retour au repos après rétablissement des réserves.
