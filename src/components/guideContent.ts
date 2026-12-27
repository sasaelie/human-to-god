import {
  BookOpenText, BrainCircuit, ChartNoAxesCombined, CircleHelp, CloudRain, CloudSun, Compass, Dna, Droplet, Droplets, Eye, Feather, Fingerprint, Flame, Focus,
  FolderOpen, GitFork, Hand, Heart, Hexagon, House, Keyboard, Layers3, Map, MapPin, MessageCircle, Moon, Pause, PawPrint, Sprout, Trees,
  Plus, Save, ScanEye, Shield, ShoppingBasket, Sparkles, Thermometer, UsersRound, Wheat, Zap, type LucideIcon,
} from 'lucide-react'
import type { MapPower } from '../engine/godPowers'
import { fauna } from '../engine/fauna'
import { animalSpecies } from '../types/simulation'
import { HYDRATION, RESOURCES, WILDLIFE } from '../engine/constants'
import { mapPowerTools } from './GodDock'
import { mapBiomes, mapEntities, mapGroundStates, mapLandmarks, mapMaterials, mapSensorySigns, mapSignals, mapWaters } from './MapLegend'

export type GuideSectionId = 'pouvoirs' | 'carte' | 'observer' | 'partie'

export interface GuideItem {
  label: string
  text: string
  icon: LucideIcon
  color?: string
  symbol?: 'biome' | 'discovery' | 'transmission' | 'danger' | 'teaching'
  power?: MapPower
}

export interface GuideSection {
  id: GuideSectionId
  label: string
  icon: LucideIcon
  intro: string
  groups: readonly { title: string; items: readonly GuideItem[] }[]
}

const powerTips = {
  inspect: 'Touchez un humain pour garder ses jauges à gauche de la carte. Ouvrez Fiche ou retouchez la personne pour consulter son journal. La croix ou un toucher sur un terrain vide termine la sélection. Touchez un animal, un objet ou un lieu pour ouvrir sa fiche. Touchez la voûte d’une grotte pour voir ses occupants et les provisions déposées.',
  move_object: 'Dans Terrain, choisissez Déplacer un objet. Touchez un objet au sol ou une dépouille animale fraîche pour en prélever une portion de viande. Touchez ensuite le lieu du dépôt. Deux pierres à feu et une branche sèche réunies au sol peuvent allumer un foyer.',
  spawn_human: 'Faites apparaître un adulte aux traits tirés au hasard. Il commence sans savoirs ni souvenirs.',
  spawn_prey: 'Choisissez un lapin, un cerf, un bouquetin ou un castor avec Espèce à placer. Touchez ensuite le sol de l’une des îles.',
  spawn_predator: 'Choisissez le loup ou le renard puis touchez la terre ferme. Le renard chasse les lapins et s’éloigne des humains.',
  spawn_food: 'Dans Flore, choisissez les baies ambre comestibles ou les baies pourpres toxiques, puis touchez la terre. Les humains découvrent leurs effets en les goûtant.',
  spawn_tree: 'Dans Flore, choisissez un chêne, un aulne ou un pin sylvestre, puis sa taille. Touchez une case libre de prairie ou de forêt intacte. La jeune pousse grandit au fil des années.',
  spawn_spring: 'Touchez la terre ferme pour y faire jaillir de l’eau douce. Un humain qui boit à cette nouvelle source peut en mémoriser l’emplacement.',
  smite: 'Dans Foudre, touchez pour frapper ou maintenez 1,5 s puis relâchez. À 100 %, l’onde gagne 50 % de dégâts et atteint 6 cases de rayon. Glissez, ajoutez un second doigt ou pressez Échap pour annuler. Au clavier, maintenez Espace. Charge du phénomène permet aussi de choisir 50 % ou 100 % en un seul toucher.',
  asteroid: 'Dans Foudre, choisissez Astéroïde. Touchez pour un petit impact ou maintenez 1,5 s puis relâchez. À 100 %, le souffle gagne 50 % de dégâts et atteint 15 cases de rayon. Sur terre, le cratère atteint alors 9 cases de rayon. En mer, un impact chargé à au moins 50 % peut soulever une vague. La chute reprend avec le temps de l’île.',
  tsunami: 'Dans Foudre, choisissez Tsunami. Touchez la mer pour une petite vague ou maintenez 1,5 s puis relâchez. À 100 %, la vague gagne 50 % de dégâts et peut parcourir 60 cases si le relief le permet. Après son retrait, la terre inondée reste humide et la neige a été emportée.',
  illuminate: 'Dans Humain, choisissez Illumination puis touchez la personne qui recevra le don.',
  spawn_dread: 'Dans Humain, choisissez Apparition inquiétante puis touchez son lieu d’apparition. Un humain qui aperçoit la silhouette à proximité peut ressentir de la frayeur. Consultez Mémoire dans sa fiche.',
  spawn_angel: 'Dans Humain, choisissez Ange. Touchez son lieu d’apparition, puis le lieu qu’il indiquera. Vous pouvez annuler entre les deux touches. Chaque humain décide de suivre ou d’ignorer le signe. Il doit pouvoir rejoindre le lieu et y faire une expérience pour juger le conseil.',
} satisfies Record<MapPower, string>

