import {
  BookOpenText, ChartNoAxesCombined, Circle, CircleAlert, CircleHelp, CloudRain, CloudSun, Compass, Dna, Droplet, Eye, Feather, Fingerprint, Flame, Focus,
  FolderOpen, Hand, Heart, Hexagon, House, Keyboard, Layers3, Link2, Map, MapPin, Pause,
  Plus, Save, ScanEye, Shield, ShoppingBasket, Sparkle, Sparkles, UsersRound, Wheat, Zap, type LucideIcon,
} from 'lucide-react'
import type { MapPower } from '../engine/godPowers'
import { HYDRATION } from '../engine/constants'
import { mapPowerTools } from './GodDock'
import { mapBiomes, mapEntities, mapWaters } from './MapLegend'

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
  inspect: 'Touchez un humain pour ouvrir sa fiche. Un anneau cyan marque ses pieds.',
  spawn_human: 'Faites apparaître un adulte aux traits tirés au hasard. Il commence sans savoirs ni souvenirs.',
  spawn_prey: 'Faites apparaître un lapin ou un cerf. Observez sa réaction quand un humain ou un loup approche.',
  spawn_predator: 'Placez un loup près d’une proie ou d’un humain pour observer une poursuite.',
  spawn_food: 'Faites pousser un buisson de baies ambre mûres à l’endroit touché.',
  spawn_spring: 'Touchez la terre ferme pour y faire jaillir de l’eau douce. Un humain qui boit à cette nouvelle source peut en mémoriser l’emplacement.',
  smite: 'Touchez une entité visible pour la foudroyer, ou visez le terrain. L’éclair frappe aussi l’eau. Sur l’herbe, les arbres ou un buisson, il peut déclencher un incendie.',
} satisfies Record<MapPower, string>

const biomeTips = {
  'Eau profonde': 'L’océan profond sépare les trois îles et empêche toute traversée à pied. La navigation en bateau est prévue en V2.',
  'Eau peu profonde': 'Les humains peuvent avancer dans cette frange d’eau près du rivage.',
  Plage: 'Le sable clair dessine le bord de chaque île.',
  Prairie: 'Les zones d’herbe dégagées laissent bien voir les déplacements.',
  Forêt: 'Les groupes d’arbres signalent les zones boisées.',
  Rochers: 'Les crêtes grises marquent les reliefs rocheux.',
} satisfies Record<typeof mapBiomes[number][0], string>

const entityTips = {
  Humain: 'Repérez la silhouette à tunique claire. Inspectez-la pour suivre ce qu’elle apprend.',
  Proie: 'Par instinct, lapins et cerfs broutent et fuient les menaces. Une chasse humaine réussie réduit la faim de 60 points.',
  Prédateur: 'Le loup poursuit instinctivement les proies et les humains. Une morsure fait perdre 25 points de santé.',
  'Baie ambre': 'Une baie mûre réduit la faim de 35 points et rend 10 points d’énergie. Après la cueillette, les fruits repoussent sur le buisson.',
  'Baie pourpre': 'Une baie pourpre fait perdre 30 points de santé et ralentit temporairement la marche.',
  Dépouille: 'Les humains et les animaux morts restent au sol. Leur dépouille fraîche se décompose, puis les os apparaissent et finissent par disparaître. Le froid ralentit ce processus. Il suit le temps simulé et s’arrête en pause.',
} satisfies Record<typeof mapEntities[number]['title'], string>

const waterTips = {
  'Source d’eau douce': `L’eau jaillit en un point. Une gorgée d’eau douce réduit la soif de ${HYDRATION.freshRelief} points, dans la limite de la jauge.`,
  'Lac d’eau douce': 'La rive du lac donne accès à l’eau douce. Un humain peut se souvenir de ce lieu après y avoir bu.',
  'Rivière d’eau douce': 'Les humains peuvent traverser ce cours d’eau peu profond et boire sur ses rives.',
  'Mer salée': `Boire de l’eau de mer augmente la soif de ${HYDRATION.saltLoad} points et peut blesser un humain déjà déshydraté.`,
} satisfies Record<typeof mapWaters[number]['title'], string>

