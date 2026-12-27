# Conscience et pilotage expérimental • 0.25.0

## Règles de conception

Le don et le téléchargement sont deux gestes distincts du joueur. Un seul illuminé peut déléguer des projets volontaires à la fois, à vitesse ×1. Le joueur peut aussi observer le modèle sans lui confier un geste. Le pilote reste sur l’appareil, hors du moteur physique. Le monde doit pouvoir tourner à tout moment sans modèle.

Le cerveau local détermine quelles possibilités sont accessibles avec les ressources, gestes, réserves et trajets connus. Le modèle juge chaque objectif séparément pour supprimer la préférence pour la première lettre du questionnaire 0.22. Il reçoit des indices sensoriels et les leçons personnelles liées aux projets en concurrence. Le modèle ne reçoit ni coordonnées cachées, ni identifiant personnel, ni ordre de déplacement. Seules les pondérations apprises par le système individuel changent pendant le jeu. Les poids préentraînés de SmolLM2 restent fixes.

Le temps continue pendant le calcul. Un avis propose un objectif à la décision suivante. Les gestes sont recalculés à partir de la nouvelle perception. Une urgence, une livraison déjà engagée, la perte d’une possibilité ou une réponse trop tardive laissent la priorité à la décision locale. Une proposition refusée ne crée aucune expérience. Le consentement, les demandes et réponses en attente restent propres à la session.

## Conséquences et mémoire

La première étape, le bilan du projet et le souvenir révisé en dormant sont trois événements différents. Seul un geste personnel confirmé peut faire progresser un projet. Une marche ne suffit pas à construire une cabane. Un changement de plan pour fuir un prédateur ne démontre pas qu’un outil était mauvais. Enregistrer aussi les interruptions et les effets encore inconnus. La fiche distingue la proposition, le choix appliqué et le bilan.

Comparer les modes à partir des mêmes mondes. Vérifier séparément la permutation des options, l’influence d’un souvenir, l’effet physique du choix, la sécurité, l’annulation, la reprise et le fonctionnement sans réseau. Le contrôle reste une expérience explicitement activée. La meilleure survie ou une augmentation du nombre de chantiers terminés doivent être démontrées avant toute généralisation.

## Mémoire locale et limites

Dans **Conscience → SmolLM2 → Mémoire locale et limites**, la fiche affiche le nombre de décisions et de leçons de cet illuminé. Chaque individu garde ses huit derniers arbitrages et une leçon révisable par type de projet, soit neuf au maximum. Ces emplacements sont communs aux choix du cerveau local et à ceux de SmolLM2. La croissance de la population et les archives des familles peuvent toujours agrandir la sauvegarde du monde.

Le pilote mesure chaque question en octets UTF-8 du JSON avant transmission au processus local. Elle contient les indicateurs du corps, des indices sur l’eau et la nourriture, deux projets et jusqu’à deux leçons. Au-delà de 1 024 octets ou en cas de structure invalide détectée, le pilote s’arrête et le cerveau local garde la main. Chaque projet est évalué séparément, avec au plus 150 jetons. La fiche indique la plus grande demande de la session. Cette mesure est remise à zéro au redémarrage du pilote. Aucun journal des demandes n’est enregistré.

L’installation facultative charge trois fichiers depuis Hugging Face et un moteur WebAssembly depuis le site du jeu. Les questions restent sur l’appareil. Après un chargement réussi du modèle, le jeu tente de retirer les anciennes versions des fichiers de ses deux caches dédiés. Il reporte le nettoyage en cas de mise à jour concurrente détectée. Les quatre fichiers courants totalisent environ 154 Mo par origine web. Deux adresses de préversion distinctes peuvent donc nécessiter deux installations. Ce volume ne mesure pas la mémoire vive du navigateur.

Le test `tests/smolBudget.test.ts` répète 100 000 arbitrages et révisions sans lancer le modèle. Dans ce cas de test, la mémoire des projets d’un seul illuminé passe de 2 480 octets après 100 arbitrages à 2 603 après 100 000. Les dates, les compteurs et les textes peuvent faire varier ces tailles. Le test vérifie les limites à quatre étapes et l’arrêt en cas de dépassement. Le contrôle `SMOL_DOWNLOAD=1` vérifie séparément la mesure avec le vrai modèle.

## Essai du joueur

Ouvrir `/?conscience=1&seed=2403&layout=landscape` sur la version 0.25.0. Ce lien a son propre emplacement de sauvegarde. **Nouvelle partie** ouvre le monde en pause sur la fiche de Kael. Toucher **Illumination**, puis **Charger et confier les projets**. Attendre la proposition et toucher **Jouer à ×1**. Le bouton **Fiche de Kael** rouvre **Conscience**. La rubrique **Du projet au résultat** indique le premier geste et le bilan.

Dans une partie ordinaire, ouvrir la fiche d’un illuminé et choisir **Conscience**. **Charger et observer** permet de comparer les avis sans changer les gestes. Le téléchargement facultatif représente jusqu’à 155 Mo, avec les poids, le vocabulaire et le moteur WebAssembly. Le [modèle quantifié](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct/tree/12fd25f77366fa6b3b4b768ec3050bf629380bac) s’exécute dans un Worker sur l’appareil. Les fichiers vérifiés sont mis en cache. Fermer la fiche laisse la session active. Masquer la page ou recharger la partie l’arrête. Supprimer le modèle conserve les souvenirs.

## Ce qui peut changer un choix