const biomeTips = {
  'Eau profonde': 'Une pirogue permet de traverser l’océan profond entre les trois îles. Le pilote embarque et débarque depuis une berge accessible.',
  'Eau peu profonde': 'Les humains peuvent avancer dans cette frange d’eau près du rivage. La traverser mouille leur corps, même par ciel clair.',
  Plage: 'Le sable clair dessine le bord de chaque île.',
  Prairie: 'Les zones d’herbe dégagées laissent bien voir les déplacements.',
  Forêt: 'Les groupes d’arbres signalent les zones boisées.',
  Rochers: 'Les crêtes grises marquent les reliefs rocheux.',
} satisfies Record<typeof mapBiomes[number][0], string>

const entityTips = {
  Ange: 'La silhouette claire aux ailes déployées reste au lieu d’apparition. Une flèche dorée montre la direction du signe. Inspectez-la pour retrouver les coordonnées du lieu indiqué et sa durée restante.',
  'Apparition inquiétante': 'La silhouette sombre au manteau pointu peut effrayer ceux qui la perçoivent. Inspectez-la pour voir combien de temps elle restera.',
  Humain: 'Les humains apparaissent sans vêtement. Une peau portée couvre le corps. La silhouette change avec l’âge biologique et les cheveux blanchissent en vieillissant.',
  Proie: `Lapins, cerfs, bouquetins et castors se nourrissent dans leurs habitats respectifs et fuient les menaces proches. Une chasse réussie rend à l’humain jusqu’à ${WILDLIFE.huntFood} points de nutrition.`,
  Prédateur: 'Un loup affamé peut poursuivre une proie ou un humain. Un Illuminé équipé d’un bâton de chasse peut tenter de chasser un loup. Une morsure peut coûter 25 points de santé. Le renard chasse le lapin et craint les humains.',
  'Baie ambre': `Une baie mûre rend jusqu’à ${RESOURCES.safeHungerRelief} points de nutrition et ${RESOURCES.safeEnergyGain} points d’énergie. Après la cueillette, les fruits repoussent sur le buisson.`,
  'Baie pourpre': `Une baie pourpre fait perdre ${RESOURCES.toxicDamage} points de santé et ralentit temporairement la marche.`,
  Dépouille: 'À sa mort, un humain ou un animal reste au sol. Sa dépouille se décompose jusqu’aux os. Le froid ralentit cette évolution et la pause l’arrête.',
  'Peau animale': 'Avant le stade des os, la fourrure brun clair près d’une dépouille animale indique une peau à prélever. Un habitant qui se couvre peut ressentir moins de froid et s’en souvenir ailleurs. Si la peau intercepte une morsure de loup, elle se déchire.',
  Ossements: 'La fiche d’un squelette indique le nombre d’os encore détachables. Chaque prélèvement réduit ce nombre. Les os détachés gardent leur origine.',
} satisfies Record<typeof mapEntities[number]['title'], string>

const waterTips = {
  'Source d’eau douce': `L’eau jaillit en un point. Une gorgée d’eau douce rend jusqu’à ${HYDRATION.freshRelief} points d’hydratation.`,
  'Lac d’eau douce': 'La rive du lac donne accès à l’eau douce. Un humain peut se souvenir de ce lieu après y avoir bu.',
  'Rivière d’eau douce': 'Un humain peut boire depuis la berge. S’il entre dans la rivière pour la traverser, son corps se mouille.',
  'Mer salée': `Boire de l’eau de mer coûte jusqu’à ${HYDRATION.saltLoad} points d’hydratation et peut blesser un humain déjà déshydraté.`,
} satisfies Record<typeof mapWaters[number]['title'], string>

