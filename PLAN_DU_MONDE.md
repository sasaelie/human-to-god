# Plan de conception des lois du monde

Ce plan s’applique à chaque nouvelle matière, milieu, phénomène, espèce ou objet fabriqué de *human to god*. Le point de départ est la version 0.14.1. Les étapes ci-dessous décrivent des travaux à venir.

## 1. Définir chaque ajout avant de le programmer

Remplir cette fiche dans la spécification de l’ajout. Pour une variante, reprendre les lois de sa famille et préciser ce qui change. Laisser de côté les propriétés sans conséquence observable dans la simulation.

| Question | Ce que la fiche doit permettre de décider |
|---|---|
| **Qu’est-ce qui existe, où et en quelle quantité ?** | Identifier la matière, la réserve de terrain, le flux, l’organisme ou l’assemblage. Désigner où la quantité est enregistrée, son unité, son origine et sa destination après déplacement ou destruction. |
| **Quelles propriétés déterminent ses effets ?** | Distinguer une propriété stable, comme la dureté relative d’une pierre, d’un état qui évolue, comme l’humidité du sol. Pour un objet fabriqué, décrire aussi la forme, les liaisons et l’usure si elles changent son usage. |
| **Que se passe-t-il spontanément ou après un geste ?** | Donner les conditions, la durée ou le rythme, les quantités transférées et les produits restants. Inclure un cas où l’effet cesse ou échoue. Préciser les apports et les pertes aux limites du modèle. |
| **Qui peut constater le résultat ?** | Distinguer ce que le joueur peut inspecter, ce qu’un témoin peut voir ou entendre, et ce que seul l’acteur peut ressentir. Décrire ce qu’un individu peut essayer, retenir, transmettre ou réviser. Une révélation divine a une origine identifiable. |
| **Comment saura-t-on que la loi fonctionne ?** | Donner une situation initiale reproductible, faire varier une cause et nommer le résultat mesurable. Identifier les systèmes voisins affectés, la donnée à sauvegarder et la simplification choisie. |

Une loi appartient au système qui produit l’effet. Un geste divin, un geste humain et un événement naturel peuvent déclencher la même transformation une fois ses conditions réunies. Une propriété doit avoir le même sens à terre, dans une main et dans une construction, en tenant compte de l’exposition réelle de la pièce.

## 2. Partir de l’existant