- Le cerveau local présente deux projets admissibles. SmolLM2 évalue chacun à partir des besoins actuels, de ce que l’humain sait de l’eau et de la nourriture, des contraintes du projet et de ses souvenirs. Le soutien relatif aux réponses « Good » et « Bad » sert de note. Cette note ne mesure pas la probabilité de réussir.
- Chaque note pèse 75 % et la valeur personnelle du projet, ramenée entre 0 et 1, pèse 25 %. Un écart inférieur à 0,02 laisse la décision locale en place. Le modèle peut être interrogé une fois toutes les dix secondes simulées. Un avis de plus de huit secondes simulées expire. Aucun calcul ne bloque le temps du monde. Une question préparée en pause n’engage aucun geste.
- L’humain retient ses huit derniers arbitrages et une leçon par type de projet. Le suivi s’arrête au plus tard au bout de huit secondes simulées. Un résultat achevé vise +1, un progrès +0,35 et un revers −0,75. La leçon se rapproche de 40 % de l’écart à cette cible. Les interruptions et les effets non confirmés laissent la valeur intacte.
- Après trois secondes de sommeil ininterrompu, une leçon récente admissible peut parcourir 20 % de l’écart restant, une seule fois par épisode. Par exemple, un premier revers fait passer la valeur de 0 à −0,30 puis à −0,39 après révision, toujours pour une seule tentative. Ce sont des paramètres de jeu. L’inspiration scientifique et les mécanismes antérieurs figurent dans le [plan du cerveau](PLAN_CERVEAU.md).

## Vérifications

Dans la situation de la carte 4115 à six secondes, le test fait varier uniquement le souvenir de l’outillage. Un historique favorable mène à l’outil et un revers avec un bilan négatif mène à l’abri. Inverser les deux options conserve la note de chacune. Le test utilise les fichiers réels et des souvenirs contrôlés. Il établit la sensibilité de la décision à l’expérience.

Sur la carte 2403 en démarrant à l’arrêt, le cerveau local choisirait l’outillage. SmolLM2 choisit la cabane. Kael prélève une fibre et livre ses 90 g à la couverture du chantier au bout de sept secondes. La [fiche de Kael après la livraison](docs/kael-chantier-2403.png) montre ce progrès. La cabane reste inachevée à cet instant.

Sur les [douze paires de parties](docs/pilotage-12-iles.jsonl) de 60 secondes simulées, cartes 2401 à 2412, le délai de réponse est fixé à deux secondes simulées pour rendre les décisions comparables. Les deux mondes de chaque paire partent du même état. Le champ `ms` mesure la durée du calcul sur la machine de test.

| Critère | Résultat |
| --- | ---: |
| Comparaisons ouvertes | 16 |
| Avec au moins un souvenir | 5 |
| Décisions appliquées | 10 |
| Dont choix différents du cerveau local à l’exécution | 8 |
| Avis écartés après changement de situation | 4 |
| Abstentions | 2 |
| Bilans des décisions appliquées | 4 projets aboutis, 6 progrès |
| Illuminés encore en vie après 60 secondes | 11 sur 12 dans chaque mode |

Le parcours de la carte 2403 a été vérifié dans Chromium en format mobile, téléchargement compris, jusqu’à la reprise de la partie hors ligne. WebKit a été vérifié jusqu’à la demande de consentement. Les essais ont été effectués sur ordinateur.

Cet essai établit que le modèle change des gestes. La durée et l’effectif ne permettent pas de conclure à un gain de survie. Le délai fixe ne prédit pas la vitesse d’un téléphone.

## Reproduire les mesures

Avec Node 24 et les trois fichiers `tokenizer.json`, `tokenizer_config.json` et `onnx/model_int8.onnx` de la révision indiquée, dans un répertoire extérieur au dépôt, exécuter les commandes suivantes.

```sh
npm ci
SMOL_ASSETS=../SmolLM2 npm test
node scripts/compare-control.mjs ../SmolLM2 2401 12 60 2
npm run build
npm run preview
```

Dans un autre terminal, avec Chromium installé pour Playwright, `node scripts/check-control.mjs` vérifie le parcours jusqu’au consentement. Avec `SMOL_DOWNLOAD=1`, le test poursuit jusqu’au téléchargement, au chantier et à la reprise hors ligne de la partie. Les tests ordinaires sans ces variables ne téléchargent aucun modèle.

### Installation sur une préversion protégée

En 0.23.0, l’installation omettait la session de partage lors de la demande du moteur WebAssembly. Vercel redirigeait cette requête vers la connexion. En 0.23.1, seul le moteur servi par le site du jeu peut utiliser sa session. Les fichiers externes restent chargés sans cookies ni référent. Le contrôle de taille et d’empreinte s’applique aussi aux fichiers déjà en cache.

Une coupure réseau au début du transfert peut déclencher une seconde tentative après 750 ms. Cette reprise automatique est limitée aux 2,5 premiers Mo de chaque fichier. Si une erreur persiste, la fiche précise le fichier concerné. Le prochain chargement réutilise les fichiers complets et vérifiés.

Pour vérifier une préversion, fournir son lien de partage valide dans la variable d’environnement temporaire `SMOL_PREVIEW_URL` et exécuter `BROWSER=webkit SMOL_DOWNLOAD=1 node scripts/check-control.mjs`. Ne pas enregistrer le lien dans le dépôt. Un test limité à l’ouverture de la fiche ne détecte pas un refus d’accès au moteur.