export const guideSections: readonly GuideSection[] = [
  {
    id: 'pouvoirs', label: 'Pouvoirs', icon: Zap,
    intro: 'Choisissez un pouvoir puis touchez sa cible. Sur chacune des trois îles, visez la terre ferme pour placer un humain, une proie, un prédateur, un buisson de baies ou une source.',
    groups: [
      {
        title: 'Agir sur la carte',
        items: mapPowerTools.map(({ power, icon, label }) => ({ power, icon, label, text: powerTips[power] })),
      },
      {
        title: 'Agir depuis une fiche',
        items: [{
          label: 'Enseigner', icon: Sparkles, color: '#fbbf49',
          text: 'Dans la fiche, choisissez Enseigner, puis les baies ambre, les baies pourpres, les proies ou les loups. Transmettre porte sa confiance à 100 %. Cet humain peut aussi découvrir les quatre savoirs par expérience ou les apprendre d’un autre habitant.',
        }],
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
        title: 'Reconnaître les eaux',
        items: mapWaters.map(({ title, color, icon }) => ({ label: title, color, icon, text: waterTips[title] })),
      },
      {
        title: 'Entités',
        items: mapEntities.map(({ title, color, icon }) => ({ label: title, color, icon, text: entityTips[title] })),
      },
      {
        title: 'Naviguer',
        items: [
          { label: 'Au doigt ou à la souris', icon: Hand, text: 'Glissez pour déplacer la carte. Pincez avec deux doigts ou tournez la molette pour zoomer autour du point visé.' },
          { label: 'Zoom + et −', icon: Plus, text: 'Utilisez + et − pour changer d’échelle. Le pourcentage indique le zoom actuel.' },
          { label: 'Orientation et distances', icon: Compass, text: 'Le N de la rose des vents indique le nord. Sur grand écran, la barre graduée mesure les distances en tuiles.' },
          { label: 'Recentrer', icon: Focus, text: 'Touchez le viseur pour retrouver les trois îles. Au clavier, utilisez la touche Début.' },
          { label: 'Au clavier', icon: Keyboard, text: 'Appuyez sur Tab jusqu’à la carte. Les flèches la déplacent et Maj + flèche affine la visée. Entrée ou Espace agit au centre. Les touches + et − règlent le zoom.' },
          { label: 'Calques', icon: Layers3, text: 'Activez Habitants et ressources pour inspecter un humain ou foudroyer une entité. Si ce calque est masqué, la foudre vise uniquement le terrain.' },
        ],
      },
    ],
  },
  {
    id: 'observer', label: 'Observer', icon: ScanEye,
    intro: 'Ouvrez la fiche d’un humain avant et après une rencontre. Son journal permet de relier une expérience aux changements dans ses savoirs.',
    groups: [
      {
        title: 'Lire la fiche individuelle',
        items: [
          { label: 'Santé', icon: Heart, color: '#9dcc9b', text: 'Le cœur indique les points de vie. Une morsure ou des baies toxiques les font baisser. À zéro, l’humain meurt.' },
          { label: 'Faim', icon: Wheat, color: '#e3b96d', text: 'L’épi indique la faim. Elle augmente avec le temps. À 100, l’humain commence à perdre de la santé.' },
          { label: 'Soif', icon: Droplet, color: '#8bdfcd', text: 'La soif monte avec le temps et plus vite par forte chaleur. À 100, la déshydratation abîme la santé. Chaque humain découvre en buvant les effets de l’eau douce et de l’eau salée.' },
          { label: 'Énergie', icon: Zap, color: '#7dc8dc', text: 'L’éclair bleu indique les forces restantes. Agir coûte de l’énergie et dormir en redonne.' },
          { label: 'Panier et cueillette', icon: ShoppingBasket, text: 'En forêt, un humain peut essayer de tresser un panier. Sa fiche indique ce qu’il sait de la vannerie et la baie qu’il transporte. Une portion agit sur sa faim ou sa santé quand il la mange.' },
          { label: 'Protection d’écorce', icon: Shield, text: 'En forêt, un humain peut essayer de fabriquer une protection d’écorce. Une fois portée, elle arrête une morsure de loup puis se brise. Les humains peuvent se transmettre cette technique comme la vannerie.' },
          { label: 'Savoirs', icon: Eye, text: 'La valeur indique si cet humain juge une entité bénéfique ou dangereuse. La confiance indique à quel point il se fie à ce jugement.' },
          { label: 'ADN', icon: Dna, text: 'Comparez vitesse, curiosité, prudence, force et sociabilité. Un enfant hérite des traits de ses parents avec de petites mutations et commence avec une mémoire vierge.' },
          { label: 'Mémoire', icon: MapPin, text: 'Retrouvez jusqu’à douze lieux où cet humain a trouvé à manger, bu de l’eau douce ou rencontré un danger. La force d’un souvenir diminue avec le temps.' },
          { label: 'Journal individuel', icon: Feather, text: 'Lisez les dix dernières entrées de cet humain pour distinguer une découverte personnelle, un échange ou une révélation.' },
        ],
      },
      {
        title: 'Signaux sur la carte',
        items: [
          { label: 'Micro-icônes', icon: Sparkles, text: 'Activez les micro-icônes dans la barre du haut pour voir les signaux pendant 1,5 seconde.' },
          { label: 'Découverte', icon: Sparkle, color: '#38bdf8', symbol: 'discovery', text: 'Une étoile cyan apparaît quand un humain découvre quelque chose par expérience.' },
          { label: 'Transmission', icon: Link2, color: '#7dd3fc', symbol: 'transmission', text: 'Un point suit un lien bleu clair du donneur au receveur. Un savoir ou un lieu vient d’être partagé.' },
          { label: 'Danger', icon: CircleAlert, color: '#ff7670', symbol: 'danger', text: 'Un point d’exclamation rouge signale une blessure, par exemple après une morsure ou des baies toxiques.' },
          { label: 'Révélation', icon: Circle, color: '#fbbf49', symbol: 'teaching', text: 'Un halo doré entoure l’humain qui vient de recevoir votre enseignement.' },
        ],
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
          { label: 'Pause, ×1, ×3 et ×10', icon: Pause, text: 'Accélérez pour observer plusieurs générations. En pause, le temps s’arrête et les pouvoirs divins restent disponibles.' },
          { label: 'Saisons et température', icon: CloudSun, text: 'Sous le titre du jeu, lisez la saison et la température de l’air en degrés Celsius. Printemps, été, automne et hiver se succèdent au rythme du temps simulé.' },
          { label: 'Commander la météo', icon: CloudRain, text: 'Touchez le bandeau météo sous le titre pour faire tomber la pluie ou la neige selon la température, arrêter les précipitations ou rétablir la météo naturelle. Le pourcentage indique l’humidité moyenne du sol, qui sèche progressivement par temps clair.' },
          { label: 'Incendies', icon: Flame, text: 'Un feu peut gagner la végétation voisine et blesser un humain qui reste dans les flammes. La pluie et la neige empêchent sa propagation et l’éteignent progressivement.' },
          { label: 'Journal de l’île', icon: BookOpenText, text: 'Touchez Journal pour lire les 120 événements les plus récents, datés selon le temps simulé. Filtrez les actions humaines, divines ou naturelles. Inspectez un humain vivant depuis une entrée qui le concerne.' },
          { label: 'Population', icon: UsersRound, text: 'Le nombre près des silhouettes indique combien d’humains vivent dans tout l’archipel.' },
          { label: 'Graine', icon: Fingerprint, text: 'Le numéro près de l’empreinte en bas de l’écran identifie la graine qui a servi à dessiner l’archipel.' },
          { label: 'Statistiques', icon: ChartNoAxesCombined, text: 'Comparez la génération maximale, l’ADN moyen et le nombre de détenteurs de chaque savoir. Consultez aussi les proies, les prédateurs et les plants mûrs.' },
        ],
      },
      {
        title: 'Quitter et reprendre',
        items: [
          { label: 'Sauvegarder', icon: Save, text: 'La partie est enregistrée automatiquement toutes les 30 secondes de jeu. Ouvrez Partie pour vérifier la date, sauvegarder tout de suite ou réessayer après une erreur.' },
          { label: 'Retour à l’accueil', icon: House, text: 'Choisissez Continuer pour reprendre. L’île rattrape le temps d’absence à la vitesse choisie. Mettez en pause avant de quitter pour suspendre cette progression.' },
          { label: 'Nouvelle partie', icon: Plus, text: 'Depuis Partie ou l’accueil, choisissez Nouvelle partie. Si une partie existe déjà, confirmez son remplacement pour recommencer.' },
          { label: 'Guide de jeu', icon: CircleHelp, text: 'Rouvrez ce guide depuis le point d’interrogation en haut de l’écran ou depuis la légende.' },
        ],
      },
    ],
  },
]
