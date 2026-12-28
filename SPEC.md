# human to god

## Intention

Jeu de simulation divine en 2D, à l’aube de l’humanité. Le joueur surplombe une île habitée, entourée d’océan et de deux îlots. Il peut observer les humains, intervenir sur la population, la faune et les ressources, accélérer le temps et transmettre un savoir à un individu. Les deux îlots sont visibles dès la V1 et le joueur peut les peupler grâce à ses pouvoirs. Depuis la version 0.13.0, un Illuminé peut construire une pirogue et traverser vers une autre rive.

### Règle d’or

Le moteur fixe les conséquences physiques du monde. Un humain naît ignorant des aliments, des poisons et des dangers. Ses décisions de survie émergent de ses essais, de leurs effets mesurés, de ses souvenirs et de ses échanges. Seuls les traits biologiques passent à l’enfant à la naissance.

Toute décision d’un humain passe par l’interface `AgentBrain`. Le cerveau reçoit des perceptions et propose une action. Le moteur en vérifie la faisabilité, l’exécute et renvoie les effets observés. Cette frontière permet de remplacer le cerveau local par un cerveau hybride avec LLM en V2. Un identifiant technique comme `berry_toxic` ne doit jamais décider à lui seul du comportement de l’humain.

**Principe de conception durable.** Si une évolution dicte une solution de survie, en signaler l’impact et proposer une loi ou une expérience dont l’humain peut tirer ses propres conclusions. Par exemple, le feuillage atténue le vent et la pluie. Un humain qui s’y repose peut apprendre de l’énergie effectivement récupérée et garder la possibilité d’essayer un autre lieu.

La fiche des nouveaux éléments, les familles de lois et les critères de validation pour les prochaines évolutions figurent dans le [plan de conception des lois du monde](PLAN_DU_MONDE.md).

### Chemins de vérification du moteur

| Question | Où vérifier la condition et son effet |
|---|---|
| Un corps traverse des flammes ignorées. Perd-il de la vie ? | `fireSystem.ts` détermine quelles flammes brûlent encore. `flameContact.ts` mesure la partie du trajet exposée et `bodyHealth.ts` renvoie les points effectivement perdus. |
| Un animal mange. Quelle réserve diminue ? | `forage.ts` débite le pâturage et `cooking.ts` débite la portion de viande. `animalSociety.ts` répartit l’énergie reçue entre la faim et les réserves. `organicDecay.ts` fait vieillir la chair. |
| Un humain voit une ressource ou un danger. Que sait-il faire ? | `sight.ts` évalue la visibilité. `interactionSystem.ts` vérifie la portée et l’accès au moment du geste. `LocalLearningBrain.ts` tient compte des effets qu’il connaît et des besoins qu’il ressent. |
| Un humain choisit-il de rencontrer un partenaire ? | `humanCourtship.ts` vérifie les invitations des deux individus. `SimulationEngine.ts` résout les naissances après les blessures et décès du pas de simulation. |
| Où retrouver la cause d’un décès ? | `remains.ts` enregistre l’individu, sa cause connue et sa dépouille. Le filtre **Décès** du journal consulte ces archives. |

La faim, la soif, l’énergie et le stress thermique évoluent chez les humains et les six espèces animales. Le terrain, la météo, la durée de l’exposition et le comportement déterminent les conséquences. Un animal doit atteindre une berge ou une source accessible pour boire. Selon son état, il peut se reposer ou se déplacer vers un abri. Une privation prolongée ou une exposition thermique sévère peuvent entraîner un décès documenté dans son historique.

## Monde de la V1

La carte procédurale comporte une île principale centrale et deux îlots proches. Les six terrains sont l’eau profonde, l’eau peu profonde, le sable, l’herbe de plaine, la forêt et les rochers. L’eau profonde est infranchissable en V1 et sépare les îlots de l’île principale.

Au démarrage, trois humains aux connaissances vierges, des baies des deux espèces, des lapins, des cerfs et des loups peuplent l’île principale. Des bouquetins, castors et renards peuvent aussi y apparaître si leur habitat existe. Le message discret « Mode Dieu actif — touchez un humain pour observer son apprentissage » disparaît au premier toucher.

| Entité | Règles physiques |
| --- | --- |
| `berry_safe` | Les baies ambre réduisent la faim de 35 points et rendent 10 points d’énergie. Leur repousse est lente. |
| `berry_toxic` | Les baies pourpres coûtent 30 points de santé et ralentissent temporairement. Leur repousse est lente. |
| `prey` | Lapin, cerf, bouquetin et castor broutent et fuient les menaces. Ils partagent un fourrage local borné, qui diminue puis repousse. Le fourrage prélevé apaise leur faim. L’excédent du repas reconstitue leurs réserves de reproduction. Une faim prolongée à 100 leur coûte de la santé. La probabilité de réussite d’une chasse humaine dépend de `strength` et de `speed`. |
| `predator` | Le loup affamé chasse des proies ou des humains. Le renard chasse les lapins et s’éloigne des humains. Le régime réel du renard est plus varié que celui du jeu. Une faim prolongée à 100 peut être mortelle pour les deux espèces. |

À la mort d’un humain ou d’un animal, sa dépouille reste au sol à l’endroit du décès. D’abord fraîche, elle se décompose et laisse des os. Les squelettes animaux persistent sur la carte. Les ossements humains finissent par disparaître. Le froid ralentit la décomposition, qui suit le temps simulé et s’arrête en pause, notamment lorsque l’application est fermée ou masquée. Un humain à portée d’une dépouille animale peut prélever une peau avant le stade des os. Chaque animal fournit au plus une peau. Portée par un humain, elle arrête une morsure de loup puis se déchire.

## Matières, objets et transformations

Les objets sont des pièces identifiées dans le monde, avec masse, matière, provenance, humidité et usure. Les pierres et fibres initiales proviennent du terrain, les branches d’arbres, les os de dépouilles et les peaux d’animaux. Des chutes de branches et de nouvelles fibres dépendent du vent, de la saison et de l’humidité. Les dépôts d’argile et de roche ferrugineuse sont finis. Les objets peuvent être au sol, en main, portés aux épaules ou liés en assemblage. Au décès, les objets portés tombent au point de la mort. Les prélèvements d’os diminuent le stock du squelette. L’abrasion d’un os ou d’une peau peut produire des fragments dont la masse et la provenance sont conservées.

Les gestes matériels proposés au cerveau sont prendre, déposer, détacher, porter, frotter et lier. Leur résultat dépend notamment de la charge, des surfaces, des propriétés et de l’humidité. Les assemblages reposant au sol peuvent intercepter la pluie selon la surface et l’appui de leurs pièces. Cette couverture influence l’humidité corporelle et la récupération pendant le sommeil. Les gestes sont essayés par les humains et leurs effets mesurés. Un témoin suffisamment proche et voyant la scène peut apprendre l’effet visible, sans recevoir l’effort ressenti par l’acteur.

Lorsqu’un habitant essaie un abri sous la pluie, il peut retenir toutes les pièces utilisées et l’amélioration perçue. Il peut ensuite essayer de reproduire cet assemblage ailleurs avec les matériaux disponibles. Si une couverture déjà présente masque l’effet de son essai, son jugement reste en suspens.

Trois petits bassins côtiers au plus contiennent de l’eau et du sel dissous. L’évaporation et les apports de pluie ou d’une source modifient ces quantités. Le sel cristallise au sol quand sa concentration dépasse la solubilité simplifiée et se redissout au contact de l’eau. Les débordements comptabilisent le sel emporté. La solubilité utilisée correspond approximativement à 25 °C, sans correction selon la température. La source est considérée accessible à son point de sortie avant mélange avec la mare. Du bois exposé au feu peut devenir du charbon, avec une fraction fixe de masse libérée dans l’air. Ces paramètres représentent une approximation physique et ne simulent pas toutes les réactions chimiques.

Un humain peut apprendre à reconnaître une morsure de loup dont il est témoin et avertir un autre humain. Des personnes peuvent proposer ou suivre un geste commun face au loup ; sa réaction dépend notamment du groupe et de la possibilité physique de reculer. Les participants ajustent leur confiance après le résultat et après une éventuelle morsure. Le journal et la fiche permettent d’identifier la personne suivie. Un rôle social apparaît par ces interactions.

## Grottes, foyers et cuisine

Le relief de l’archipel détermine les grottes. Chaque grotte offre vingt places partagées entre humains et animaux. Le toit arrête les précipitations et le vent, et la roche atténue les écarts de température. Un humain qui éprouve un soulagement peut mémoriser le lieu. Le sol de la grotte accepte les objets et la nourriture déposés aux coordonnées réelles. Deux objets stockés peuvent être repris séparément. La limite d’occupation concerne les êtres vivants.

Les pierres à feu sont reconnaissables parmi les pierres de l’archipel. Réunir deux pierres à feu distinctes et une branche suffisamment sèche sur la même case de terre allume un foyer. Ce déclenchement au contact est une simplification de jeu. Le foyer consomme du bois. Il réchauffe les voisins et brûle le corps de celui qui se tient dans les flammes. Une seconde branche posée dans le foyer s’allume et peut l’alimenter. Ramassée à temps, elle transporte de la chaleur avec son porteur. L’eau peut l’éteindre et le bois finit par s’épuiser. Pour les humains et les animaux, la perte de santé dépend de l’intensité du feu et du temps de contact pendant le déplacement. Une branche ardente peut brûler un autre individu à portée de sa pointe. Son porteur la tient par le bois.