Le moteur distingue déjà dix matières. Les pièces peuvent avoir une masse, une provenance, un emplacement et de l’usure. Les tests suivent notamment les fragments d’os, le bois transporté et le sel entre saumure, cristaux et débordement. L’eau courante, le sol et le climat ont leurs propres représentations. L’humidité et la neige évoluent principalement par bandes de terrain. En 0.14.1, le fourrage prélevé repoussait à un taux fixe. Le premier couplage entre humidité et repousse est décrit dans la [spécification de la 0.14.2](SPEC.md#du-geste-à-sa-conséquence-0142). [Matières](src/types/materials.ts) · [Chimie](src/engine/chemistry.ts) · [Sol et climat](src/engine/climate.ts) · [Fourrage](src/engine/forage.ts)

| Famille | Première question à résoudre | Preuve attendue |
|---|---|---|
| Pierre, roche, argile, minerai | Quelle part du gisement peut se détacher ? Avec quel effort un corps peut-il la déplacer ? | Le stock diminue de la masse prélevée. Un fragment trop lourd reste sur place. Deux habitants ne peuvent prendre la même pierre. |
| Eau douce, eau salée, neige | Où se trouve l’eau et qu’emporte-t-elle en changeant d’endroit ou d’état ? | Dans un bassin fini, la fonte alimente l’eau liquide. L’évaporation emporte l’eau et le sel reste comptabilisé. Un débordement peut emporter les deux. |
| Sol, sable, terrain rocheux | Combien d’eau la surface peut-elle recevoir, retenir et laisser passer ? Que devient l’excédent ? | Sur deux parcelles comparables, mesurer l’eau retenue, évaporée et écoulée. La pente et l’état initial du sol influencent le résultat. |
| Feu, vent, pluie et interventions divines | Quelle est la zone touchée, pendant combien de temps et avec quelle intensité ? Qu’est-ce qui entretient ou atténue le phénomène ? | Comparer un même buisson sec puis détrempé exposé à la même source de chaleur. Si une flamme se propage, identifier le combustible consommé dans chaque case. |
| Bois, fibres, os, peaux, aliments | Que change le détachement, le transport, le séchage, l’usure ou la décomposition ? | Une pièce existe à un seul endroit. Les fragments restent disponibles là où ils sont tombés. Les produits et pertes modélisés expliquent la différence de masse. |
| Végétaux, faune, humains | De quelles réserves dépend la croissance ? Que peut réellement atteindre, prélever ou percevoir l’individu ? | Une ration consommée manque au suivant. Une graine viable peut germer si le milieu le permet. Le corps subit le froid ou le feu même en ignorant leur cause. |
| Objets assemblés et ouvrages | Que permettent leur matière, leur forme et leur état actuel ? Que reste-t-il s’ils cèdent ? | Un toit protège la surface qu’il couvre. Retirer une partie du toit peut changer l’exposition et restitue seulement les pièces récupérables. |

## 3. Ordre des travaux

| Étape | Travail | Condition pour passer à la suite |
|---|---|---|
| **1. Inventorier et fixer la référence** | Pour les familles ci-dessus, relever la donnée qui fait foi, l’unité, le système qui la modifie et les consommateurs. Rejouer les tests actuels. Examiner notamment la baie du panier lorsqu’il passe de la main au sol. | Sur une même sauvegarde, on peut suivre un prélèvement, un transfert et un échec. La même quantité reste identifiable après dépôt, décès et reprise. |
| **2. Relier eau, sol, herbe et herbivores** | Commencer avec l’humidité déjà disponible. Relier la repousse à la durée des conditions favorables. Conserver séparément le stock de fourrage et la fraction accessible sous la neige. Étudier ensuite un bassin local pour le ruissellement. | Sur deux copies d’une prairie entamée, garder température, neige et durée identiques, puis réhumidifier une seule copie dans une plage favorable à la croissance. Comparer le stock avant pâturage, la quantité broutée et la faim du cerf. Au dégel, l’accès à l’herbe recouverte revient sans création instantanée de biomasse. |
| **3. Relier pierre, sol et transport** | Suivre une pierre du gisement jusqu’au sol, puis dans une main ou un assemblage. Réutiliser les règles de masse, de portée et d’usure. Étendre ensuite aux os, au bois et aux fibres en conservant leurs différences physiques. | Une pierre visible sur l’autre rive peut être observée. La récolter exige un trajet praticable et la capacité de la porter. Sur un site épuisé, un nouvel essai laisse le stock à zéro. |
| **4. Relier transformations et usages multiples** | Appliquer les transferts de chaleur et d’humidité aux pièces exposées, aux corps et aux ouvrages concernés. Suivre une branche transportée du foyer à un autre lieu et un toit avant et après dommage. | À exposition égale, une cause physique produit les mêmes effets quel que soit l’auteur du geste. Avec une branche mouillée ou un abri ouvert, on peut expliquer la différence observée. |
| **5. Fermer la boucle d’apprentissage et vérifier l’ensemble** | À chaque étape, le cerveau reçoit les perceptions autorisées et le résultat vécu. Reprendre par exemple la peau visible derrière l’eau. Vérifier le détour, le port de la peau, le soulagement thermique et le choix lors du prochain épisode de froid. Comparer à un humain ordinaire sans cette expérience. Tester séparément l’Illuminé et le témoin. | Sur plusieurs graines comparables, l’expérience peut modifier un choix ultérieur. Un essai sans effet, un geste empêché et une réussite sont distinguables. Le journal distingue le soulagement ressenti par l’acteur du geste vu par le témoin. |

Les étapes sont des jalons internes. Regrouper les changements pour publier quand une chaîne complète fonctionne. Vérifier la compilation TypeScript, les tests existants et les nouveaux bilans, la reprise d’une ancienne partie, puis rejouer à ×1 et ×50 à durée simulée égale. Mesurer aussi la fluidité sur mobile avec une population nombreuse. Un habitant ordinaire garde la liberté de chercher, d’échouer ou d’abandonner.

## 4. Prendre les décisions à la bonne échelle

- **Pièce ou corps.** Suivre le contact, la charge portée, la chaleur reçue ou la quantité mangée.
- **Case et voisinage.** Suivre le couvert, l’eau qui atteint le sol, l’accès à la nourriture, les êtres qui peuvent observer le geste.
- **Versant ou île.** Suivre les réserves, les déplacements de l’eau et la pression de prélèvement sur une population végétale ou animale.
- **Archipel et saisons.** Fournir les apports climatiques et vérifier leurs conséquences cumulées. Choisir la résolution selon l’effet à observer et le coût mesuré sur mobile.

Pour ajouter un jour le roseau, définir où il pousse, quelle biomasse la coupe retire, ce qui repousse et sous quelles conditions, puis comment une tige humide ou sèche se comporte au transport et en assemblage. Si plusieurs tiges liées interceptent la pluie, mesurer l’eau reçue dessous. Un habitant pourrait découvrir cette couverture en restant sous les tiges pendant une averse, puis essayer de la reproduire ailleurs.

Le principe des interactions composables vient du retour technique de Takuhiro Dohta et de l’équipe Nintendo. Les choix relatifs aux sols et à la végétation demandent en plus des sources sur les phénomènes représentés. L’infiltration dépend notamment de la saturation du sol. Une expérience de prairie a montré que la répartition des pluies pouvait modifier la production végétale à quantité totale égale. Les coefficients du jeu resteront des approximations explicites. [Nintendo, GDC 2017](https://www.youtube.com/watch?v=QyMsF31NdNc) · [USGS, infiltration](https://www.usgs.gov/water-science-school/science/infiltration-and-water-cycle) · [Knapp et al., Science, 2002](https://doi.org/10.1126/science.1076347)

## 5. Comment un habitant pourrait mieux explorer

**Point de départ en 0.16.0.** Un humain ordinaire peut essayer une ressource visible dont il connaît mal les effets, suivre une trace ou retourner vers un lieu mémorisé. En terrain inconnu, il choisit un cap local et peut écarter un cap récemment bloqué. Il garde peu d’information sur les secteurs déjà prospectés. L’Illuminé mémorise déjà du terrain, peut viser un passage entre terrain connu et inconnu, et peut prévoir un retour selon ses réserves. [Décisions ordinaires](src/engine/brain/LocalLearningBrain.ts) · [Routes de l’Illuminé](src/engine/illumination/routes.ts) · [Préparation du trajet](src/engine/illumination/endeavours.ts)

**Piste à expérimenter.** Dans *Halo 2*, Damian Isla décrit comment chaque personnage agit à partir de ce qu’il a perçu et garde trace des pistes déjà vérifiées. En robotique, Brian Yamauchi propose d’aller vers un passage connu depuis lequel on peut observer du terrain inexploré. Oudeyer, Kaplan et Hafner ont étudié une curiosité fondée sur le progrès d’apprentissage. Leur travail suggère qu’une situation mérite d’être revisitée tant qu’elle permet encore d’apprendre. [Isla, GDC 2005](https://www.gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai) · [Yamauchi, IEEE 1997](https://www.cs.cmu.edu/~motionplanning/papers/sbp_papers/integrated1/yamauchi_frontiers.pdf) · [Oudeyer et al., IEEE 2007](https://infoscience.epfl.ch/entities/publication/35c38488-2f5f-47c8-b02d-6955cde0fa43/articledetails)

Pour l’archipel, donner à chacun une petite mémoire des secteurs perçus, des passages essayés et des indices nouveaux. Quand un humain voit un buisson inconnu au bord d’une clairière, il peut comparer le coût d’une approche au bénéfice d’en apprendre davantage, selon sa curiosité, sa soif et les dangers perçus. S’il goûte une baie, la variation réelle de faim ou de santé lui apprend son effet. Si le buisson est vide, il peut retenir quand il l’a vérifié et se diriger ailleurs. Un nouvel indice ou un délai compatible avec la repousse peut justifier une nouvelle visite. Pour l’Illuminé, le même historique pourrait départager deux passages déjà jugés praticables.

**Comment vérifier la proposition.** Déplacer une source hors de vue entre deux cartes par ailleurs identiques. Avec les mêmes souvenirs et le même hasard, l’habitant devrait prendre les mêmes décisions jusqu’au premier indice perceptible. Une fois la source repérée, vérifier qu’il peut effectivement l’atteindre, boire et réduire sa soif. Sur plusieurs cartes fixes, comparer la surface nouvellement observée, les allers-retours sans découverte et l’énergie dépensée. Inclure une carte où la ressource reste inaccessible.

## 6. Audit de l’exploration et corrections en 0.17.0

| Chaîne inspectée en 0.16.0 | Cause trouvée dans le code | Correction et témoin |
|---|---|---|
| Besoin → attention | La priorité directe des besoins critiques commençait à 90/100. Avant ce seuil, l’intérêt pour un buisson, une rencontre ou le repos pouvait prendre le dessus alors que l’eau était visible. | L’humain compare les occasions de boire ou de manger, son besoin actuel et le temps de trajet. Sur prairie avec une source à huit cases, introduire des baies inconnues sur le côté opposé et mesurer le temps jusqu’à la première gorgée. |
| Vue → souvenir | L’ordinaire mémorisait l’effet d’une boisson prise, mais pouvait perdre la localisation d’une source simplement aperçue. | La mémoire distingue un lieu aperçu, un passage direct bloqué, un endroit revu vide et un effet vécu. Éloigner le personnage après une observation sans ingestion et vérifier ce qu’il sait avant puis après son retour. |
| Destination → déplacement | Le cap local pouvait changer avec le temps sans tenir compte de la surface déjà reconnue. Une direction vers une case d’eau pouvait aussi échouer faute de point d’arrêt praticable. | Le personnage conserve ses passages, approche une berge à portée réelle de boisson et peut explorer une autre branche. Comparer un chenal comportant un passage à un chenal qui coupe toute la carte. |
| Illumination → arbitrage | Le maintien de la garde au foyer pouvait bloquer une gorgée accessible. La recherche d’une nourriture introuvable pouvait également empêcher une action réalisable. | Contrôler séparément la menace à portée de morsure et la présence d’un loup éloigné. Vérifier la baisse de la soif, le maintien d’un objectif utile pendant un détour et le comportement face à une frontière déjà observée. |

L’implémentation reprend la représentation personnelle du monde décrite par Damian Isla et la frontière entre terrain connu et inconnu de Brian Yamauchi. Pour représenter la curiosité à faible coût, le score tient compte de la possibilité d’observer du terrain nouveau et du dernier passage personnel. L’étude d’Oudeyer, Kaplan et Hafner utilise une mesure expérimentale du progrès d’apprentissage ; le jeu utilise ici le gain possible d’information géographique. Les trois sources sont liées dans la section précédente.

Les tests du moteur comparent la position et la décision sur deux mondes identiques à portée des sens où seule une source lointaine a été déplacée. La physique détermine ensuite si le personnage atteint la ressource et combien il boit. La prospection reste limitée par l’information disponible, le relief, les besoins concurrents et le temps de survie. [Cas de prospection](tests/ordinaryExploration.test.ts) · [Soif et nourriture](tests/ordinaryWater.test.ts) · [Indices aperçus](tests/resourceSightings.test.ts) · [Illumination](tests/illuminationWaterSurvival.test.ts) · [Sauvegardes](tests/explorationStorage.test.ts)

**Résultats comparés avec le moteur de production.** Les durées ci-dessous sont en secondes simulées. Les mesures comparent les deux versions à graine et conditions initiales identiques pour chaque ligne.

| Situation | 0.16.0 | 0.17.0 |
|---|---|---|
| Soif 60/100, source à huit cases, huit buissons inconnus dans la direction opposée | Première gorgée à 32,10 s | Première gorgée à 4,05 s |
| Soif 60/100, énergie 31/100, repos déjà appris, source à huit cases | 37,05 s | 5,05 s |
| Source aperçue avant le besoin, ensuite hors de vue, trois graines | Aucune gorgée durant les 65 s observées | Première gorgée entre 39,10 et 41,10 s |
| Enclos sec de 8 × 5 cases, observation durant deux minutes | 107 rentrées dans une case déjà visitée | 1 rentrée dans une case déjà visitée |
| Carte procédurale 42091, même fondateur ordinaire et même état aléatoire 73 | Première gorgée à 17,10 s | 213 cases parcourues distinctes, aucune observation d’eau douce à une décision, décès par le froid à 100,75 s |

Sur cette dernière carte, l’Illuminé atteint toujours l’eau à 7,05 s. Sur un autre terrain, la présence d’un passage dans le chenal permet à l’ordinaire de boire à 10,10 s. Si le chenal coupe entièrement le terrain, aucun rappel vers la rive inaccessible et aucune gorgée n’ont été observés en deux minutes. Ces essais vérifient les mécanismes et illustrent aussi l’effet du choix initial de direction sur la survie d’un individu.

## 7. Audit de la mémoire des ressources et correction en 0.18.0

En 0.17, marcher sur une nouvelle partie de l’île agrandissait déjà la carte personnelle du relief. Le carnet des humains ordinaires ne situait que l’eau et deux types de baies. L’Illuminé conservait un autre carnet pour la nourriture et l’eau. Les matières existaient dans le moteur, mais les possibilités de manipulation de l’humain ordinaire apparaissaient généralement à moins d’une case. Une branche pouvait donc être visible sur la carte du joueur sans devenir une destination pour la personne. Le simple comptage de cases parcourues masquait ce défaut.

| Étape du comportement | Règle vérifiable |
|---|---|
| Choisir où explorer | Parmi les passages accessibles, le cerveau estime le terrain inconnu qui pourrait se découvrir. Un passage répété ou dangereux et la durée du trajet entrent dans la décision. |
| Remarquer ce qui se trouve là | L’adaptateur du moteur fournit ce qui est visible depuis la position de la personne. Un morceau de bois posé par terre, du bois encore sur un arbre et un outil fabriqué gardent leur nature physique et leurs conditions de prélèvement. |
| S’en souvenir en quittant les lieux | Les deux profils utilisent le même carnet personnel borné. L’identité d’une pièce suit la matière. Une nouvelle observation peut corriger son état, sa position ou l’endroit où elle a disparu. Le tri conserve plusieurs familles. Le souvenir d’un animal vieillit plus vite que celui d’un arbre. |
| Décider d’y retourner | Un ordinaire peut faire un détour pour examiner une matière jamais manipulée, ou chercher du gibier si la chasse lui a déjà procuré de la nourriture. Un Illuminé peut chercher un matériau pour un ouvrage en cours. Se déplacer en direction d’un souvenir consomme du temps et de l’énergie. |
| Vérifier et agir | En arrivant, le geste dépend de ce qui se trouve réellement à portée. Le retour vers une place vide est aussi un résultat. Le carnet en tient compte pour les décisions suivantes. |
| Reprendre sa partie | La sauvegarde enregistre les observations de chacun, leur ancienneté et leurs vérifications. Une ancienne partie retrouve les lieux attestés dans ses propres carnets. |

Le test décisif utilise deux copies du même monde. Une personne voit une ressource, s’en éloigne, puis une seule copie déplace ou retire la ressource pendant son absence. Elle doit d’abord revenir vers les mêmes coordonnées dans les deux copies. La suite doit diverger au moment où elle peut constater la différence. Les tests couvrent aussi un chantier dont la fibre manque, la vérification d’une piste de gibier et le refus d’un trajet à travers un obstacle. [Matières](tests/materialInvestigation.test.ts) · [Chantiers](tests/explorationProjets.test.ts) · [Pistes alimentaires](tests/rememberedForaging.test.ts) · [Reprise](tests/locationMemoryStorage.test.ts)

**Résultats sur deux versions du moteur.** Sur la prairie de contrôle, à graine et conditions identiques, l’humain ordinaire curieux et rassasié prend une branche initialement à dix cases à 9,05 secondes simulées en 0.18. En 0.17, la même branche reste au sol durant les 57 secondes de l’essai. Sur le trajet interrompu pour boire, une pierre observée au départ est reprise à 19,05 secondes en 0.18. Dans la variante où une branche a été retirée pendant l’absence, l’Illuminée revient à son ancienne position et la consigne vide à 14 secondes.

**Coût mesuré.** Sur une sauvegarde identique, six passages alternés par version après échauffement, la médiane pour sept secondes simulées sous Node et sans Canvas passe de 354 à 369 ms à 32 habitants et de 780 à 1 075 ms à 100 habitants. Ces chiffres mesurent le moteur sur la machine de test. La cadence sur téléphone dépend aussi du rendu et du matériel.

## 8. Du choix du projet à son résultat en 0.19.0

En 0.18, plusieurs gestes de chantier renvoyaient un simple booléen que le moteur de décision ne conservait pas. Retirer une branche entre sa perception et le geste pouvait laisser la même pensée qu’un outil réalisé. La reconnaissance du territoire passait souvent après tous les chantiers. Enfin, l’estimation neuronale d’un geste pouvait influencer ce même geste sur d’autres matières jamais essayées ensemble.

| Question | Règle et preuve |
|---|---|
| Le chantier a-t-il avancé ? | La résolution distingue refus, effort infructueux et transformation effective. La pièce doit toujours exister, être accessible et convenir à l’ouvrage. Le stock, la dépense et la pensée reflètent le geste résolu. [Cabane](tests/cabaneIlluminee.test.ts) · [Bois](tests/woodcutting.test.ts) · [Vannerie](tests/tools.test.ts) |
| Que reste-t-il dans les mains ? | Un apport partiel de bois à la coque conserve le reliquat. La carte personnelle indique la position de la viande déposée au feu. La chaleur doit encore la cuire. [Foyer](tests/workCooking.test.ts) · [Pirogue](tests/pirogueIlluminee.test.ts) |
| La pagaie a-t-elle fait avancer la pirogue ? | Le mouvement mesure la distance et l’effort au fil des pas de simulation. Une vague peut empêcher le départ ou arrêter une traversée entamée. La trace enregistre la case réellement occupée. Quatre essais de reprise IndexedDB ont restitué le refus, la livraison, le trajet en cours et le débarquement avec la même évolution pendant la demi-seconde suivante. |
| Pourquoi partir alors que le camp est approvisionné ? | La reconnaissance peut rivaliser avec les projets accessibles. La curiosité pondère le terrain inconnu près d’une frontière. La prudence, le danger aperçu et les réserves limitent le détour. Un trajet qui progresse conserve temporairement son intérêt. [Décisions comparées](tests/illuminationArbitration.test.ts) |
| Qu’a appris l’individu ? | Les épisodes récents et retenus distinguent le geste, la matière et son éventuelle partenaire. Un frottement os–fibre ne suffit pas à prévoir le résultat d’un frottement os–pierre. Les anciens épisodes restent lisibles. [Prédiction et sauvegarde](tests/materialNeuralPrediction.test.ts) |

**Comparaison dans un même camp approvisionné.** En 0.18, les deux profils observés terminent la cabane à 34 secondes et commencent à explorer à 35 secondes. En 0.19, le profil de curiosité 0,95 commence à explorer à 10 secondes et termine la cabane à 51 secondes. Le profil de curiosité 0,10 conserve le premier ordre. Si leur soif initiale passe à 94 sur 100, les deux boivent à la première décision. Ces temps décrivent ce terrain et ces stocks. Le code ne fixe pas de date de départ.

**Coût du moteur.** Les observateurs d’une même phase peuvent réutiliser les hauteurs du terrain. Le calcul conserve les échantillons de chaque ligne de vue. Sur une même sauvegarde, avec huit Illuminés, 30 animaux et 113 objets, six passages alternés par version après échauffement ont mesuré sept secondes simulées à ×50. La médiane sous Node sans Canvas passe de 388 à 402,5 ms à 32 humains et de 938,5 à 835 ms à 100 humains. La dispersion à 32 humains est importante (306 à 441 ms en 0.18 et 337 à 446 ms en 0.19). La cadence ×50 en temps réel demanderait de tenir 140 ms pour ces sept secondes. Les deux populations dépassent ce budget sur cette machine.

## 9. Curiosité et apprentissage après l’Illumination en 0.20.0

**Point de départ.** Les lieux mémorisés s’effaçaient déjà deux fois plus lentement. La curiosité utilisée pour comparer les itinéraires était celle de l’ADN. Le poids d’un nouvel exemple dans le réseau et sa durée de disponibilité étaient communs à tous les humains.

| Question | Règle et preuve observable |
| --- | --- |
| Que change le don chez deux humains identiques ? | À la prise d’une même pièce d’argile, le coût et la récompense restent identiques. La confiance et le premier ajustement des poids augmentent davantage chez l’Illuminé. Le cerveau partagé ne garde aucun réglage d’un individu au suivant. |
| Comment préserver les tempéraments ? | Le gain de curiosité vaut la moitié du produit de la curiosité par la marge qui la sépare du maximum. Cette courbe plafonne le gain à 12,5 points. Pendant les premiers instants d’un autre projet, la comparaison avec une sortie utilise la curiosité héritée pour préserver la continuité du travail. |
| Comment préparer une expérience ? | La perception des pièces à portée utilise les mêmes conditions d’abrasion et de liaison que l’exécution. Elle peut anticiper le geste qui suivrait une prise. La décision compare la nouveauté, la confiance et le nombre de gestes nécessaires. Une liaison est symétrique. Pour un frottement, la surface travaillée compte. |
| Qu’est-ce qui peut arrêter un essai ? | L’essai volontaire requiert des pistes pour l’eau et la nourriture, des réserves suffisantes et un lieu sans danger immédiat. Les chantiers, les trajets de livraison et les besoins du corps peuvent l’interrompre. La viande, les peaux, les équipements et les assemblages sont exclus de ce type d’essai. |
| Comment distinguer intention et résultat ? | Avec du charbon et du sel à portée, l’individu peut prendre le charbon puis le frotter sur le sel. La première prise ne lisse rien. Retirer le sel entre les gestes laisse l’abrasion inchangée. Une forte soif à ce moment donne la priorité à l’eau. La connaissance d’un essai personnel réduit les répétitions à vide. |
| Que conserve une sauvegarde ? | La marque du don appartient à chaque nouvelle expérience. Lecture, prédictions, copie, compteurs et réutilisation appliquent la même durée. Une expérience ancienne n’est jamais prolongée par une révélation ultérieure. Le nombre maximal d’épisodes reste inchangé. |

**Comparaison contrôlée.** Dans le camp approvisionné du test d’arbitrage, un individu de curiosité génétique 50 % dispose d’une pièce à travailler et d’une frontière accessible. L’atelier est engagé depuis 20 secondes et le dernier geste y date d’une seconde. Pour 25 délais depuis la dernière reconnaissance, de 0 à 24 secondes incluses, la sortie est choisie 14 fois en 0.19 et 16 fois en 0.20. Il s’agit de décisions dans ce camp, sans extrapolation au taux de survie.

**Limites.** Les coefficients et durées sont des choix d’équilibrage. Le moteur expérimente avec les gestes et propriétés disponibles. Les connaissances transmises ne créent ni matières, ni lois physiques, ni expériences personnelles.

## 10. Lire les gestes des habitants et de la faune en 0.21.0

**Cause.** La direction du déplacement et l’intention du cerveau ne suffisent pas à déterminer si un individu a réellement bougé, mangé ou transformé une matière. La pose humaine lit le dernier résultat et l’activité du corps. Les pas de la faune, les poursuites et les prélèvements de végétation sont relevés à l’exécution dans des tables temporaires associées aux animaux. Le rendu ne modifie aucun individu et n’utilise aucun tirage de la simulation.

**Vérifications.** Un personnage bloqué s’arrête. Une prise refusée ou un fruit déjà consommé ne déclenchent pas de geste de réussite. La zone de sélection suit un dormeur couché. Un herbivore passe du broutage à la fuite puis à l’arrêt. Un loup qui a perdu sa cible ne garde pas la même posture sur le seul signal d’un congénère. Les vérifications dans Chromium couvrent le zoom tactile, le halo, les mains, la pause et la lecture accélérée.

**Limites.** La marche et la course sont des cycles graphiques. Plusieurs travaux partagent un geste et les silhouettes s’orientent vers la gauche ou la droite. Les observations visuelles de la faune ne sont pas sauvegardées et se renouvellent dès la reprise de la simulation.