export const guideSections: readonly GuideSection[] = [
  {
    id: 'pouvoirs', label: 'Pouvoirs', icon: Zap,
    intro: 'Choisissez un pouvoir puis touchez sa cible. Sur chacune des trois îles, visez la terre ferme pour placer un humain, une proie, un prédateur, un arbre, un buisson de baies ou une source.',
    groups: [
      {
        title: 'Agir sur la carte',
        items: mapPowerTools.map(({ power, icon, label }) => ({ power, icon, label, text: powerTips[power] })),
      },
      {
        title: 'Agir depuis une fiche',
        items: [
          { label: 'Illumination', icon: Sparkles, color: '#fbbf49', text: 'Dans la fiche d’un humain, touchez Illumination. Une seule révélation lui donne les savoirs de l’île et renforce ses capacités. Sa curiosité augmente sans modifier son ADN. Il peut comparer des lieux à explorer et tester des gestes avec les matières disponibles. Rouvrez Fiche pour découvrir Conscience, suivre ses projets et activer SmolLM2 si vous le souhaitez. Son halo doré persiste. Son corps garde l’âge qu’il avait lors du don pendant 200 ans, même si les années passent. Il reste exposé aux blessures et aux privations.' },
          { label: 'Connaissances révélées', icon: BookOpenText, text: 'L’humain illuminé reconnaît les aliments, l’eau potable, les dangers et les usages des matériaux. Il doit trouver les ressources, faire les gestes et évaluer leurs résultats. Les autres habitants peuvent apprendre de lui ou faire leurs propres découvertes.' },
        ],
      },
    ],
  },
  {
    id: 'carte', label: 'Carte', icon: Map,
    intro: 'Repérez un terrain par sa couleur ou un habitant par sa silhouette. Zoomez pour distinguer les baies ambre des baies pourpres.',
    groups: [
      {
        title: 'Biomes',
        items: mapBiomes.map(([label, color]) => ({ label, color, icon: Hexagon, symbol: 'biome', text: biomeTips[label] })),
      },
      {
        title: 'Grottes et foyers',
        items: mapLandmarks.map(({ title, color, icon, text }) => ({ label: title, color, icon, text })),
      },
      {
        title: 'Indices à observer',
        items: [
          ...mapSensorySigns.map(({title, icon, color, text}) => ({label: title, icon, color, text})),
          { label: 'Odeurs et vent', icon: Compass, text: 'Dans Météo, le vent indique où se dirigent les odeurs. Ouvrez le journal d’un cerf ou d’un renard pour voir les réactions qu’il a réellement eues.' },
          { label: 'Réactions au feu', icon: Flame, text: 'Touchez un animal et consultez son journal pour retrouver ses rencontres avec une flamme ou une torche. Une brûlure laisse un souvenir individuel.' },
        ],
      },
      {
        title: 'État du sol',
        items: mapGroundStates.map(({ title, color, text }) => ({ label: title, color, icon: Hexagon, symbol: 'biome', text })),
      },
      {
        title: 'Reconnaître les eaux',
        items: mapWaters.map(({ title, color, icon }) => ({ label: title, color, icon, text: waterTips[title] })),
      },
      {
        title: 'Entités',
        items: mapEntities.map(({ title, color, icon }) => ({ label: title, color, icon, text: entityTips[title] })),
      },
      {
        title: 'Espèces animales et habitats',
        items: animalSpecies.map(id => ({ label: fauna[id].label, icon: PawPrint, text: fauna[id].habitat + '. ' + fauna[id].description })),
      },
      {
        title: 'Objets et matières',
        items: mapMaterials.map(({ title, color, icon, text }) => ({ label: title, color, icon, text })),
      },
      {
        title: 'Naviguer',
        items: [
          { label: 'Au doigt ou à la souris', icon: Hand, text: 'Glissez pour déplacer la carte. Pincez avec deux doigts ou tournez la molette pour zoomer autour du point visé.' },
          { label: 'Zoom + et −', icon: Plus, text: 'Utilisez + et − pour changer d’échelle. Le zoom atteint 1 600 %. Si l’humain sélectionné est visible, les boutons gardent le zoom sur lui. Écartez deux doigts pour agrandir une autre zone.' },
          { label: 'Orientation et distances', icon: Compass, text: 'Le N de la rose des vents indique le nord. Sur grand écran, la barre graduée mesure les distances en tuiles.' },
          { label: 'Recentrer', icon: Focus, text: 'Touchez le viseur pour retrouver les trois îles. Au clavier, utilisez la touche Début.' },
          { label: 'Au clavier', icon: Keyboard, text: 'Appuyez sur Tab jusqu’à la carte. Les flèches la déplacent et Maj + flèche affine la visée. Entrée agit au centre. Maintenez puis relâchez Espace pour doser la charge de la foudre, d’un astéroïde ou d’un tsunami. Échap annule l’appui ou le premier point d’un ange. Les touches + et − règlent le zoom.' },
          { label: 'Calques', icon: Layers3, text: 'Habitants et ressources affiche aussi les cabanes, les pirogues et les objets au sol. Relief affiche les chênes, les aulnes et les pins sylvestres. Avec Inspecter, touchez une silhouette pour la sélectionner.' },
        ],
      },
    ],
  },
  {
    id: 'observer', label: 'Observer', icon: ScanEye,
    intro: 'Les quatre jauges humaines se lisent dans le même sens. Plus elles sont remplies, mieux l’humain se porte. Un triangle signale une réserve critique ou vide. Ouvrez sa fiche pour suivre les effets sur son corps et ses décisions.',
    groups: [
      {
        title: 'Lire la fiche individuelle',
        items: [
          { label: 'Santé', icon: Heart, color: '#9dcc9b', text: 'Le cœur indique les points de vie. Une morsure ou une privation prolongée peut faire baisser la santé. Un humain bien nourri, hydraté et à l’abri peut récupérer en dormant. À zéro de santé, il meurt.' },
          { label: 'Nutrition', icon: Wheat, color: '#e3b96d', text: 'L’épi indique la réserve de nourriture du corps. Quand elle baisse, la faim augmente. Le froid et les efforts la font baisser plus vite. Une fois la réserve vide, la santé diminue.' },
          { label: 'Hydratation', icon: Droplet, color: '#8bdfcd', text: 'La goutte indique la réserve d’eau du corps. La chaleur et les efforts accélèrent les pertes. À zéro, la déshydratation abîme la santé. Boire de l’eau douce remplit la jauge, boire de l’eau salée la vide davantage.' },
          { label: 'Énergie', icon: Zap, color: '#7dc8dc', text: 'L’éclair bleu indique les forces disponibles pour agir. Le sommeil rend de l’énergie. Les blessures, la faim et la soif intenses ralentissent la récupération et réduisent les capacités physiques.' },
          { label: 'Froid et chaleur', icon: Thermometer, text: 'Dans Climat, comparez la température de l’air sur place avec l’état du corps. Le froid ou la chaleur peuvent persister après un déplacement. Dans Mémoire, les lieux thermiques correspondent à un changement éprouvé par cet individu.' },
          { label: 'Corps mouillé', icon: Droplets, color: '#8bdfcd', text: 'Ce pourcentage mesure l’eau sur la peau. La pluie, la neige et la traversée d’un haut-fond ou d’une rivière le font monter sans étancher la soif. La neige mouille plus lentement que la pluie. Sur terre, par temps sec, la chaleur et le vent accélèrent le séchage.' },
          { label: 'Couvert des arbres', icon: Trees, text: 'Près du tronc d’un arbre adulte vivant, le feuillage atténue les précipitations et le vent. Le pourcentage de couvert diminue vers le bord du feuillage. Par temps frais, le sommeil rend moins d’énergie. Le vent et un corps mouillé accentuent cet effet.' },
          { label: 'Panier et cueillette', icon: ShoppingBasket, text: 'Avec une fibre végétale en main ou à portée, un humain peut essayer de tresser un panier. Sa fiche indique ce qu’il sait de la vannerie et la baie qu’il transporte. Quand il la mange, une baie ambre lui rend de la nutrition et de l’énergie, une baie pourpre nuit à sa santé.' },
          { label: 'Protection d’écorce', icon: Shield, text: 'Avec une branche en main ou à portée, un humain peut essayer de fabriquer une protection d’écorce. Une fois portée, elle arrête une morsure de loup puis se brise. Les humains peuvent se transmettre cette technique comme la vannerie.' },
          { label: 'Savoirs', icon: Eye, text: 'La valeur indique si cet humain juge un sujet bénéfique ou dangereux. La confiance indique à quel point il s’y fie. Les effets associés précisent quel besoin a été soulagé selon son expérience ou un témoignage. La maîtrise indique son habileté à produire un objet. Une révélation ou un conseil peut changer ses choix. Ses propres essais lui permettent de corriger un jugement.' },
          { label: 'Exploration', icon: MapPin, text: 'Un habitant explore les bords de sa carte personnelle. Un Illuminé peut s’aventurer plus loin même quand il connaît déjà des lieux pour boire et manger. Sa curiosité, ses réserves et les dangers perçus influencent son départ. Dans Fiche → Mémoire, ouvrez Ressources aperçues pour voir où et quand il a repéré une ressource. Filtrez les observations par famille.' },
          { label: 'Dernière décision', icon: ScanEye, text: 'Dans Fiche → Savoirs, comparez le geste choisi à son résultat. Sur un chantier, vous pouvez lire pourquoi un geste a échoué ou quelle quantité a été livrée. Une viande déposée près du feu reste crue tant que la chaleur ne l’a pas cuite. Chez un Illuminé, le journal garde ses six dernières décisions, consultables après sa mort.' },
          { label: 'Objets transportés', icon: Hand, text: 'Touchez Objets dans une fiche humaine pour inspecter les pièces transportées. Gestes et découvertes indique comment la personne a appris et sa confiance. Au sol, certains assemblages abritent de la pluie. Le couvert des objets apparaît dans la fiche d’un humain lorsqu’il en bénéficie.' },
          { label: 'Alertes et coopération', icon: UsersRound, text: 'Dans Mémoire, retrouvez où un loup a été aperçu et qui a donné l’alerte. L’onglet Famille montre la confiance acquise envers les témoins et les effets appris d’une action en groupe.' },
          { label: 'Croyance en la présence divine', icon: Sparkles, text: 'L’Illumination donne une conviction de 100 % en la présence divine. La fiche distingue l’expérience vécue d’un récit reçu. Lors d’une rencontre, le destinataire d’un témoignage reçoit 70 % de la conviction du témoin.' },
          { label: 'Filiation', icon: GitFork, text: 'La fiche d’un humain, d’un animal, d’un buisson ou d’un arbre donne sa génération, ses parents et ses descendants connus. Touchez le nom d’un parent ou d’un descendant pour ouvrir sa fiche.' },
          { label: 'Voir naître un enfant', icon: UsersRound, text: 'En pause, placez deux humains côte à côte sur la même prairie, puis passez à ×1. Les adultes créés par ce pouvoir commencent nourris et reposés. Vérifiez le sexe et la parenté dans leurs fiches Famille, puis observez si chacun choisit de rejoindre l’autre lorsque les conditions restent favorables. Ouvrez Journal de l’île → Naissances, puis Voir la fiche de l’enfant pour retrouver ses parents. Chez un adulte, l’onglet Famille indique les conditions de reproduction.' },
          { label: 'ADN', icon: Dna, text: 'Comparez vitesse, curiosité, prudence, force et sociabilité. Un enfant hérite de ces traits avec de petites mutations. Il commence sans savoirs ni souvenirs, et son réseau neuronal n’a encore rien appris.' },
          { label: 'Mémoire', icon: MapPin, text: 'Retrouvez jusqu’à douze lieux où cet humain a trouvé à manger, bu de l’eau douce ou rencontré un danger. La force d’un souvenir diminue avec le temps.' },
          { label: 'Conscience', icon: BrainCircuit, text: 'Rouvrez la fiche d’un illuminé pour voir son objectif, qui a retenu son dernier projet, le premier geste et le bilan différé. Une leçon peut être réévaluée en dormant. Les résultats restent propres à cette personne.' },
          { label: 'SmolLM2', icon: Compass, text: 'Dans Conscience, choisissez Charger et confier les projets pour laisser le modèle choisir entre deux projets réalisables. Charger et observer donne seulement son avis. La première installation utilise jusqu’à 155 Mo. Une fois prêt, fermez la fiche et jouez à ×1. Le cerveau local gère les urgences et reprend la main si la situation change. Un seul illuminé peut participer à la fois. Pour en changer, arrêtez la session. Revenir à l’accueil ou quitter l’application arrête le modèle. Effacer le modèle conserve la sauvegarde et les souvenirs.' },
          { label: 'Du choix au résultat', icon: Compass, text: 'Dans Fiche puis Mémoire, relisez les quatre dernières décisions. Chaque ligne distingue le souvenir ou l’indice disponible du résultat du geste. Quand un illuminé hésite entre deux projets, les deux possibilités y figurent.' },
          { label: 'Manque de sommeil', icon: Moon, text: 'Rester éveillé longtemps crée un besoin de sommeil, même si les repas ont rendu de l’énergie. Quand l’alerte apparaît, le repos passe devant les projets facultatifs. Un danger ou un besoin urgent peut réveiller l’habitant.' },
          { label: 'Apprentissage pendant le sommeil', icon: Moon, text: 'Après 3, 7 et 11 secondes simulées de sommeil continu, un humain peut réexaminer une expérience qu’il a vécue. Sa préférence peut évoluer. Ses jauges suivent les effets réels du repos. La pause arrête le décompte et le réveil l’interrompt.' },
          { label: 'Trajets', icon: MapPin, text: 'Chaque humain se rappelle les passages déjà essayés. À distance et risque similaires, un trajet qui lui a permis de boire ou de manger peut orienter son prochain choix. Il vérifie encore sur place. Une livraison réussie peut guider un prochain transport au même endroit pour la cabane, le foyer ou la pirogue.' },
          { label: 'Mémoire des expériences', icon: BookOpenText, text: 'Dans Mémoire, le court terme garde jusqu’à huit expériences pendant 24 secondes simulées. Le moyen terme en retient jusqu’à seize pendant 300 secondes pour les réutiliser. Les expériences vécues après l’Illumination peuvent rester en mémoire jusqu’à 48 et 600 secondes respectivement. Elles influencent davantage son apprentissage. À long terme, son réseau conserve ce qu’il en a appris. Même après l’oubli d’un repas, son effet peut orienter un prochain choix.' },
          { label: 'Apprendre par l’essai', icon: Sprout, text: 'Chaque humain a son propre réseau neuronal sur votre appareil. Ses couches relient les conditions d’un essai à son résultat, par exemple l’énergie gagnée après avoir dormi sous un arbre. Seuls les résultats vécus entraînent ce réseau. Un humain peut se tromper ou réessayer parmi les possibilités du jeu. Les gestes appris peuvent servir à fabriquer un objet et à retrouver un abri.' },
          { label: 'Journal individuel', icon: Feather, text: 'L’onglet Savoirs indique la peau que porte l’habitant. Son journal garde la trace de ses gestes, du soulagement ressenti et des choix guidés par ses souvenirs. Après un décès, le journal de l’île et la fiche familiale conservent la cause et les dernières entrées de la personne.' },
        ],
      },
      {
        title: 'Comprendre les paroles',
        items: [
          { label: 'Déchiffrer un mot', icon: MessageCircle, text: 'Ouvrez Paroles dans la fiche d’un humain. Lisez ses mots et observez ce qui s’est produit quand il les a employés. Choisissez Proposer un sens puis Vérifier mon hypothèse. Mon lexique conserve les mots compris pour les reconnaître ailleurs dans l’archipel.' },
          { label: 'Langue du joueur', icon: BookOpenText, text: 'L’Illumination donne aussi les mots français qui désignent l’eau, la nourriture, la douleur, le repos, une personne, le froid et la chaleur. Un Illuminé peut adresser un mot à un voisin éveillé, par exemple pour parler de l’eau quand il a soif. Ces mots peuvent circuler entre habitants et être utilisés dans les prières.' },
          { label: 'Répondre à une prière', icon: Sparkles, text: 'Le filtre Prières du journal de l’île permet d’ouvrir les paroles d’un croyant. Sa dernière prière exprime un besoin dans son vocabulaire. Répondez avec un mot qu’il connaît. Pour agir sur son environnement, utilisez vos pouvoirs sur la carte.' },
        ],
      },
      {
        title: 'Observer la faune',
        items: [
          { label: 'Fourrage sur cette case', icon: Sprout, text: 'La fiche d’un herbivore indique le stock de végétation de sa case et s’il peut y brouter. En broutant, il prélève du fourrage pour apaiser sa faim puis reconstituer ses réserves de reproduction. Les coordonnées changent quand il se déplace.' },
          { label: 'Eau, repos et abri', icon: Droplet, text: 'Dans la fiche d’un animal, consultez sa soif, son énergie et son stress thermique. Un score négatif indique un refroidissement, un score positif une surchauffe. Par instinct, l’animal peut boire de l’eau douce, se reposer ou chercher un abri. Sa fiche indique l’activité en cours.' },
          { label: 'Faim des animaux', icon: Wheat, text: 'Inspectez un animal pour voir sa faim. À 100, le temps passé sans nourriture lui coûte de la santé et peut entraîner sa mort. Les réserves de reproduction figurent dans la rubrique Reproduction.' },
          { label: 'Appétit du loup', icon: PawPrint, text: 'La fiche du loup indique sa faim. À partir de 55 sur 100, il peut chasser ou suivre l’appel d’un congénère. Un lapin capturé retire 35 points, un cerf ou une prise humaine mortelle en retire 75. Une morsure qui blesse sans tuer laisse le loup sur sa faim. Un adulte peut chercher du gibier plus tôt pour refaire ses réserves. Une portion de viande à portée peut aussi lui servir de repas.' },
          { label: 'Apprentissage des humains', icon: Eye, text: 'Les humains évaluent les proies et les prédateurs par groupe. Une morsure de loup peut leur apprendre à éviter aussi le renard.' },
          { label: 'Alertes et appels', icon: MessageCircle, text: 'Un lapin ou un cerf qui repère une menace alerte ses congénères proches. Un loup peut appeler les autres loups vers une proie repérée. La fiche de l’animal permet de retrouver ses derniers appels ou alertes.' },
          { label: 'Naissance d’un petit', icon: PawPrint, text: 'Inspectez un adulte. Dans Reproduction, lisez ses réserves, la population de son espèce sur l’île et ce qui retarde une naissance. Deux adultes compatibles doivent se rencontrer au calme, avec assez de nourriture et de place. Laissez le temps avancer et retrouvez le petit dans Journal de l’île → Naissances. Sa fiche mène à chacun de ses parents.' },
        ],
      },
      {
        title: 'Observer les plantes',
        items: [
          { label: 'Chênes, aulnes et pins', icon: Trees, text: 'Le chêne a une couronne arrondie, l’aulne une silhouette étroite et le pin des branches étagées. Inspectez l’arbre pour voir la largeur de sa couronne et sa réserve de branches. Au printemps, le pollen peut passer entre deux adultes de la même espèce. Si le sol s’y prête, une pousse apparaît près de l’arbre qui le reçoit.' },
          { label: 'Du tronc à la cabane', icon: Trees, text: 'Un habitant peut ramasser une branche tombée ou en détacher une à portée. Si son chantier manque de bois, un Illuminé peut prendre une pierre, en faire une hache puis abattre un arbre. Touchez le tronc couché pour voir ce qu’il reste à débiter. Chaque morceau détaché doit être ramassé et transporté jusqu’au chantier.' },
          { label: 'Buissons à baies', icon: Sprout, text: 'La fiche affiche la réserve de fibres du buisson. Un prélèvement la diminue. Deux buissons mûrs de la même espèce peuvent donner une graine. Elle germe au bout de 20 secondes simulées. La jeune pousse donne ses premiers fruits 60 secondes plus tard.' },
          { label: 'Signaux de stress', icon: MessageCircle, text: 'Dans cette simulation, un arbre touché par le feu ou un buisson dont les baies sont cueillies peut avertir un voisin de la même espèce. Le voisin suspend sa floraison pendant 18 secondes simulées. Sa fiche indique l’origine du signal.' },
        ],
      },
      {
        title: 'Signaux sur la carte',
        items: mapSignals,
      },
    ],
  },
  {
    id: 'partie', label: 'Partie', icon: FolderOpen,
    intro: 'Réglez le temps et consultez la population dans la barre du haut. Le menu Partie gère la sauvegarde sur cet appareil.',
    groups: [
      {
        title: 'Suivre l’île',
        items: [
          { label: 'Pause, ×1, ×3, ×10 et ×50', icon: Pause, text: 'Choisissez une vitesse pour laisser vivre l’île. À ×50, une journée de l’île dure 2,4 secondes réelles si votre appareil suit ce rythme. Pause suspend le temps et laisse les pouvoirs disponibles. Reprendre rétablit la vitesse précédente.' },
          { label: 'Calendrier', icon: Compass, text: 'Une journée dure 120 secondes simulées et une année compte 365 jours. Sous le titre, lisez les années écoulées, le jour de l’année et l’heure. L’île commence 2 500 000 ans avant le présent. Statistiques et le journal permettent de retrouver les dates de l’archipel.' },
          { label: 'Saisons et température', icon: CloudSun, text: 'Sous le titre du jeu, lisez la saison et la température de l’air en degrés Celsius. Printemps, été, automne et hiver se succèdent au rythme du temps simulé.' },
          { label: 'Commander la météo', icon: CloudRain, text: 'Touchez le bandeau météo sous le titre pour faire tomber la pluie ou la neige selon la température, arrêter les précipitations ou rétablir la météo naturelle. Le vent et l’humidité de l’air décrivent l’atmosphère. L’humidité régionale du sol est la moyenne des six types de terrain, répartis selon le relief et la forêt. La neige régionale maximale est la plus grande épaisseur parmi ces six types. Un tsunami peut mouiller une seule rive. Climat, dans la fiche d’un humain, donne les mesures au lieu où il se trouve et ce qu’il ressent.' },
          { label: 'Après une catastrophe', icon: Shield, text: 'Un humain qui survit à une blessure due à l’impact, à la vague ou à l’onde de foudre peut garder le souvenir du lieu dangereux. Retrouvez sa blessure dans son journal et le lieu dans Mémoire. Un témoin éloigné n’acquiert pas automatiquement cette expérience.' },
          { label: 'Incendies', icon: Flame, text: 'Un feu peut gagner la végétation voisine. Humains et animaux y perdent de la santé selon l’intensité et le temps de contact, même pendant leur fuite. La pluie et la neige empêchent sa propagation et l’éteignent progressivement.' },
          { label: 'Journal de l’île', icon: BookOpenText, text: 'Touchez Journal pour lire les 120 derniers événements de l’archipel. Les filtres distinguent les événements humains, divins ou naturels. Naissances regroupe les enfants et les petits des animaux encore mentionnés dans le journal. Depuis une naissance, ouvrez la fiche du petit pour retrouver ses parents.' },
          { label: 'Population', icon: UsersRound, text: 'Le nombre près des silhouettes indique combien d’humains vivent dans tout l’archipel.' },
          { label: 'Graine', icon: Fingerprint, text: 'Le numéro près de l’empreinte en bas de l’écran identifie la graine qui a servi à dessiner l’archipel.' },
          { label: 'Statistiques', icon: ChartNoAxesCombined, text: 'Détenteurs de savoirs compte les humains vivants ayant une connaissance de chaque sujet, dont les connaissances de survie et les techniques. Retrouvez aussi la génération maximale, l’ADN moyen et le nombre de proies, de prédateurs et de plants mûrs.' },
        ],
      },
      {
        title: 'Quitter et reprendre',
        items: [
          { label: 'Sauvegarder', icon: Save, text: 'La sauvegarde automatique se déclenche toutes les 30 secondes de temps réel au premier plan. Ouvrez Partie pour vérifier la date de la dernière sauvegarde sur cet appareil, enregistrer tout de suite ou réessayer après une erreur.' },
          { label: 'Continuer après une absence', icon: House, text: 'L’île se met en pause au retour à l’accueil, à la fermeture du jeu ou quand l’onglet passe en arrière-plan. Continuer ouvre la carte à l’instant sauvegardé. Touchez Reprendre pour relancer la vitesse précédente, ou choisissez une autre vitesse.' },
          { label: 'Anciennes sauvegardes', icon: House, text: 'La durée d’une ancienne absence est fixée à la première ouverture de la sauvegarde. Continuer propose alors deux choix. Reprendre en pause conserve l’île à l’instant sauvegardé. Rejouer l’ancienne absence simule cette période à la vitesse enregistrée, puis ouvre la carte en pause. Pendant le calcul, Jouer maintenant en pause conserve les événements déjà rejoués.' },
          { label: 'Nouvelle partie', icon: Plus, text: 'Sur l’accueil ou dans Partie, choisissez la date de départ de la nouvelle partie. La température, le vent et les précipitations annoncés correspondent au début de la simulation. Si une partie existe déjà, confirmez son remplacement pour recommencer.' },
          { label: 'Guide de jeu', icon: CircleHelp, text: 'Rouvrez ce guide depuis le point d’interrogation en haut de l’écran ou depuis la légende.' },
        ],
      },
    ],
  },
]