Une dépouille animale fraîche peut fournir une portion de viande. Sur une même portion, la chaleur accumulée au contact du feu détermine la cuisson. La viande détachée continue de se décomposer au sol ou pendant son transport. La cuisson conserve son degré de décomposition. Une portion partagée diminue de la masse effectivement consommée. Les morceaux d’une ancienne partie sans mesure de fraîcheur commencent à vieillir à la reprise. Un humain peut découvrir ce changement, goûter le résultat, satisfaire sa faim et récupérer de l’énergie. La quantité réellement gagnée dépend de la portion et des jauges avant le repas. Le pouvoir **Déplacer un objet** permet au joueur de réunir des matériaux au foyer ou de les déposer dans une grotte.

La stabilité thermique d’une cavité et l’effet énergétique de la cuisson inspirent ces lois. La température de référence, le nombre de places, les durées et les effets sur les jauges sont des paramètres de jeu. [National Park Service, climat des cavernes](https://www.nps.gov/cave/learn/nature/weather.htm) · [Carmody et al., PNAS, 2011](https://pmc.ncbi.nlm.nih.gov/articles/PMC3228431/)

## Feu, fumée, odeurs et empreintes

Un animal peut percevoir un foyer, un incendie ou une branche enflammée, y compris lorsqu’elle est portée. L’espèce, l’intensité du signal, le relief, la faim, la fuite et les brûlures déjà subies influencent son mouvement. Un animal qui s’est brûlé peut reconnaître l’endroit et garder davantage de distance si des flammes y sont encore visibles. Son journal conserve les réactions observables. Un humain qui voit personnellement un loup ralentir, reculer ou contourner un foyer pendant une poursuite peut retenir ce lieu. Une morsure subie près du même feu lui donne une raison de réviser ce souvenir. [Revue sur les réponses animales au feu](https://pubmed.ncbi.nlm.nih.gov/37349260/)

Le vent transporte les odeurs. Un cerf peut écourter son broutage en sentant le passage récent d’un loup, reprendre si l’odeur reste stable et réagir de nouveau si elle se renforce. Un renard affamé peut remonter l’odeur d’une carcasse et, s’il l’atteint, en manger la portion réellement disponible. La pluie atténue les marques. Le panneau météo donne la direction vers laquelle souffle le vent. [Étude expérimentale du broutage des cerfs](https://pmc.ncbi.nlm.nih.gov/articles/PMC8528536/)

Dans une grotte, un feu ou une branche allumée alimente la fumée. À ventilation comparable, la fumée retenue augmente davantage avec un foyer placé au fond. Les occupants peuvent éprouver une irritation, perdre de la santé après une exposition prolongée et récupérer progressivement à l’air clair. Un habitant qui a alimenté le foyer, souffert de la fumée, puis retrouvé un air plus respirable ailleurs peut y déposer sa prochaine branche. La création d’un nouveau foyer demande toujours les matières nécessaires. Les fiches donnent l’état de l’air, y compris après l’extinction. La simulation utilise un volume d’air par grotte et un gradient entre l’entrée et le fond. Les délais et distances sont des paramètres du jeu. [Kedar et al., étude de la grotte du Lazaret](https://www.nature.com/articles/s41598-022-05517-z)

Les déplacements des animaux impriment la neige et la boue. Un passage ultérieur peut recouvrir un pas. Les précipitations, les inondations et la fonte peuvent effacer les traces. Un habitant qui suit la direction d’une empreinte peut ensuite voir une proie ou perdre sa piste. Il retient les résultats selon la forme et l’état de la marque. La position actuelle de l’animal reste à découvrir.

## Ressources des îles

À la création du monde, un îlot qui offre assez de terre herbeuse ou boisée peut porter deux buissons de la même espèce, à portée de pollen. La variété peut être comestible ou toxique. La graine du monde détermine les premiers individus. Ensuite, les habitants doivent découvrir leurs propriétés et la pollinisation produit les générations suivantes. Reprendre une partie conserve les stocks présents, y compris les pénuries.

Une branche tombée retire du bois à son arbre d’origine. Au passage de la saison, le vent peut en faire tomber une autre. Les fibres peuvent apparaître sur un sol assez humide et chaud. Le moteur évalue les emplacements et les stocks sur chaque île. Un tas de branches sur l’île principale laisse les arbres des îlots suivre leur propre cycle.

Dans l’Observatoire, le choix d’une île montre ses sources d’eau douce disponibles, ses portions de baies mûres par variété, ses branches, ses fibres et ses pierres à feu au sol. Un objet porté sort du stock au sol. Ces chiffres sont accessibles au joueur en Mode Dieu. Les habitants découvrent les ressources à l’endroit où ils se trouvent.

## Eaux intérieures et saisons

Dans une nouvelle partie, le relief détermine l’emplacement des eaux intérieures sur l’île principale et des petits cours d’eau sur les îlots qui possèdent une pente continue jusqu’à la mer. Sources, rivière et lac contiennent de l’eau douce. Le littoral et le large contiennent de l’eau salée. Les rivières peu profondes sont franchissables. Un humain peut boire depuis la berge du lac. Une partie existante conserve le terrain et les cours d’eau qu’elle avait déjà enregistrés.

Le printemps, l’été, l’automne et l’hiver suivent l’horloge de l’île. Température et humidité déterminent le temps clair, la pluie ou la neige. Une année correspond à une année de vieillissement humain. La pause fige le climat. L’accélération suit le même calendrier ; aucune année ne passe lorsque l’application est fermée ou masquée.

Le panneau météo affiche le vent, l’humidité relative de l’air, l’eau du sol et le manteau neigeux. Les saisons et le passage de masses d’air peuvent produire de fortes chaleurs, de l’air sec ou du grand froid. Le journal de l’île enregistre le franchissement des seuils de 35 °C, de −8 °C et de 30 % d’humidité de l’air. Une interruption des précipitations laisse en place la neige et l’eau déjà présentes.

La neige s’accumule sur les terres. Elle fond progressivement lorsque la température locale remonte. La fonte humidifie le sol. La chaleur, le vent et l’air sec accélèrent ensuite son séchage. Le moteur conserve des réserves dans six groupes de terrain combinant trois altitudes et deux types de couverture. Cette simplification permet des conditions différentes en altitude et en forêt à vitesse ×50. La couleur du terrain suit l’état de ces réserves. Une partie du fourrage devient inaccessible sous la neige et réapparaît au dégel. La neige et l’humidité locale limitent la prise du feu et la repousse des fibres. À température égale, un air plus sec accélère aussi l’évaporation des mares salées et le séchage des matériaux.

La fiche de chaque humain indique son **humidité corporelle** de 0 à 100 % et le **couvert des arbres** à sa position. La pluie mouille progressivement le corps, la neige le mouille plus lentement. Traverser une rivière ou un haut-fond mouille aussi un humain par ciel dégagé. Boire depuis une berge sèche ou marcher sur la case d’une source permet de rester hors de l’eau.

Sur terre et par temps sec, la chaleur et le vent accélèrent le séchage. Le feuillage d’un arbre adulte vivant atténue localement les précipitations et le vent. Cette protection est plus forte près du tronc et diminue vers le bord du feuillage. Une jeune pousse, du bois mort ou un arbre aux racines inondées offrent un couvert nul. Par temps frais, le sommeil rend moins d’énergie. Le vent et l’humidité corporelle accentuent cet effet. Le cerveau apprend du gain d’énergie réellement observé à l’issue du repos.

Chaque humain accumule une charge de froid ou de chaleur qui évolue progressivement avec son exposition. La fiche distingue la température de l’air en degrés et l’intensité du froid ou de la chaleur ressentie. Le froid augmente la dépense de réserves, la chaleur accroît la soif, et une exposition intense prolongée abîme la santé. Le vent, l’ombre, le contact avec l’eau ou la neige, l’effort, la peau portée et la proximité d’un feu modifient ces échanges. Un foyer peut réchauffer depuis une case voisine et blesser au contact.

Un humain qui a froid peut essayer de se couvrir. Si son froid diminue grâce à la peau qu’il vient de mettre, il en garde un souvenir personnel tout en la portant. Lors d’un autre épisode de froid, ce souvenir peut le conduire vers une peau ou une dépouille visible et accessible, même sur une autre île. Un témoin peut imiter le geste observé et ressentir à son tour ce qui se passe. La fiche distingue la tenue portée, le souvenir vécu et la connaissance reçue par Illumination.

L’habitant observe si son inconfort augmente ou diminue. Il peut mémoriser le lieu, s’en éloigner, y revenir, y rester, transmettre cette expérience et réviser son appréciation lors d’une autre visite. Il peut attribuer au lieu une amélioration due au passage d’un front météo. L’onglet **Climat** de sa fiche indique les conditions sur place. **Mémoire** et la pensée courante donnent accès à ses expériences et à ses décisions. La table de connaissances et le réseau neuronal utilisent les changements de jauges vécus. Manger quand on est rassasié peut encore être utile si la nourriture restaure de l’énergie. Un geste de fabrication réussi renseigne sur la maîtrise du geste. L’utilité pour survivre s’apprend lors d’un usage qui change l’état de l’habitant. Les gestes de vannerie et de confection d’une protection d’écorce font toujours partie du répertoire défini par le jeu.

Les vitesses de fonte et de séchage ainsi que l’indice thermique sont réglés pour le temps accéléré du jeu. Les références physiques et le modèle d’apprentissage utilisés sont la [fonte des neiges selon l’USGS](https://www.usgs.gov/water-science-school/science/snowmelt-runoff-and-water-cycle), [l’humidité du sol selon la NOAA](https://www.drought.gov/what-is-drought/soil-moisture-and-drought), les travaux du NIOSH sur [la chaleur](https://www.cdc.gov/niosh/bulletin/2020/heat-stress-construction.html) et [le froid](https://www.cdc.gov/niosh/bulletin/2021/cold_ppe.html), et le modèle de [renforcement par régulation des besoins](https://elifesciences.org/articles/04811).

La faune réagit à son environnement par espèce. Lapins, cerfs, bouquetins et castors broutent et fuient les menaces proches. Le bouquetin privilégie les pentes et le castor les berges d’eau douce ; le castor ne nage pas et ne construit pas encore de barrage. Lorsqu’un individu repère un humain ou un loup, il peut alerter ses congénères à portée qui fuient le lieu signalé. Les loups patrouillent, poursuivent une cible et mordent à portée. Un loup peut appeler les loups proches vers la dernière position d’une cible qu’il a vue. Ces signaux temporaires circulent au sein d’une espèce, sur une même terre accessible. L’apprentissage individuel et la transmission culturelle concernent les humains.

La faim du loup va de 0 à 100. À partir de 55, il peut poursuivre une cible et répondre à l’appel d’un congénère. Un lapin capturé retire 35 points, un cerf ou une prise humaine mortelle en retire 75. Une morsure qui blesse sans tuer laisse le loup sur sa faim. Une fois rassasié, il reprend sa patrouille. Une réserve de reproduction insuffisante peut aussi motiver la recherche de gibier avec un appétit plus faible. La fiche de l’animal affiche séparément sa faim et sa réserve.

Deux adultes de la même espèce peuvent avoir un petit lorsqu’ils sont proches et au calme, avec assez de réserves et d’habitat sur leur île. Pendant un déplacement calme, un adulte disponible peut se diriger vers un partenaire compatible à portée de ses signaux sur la même terre. Les herbivores reconstituent leurs réserves en broutant et les loups en capturant des proies. La reproduction tient compte du lien de parenté, du délai depuis la dernière naissance et, pour les loups, du nombre de proies. Un jeune carnivore peut suivre son parent et être nourri à son contact. La quantité reçue par le jeune est débitée du parent. Les loups et renards peuvent aussi consommer une portion de chair accessible.

Le **Journal de l’île → Naissances** signale les petits. **Voir la fiche du petit** permet de vérifier ses deux parents. La rubrique **Reproduction** d’un animal vivant indique ses réserves, la capacité de son île et les obstacles à une nouvelle naissance au moment de l’inspection.

Les chênes et les aulnes fondateurs retrouvent les emplacements et les silhouettes de l’atlas à partir de la graine. Le joueur peut créer un chêne, un aulne ou un pin, jeune, adulte ou géant, ainsi que les deux buissons à baies. Les arbres poussent par étapes ; deux ans pour former une couronne adulte est un raccourci de jeu, tandis que les tailles géantes apparaissent après plusieurs décennies simulées. Les branches disponibles ont un stock fini, diminué par le prélèvement humain ou la chute et reconstitué progressivement si l’arbre vit. Chaque printemps, deux arbres adultes d’une même espèce sur terre continue, distants d’au plus douze cases, peuvent échanger du pollen. Sur un emplacement libre voisin du receveur, une pousse peut prendre racine. Elle conserve ses deux parents et mûrit en deux années simulées. Chaque île a sa propre occasion de pollinisation. Une pousse a besoin de sol fertile et de place entre les racines. Un tronc mort continue d’occuper sa case. Les douze échanges de pollen les plus récents restent consultables. Le feu laisse du bois mort consultable. Dans cette règle de simulation simplifiée, un arbre qui brûle peut transmettre un signal de stress à un voisin de la même espèce, qui suspend sa floraison pendant 18 secondes simulées.

Les buissons mûrs de même espèce peuvent échanger du pollen à douze cases au plus sur une même terre. Une graine issue de deux parents peut germer près du buisson receveur après 20 secondes simulées. Les premiers fruits apparaissent 60 secondes plus tard. Lors d’une cueillette, un signal de stress peut également suspendre la floraison d’un buisson voisin de la même espèce pendant 18 secondes. Les fiches donnent la filiation et les échanges connus de chaque plante.

La foudre peut enflammer les arbres et les herbes. Le feu consomme le combustible sur place, blesse les habitants exposés et peut gagner une parcelle voisine. L’eau et la roche nue interrompent sa progression. Les précipitations mouillent progressivement la surface de l’île. Quand elles cessent, le terrain sèche avec le temps, plus vite par temps chaud. Un sol humide freine le feu. Les précipitations atténuent les flammes et les zones brûlées restent visibles sur la carte.

### Références et approximations écologiques

Le choix des habitats s’appuie notamment sur les descriptions du [Parc national de la Vanoise pour le bouquetin](https://vanoise-parcnational.fr/explorer-comprendre/la-faune/les-mammiferes/bouquetin-des-alpes), de la [Forestry Commission pour le castor](https://forestrycommission.blog.gov.uk/2022/06/07/how-beavers-and-trees-can-support-our-waterways/) et du [Woodland Trust pour l’aulne](https://www.woodlandtrust.org.uk/trees-woods-and-wildlife/british-trees/a-z-of-british-trees/alder/). Le fourrage local utilise une réserve relative, pas une masse de plante mesurée. La croissance des arbres, leur stock accessible, les besoins animaux et les périodes de reproduction restent des modèles de jeu simplifiés. Le castor ne nage pas et ne coupe pas d’arbre ; le renard chasse le lapin et peut manger de la chair déjà disponible dans le jeu, bien que son alimentation réelle soit plus variée.

### Interventions divines et conséquences

À 100 % exactement, les trois cataclysmes gagnent 50 % sur leurs dégâts de zone maximaux et leur portée. La foudre atteint un rayon de 6 cases, le souffle d’un astéroïde 15 cases et son cratère terrestre 9 cases de rayon. Le tsunami peut parcourir 60 cases le long d’un trajet ouvert par le relief. Les dégâts diminuent avec la distance parcourue.

La foudre, les astéroïdes et les tsunamis partagent le même geste. Un toucher bref déclenche le phénomène à sa puissance de base. Maintenir le doigt, la souris ou la touche Espace charge le phénomène jusqu’à 100 % en 1,5 s de temps réel. Le relâchement déclenche le pouvoir. Le dock propose également 50 % et 100 % en un toucher. Une frappe chargée étend les dégâts autour du point d’impact et peut enflammer plusieurs zones combustibles. Un astéroïde tombe après un court délai de temps simulé ; un impact terrestre blesse dans une zone, laisse un cratère durable et peut brûler des végétaux. En mer, un impact suffisamment puissant peut déclencher une vague. La charge augmente le rayon et la profondeur du cratère. Un tsunami déclenché en mer porte plus loin et franchit un relief plus élevé quand sa charge augmente.

La vague progresse de case en case depuis son origine, atteint les côtes connectées et les zones assez basses, mouille et blesse sur son passage, éteint les foyers rencontrés et peut déplacer des objets. La terre effectivement recouverte garde un sol détrempé après le retrait. Le passage de l’eau y emporte la neige. Les précipitations suivantes peuvent y refaire un manteau, et le vent et la chaleur participent au séchage. Le sol derrière une crête restée hors d’eau conserve son état. Un cratère modifie le relief pris en compte par les vagues. Blessures et morts gardent leur cause, et les dépouilles et objets suivent les mêmes règles que dans le reste du monde. Les personnes blessées gardent un souvenir local dont la force dépend du dommage subi. Les interventions et les conséquences sont journalisées.

Ces mécanismes sont des modèles de jeu. Le tsunami ne résout pas les équations de l’océan, ne représente ni l’immersion prolongée, ni la salinisation, ni tous les effets des débris. Le cratère ne simule pas la géologie complète ou la reconstruction naturelle du terrain. Les choix s’inspirent notamment des descriptions de la [NOAA sur l’inondation des tsunamis](https://www.noaa.gov/jetstream/tsunamis/tsunami-inundation) et de l’[USGS sur les impacts et leurs effets](https://www.usgs.gov/publications/asteroid-impacts-and-cascading-hazards).

Le joueur peut placer jusqu’à huit apparitions temporaires à la fois : des silhouettes inquiétantes, ou des anges pour lesquels il choisit également un lieu à indiquer. Chaque apparition dure 250 secondes simulées et la pause fige cette durée. Une personne éveillée assez proche peut apercevoir une silhouette, même au-delà de l’eau. La peur peut laisser un souvenir dont l’intensité diminue ; elle n’est pas un diagnostic médical. Une personne reste libre de suivre ou d’ignorer le signe de l’ange. Un résultat effectivement vécu sur le lieu indiqué peut modifier sa confiance dans ce type de signe ; l’apparition ne transmet ni connaissance ni foi automatiquement. Les déplacements suivent toujours les terrains accessibles.

## Physiologie et génétique

Les humains apparaissent sans vêtement. Une peau portée couvre la silhouette. L’âge biologique commande la croissance, la force, la capacité de port, le déplacement et le déclin physique. Les cheveux grisonnent puis blanchissent à un âge avancé. La forme générale de cette courbe s’appuie sur les observations de force de préhension au cours de la vie. Les coefficients et les âges de transition sont des approximations de jeu. [Dodds et al., PLOS ONE](https://pubmed.ncbi.nlm.nih.gov/25474696/)

À partir du premier don d’Illumination, l’âge biologique reste fixe pendant 200 années du calendrier. Le vieillissement reprend ensuite au même rythme que celui des autres humains. Les besoins, la fatigue et les blessures continuent pendant ce sursis. Le journal des décès conserve la cause, l’âge et les dernières entrées individuelles. Les anciennes archives dépourvues de ces renseignements l’indiquent.

Les jauges de faim, de soif, d’énergie et de santé vont de 0 à 100. La faim augmente avec le temps. À 100, elle entraîne une perte de santé. La soif augmente avec le temps, plus vite par temps chaud. À son maximum, la déshydratation atteint la santé. Boire de l’eau douce étanche la soif, boire de l’eau de mer l’aggrave. Agir consomme de l’énergie et dormir en restitue. La fatigue réduit progressivement la vitesse et la force. Chaque tentative de chasse à portée coûte de l’énergie. Un blessé qui dort, nourri et hydraté, peut récupérer des points de santé dans des conditions supportables et apprendre de ce soulagement. Une santé nulle entraîne la mort. L’âge s’exprime en années et progresse continuellement. La limite de vieillesse humaine correspond à 85 années biologiques.

| Trait d’ADN | Effet |
| --- | --- |
| `speed` | Vitesse de déplacement. |
| `curiosity` | Propension à tester l’inconnu. |
| `caution` | Importance accordée aux expériences négatives et à l’évitement. |
| `strength` | Efficacité de la chasse et survie aux attaques. |
| `sociability` | Probabilité de partager ses connaissances lors d’une rencontre. |

Chaque trait est compris entre 0,1 et 1,0 inclus. Deux adultes doivent chacun choisir de se rapprocher de l’autre. Ils doivent pouvoir se rejoindre, rester en état de le faire après les blessures du pas de simulation et disposer d’une place pour le nouveau-né. Enfants et parents, frères et sœurs et demi-frères et demi-sœurs sont incompatibles. Les seuils de chaque adulte sont une santé supérieure à 65, une faim et une soif inférieures à 40, une énergie supérieure à 50 et un délai de récupération terminé. Une invitation apparaît dans la pensée et le journal. Ce modèle condense la reproduction en une rencontre, sans gestation. L’enfant reçoit pour chaque trait la moyenne parentale, modifiée d’une mutation aléatoire de −0,08 à +0,08 et bornée dans l’intervalle autorisé. Ses connaissances et sa mémoire spatiale sont vierges.

## Apprentissage et transmission

`SimulationEngine` utilise par défaut `NeuralLearningBrain` via l’interface `AgentBrain`. Il associe les choix exploratoires de `LocalLearningBrain` à un réseau de neurones propre à chaque humain, entraîné sur l’appareil. Ses six entrées alimentent une couche cachée de huit neurones à activation `tanh`. Les sorties estiment les effets des sujets et des six gestes matériels dans les conditions perçues. À la naissance, toutes les prédictions sont nulles. L’enfant n’hérite ni des savoirs ni des poids appris par ses parents. Les estimations interviennent dans ses choix avec les savoirs explicites, la mémoire spatiale et les traits d’ADN.

- **Connaissances.** Pour chacun des types `berry_safe`, `berry_toxic`, `prey`, `predator` et `human`, `knowledge` contient une valeur entre −1 (très dangereux) et +1 (très bénéfique) et une confiance entre 0 et 1. Les deux valent 0 à la naissance. Les deux savoirs sur l’eau, douce et salée, suivent la même règle dans `waterKnowledge`.
- **Décision et expérimentation.** La curiosité favorise les essais et la prudence augmente le poids d’un risque appris. Un effet nocif à l’ingestion s’associe à l’aliment ou à la boisson. La vue dépend du relief. Une cible visible de l’autre côté d’un chenal peut rester hors de portée. Le cerveau confronte ses attentes aux résultats d’actions disponibles, par exemple goûter une baie ou se reposer. Il peut revenir à un lieu connu, tenter une autre action ou se tromper. Le répertoire des interactions et des objets réalisables est défini dans le moteur.
- **Expérience physique.** Chaque apprentissage relie un sujet et son résultat à la faim, à l’énergie, à la soif, à l’humidité corporelle, à la température de l’air et au couvert des arbres perçus à cet instant. Seules les expériences vécues par cet humain entraînent ses poids, par exemple une perte de santé après une morsure, un gain d’énergie pendant le repos ou une morsure interceptée par une protection. Une leçon divine ou un échange culturel modifie ses savoirs explicites et peut influer sur ses choix. Un savoir révélé à 100 % reste révisable par l’expérience.
- **Trois horizons personnels.** À court terme, jusqu’à huit épisodes vécus pendant les 24 dernières secondes simulées éclairent les choix en situation semblable. À moyen terme, jusqu’à seize épisodes retenus pendant 300 secondes simulées peuvent être rejoués lors d’un apprentissage ultérieur. À long terme, les poids conservent les régularités apprises même après l’oubli des épisodes. Le compteur à long terme indique le nombre d’expériences d’entraînement. Ces durées de référence sont doublées pour les expériences vécues après l’Illumination. Les trois horizons sont distincts des souvenirs de lieux.
- **Fiche → Mémoire (0.22.0).** Les quatre dernières décisions indiquent la provenance de l’information, le geste envisagé et sa conséquence. Deux projets réellement comparés par un illuminé peuvent figurer ensemble. Une marche commencée reste en cours jusqu’au constat de progression, d’arrivée ou de blocage. Une révélation, une intention et un témoignage ne comptent pas comme un essai vécu.
- **Trajets individuels.** Au maximum 32 sorties de secteur explorées et 64 transitions sont sauvegardées par humain. La curiosité s’appuie sur les passages déjà tentés. L’estimation d’un trajet dépend du besoin dominant et de la charge. Elle tient compte du temps, de l’effort, des blocages et du résultat d’un repas ou d’une boisson sur place. Un panier utilisé en chemin ne révèle aucune nourriture dans le secteur. La personne peut départager des itinéraires déjà praticables sans accéder au terrain caché. Une livraison est associée à sa destination seulement si une matière passe réellement de la main au chantier. Son estimation ne vaut que pour la même case et le même usage, cabane, pirogue ou foyer. Un trajet partiel vers un lieu mal connu doit pouvoir se prolonger au-delà de la zone visible.
- **Mémoire des passages en situation critique (essai).** À partir de 90 de faim ou de soif, un humain qui cherche déjà un nouveau passage peut préférer une sortie locale moins essayée. Le trajet doit être au moins aussi rapide et promettre autant de terrain inconnu, sans risque de prédation estimé ni demi-tour immédiat. Les ressources identifiées et les destinations en cours gardent leur priorité. Les primes de curiosité et de planification restent suspendues pendant la crise. La fiche signale le souvenir quand il change effectivement la décision. Le [bilan sur 64 cartes](docs/memoire-trajets.md) distingue les retours sur ses pas et la survie.
- **Apprentissage pendant le sommeil.** À 3, 7 et 11 secondes simulées de sommeil continu, le cerveau local peut ajuster ses poids à partir d’un souvenir personnel antérieur à l’endormissement, encore disponible et non contredit dans un contexte comparable. Chaque épisode peut servir une seule fois à cette consolidation. Les jauges continuent de suivre la physiologie. Le souvenir garde sa date et la révision ne crée aucune expérience supplémentaire. Une interruption ou une blessure coupe le décompte, une pause le fige et la sauvegarde le conserve. La personne peut aussi réévaluer deux étapes d’un trajet vécu depuis la dernière révision. Si une conséquence a déjà permis de réévaluer les deux derniers déplacements d’un parcours continu, elle peut reprendre le calcul à l’étape précédente en dormant.
- **Fiche → Conscience (0.23.0).** Chaque illuminé garde ses huit derniers arbitrages et des leçons par projet. Le premier geste, le bilan différé et la révision pendant le sommeil sont visibles séparément. La sauvegarde inclut les expériences.
- **Pilotage facultatif.** Après accord du joueur, SmolLM2 évalue sur l’appareil deux projets réalisables d’un seul illuminé à ×1. Le joueur peut le laisser choisir ou seulement observer ses avis. Le cerveau local exécute les gestes, traite les urgences et reprend la main en cas d’avis inutilisable. Aucune activation automatique à la reprise. Voir le [guide et les mesures](PILOTAGE.md).
- **Mémoire locale et limites (0.24.1).** La fiche affiche les décisions et les leçons de chaque illuminé ainsi que la plus grande demande de la session active. Chaque demande locale comprend deux projets et au plus deux leçons. Le pilote s’arrête au-delà de 1 024 octets. Le jeu nettoie les anciennes versions des fichiers du modèle après validation du chargement, sans toucher aux sauvegardes.
- **Mémoire spatiale.** `spatialMemory` conserve au plus douze souvenirs, avec oubli progressif. Un souvenir comporte `kind` (`food`, `water` ou `danger`), `x`, `y`, `timestamp` et `strength`.
- **Culture.** Lors d’une rencontre à courte distance, un tirage lié à la sociabilité peut transférer une connaissance ou un souvenir spatial de l’individu le plus confiant vers l’autre. La confiance transmise subit une légère atténuation.
- **Croyance.** La première révélation donne à l’humain ciblé une conviction de 80 % en la présence divine. Lors d’une rencontre, un autre humain peut recevoir ce témoignage avec 70 % de la conviction du témoin. La croyance s’acquiert au cours de la vie. La fiche distingue l’expérience directe du récit transmis.
- **Journal.** `logs` conserve les dix dernières découvertes et décisions en français. Le journal peut ainsi indiquer « A goûté une baie pourpre et perdu 30 points de santé » et « A appris de Kael que les loups sont dangereux ».

Un humain peut expérimenter avec les fibres végétales et découvrir un panier de cueillette. Il peut y garder une portion de baies pour la manger plus tard. Le fruit conserve ses effets comestibles ou toxiques. Un autre essai peut donner une protection d’écorce. Portée par l’humain, elle intercepte une morsure de loup puis casse. Les deux techniques peuvent être apprises et partagées séparément.

**Paroles et prières.** Les humains peuvent associer des sons à l’eau, à la nourriture, à la douleur, au repos, à une personne, au froid et à la chaleur. Des formes différentes peuvent circuler dans des groupes éloignés. L’Illumination donne les sept mots français associés à ces concepts. Depuis **Paroles**, le joueur peut déchiffrer un terme à partir de ses usages et répondre à une prière avec un mot que son interlocuteur connaît.

Le **Journal de l’île** garde les 120 derniers événements datés en temps simulé, y compris ceux du rattrapage hors ligne. On y retrouve les interventions divines, les phénomènes naturels et la vie des humains. Le filtre **Naissances** permet de retrouver un enfant, un lapereau, un faon ou un louveteau dans les événements conservés. Depuis l’entrée, on peut ouvrir sa fiche puis consulter ses parents. La filiation reste consultable depuis une fiche après la sortie de l’annonce du journal.

## Pouvoirs divins et temps

Sur l’île principale comme sur chacun des deux îlots, les cinq pouvoirs de placement permettent de faire apparaître un humain, une proie, un prédateur, un buisson de baies ambre ou une source d’eau douce. Ils s’appliquent aux cases de terre ferme dépourvues d’eau douce.

| Commande | Action |
| --- | --- |
| `inspect` | Outil sélectionné par défaut. Toucher un humain, un animal, un buisson, un arbre ou une dépouille ouvre sa fiche. La filiation indique la génération, les parents et les descendants connus. |
| `spawn_human` | Fait apparaître au point touché un humain ignorant doté d’un ADN aléatoire. |
| `spawn_prey` | Fait apparaître une proie. |
| `spawn_predator` | Fait apparaître un prédateur. |
| `spawn_food` | Fait pousser des baies comestibles. |
| `spawn_spring` | Fait jaillir une source d’eau douce à l’endroit touché, y compris en pause. |
| `smite` | Frappe le lieu touché, jusque sur les îlots ou en mer. Sur une silhouette visible, la foudre atteint l’entité. Sur un arbre, elle atteint le terrain à son pied. |
| `weather` | Le joueur peut imposer des précipitations, les arrêter, ou rendre la main au cycle naturel. Par temps froid, les précipitations se changent en neige. |
| `illuminate` | Depuis le pouvoir Humain ou la fiche, accorde tous les savoirs modélisés à une personne vivante, même en pause. Le don est personnel et ne peut pas être cumulé. |

L’Illumination transmet les connaissances de survie, les techniques représentées et les mots français de l’archipel. L’individu peut anticiper les effets des gestes et des conditions qu’il perçoit. Il doit trouver les matériaux, les porter, s’exercer et appliquer le geste. Il peut partager ce qu’il sait. La force divine et le sursis biologique lui sont propres. Les révélations des anciennes parties conservent leurs effets d’origine.

Un Illuminé estime l’intérêt d’une baie, d’eau douce ou d’une proie selon sa faim, sa soif et son énergie actuelles. Par exemple, il peut reconnaître l’intérêt d’une baie lorsqu’il a faim même s’il l’a goûtée pour la première fois alors qu’il était rassasié.

La barre supérieure propose la pause et les vitesses ×1, ×3, ×10 et ×50. **Reprendre** rétablit la vitesse qui précédait la pause, y compris après rechargement. Une ancienne partie en pause sans vitesse de reprise enregistrée reprend à ×1. Le joueur peut aussi choisir directement un autre rythme.

Le calendrier démarre **2 500 000 ans avant le présent**. Chaque journée représente 120 secondes de simulation. Une année compte 365 jours, répartis en quatre saisons de même durée. La date, le jour de l’année et l’heure sont consultables pendant la partie. Les humains et les animaux vieillissent d’une année lorsque le monde avance de 365 jours. À la réouverture d’une ancienne partie, les dates historiques, la saison à la reprise et les âges individuels sont conservés. Le nouveau rythme s’applique à partir de cette reprise. Les fondateurs arrivent adultes et un enfant né dans l’archipel commence à l’âge zéro.

### Curiosité et apprentissage de l’Illuminé (0.20.0)

L’Illumination amplifie la curiosité héritée sans modifier l’ADN. Pour une curiosité de départ de 50 %, la curiosité actuelle atteint 62,5 %. Le gain décroît près du maximum. L’onglet Savoirs et la section Capacités actuelles de l’onglet ADN donnent la valeur arrondie. La fin des 200 ans de sursis concerne le vieillissement du corps. Le don cognitif reste personnel et permanent.

La curiosité pondère l’intérêt d’une frontière à explorer, de traces, d’indices et des essais possibles. L’individu peut commencer un essai à partir de deux pièces libres à sa portée. Il peut ramasser une pièce, la frotter contre une surface ou la lier à une autre pièce tenue. Il observe à nouveau le milieu après chaque geste. Un effet prévu ne crée aucun souvenir de réussite. L’énergie dépensée et le changement physique constaté donnent deux informations distinctes. Les réserves, les dangers et les projets en cours peuvent écarter un essai.

Après le don, le réseau personnel accorde plus de poids au résultat d’une nouvelle expérience. La mémoire immédiate retient au plus huit épisodes pendant 48 secondes simulées et la mémoire intermédiaire au plus seize pendant 600 secondes simulées. Les épisodes antérieurs, y compris ceux des sauvegardes sans marque du don, gardent leurs durées de 24 et 300 secondes. Le compteur à long terme n’augmente qu’à l’occasion d’une expérience réellement enregistrée.

### Décisions et effets observés (0.19.0)

Le moteur résout chaque geste de chantier, de préparation des aliments, de fabrication et de gestion du panier avec l’état du monde au moment de l’action. Le dernier résultat distingue un geste empêché, un effort sans succès, un déplacement commencé et un effet mesuré. La pensée et la perception suivante s’appuient sur ce résultat. Lorsqu’une pièce identifiée est livrée, transformée ou déposée, son emplacement et le stock connu tiennent compte de ce qui reste réellement. La charge de la pirogue peut n’utiliser qu’une partie du bois. La distance parcourue se mesure pendant le mouvement. Une vague peut interrompre ce trajet.

L’Illuminé peut partir reconnaître du terrain accessible même s’il dispose déjà de pistes pour boire et manger. La décision compare la nouveauté estimée depuis sa carte, sa curiosité, les risques connus, la durée de l’aller et ses réserves pour le retour avec les autres occupations possibles. Un besoin urgent peut interrompre le projet. Un refus récent sur une pièce écarte temporairement cette tentative du choix des projets volontaires.

Un humain qui manipule une matière garde le geste et la matière éprouvés dans ses nouveaux souvenirs d’expérience. Pour frotter ou assembler, l’ordre des deux matières compte. L’estimation contextuelle exige un essai du même type. La lecture des anciennes parties préserve les connaissances pratiques et laisse inconnue la composition d’un ancien épisode non renseigné.

### Carte personnelle et ressources découvertes (0.18.0)

Chaque humain conserve jusqu’à 32 observations géographiques. La même mémoire sert avant et après l’illumination. Elle situe les matières libres ou à prélever, les dépôts, les outils, les végétaux, les points d’eau, les êtres vivants, les dépouilles, les abris, les feux et les pirogues. Chaque observation garde sa date. Un stock épuisé, un objet vu porté et une place vérifiée vide correspondent à trois observations distinctes. Les objets déplacés hors de vue gardent leur dernière position connue. Un enfant commence avec une carte vierge.

Sur un terrain inconnu, la curiosité favorise les bords accessibles depuis lesquels il reste du terrain à observer. Un besoin, une expérience utile ou un projet peuvent justifier le retour vers une ressource déjà remarquée. Le moteur vérifie l’existence, la portée, la quantité et le geste possible à l’arrivée. L’humain ordinaire peut examiner une matière inconnue. Son efficacité s’apprend par les effets du geste. L’Illuminé peut se servir de ses propres observations pour approvisionner un chantier. L’illumination lui laisse les mêmes contraintes de perception et de déplacement.

**Fiche → Mémoire → Ressources aperçues** présente les observations de la personne sélectionnée, filtrables par famille, avec position, état et ancienneté. Les parties de la 0.17 conservent leurs observations attestées à la reprise. Les nouvelles familles entrent dans la mémoire au fil de l’exploration.

### Prospection, points d’eau et curiosité (0.17.0)

L’humain ordinaire conserve une carte personnelle bornée du sol observé et des secteurs visités. Il peut prolonger un trajet vers la limite de ce terrain, essayer un autre passage après un blocage et revisiter un secteur ancien. Un lieu entièrement reconnu peut le conduire à s’arrêter. Les sens, les besoins physiologiques et les actions disponibles continuent d’être évalués pendant la marche.

Un point d’eau ou un buisson mûr aperçu laisse un indice distinct de l’expérience de boire ou de manger. Le cerveau compare ses besoins et les options visibles, peut revenir vérifier un indice en mémoire et réviser son souvenir sur place. Il tient compte d’un obstacle déjà vu et de la possibilité d’un détour. La boisson ou la cueillette exige un contact autorisé par le moteur au moment du geste. L’Illuminé peut également quitter une garde sans danger immédiat pour boire, et garde sa destination de prospection pendant un détour praticable. Lors d’une Illumination, la personne conserve ses observations antérieures.

Le joueur peut suivre les raisons du déplacement dans **Fiche → Savoirs** et les indices dans **Fiche → Mémoire → Ressources aperçues**. Les souvenirs de terrain et de ressources entrent dans la sauvegarde. Dans une partie antérieure à cette version, la prospection ordinaire commence avec les observations faites à la reprise. [Audit et méthode de vérification](PLAN_DU_MONDE.md#6-audit-de-lexploration-et-corrections-en-0170)

### Observer un habitant sur la carte (0.16.0)

Avec **Inspecter**, un premier toucher sur un humain affiche à gauche de la carte ses jauges de santé, de faim, de soif et d’énergie. Elles suivent la simulation pendant les déplacements de caméra et les changements de vitesse. **Fiche** ou un deuxième toucher sur le même humain ouvre sa fiche complète. Fermer cette fiche conserve la sélection. Toucher un autre humain change la sélection. La croix ou un toucher sur le fond de carte en mode Inspecter y met fin. Le panneau se retire au décès.

La caméra agrandit la carte jusqu’à **1 600 %** avec deux doigts, la molette, le clavier ou les boutons de zoom. Les boutons gardent comme point d’ancrage l’humain sélectionné lorsqu’il est visible.

### Intégrité du monde, décisions et reprise (0.15.0)

- Une pièce qui brûle ne peut plus servir à façonner un brassard. La carbonisation d’une pièce déjà équipée retire la protection quand sa matière disparaît. Si l’eau éteint un foyer, le bois restant devient du bois mouillé à la position du foyer. Une vague peut ensuite l’emporter.
- La récolte, les pouvoirs de placement et les chantiers lisent l’eau effectivement présente. Une mare contenant de l’eau ou une vague peut recouvrir un sol fertile. Lorsque l’eau se retire, la récolte redevient possible si la plante est mûre. Planter des baies sur une cicatrice de brûlure est refusé. Une source affleurante fournit de l’eau potable et peut alimenter une mare saline. Un front de vague masque temporairement son exutoire.
- La pluie, le vent et les flammes agissent au lieu de l’exposition. Un toit achevé protège aussi le bois qu’il abrite. Le combustible fixe la durée pendant laquelle le foyer fournit de la chaleur à une portion, une structure ou un corps.
- Un déplacement, une manipulation ou une tentative de manger peuvent déboucher sur un refus ou un effet mesuré. La pensée et la mémoire utilisent le résultat accessible à l’individu. L’Illuminé peut comparer plusieurs refuges et embarcations perçus, utiliser une information transmise et interrompre un trajet devenu impraticable. Pour compter sur un autre humain contre un loup, il faut un engagement envers la même cible.
- Une morsure dépend des trajectoires des deux corps. Deux impacts effectivement reçus laissent deux traces. La fiche de reproduction tient compte du repos et de l’état du terrain. Le journal de l’île permet de rouvrir la fiche de l’animal créé, blessé ou foudroyé.
- À l’accueil, si une autre session a sauvegardé, *Continuer* demande une confirmation avant de remplacer la partie en mémoire. Les archives familiales sont enregistrées par blocs. Les nouvelles rivières d’une ancienne carte contournent les ressources à préserver. Pendant le jeu, la barre de vitesse distingue l’accélération choisie de celle effectivement atteinte.

### Priorités de survie (0.14.3)

En cas de besoin critique, un humain peut interrompre son activité pour rejoindre une source de nourriture ou d’eau qu’il perçoit et qu’il sait utiliser. Sans option connue, il peut essayer une ressource visible dont il ignore les effets. Le geste consomme la portion réelle et l’expérience qui suit met à jour son savoir. Un Illuminé peut interrompre son travail au foyer pour se nourrir ou boire.

Un humain transi peut essayer une peau accessible. Il apprend du soulagement effectivement ressenti, y compris pendant un déplacement. Le froid ressenti devant un refuge constitue une observation distincte du soulagement éprouvé à l’intérieur. Un Illuminé peut chercher un abri visible s’il protège assez son corps pour justifier le trajet dans les conditions présentes.

La chasse au contact bénéficie d’un bâton utilisable ou d’un assemblage offrant une prise et de l’allonge. Une pierre brute tenue en main peut servir à se défendre au contact. La préparation, la chasse et la défense ont chacune leur motif dans le journal ou la fiche.

### Du geste à sa conséquence (0.14.2)

Une peau peut être visible au-delà d’un obstacle. Un Illuminé peut contourner cet obstacle par un passage praticable, puis enfiler la peau une fois à portée. Le soulagement dépend ensuite de son exposition au froid. Lorsqu’un marcheur atteint sa destination avant sa prochaine décision, la dépense liée à la marche s’arrête avec le déplacement. Une flamme continue de le brûler si le point où il s’arrête reste exposé.

Pour estimer les provisions accessibles avant un départ, un Illuminé tient compte de la nourriture qu’il porte et des portions comestibles qu’il peut effectivement rejoindre. La fiche distingue une cible qu’il vient de voir d’un lieu qu’il décide de vérifier de mémoire. Façonner un outil laisse une expérience du geste et de son résultat immédiat. Les effets de l’usage de l’outil peuvent être éprouvés ultérieurement.

La repousse d’un pâturage entamé dépend de l’humidité du sol au cours du temps. La neige réduit la fraction accessible aux herbivores. Une amélioration des conditions agit sur la croissance à venir.

### Explorer et retrouver son chemin (0.14.1)

Chaque Illuminé garde en mémoire le terrain qu’il a observé. Au fond d’une impasse, il peut revenir au dernier embranchement pour essayer un passage encore inconnu. S’il a inspecté toute la terre accessible, il peut s’arrêter. Sa mémoire du terrain est bornée et sauvegardée. Dans les parties plus anciennes, elle se construit à partir de la reprise.

Lorsqu’il a faim et soif à la fois, il tient compte du temps de trajet et du risque pour sa santé avant de changer de destination. Une baie qu’il a cherchée en vain cesse temporairement de guider ses pas. Une nouvelle observation peut lui apprendre qu’elle a repoussé. Il peut aussi revenir sur ses pas pour boire, transporter du bois ou sortir d’un danger.

### Du premier outil au bois de charpente (0.14.0)

Les branches tombées peuvent être ramassées à la main. Détacher une branche accessible réduit la réserve de la couronne et laisse l’arbre debout. Si le chantier manque de bois, l’Illuminé peut se procurer une hache de pierre tenue à la main. Une pierre appropriée suffit pour ce premier outil. Il peut aussi reprendre une hache existante.

L’abattage demande plusieurs gestes à portée du tronc. La coupe reste visible si l’habitant interrompt son travail. À la chute, l’arbre cesse d’offrir son couvert et de produire des branches ou du pollen. Le débitage détache des billons au pied de la souche. Chaque morceau pèse sur le porteur et doit arriver au chantier pour compter dans la charpente. Le bois vert convient à la construction. Il doit sécher suffisamment pour alimenter un foyer. La sauvegarde conserve l’entaille, le bois restant au sol et les pièces déjà transportées.

Les traces de travail du bois et les deux troncs assemblés découverts à Kalambo Falls, en Zambie, offrent un exemple archéologique d’usage structurel du bois il y a au moins 476 000 ans. Les masses, la durée de coupe et l’usure de la hache dans l’archipel sont des conventions de jeu. [Barham et al., Nature, 2023](https://www.nature.com/articles/s41586-023-06557-9)

### Les techniques et la vie sociale d’un Illuminé (0.13.0)

Le don révèle des usages possibles. Chaque geste dépend encore de ce que l’individu voit, transporte ou a retenu. Il peut explorer pour repérer de l’eau douce, de la nourriture ou un partenaire, et interrompre un chantier pour répondre à un besoin plus pressant. Ses intentions sont visibles dans sa fiche.

- Trois outils occupent des emplacements distincts, pèsent sur le porteur et s’usent à l’usage. Le racloir réduit l’effort nécessaire pour prélever une portion sur une dépouille. Le maillet réduit l’effort de construction. Le bâton de chasse permet de poursuivre et de frapper un loup à portée. Le danger et les forces du chasseur comptent dans sa décision.
- Un chantier de cabane conserve le bois et la couverture apportés par les habitants. Une cabane achevée accueille cinq habitants. Le toit intercepte la pluie et les parois coupent le vent. Un départ libère une place. La fiche de la cabane indique ses occupants et l’état du chantier.
- L’Illuminé peut reconnaître des pierres à feu, en mémoriser les emplacements et réunir deux pierres et du bois sec sur un site approprié. Il peut alimenter les flammes, cuire une portion et manger. Le feu agit sur tous les corps qui le touchent.
- Une pirogue se construit sur une berge avec des matières transportées. Un pilote peut embarquer, pagayer sur des eaux reliées et débarquer à portée d’une berge. La coque et son pilote gardent leur position à la sauvegarde.
- Un humain peut prendre la parole et recevoir une réponse si l’interlocuteur comprend le mot. Un lieu indiqué provient des souvenirs de celui qui parle. Deux adultes compatibles qui se rencontrent peuvent chacun choisir le rapprochement. Une invitation sans réponse expire. Les besoins des deux adultes, leur parenté et la place disponible conditionnent la naissance. La filiation figure dans le jeu et l’enfant commence avec sa propre mémoire.

### Les intentions d’un Illuminé (0.12.0)

Le don apporte une connaissance des effets physiques. Les lieux utiles restent à découvrir par la vue, les souvenirs et les échanges. L’Illuminé estime le temps qu’il peut consacrer à un trajet selon sa faim, sa soif, sa vitesse et son exposition. Il examine les berges et les repas atteignables avec des détours, se souvient des sites aperçus et reprend ses recherches après une interruption. Une gorgée et un repas exigent toujours un contact réel. Le jeu reste en pause en l’absence du joueur.

La vue locale distingue un renard d’un loup. Pour un loup, le cerveau tient compte de sa distance et de la direction de son déplacement observé. Il peut prévenir un proche, tenter une action commune, se défendre ou prendre une issue. Sa décision dépend du lien, de son état et des possibilités qu’il perçoit. Une alerte reçue est un témoignage. Sous la menace d’une pénurie impossible à résoudre ou d’une attaque, les lois de blessure et de décès continuent de s’appliquer.

Lorsque ses besoins lui laissent du temps, l’Illuminé peut choisir un site sec, rejoindre une grotte ou rassembler des matériaux compatibles, les porter, les assembler et déposer leur structure. Il peut revenir constater la protection de son ouvrage sous les précipitations et envisager de le renforcer. La fiche donne l’intention du moment. Les six dernières décisions sont conservées dans le journal individuel et, au décès, avec la cause physique. Ces souvenirs ne confèrent aucune expérience à un autre habitant. Les anciennes sauvegardes commencent à enregistrer les intentions à la reprise.

### Le corps guide les décisions (0.24.0)

La fiche et le suivi affichent quatre réserves de 0 à 100. Plus la valeur est haute, mieux va l’habitant. La santé représente sa vie. La nutrition et l’hydratation sont les compléments des déficits de faim et de soif conservés dans les sauvegardes. L’énergie représente sa capacité à soutenir un effort. Elle peut tomber à zéro sans tuer le personnage. Le froid, la chaleur, les vêtements mouillés, la fumée et le manque de sommeil expliquent les écarts entre deux corps apparemment semblables.

Les réserves modifient l’effort, la récupération et le temps de trajet. Une nouvelle perception peut interrompre ou relancer une action. Un humain ordinaire compare ce qu’il a réellement appris. L’Illumination donne accès aux conséquences physiques prévues et aux coûts des gestes. Un abri posé au sol n’accompagne personne en chemin. Une peau portée suit son porteur. Les projets facultatifs et les préférences du modèle expérimental restent subordonnés aux urgences.

Le [diagnostic, les sources et les essais comparatifs](PHYSIOLOGIE.md) précisent les seuils et les limites de ces approximations.

### Temps et subsistance en version 0.11.0

| Durée sur l’île | À ×1 | À ×50 |
|---|---:|---:|
| Une heure | 5 secondes | 0,1 seconde |
| Une journée | 2 minutes | 2,4 secondes |
| Une saison | 3 h 02 min 30 s | 3 min 39 s |
| Une année | 12 h 10 min | 14 min 36 s |

Ces durées réelles supposent que l’appareil soutient la cadence choisie. Le moteur réalise les mêmes pas à chaque vitesse. Un adulte en forme dont le trait de vitesse vaut 0,5 parcourt six cases de terrain libre en cinq secondes simulées, soit une heure de l’île. Goûter et boire sont des gestes ponctuels possibles à portée. Le sommeil rend de l’énergie pendant la durée réellement passée à dormir.

En conditions tempérées, seize heures d’activité et huit heures de sommeil utilisent environ 84 points de nourriture et 128 points d’eau chez un adulte. Dans le jeu, cela représente environ deux portions et demie de baies ambre et un peu plus de trois prises d’eau douce. Une jauge au maximum marque le début des dommages de privation. La chaleur accroît les besoins en eau. Le froid augmente la dépense alimentaire. Un sommeil dans de bonnes conditions peut contribuer à la guérison.

Les budgets en points, les limites de confort par espèce et les quatre saisons égales sont des approximations de simulation. Le fonctionnement s’appuie sur les liens observés entre activité, environnement et renouvellement de l’eau chez l’humain, ainsi que sur les effets de la chaleur et du comportement sur les échanges thermiques des mammifères. [Yamada et al., Science, 2022](https://pubmed.ncbi.nlm.nih.gov/36423296/) · [Speakman et Król, Journal of Animal Ecology, 2010](https://pubmed.ncbi.nlm.nih.gov/20443992/)

### Temps écoulé en l’absence du joueur

Lorsque l’application est masquée, que l’écran se verrouille ou que le joueur retourne à l’accueil, le temps de l’île se met en pause. Le jeu tente alors de sauvegarder son état. Les sauvegardes automatiques en cours de jeu protègent la partie si l’appareil suspend l’application avant la fin de cette écriture. À la réouverture, l’île reprend en pause à son dernier état enregistré. Le bouton Reprendre conserve la dernière vitesse choisie.

À la première ouverture d’une ancienne partie active, le joueur choisit entre retrouver l’île en pause au dernier état sauvegardé ou rejouer le temps d’absence de l’ancien système. La durée proposée est figée lors de la première ouverture. Pendant un rejeu, la progression est enregistrée par étapes. Le joueur peut l’interrompre avec Jouer maintenant en pause, qui conserve les événements déjà simulés et passe le reste en pause.

## Interface Atlas

### Silhouettes et mouvements (0.21.0)

Les humains et les six espèces du jeu utilisent des silhouettes vectorielles articulées. L’âge biologique modifie la stature et le visage humains. Les cheveux et les traits demeurent stables d’une sauvegarde à l’autre. La peau visible dépend de la peau portée. Les objets transportés suivent les mains. Le sommeil change la silhouette, la surface tactile et la forme du halo doré. Un pilote reste assis dans la pirogue.

Un pas requiert une distance parcourue. Le geste de consommation requiert un aliment ou une boisson effectivement consommés. Le ramassage et le travail s’appuient sur le résultat de l’action. Les herbivores peuvent brouter à l’arrêt ou en avançant après un prélèvement effectif. Un loup ou un renard en poursuite baisse la tête quand il avance vers une cible perçue. L’âge des jeunes animaux commande leur taille et l’apparition des bois et des cornes.

Les cycles sont visibles de près à ×1 et ×3. La vue générale, la réduction des animations de l’appareil, ×10 et ×50 conservent les poses significatives sans répéter les cycles de marche. La pause arrête le mouvement. Les dessins sont partagés selon la pose, l’apparence et la phase. La réserve d’images des silhouettes est limitée à 12 Mio de pixels RGBA et le rendu des forts agrandissements utilise les tracés directement.

L’écran de jeu occupe `100dvh` sur `100vw`. Le Canvas utilise `touch-action: none` et la page ne défile pas. L’interface privilégie le portrait mobile et l’usage à une main, avec un dock flottant en bas. Elle s’adapte aussi au paysage et au bureau. Le glissement à un doigt ou à la souris déplace la caméra. Le pincement à deux doigts ou la molette règle le zoom.

Le **Guide de jeu** s’ouvre depuis l’accueil, le bouton **?** ou la **Légende** de la carte. Ses quatre rubriques expliquent les pouvoirs, les symboles de la carte, l’observation des humains et la gestion de la partie. En jeu, **Choisir** sélectionne un pouvoir. Le joueur touche ensuite sa cible sur la carte pour l’utiliser.

| Élément | Couleur |
| --- | --- |
| Océan profond | `#1B3B4B` |
| Eau peu profonde | `#28536B` |
| Sable | `#E6D5B8` |
| Herbe | `#6B8E63` |
| Forêt | `#3E5C45` |
| Rochers | `#64748B` |
| Baies ambre / pourpres | `#F59E0B` / `#A855F7` |
| Humains / halo de sélection | `#FEF3C7` / `#38BDF8` |
| Proies | `#D6D3D1` |
| Prédateurs | `#EF4444` / `#1E293B` |

Les surfaces du HUD emploient `rgba(15, 23, 42, 0.72)`, un flou d’arrière-plan de 12 px et une bordure de 1 px en `rgba(255, 255, 255, 0.12)`. Le doré `#F59E0B` identifie les pouvoirs divins et le cyan `#38BDF8` l’apprentissage. Inter sert aux libellés et JetBrains Mono aux chiffres, notamment l’âge, l’ADN, la population et les scores.

Dans la barre supérieure, le bouton **Signaux**, marqué d’une étoile à quatre branches avec un petit plus et un cercle, affiche ou masque les micro-icônes de découverte, de transmission et de blessure. **Légende → Signaux** reprend le même symbole et explique les marqueurs. Pendant 1,5 seconde, une découverte produit une étoile cyan, un échange humain, un appel animal ou une pollinisation entre arbres un lien bleu, et une blessure un point d’exclamation rouge.

Après un enseignement manuel, un éclat doré marque l’intervention pendant 1,5 seconde. Pour une révélation de savoir, la caméra se centre sur l’humain. Un halo doré entoure ensuite tout destinataire direct vivant, en pause comme en mouvement et même lorsque les micro-icônes sont masquées. Le calque **Habitants et ressources** commande la visibilité de l’humain et de son halo. Un témoignage reçu d’un autre humain ne confère pas ce signe. La sélection conserve son repère cyan aux pieds. La fiche individuelle en panneau inférieur regroupe les jauges, l’ADN, les savoirs, les mémoires, le journal et l’action Illumination. Le panneau des statistiques présente les moyennes d’ADN, la génération maximale et les savoirs de la population.

## Architecture cible

Vite, React, TypeScript en mode strict sans `any`, Tailwind CSS, Canvas 2D natif, `lucide-react`, `idb` pour IndexedDB et `vite-plugin-pwa`. La V1 s’exécute entièrement sur le client, avec un coût d’exécution visé de 0 €. La cible de déploiement est une PWA Vercel installable et utilisable hors ligne. L’accueil propose **Nouvelle partie** et **Continuer**. La première visite crée un monde uniquement lorsque le joueur choisit de commencer. Pendant le jeu, la partie est enregistrée dans IndexedDB toutes les 30 secondes de temps réel au premier plan. Une écriture est aussi demandée lorsque la page est masquée. Le menu **Gérer la partie** permet de sauvegarder immédiatement, de revenir à l’accueil en enregistrant la progression ou de confirmer une nouvelle partie. Les sauvegardes manuelles et automatiques actualisent le même emplacement local. La reprise restaure les êtres vivants, leurs savoirs et souvenirs, la carte, les ressources, le hasard et l’horloge, y compris la pause. L’instant déjà simulé est enregistré séparément de la date d’écriture.

Si l’état du monde en mémoire échoue à la validation au moment de l’écriture, le dernier enregistrement réussi reste disponible. **Réessayer** et la prochaine sauvegarde automatique tentent d’enregistrer la partie en cours. Si un autre onglet a enregistré une version plus récente, le joueur doit confirmer avant de la reprendre.

```text
SPEC.md
index.html
vite.config.ts
src/
  main.tsx
  App.tsx
  types/
    simulation.ts
  engine/
    constants.ts
    mapGenerator.ts
    brain/
      AgentBrain.ts
      LocalLearningBrain.ts
    systems/
      physiologySystem.ts
      wildlifeSystem.ts
      interactionSystem.ts
      resourceSystem.ts
    godPowers.ts
    SimulationEngine.ts
  renderer/
    camera.ts
    CanvasRenderer.ts
  storage/
    worldStorage.ts
  components/
    GameCanvas.tsx
    TopBar.tsx
    GodDock.tsx
    InspectorSheet.tsx
    IslandStatsModal.tsx
```

- `types/simulation.ts` définit notamment `World`, `Tile`, `Human`, `Animal`, `Resource`, `DNA`, `Knowledge` et `GodPower`.
- `engine/` reste indépendant de React, du Canvas et du DOM. Le générateur produit les terrains et les habitants initiaux. Les systèmes traitent la physiologie et la reproduction, la faune, les interactions et récompenses, ainsi que la repousse. Les constantes regroupent les lois, coûts et taux de mutation.
- `SimulationEngine` orchestre les ticks, la vitesse et les statistiques. `godPowers` applique les interventions du joueur.
- `renderer/` projette le monde à l’écran et gère la caméra. `components/` relie les gestes, la présentation et les commandes du joueur. `storage/` porte la persistance du monde.

## Faisabilité technique

À ×10, le moteur avance par ticks fixes entre les images. Le rendu réutilise le terrain et les illustrations d’entités à la densité de pixels du zoom. Le banc Canvas logiciel en portrait (390 × 670, densité 3, caméra fixe, 60 humains, 33 animaux, 75 plants) mesure 7,31 ms de dessin par image en moyenne après optimisation, contre 34,18 ms auparavant. La mesure sur téléphone physique reste à effectuer.

Les tests de `tests/learning.test.ts` exposent des humains ignorants à une baie toxique ou à une morsure. Ils vérifient ensuite que leurs expériences modifient à la fois leurs connaissances et leurs décisions face au danger.

L’étape 1 génère l’archipel dans le sens de l’écran à l’ouverture afin de garder les trois îles lisibles sur téléphone. Une rotation ultérieure recadre le même monde. Pour reproduire la géographie et les positions initiales, utiliser par exemple `?seed=42091&layout=portrait` ou `?seed=42091&layout=landscape`. Chaque combinaison explicite de graine et d’orientation dispose de sa propre sauvegarde. Rouvrir le même lien puis choisir **Continuer** reprend la partie. **Nouvelle partie** la ramène à ses conditions initiales si la graine et l’orientation sont fixées.

## Suivi des demandes

| Domaine | Ce qui se passe dans le jeu | Limites observables |
| --- | --- | --- |
| Terres et pouvoirs | Les placements terrestres fonctionnent sur les trois îles. Foudre, astéroïdes et tsunamis agissent sur leur lieu et leur environnement. Les apparitions peuvent indiquer un lieu ou inspirer de la peur. | Un départ de feu demande du combustible. Les catastrophes et réactions sont simplifiées ; elles ne donnent pas automatiquement une croyance aux habitants. |
| Eau et déplacements | Le relief des trois îles détermine leurs eaux douces initiales. L’eau douce et l’eau salée ont des effets différents sur la soif. Une rivière ou un haut-fond se traverse à pied. Une pirogue permet de traverser un lac ou la mer. | La source ajoutée par le joueur occupe une case. La pluie et les sources ajoutées en cours de partie ne creusent pas de rivière ni de lac. Les humains se déplacent à pied sur les terrains praticables ou embarquent seuls dans une pirogue. La nage et la pêche restent à développer. |
| Climat | L’accumulation et la fonte de neige, le séchage du sol et le couvert influencent les ressources et le ressenti individuel. Les habitants peuvent revenir aux lieux où leur inconfort s’est atténué. | Les variations régionales de neige et d’humidité utilisent six groupes de terrain. Le ruissellement naturel entre versants et les crues de rivière demandent un autre modèle hydrologique. |
| Faune et filiation | Humains, lapins, cerfs, loups, bouquetins, castors et renards ont des petits. Les deux espèces de buissons et les trois espèces d’arbres produisent des graines ou des pousses. Les fiches relient parents et descendants identifiés. | Une naissance animale dépend des deux parents, du calme, de l’espace et de la nourriture. Le journal garde 120 événements. Une ancienne partie peut ne pas avoir enregistré certains ancêtres. |
| Mort et décomposition | Les humains et animaux morts restent au sol. Le froid ralentit la décomposition. Les animaux fournissent jusqu’à une peau, puis laissent un squelette durable. | Les os humains finissent par disparaître. Une peau prélevée ne repousse pas. |
| Communication et savoirs | Les humains apprennent de leurs essais, peuvent se tromper, mémorisent des lieux et échangent savoirs et croyances. Le joueur peut accorder l’Illumination à une personne. Les animaux communiquent leur alerte ou une cible de chasse. Les plantes échangent du pollen et des signaux de stress. | Les moyens d’action disponibles dépendent des interactions et matières modélisées. Les assemblages et les effets qu’ils produisent suivent les propriétés et gestes disponibles. Les connaissances animales restent regroupées en « proie » et « prédateur » : un vécu avec un loup peut être généralisé au renard. La planification ouverte et un cerveau LLM restent des pistes. |
| Partie et observation | La légende explique les signaux. Les fiches, les journaux et les statistiques permettent de suivre les conséquences. Nouvelle partie, Continuer, sauvegarde automatique ou manuelle et reprise locale fonctionnent sur l’appareil. | Le temps est en pause lorsque l’application est masquée ou fermée. En pause, aucune naissance, croissance ou décomposition ne progresse. |

## Livraison par étapes

À la fin de **chaque** étape, exécuter `npm run build` et vérifier l’absence d’erreur TypeScript.

1. **Socle et carte.** Rédiger cette spécification, initialiser la stack, définir les types stricts, générer la carte et sa population initiale, implémenter la caméra et le rendu Atlas et brancher `GameCanvas` dans `App`. Après validation du build, attendre le feu vert avant l’étape 2.
2. **Lois physiques et faune.** Implémenter l’orchestrateur, les constantes et les systèmes de ressources, de faune et de physiologie.
3. **Cerveau et interactions.** Implémenter `AgentBrain`, `LocalLearningBrain` et `interactionSystem`. Prouver par des tests unitaires qu’après exposition un humain apprend à éviter les baies toxiques et les loups.
4. **Mode Dieu et interface.** Implémenter les pouvoirs, la barre supérieure, le dock, l’inspecteur avec enseignement, les statistiques, les micro-icônes et les effets visuels.
5. **Persistance et PWA.** Implémenter IndexedDB, l’autosauvegarde, la sauvegarde manuelle et la remise à zéro. Optimiser et vérifier la fluidité à ×10 sur mobile. Vérifier l’installation, l’usage hors ligne et le build final.

## Pistes optionnelles à discuter

- **Carte des souvenirs individuels.** Afficher les lieux connus de l’humain sélectionné avec une intensité qui suit la force du souvenir. Le joueur pourrait observer l’oubli spatial.
- **Origine d’un savoir.** Indiquer dans l’inspecteur si un individu a découvert un fait lui-même, l’a reçu d’un autre humain ou l’a appris par révélation. Le joueur pourrait ainsi suivre une découverte au fil des générations.

### Décisions de survie et cohérence des observations (0.25.0)

- Une nouvelle partie permet de choisir une date de départ, avec le jour 1 par défaut. L’année affichée, l’âge, la reproduction et le temps vécu partent des mêmes valeurs à toutes les dates. Le décalage calendaire suit la sauvegarde.
- L’Illuminé évalue la perte de santé, la durée de marche, le repos possible et le retour aux ressources. Il distingue le geste qu’il peut réaliser, la piste qu’il peut suivre et la ressource qui reste à trouver. Seules les actions effectivement engagées comptent comme projets poursuivis. Un changement de situation peut les interrompre.
- Les humains peuvent retenir six lieux où ils ont réellement éprouvé un soulagement. Une observation récente peut invalider un souvenir. La fiche distingue récupération physique, sommeil assez paisible pour réviser une expérience et souvenir du lieu.
- Un humain peut changer de direction après des tentatives de fuite inefficaces. Une tentative de défense exige un objet utilisable. Les alertes tiennent compte des témoins. Deux invitations réciproques peuvent se maintenir pendant le rapprochement. Le danger, la fatigue ou le retrait d’une personne restent décisifs.
- Le journal sépare les pertes de santé cumulées, les soins et la dernière atteinte. Une ancienne partie reprend le relevé à la première variation observée. La prière dépend des mots compris et du risque perçu.

Les conditions, limites et tests figurent dans [Corps, besoins et décisions](PHYSIOLOGIE.md). Les [parties comparées](docs/observations-0.25.0.md) documentent la survie de chaque fondateur, les régressions et les conditions de reproduction de ces observations.
