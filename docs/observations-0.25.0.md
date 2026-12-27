# Quatre fondateurs dans trois archipels

**Kael vit plus longtemps en moyenne. Naïa et Asha meurent plus tôt sur les trois cartes.** Ayo vit plus longtemps dans les trois essais. Au total, cinq vies sur douze se prolongent. Le gain de Kael ne compense pas les pertes de l’ensemble du groupe.

| Durée de vie en secondes simulées | Moyenne 0.24.1 | Moyenne 0.25.0 | Évolution | Médiane avant | Médiane après |
| --- | ---: | ---: | ---: | ---: | ---: |
| Kael, seul illuminé | 192,49 | 290,27 | +50,8 % | 147,34 | 276,32 |
| Neuf humains ordinaires | 152,35 | 106,07 | −30,4 % | 152,14 | 114,68 |
| Douze fondateurs | 162,38 | 152,12 | −6,3 % | 150,50 | 133,40 |

![Durée de vie des fondateurs sur les trois cartes, en secondes](survie-0.25.0.svg)

[Consulter les relevés individuels en CSV](survie-0.25.0.csv)

## Conditions du suivi

- Les moteurs comparés sont [0.24.1](https://github.com/sasaelie/human-to-god/commit/8e33f679a259bf9f7916ccfe09531f03c63aace5) et [0.25.0](https://github.com/sasaelie/human-to-god/commit/4ed8dd621cda0deb96e15b5d8cdbf4a58278d976). Les parties démarrent au jour 1 sous la neige. Une journée vaut 120 secondes de simulation. La carte 2403 est générée en paysage, 2404 et 2405 en portrait.
- On crée la quatrième personne, Asha, à la même position que lors du premier essai. Naïa, Ayo et Asha restent ordinaires. Seul Kael reçoit l’Illumination. Aucune intervention sur les ressources, les dangers, les rencontres ou les naissances pendant la partie.
- Le suivi se termine au décès du dernier des quatre fondateurs, même si des enfants sont encore vivants. Les règles habituelles de reproduction s’appliquent, sans plafond ajouté pour l’essai. **Aucune naissance n’a eu lieu pendant ces six parties.**
- Le modèle local SmolLM2-135M-Instruct, en int8, reçoit les projets volontaires de Kael à ×1. Si Kael meurt avant les autres, la suite se joue à ×50. La date de mort correspond à l’instant physique de la blessure fatale, à l’intérieur du pas de simulation.
- Les trois départs sont comparés sur les mêmes données. À la création dans le navigateur, les seules différences attendues sont les mots « froid » et « chaleur » du vocabulaire de Kael et du joueur. Un deuxième calcul réutilise directement les anciennes sauvegardes. Les mêmes 1 839 décisions sont produites dans la version corrigée avec cinq et sept mots.

## Journal des parties

| Carte | Personne | Avant (s) | Après (s) | Écart (s) | Cause finale avant | Cause finale après |
| --- | --- | ---: | ---: | ---: | --- | --- |
| 2403 | Kael | 286,20 | 276,32 | −9,88 | Loup n°18 | Froid |
| 2403 | Naïa | 194,27 | 157,54 | −36,73 | Froid | Froid |
| 2403 | Ayo | 153,03 | 159,81 | +6,78 | Froid | Soif |
| 2403 | Asha | 152,14 | 54,36 | −97,78 | Loup n°18 | Loup n°19 |
| 2404 | Kael | 143,92 | 395,84 | +251,92 | Froid | Loup n°20 |
| 2404 | Naïa | 296,31 | 140,27 | −156,04 | Faim | Froid |
| 2404 | Ayo | 94,35 | 105,62 | +11,27 | Loup n°18 | Loup n°18 |
| 2404 | Asha | 106,47 | 50,45 | −56,02 | Froid | Loup n°5 |
| 2405 | Kael | 147,34 | 198,65 | +51,31 | Froid | Loup n°19 |
| 2405 | Naïa | 148,86 | 126,53 | −22,34 | Loup n°18 | Froid |
| 2405 | Ayo | 42,66 | 114,68 | +72,02 | Loup n°20 | Loup n°18 |
| 2405 | Asha | 183,03 | 45,41 | −137,62 | Froid | Loup n°19 |

### 2403 · De la viande, puis une peau

Au démarrage, SmolLM2 propose à Kael de bâtir une cabane. Il en commence une mais la structure est inachevée à la fin de la partie. Il mange une baie à 32 s. À 136 s, il prélève une portion de 300 g sur une dépouille, mange la viande crue à 137 s et se couvre d’une peau à 140 s. Sa nutrition remonte alors que le froid continue de l’affaiblir. Il mange encore à 192 s. Le froid lui coûte 94,79 points de santé sur sa vie entière.

Après une première morsure, Asha tente d’avertir une voisine à 47,4 s. Elle essaie ensuite un détour et le conserve lorsqu’elle arrive à mieux maintenir la distance. Elle meurt à 54,36 s. Naïa perd 30 points par intoxication avant de mourir de froid. Chez Ayo, c’est la soif qui porte le dernier coup. Les morsures lui ont enlevé 25 points et le froid 51,51.

### 2404 · Un refuge sans repas

Cette carte débute à −2,6 °C avec un vent de 33 km/h. Kael dort à couvert, en sort pour chercher des ressources et y retourne. À 61 s, il se repose de nouveau. Entre 61 et 72 s, son froid ressenti passe d’environ 70 à 24 sur 100. Il reprend la route et boit à 82 s. Sa nutrition est déjà nulle. Il dort 152 secondes au total et révise deux expériences, mais ne trouve aucun repas. Le loup n°20 le tue à 395,84 s. Sur ses 100 points de santé, le froid lui a pris 51,14, la faim 11,08 et les morsures 37,78.

Naïa s’équipe d’une peau à 36 s. On ne relève aucune baisse de sa soif pendant sa vie. Elle perd 33,53 points de santé par déshydratation et 64,99 par le froid. Ayo sent le choc qui déchire sa protection à 102,6 s et se replie. Le loup l’atteint encore à 105,62 s. Asha a déjà perdu 30 points en mangeant une baie toxique avant l’attaque qui la tue.

### 2405 · Faire du feu et en repartir

Kael dépose une pierre à feu à 10 s puis apporte le bois à 20 s. Le combustible prend. Pendant son repos, le froid ressenti passe d’environ 83 à 34 entre 20 et 26 s. Il totalise quatre révisions d’expériences en dormant, mange à 112 et 116 s et porte une peau à 128 s. Il meurt sous une morsure à 198,65 s. Naïa et Asha perdent chacune 30 points après une ingestion toxique. Ayo vit 72,02 secondes de plus que dans la version de référence et meurt lui aussi sous une morsure.

### Blessures cumulées

| Points de santé effectivement perdus | 0.24.1 | 0.25.0 |
| --- | ---: | ---: |
| Froid | 904,0 | 618,9 |
| Morsures | 157,9 | 341,0 |
| Intoxication | 90,0 | 150,0 |
| Faim | 29,1 | 28,6 |
| Soif | 19,0 | 61,5 |

Les arrondis sont indépendants. Les pertes réelles totalisent 1 200 points par version sur ces douze vies. La part du froid passe de 75,3 % à 51,6 %. Une baisse de cette part peut aussi venir d’une mort plus précoce pour une autre cause. La dernière morsure de la première partie de référence tue Kael en lui enlevant 0,76 point. Il avait déjà perdu 93,69 points à cause du froid.

Le jeu utilise un générateur de nombres pseudo-aléatoires partagé. Une déviation peut modifier les rencontres et les tirages de toute l’île. Ces douze personnes vivent dans trois environnements communs. Elles ne constituent pas douze essais indépendants.

## Ce qui a changé dans le cerveau

| Situation | Information utilisée et décision à vérifier |
| --- | --- |
| Plusieurs besoins menacent la santé | L’illuminé compare le trajet, le geste et le repos sur les mêmes quinze secondes, à partir de ce qu’il sait du terrain et de ses réserves. Une piste incertaine garde sa part de risque. |
| Le froid interrompt un projet | Un geste possible qui traite le danger, comme finir un foyer, peut se poursuivre. Le coût inclut l’effort, les matériaux et la durée de chauffe. Un danger plus immédiat peut encore interrompre l’action. |
| Un abri soulage | Chaque personne peut retenir six lieux où elle s’est sentie mieux. L’accès, la place, le feu, la fumée et l’inondation sont réévalués quand le lieu redevient visible. |
| Une piste reste trop lointaine | L’humain peut différer son retour sans effacer le souvenir. Une piste d’alimentation qui peut encore être vérifiée reste prioritaire sur un détour inutile. |
| Une réserve est vide | La fatigue ralentit la marche. Elle ne retire plus la recherche de nourriture de la liste des possibilités sous 35 d’énergie. Un soulagement immédiat ou un abri salutaire peuvent rester prioritaires. |
| Le sommeil paraît utile | Le repos physique, les blessures et les révisions d’expériences sont mesurés séparément. La personne peut apprendre où son repos lui a permis de récupérer. |
| Une protection intercepte une morsure | Le choc reçu peut faire réagir face à l’attaquant visible pendant huit secondes au maximum. Il n’ajoute ni dégâts fictifs ni savoir automatique sur l’espèce. |
| La fuite échoue | Le risque de rester à portée de morsure et l’évolution de la distance servent à comparer plusieurs tentatives. Une direction de repli plus efficace peut être conservée. |
| Quelqu’un avertit un voisin | Le champ de vision se vérifie au lieu et à l’instant du contact. Une alerte peut être confirmée par une observation ultérieure. La victime connaît déjà sa propre blessure. |
| Deux personnes se rapprochent | L’invitation peut être maintenue si elle est réciproque. Chacun peut se retirer. Le temps de déplacement, la compatibilité et le danger restent déterminants. |

L’inspecteur, le journal et les prières distinguent les dégâts cumulés, la dernière perte, les mots que la personne comprend et les actions réellement entreprises. Les nouvelles parties proposent cinq dates avec les conditions du départ. Le jour 1 reste le choix par défaut. Les paramètres de froid, de faim, de prédation et de naissance n’ont pas été ajustés en fonction des résultats. Les cartes et les identités de ces essais ne figurent dans aucune règle de décision.

### Contrôles à partir d’un même instant

Les observations suivantes reprennent une situation enregistrée, en dehors des parties complètes.

- **Grotte, carte 2404.** Reprise à 48 s. Trente secondes plus tard, Kael a 77,75 points de santé au lieu de 61,83 et 58,39 d’énergie au lieu de 12,38. Sa nutrition reste à zéro dans les deux copies.
- **Foyer, carte 2405.** Reprise à 10 s. À 25 s, le froid ressenti est de 39,6 au lieu de 81,4 après achèvement du foyer. Une reprise à 40 s, lorsque les pièces manquent, ne produit aucun foyer.
- **Témoins, carte 2403.** Le loup se trouve à 7,12 cases de Naïa à l’instant de la première morsure d’Asha et à moins de 7 à la fin du pas. Le moteur ne crédite plus Naïa d’une observation à laquelle elle n’avait pas accès.
- **Protection, carte 2404.** La peau d’Ayo se déchire. Il prend ses distances à 102,60 s et tente un détour à 104,60 s après deux replis insuffisants. Sa connaissance de l’espèce reste à zéro jusqu’à la morsure mortelle.
- **Sommeil, carte 2405.** Dans la [révision précédente](https://github.com/sasaelie/human-to-god/commit/d6de197881d3afb922a1280d5f38c2f5c6685256), à 108 s, Ayo a 27,1 de santé, 25,24 d’énergie et une nutrition nulle. Il perd de la santé et dispose de huit directions praticables. Sur la même perception et les mêmes tirages, la dernière correction lui permet de suivre des traces au lieu de se rendormir. À 119 s, il propose d’explorer. Ce contrôle vérifie la première décision, sans prédire les rencontres suivantes.

## Contrôles séparés sur le premier jour

### Douze autres cartes

On compare les mêmes états de départ dans les deux moteurs, avec le cerveau local, aux graines 2601 à 2612. Le suivi s’arrête à 120 s. Ces durées sont plafonnées à un jour et ne se comparent pas aux vies complètes.

| Relevé | 0.24.1 | 0.25.0 |
| --- | ---: | ---: |
| Fondateurs en vie sur 48 | 37 | 36 |
| Illuminés en vie sur 12 | 11 | 12 |
| Autres humains en vie sur 36 | 26 | 24 |
| Temps moyen vécu sur 120 s | 105,61 s | 102,85 s |
| Attentes en privation critique | 106 | 30 |
| Marches refusées aux instants observés | 0 | 0 |
| Naissances | 0 | 0 |

Les attentes correspondent à des relevés à la seconde où la personne reste éveillée et inactive avec une nutrition ou une hydratation à 10 ou moins sur 100. Plusieurs relevés peuvent concerner une même tentative. La baisse de ce nombre ne s’accompagne pas d’une hausse de la survie du groupe.

### Trois cartes à cinq dates

On reprend les trois états de référence et on ne change que la date dans le moteur 0.25.0. Plusieurs conditions changent avec elle, notamment la température, le vent et les précipitations. Le modèle de langage reste désactivé. Les chiffres ci-dessous additionnent les trois parties de chaque date.

| Jour de départ | Température initiale | Vivants sur 12 à 120 s | Naissances | Fondateurs ayant mangé | Foyers | Cabanes terminées |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | −2,6 à −1,7 °C | 8 | 0 | 7 | 1 | 0 |
| 65 | 15,7 à 18,1 °C | 12 | 3 | 10 | 0 | 0 |
| 138 | 27,0 à 39,9 °C | 11 | 2 | 8 | 0 | 0 |
| 214 | 13,6 à 18,5 °C | 11 | 3 | 11 | 0 | 0 |
| 320 | −8,8 à −7,8 °C | 9 | 0 | 10 | 1 | 0 |

La colonne des repas compte les fondateurs ayant connu au moins une baisse de faim. Les naissances sont comptées par monde. Le jour 1, le froid interrompt le rapprochement d’Ayo et d’Asha sur la carte 2403 après 2,4 secondes. Aux jours 65 et 214, les deux personnes se rejoignent et un enfant naît à 3,30 secondes. Ces contrôles montrent que la reproduction est active et sensible aux conditions. Ils ne mesurent pas la survie des enfants.

## Ce qui reste à résoudre

1. **Nourriture et eau.** Sur 2404, Kael survit longtemps sans manger et Naïa ne réussit pas à boire. Pour chacun, il faut distinguer l’absence de ressource perçue, la qualité de la piste, la capacité à l’atteindre et le coût de la sortie.
2. **Temps pour fuir.** Asha meurt sous une morsure avant 55 secondes dans les trois essais corrigés. Un détour peut améliorer la distance sans faire sortir de portée à temps. Il reste à comparer ce que la personne pouvait observer avant le premier contact, y compris les alertes et les protections connues.
3. **Construction et transmission.** Un projet de cabane est engagé sans être achevé. Les trois parties sous la neige ne permettent pas d’évaluer la transmission à la génération suivante. Les six révisions d’expériences de Kael pendant le sommeil ne démontrent pas à elles seules une amélioration des décisions futures.

## Vérifications et relecture

Les deux séries complètes utilisent le vrai modèle local déjà en cache. Sur chaque version, trois propositions initiales sont acceptées. Deux modifient le projet choisi localement. Un quatrième avis à 10 s sur la carte 2403 est écarté. La plus grande question envoyée au processus local sur les trois parties corrigées mesure 337 octets, pour un plafond de 1 024. Les détails du budget figurent dans [Pilotage](../PILOTAGE.md). Cette mesure ne renseigne pas sur la mémoire vive du modèle.

La version 0.24.1 produit 1 962 décisions. La 0.25.0 en produit 1 839. Dans Chromium, les trois nouvelles parties sont jouées sur un écran tactile émulé de 390 × 844 avec un profil de stockage isolé. Le suivi passe par la fiche de Kael et le bouton de délégation. Un observateur de test relève les décisions à la fin de chaque pas physique. On vérifie séparément les mêmes trajectoires avec Node 24, en traitant chaque réponse du modèle avant le pas suivant. Les arrondis numériques de moins de 10⁻⁸ sont tolérés. Il s’agit d’une vérification du jeu et de son modèle en cache sur ordinateur. Elle ne mesure ni le téléchargement initial, ni la fluidité sur un téléphone physique.

Les tests comprennent 817 vérifications automatisées et un build de production. Une base IndexedDB de test a également servi à relire quatre parties de 0.21.0 et de 0.24.1, avec ou sans illumination, puis à jouer, enregistrer et rouvrir dans la version corrigée. Les éventuels problèmes liés au stockage privé d’un navigateur restent à vérifier sur l’appareil concerné.

### Reproduire les parties

Avec Node 24, compiler le moteur de chaque version dans une copie distincte avec `npm ci` et `npm test`. Dans cet exemple, la version de référence au commit `8e33f67` est dans le dossier voisin `reference`. Utiliser un dossier de sortie neuf pour chaque expérience. Le script [replay-founders](../scripts/replay-founders.mjs) utilise uniquement les fichiers du modèle déjà présents sur disque, attendus aux chemins relatifs indiqués dans [assets.ts](../src/lab/assets.ts). Il vérifie leur taille et leur empreinte avant de commencer.

```sh
# Depuis le dépôt mis à jour
OLD="../reference/node_modules/.cache/human-to-god-tests/src"
MODEL="../SmolLM2"
COMPILED="$OLD" RESULTS=../origine node scripts/replay-founders.mjs "$MODEL"
STARTS=../origine RESULTS=../resultats node scripts/replay-founders.mjs "$MODEL"

# Contrôles distincts avec le cerveau local
node scripts/compare-survival.mjs "$OLD"
node scripts/compare-dates.mjs ../origine
```

Chaque carte fournit deux états du monde, le résumé des quatre vies et le journal complet des décisions. Chaque ligne de `*-steps.jsonl` contient le temps de décision, la personne, sa position x et y, sa santé, sa nutrition, son hydratation, son énergie, sa charge thermique signée, sa pensée, le type et l’état du dernier geste. Les mesures du corps sont prises à la fin du pas de 0,05 seconde. Le froid porte un signe négatif. La nutrition et l’hydratation valent respectivement 100 moins la faim et 100 moins la soif.

Le [CSV individuel](survie-0.25.0.csv) utilise le point-virgule et la virgule décimale. Une baisse de faim ou de soif est comptée quand la jauge diminue de plus de 0,01 entre deux pas. Le total de la dernière atteinte est déjà inclus dans les pertes par cause. Un essai toxique qui ne réduit pas la faim n’est donc pas compté comme une baisse de faim.
