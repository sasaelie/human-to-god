import { DamageSummary } from './DamageSummary'
import type { SmolPilot } from '../lab/pilot'
import { ConsciousnessPanel } from '../lab/SmolPanel'
import { projectLabel } from '../lab/choice'
import { humanSex } from '../engine/humanSex'
import { frightLevel } from '../engine/apparitionExperience'
import type { GuideResponse } from '../types/apparitionMemory'
import {
  useId, useLayoutEffect, useRef, useState,
  type KeyboardEvent, type ReactNode,
} from 'react'
import {
  Activity, Cherry, Droplet, Droplets, Eye, Feather, Fingerprint,
  Footprints, MapPin, MessageCircle, Moon, PawPrint, Rabbit,
  Shield, ShoppingBasket, Snowflake, Sparkles, Sprout, Sun, Thermometer, UsersRound, Waves, X, type LucideIcon,
} from 'lucide-react'
import type { GodResult } from '../engine/godPowers'
import { readTeachingKnowledge, teachingCatalog, teachingKinds, type TeachingKind } from '../engine/teaching'
import { effectiveCuriosity } from '../engine/brain/cognition'
import { evidenceLabels, traceResult } from '../engine/brain/decisionTrace'
import { memoryWindows, neuralMemoryCounts } from '../engine/brain/neuralMemory'
import { gestureLabels } from '../engine/brain/materialLearning'
import { implementNames, isImplementKind } from '../engine/implementUse'
import { recent, SIGHTING_SECONDS, WARNING_SECONDS } from '../engine/brain/collectiveChoice'
import type { MaterialAction } from '../types/materials'
import type { NeuralKind, SleepMemory } from '../types/neural'
import { sleepThresholds } from '../engine/brain/sleepLearning'
import { biologicalAge, effectiveStrength, ILLUMINATION_YEARS } from '../engine/humanLife'
import { PHYSIOLOGY } from '../engine/constants'
import { THERMAL_STRAIN_DAMAGE, vitalAlerts } from '../engine/vitals'
import { animalNames, type FamilyDetails } from '../engine/family'
import { formatIslandDate, formatIslandDuration } from './worldDate'
import { ObservedResources } from './ObservedResources'
import { HumanVitals, readGauges } from './HumanVitals'
import { FamilyPanel } from './FamilyPanel'
import { formatIndividualAge } from './formatIndividualAge'
import { SpeechPanel, type Speak } from './SpeechPanel'
import { HumanObjects, type CarriedSummary } from './MaterialInspector'
import type { DNA, Human, Knowledge, KnowledgeKind, SpatialMemory, World } from '../types/simulation'
import './observation.css'

const decimal = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const coordinate = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const percent = (value: number) => `${Math.round(value * 100)} %`
const traits = [
  { key: 'speed', name: 'Vitesse', icon: Footprints },
  { key: 'curiosity', name: 'Curiosité', icon: Eye },
  { key: 'caution', name: 'Prudence', icon: Shield },
  { key: 'strength', name: 'Force', icon: Activity },
  { key: 'sociability', name: 'Sociabilité', icon: MessageCircle },
] as const satisfies readonly { key: keyof DNA; name: string; icon: LucideIcon }[]

const teachingAppearance = {
  berry_safe: { icon: Cherry, colour: '#f3b951' },
  berry_toxic: { icon: Cherry, colour: '#c59be5' },
  prey: { icon: Rabbit, colour: '#d8d5c3' },
  predator: { icon: PawPrint, colour: '#ea9e88' },
  fresh_water: { icon: Droplet, colour: '#8bdfcd' },
  salt_water: { icon: Waves, colour: '#91b5d3' },
  rest: { icon: Moon, colour: '#abc5cf' },
  basket: { icon: ShoppingBasket, colour: '#d4b87b' },
  barkGuard: { icon: Shield, colour: '#c6bd92' },
  hide: { icon: PawPrint, colour: '#c6ad90' },
} satisfies Record<TeachingKind, { icon: LucideIcon; colour: string }>

export function describeTopic(kind: TeachingKind) {
  return { name: teachingCatalog[kind].name, ...teachingAppearance[kind] }
}

export const knowledgeTopics = {
  berry_safe: describeTopic('berry_safe'),
  berry_toxic: describeTopic('berry_toxic'),
  prey: describeTopic('prey'),
  predator: describeTopic('predator'),
  human: { name: 'Humains', icon: UsersRound, colour: '#f2dfac' },
} satisfies Record<KnowledgeKind, { name: string; icon: LucideIcon; colour: string }>
export const topicKeys = Object.keys(knowledgeTopics) as KnowledgeKind[]
export const waterTopics = [
  { key: 'fresh_water', ...describeTopic('fresh_water') },
  { key: 'salt_water', ...describeTopic('salt_water') },
] as const
const memoryTopics = {
  coldRelief: { name: 'Froid atténué', icon: Snowflake, colour: '#a9dbde' },
  coldStress: { name: 'Froid accentué', icon: Snowflake, colour: '#99bde2' },
  heatRelief: { name: 'Chaleur atténuée', icon: Sun, colour: '#ecce85' },
  heatStress: { name: 'Chaleur accentuée', icon: Sun, colour: '#e5a078' },
  food: { name: 'Nourriture', icon: Sprout, colour: '#a8c99b' },
  ingestionRisk: { name: 'Ingestion nocive à cet endroit', icon: Cherry, colour: '#c59be5' },
  danger: { name: 'Danger', icon: Shield, colour: '#e9a08d' },
  water: { name: 'Point d’eau', icon: Droplet, colour: '#8bdfcd' },
} satisfies Record<SpatialMemory['kind'], { name: string; icon: LucideIcon; colour: string }>

interface DialogProps {
  variant: 'inspector' | 'stats' | 'island-journal' | 'weather'
  profile?: 'human' | 'illuminated'
  titleId: string
  onClose(): void
  children: ReactNode
}

export function ObservationDialog({ variant, profile, titleId, onClose, children }: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body && opener !== document.documentElement) {
        opener.focus({ preventScroll: true })
      } else {
        const trigger = variant === 'island-journal' ? 'island-journal-trigger' : variant === 'weather' ? 'weather-trigger' : null
        if (trigger) document.getElementById(trigger)?.focus({ preventScroll: true })
      }
    }
  }, [variant])

  return (
    <dialog
      ref={dialogRef}
      data-profile={profile}
      className={`obs-dialog obs-${variant}`}
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => {
        if (event.target !== event.currentTarget) return
        const rect = event.currentTarget.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose()
      }}
    >
      {children}
    </dialog>
  )
}

export function CloseObservation({ onClose }: { onClose(): void }) {
  return <button type="button" className="obs-close" aria-label="Fermer" onClick={onClose}><X size={19} /></button>
}

export function TraitProfile({ dna }: { dna: DNA }) {
  return (
    <dl className="obs-traits">
      {traits.map(({ key, name, icon: Icon }) => (
        <div key={key}>
          <dt><Icon aria-hidden="true" size={16} />{name}</dt>
          <dd>
            <span className="obs-track" aria-hidden="true"><i style={{ width: `${dna[key] * 100}%` }} /></span>
            <span className="obs-number">{decimal.format(dna[key])}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

const experiencedBenefits = [
  ['hungerRelief', 'nutrition améliorée'], ['thirstRelief', 'hydratation améliorée'],
  ['energyRelief', 'énergie retrouvée'], ['healthRelief', 'santé améliorée'],
] as const

function KnowledgeRow({ name, icon: Icon, colour, entry }: {
  name: string; icon: LucideIcon; colour: string; entry: Knowledge
}) {
  const score = Math.abs(entry.value) < 0.005 ? 0 : entry.value
  const benefits = experiencedBenefits.filter(([key]) => (entry[key] ?? 0) >= 0.01).map(([, label]) => label)
  return (
    <tr>
      <th scope="row"><span><Icon size={16} color={colour} aria-hidden="true" />{name}</span>
        {benefits.length > 0 && <small>Effets associés · {benefits.join(', ')}</small>}
        {entry.fluency !== undefined && <small>Maîtrise du geste · {percent(entry.fluency)}</small>}
      </th>
      <td className={score > 0 ? 'obs-positive' : score < 0 ? 'obs-negative' : ''}>
        {score > 0 ? '+' : ''}{decimal.format(score)}
      </td>
      <td>{percent(entry.confidence)}</td>
    </tr>
  )
}

function KnowledgePanel({ human, at }: { human: Human; at: number }) {
  const berry = human.basket?.berry
  const contents = berry === 'berry_safe' ? '1 portion · baie ambrée' : '1 portion · baie pourpre'
  const { belief } = human
  const objective = human.illuminatedAtAge === undefined ? undefined : human.illuminationMind?.thought
  let conviction = 'Aucune'
  let origin = ''
  if (belief) {
    conviction = belief.confidence > 0 && belief.confidence < 0.01 ? '< 1 %' : percent(belief.confidence)
    if (belief.source === 'revelation') origin = 'Révélation directe'
    else if (belief.fromName) origin = /^[aeiouyàâäéèêëîïôöùûüœ]/iu.test(belief.fromName)
      ? `Témoignage d’${belief.fromName}` : `Témoignage de ${belief.fromName}`
    else origin = 'Témoignage'
  }
  return (
    <>
      {objective && <section className="obs-thought">
        <h3>Objectif actuel</h3><p>{objective}</p>
      </section>}
      {(!objective || (human.thought && human.thought.text !== objective)) && <section className="obs-thought">
        <h3>Dernière décision</h3>
        {human.thought ? <><p>{human.thought.text}</p>
          <small>Il y a {coordinate.format(Math.max(0, at - human.thought.at))} s simulées.</small></> :
          <p>En attente de sa première décision observée.</p>}
      </section>}
      <section className="natural-details" aria-label="Vêtement">
        <dl><div><dt>Peau portée</dt><dd>{human.hide ? animalNames[human.hide] : 'Aucune'}</dd></div></dl>
        {human.illuminatedAtAge !== undefined && <p><strong>Savoir révélé.</strong> Une peau portée peut atténuer le froid.</p>}
        {human.hideWarmth && human.hideWarmth.confidence > 0 && human.hideWarmth.value > 0 &&
          <p><strong>Expérience vécue.</strong> A ressenti moins de froid après avoir mis une peau. Confiance dans ce souvenir · {percent(human.hideWarmth.confidence)}.</p>}
      </section>
      {(human.sawMeatCook || human.mealKnowledge) && <section className="natural-details">
        <h3>Cuisson</h3>
        {human.sawMeatCook && <p>A vu la viande cuire près d’un feu.</p>}
        {human.mealKnowledge?.raw && <p>A goûté de la viande crue. Confiance dans ce souvenir · {percent(human.mealKnowledge.raw.confidence)}.</p>}
        {human.mealKnowledge?.cooked && <p>A goûté de la viande cuite. Confiance dans ce souvenir · {percent(human.mealKnowledge.cooked.confidence)}.</p>}
      </section>}
      {human.illuminatedAtAge !== undefined && <section className="natural-details">
        <h3>Illumination</h3>
        <p>Curiosité actuelle · <strong>{percent(effectiveCuriosity(human.dna, true))}</strong> (ADN · {percent(human.dna.curiosity)}).</p>
        <p>Les nouvelles expériences pèsent davantage dans son apprentissage. Quand ses besoins sont couverts, cet humain peut essayer un geste inédit avec des matériaux à portée.</p>
        <p>Don reçu à {formatIndividualAge(human.illuminatedAtAge)}. Âge du corps · {formatIndividualAge(biologicalAge(human))}.</p>
        <p>{human.age < human.illuminatedAtAge + ILLUMINATION_YEARS
          ? `Son corps recommencera à vieillir à ${formatIndividualAge(human.illuminatedAtAge + ILLUMINATION_YEARS)}.`
          : 'Les 200 ans de sursis sont écoulés. Son corps vieillit de nouveau.'}</p>
        <details><summary>Connaissances de la nature</summary>
          <p>Les baies ambrées apaisent la faim et redonnent de l’énergie. Une proie capturée nourrit. À portion égale, la viande cuite rassasie davantage et rend plus d’énergie. L’eau douce apaise la soif.</p>
          <p>Un feu proche réchauffe le corps. Le froid, le vent et la peau mouillée changent ses besoins. Un couvert soutenu au-dessus du sol réduit l’exposition à la pluie.</p>
          <p>Un bassin qui s’évapore peut laisser des cristaux de sel. L’eau apportée par la pluie peut les dissoudre. Du bois assez sec, maintenu au contact du feu, peut devenir du charbon.</p>
          <p>La masse, la dureté et la souplesse des pièces déterminent les gestes possibles. L’onglet Objets indique les effets que cette personne prévoit avec les matériaux à sa portée.</p>
        </details>
      </section>}
      <table className="obs-knowledge">
        <caption className="obs-sr-only">Connaissances de {human.name}, de −1 à +1, et confiance</caption>
        <thead><tr><th scope="col">Sujet</th><th scope="col">Valeur</th><th scope="col">Confiance</th></tr></thead>
        <tbody>
          {teachingKinds.map(kind => <KnowledgeRow key={kind} {...describeTopic(kind)} entry={readTeachingKnowledge(human, kind)} />)}
          <KnowledgeRow {...knowledgeTopics.human} entry={human.knowledge.human} />
        </tbody>
      </table>
      <p className="obs-fauna-learning">Les humains apprennent à reconnaître les proies et les prédateurs par groupe. Après une morsure de loup, ils peuvent aussi craindre le renard.</p>
      <dl className="obs-equipment" aria-label="Croyance">
        <div>
          <dt><Sparkles size={16} aria-hidden="true" />Croyance en une présence divine</dt>
          <dd>{conviction}</dd>
        </div>
        {origin && <div><dt>Origine</dt><dd>{origin}</dd></div>}
      </dl>
      <dl className="obs-equipment" aria-label="Équipement">
        <div>
          <dt><ShoppingBasket size={16} aria-hidden="true" />Panier</dt>
          <dd>{human.basket ? (berry ? contents : 'Panier vide') : 'Aucun panier'}</dd>
        </div>
        <div>
          <dt><Shield size={16} aria-hidden="true" />Protection d’écorce</dt>
          <dd>{human.barkGuard ? 'Portée' : 'Aucune'}</dd>
        </div>
      </dl>
    </>
  )
}

function Places({ memories }: { memories: SpatialMemory[] }) {
  if (!memories.length) return <p className="obs-empty"><MapPin aria-hidden="true" size={25} />Aucun lieu mémorisé.</p>
  const latest = [...memories].sort((a, b) => b.timestamp - a.timestamp).slice(0, 12)
  return (
    <ul className="obs-places">
      {latest.map((place, index) => {
        const { name, icon: Icon, colour } = memoryTopics[place.kind]
        return <li key={`${place.kind}-${index}`}>
          <Icon aria-hidden="true" size={18} color={colour} />
          <div><strong>{name}</strong>
            <span className="obs-number">x {coordinate.format(place.x)} · y {coordinate.format(place.y)}</span>
          </div>
          <small>Force {percent(place.strength)}<br />à {coordinate.format(place.timestamp)} s</small>
        </li>
      })}
    </ul>
  )
}

function isGesture(kind: NeuralKind): kind is MaterialAction['gesture'] {
  return Object.hasOwn(gestureLabels, kind)
}

function experienceLabel(kind: NeuralKind) {
  if (isImplementKind(kind)) return `Façonnage · ${implementNames[kind]}`
  if (isGesture(kind)) return gestureLabels[kind]
  if (kind === 'rawMeat') return 'Viande crue'
  if (kind === 'cookedMeat') return 'Viande cuite'
  if (kind === 'coldExposure') return 'Exposition au froid'
  if (kind === 'heatExposure') return 'Exposition à la chaleur'
  if (kind === 'human') return knowledgeTopics.human.name
  return teachingCatalog[kind].name
}

const responseLabels = {
  noticed: 'A remarqué le signe.', followed: 'A choisi de vérifier le lieu.', declined: 'A préféré poursuivre son activité.',
  helped: 'A éprouvé un effet favorable sur place.', hurt: 'A éprouvé un effet défavorable sur place.', neutral: 'A essayé sans ressentir de changement.',
} satisfies Record<GuideResponse,string>

function SensoryLessons({ human }: { human: Human }) {
  const m = human.sensoryMemory
  if (!m) return null
  const labels = { hoof: 'Sabots', pads: 'Coussinets', longFeet: 'Pattes allongées', webbed: 'Pattes palmées' }
  const lines: string[] = []
  for (const shape of ['hoof', 'pads', 'longFeet', 'webbed'] as const) {
    for (const edge of ['sharp', 'worn'] as const) {
      const result = m.tracks?.[shape]?.[edge]
      if (result === undefined) continue
      lines.push(labels[shape] + (edge === 'sharp' ? ' · marque nette' : ' · marque usée') +
        (result > 0 ? ' · piste jugée prometteuse.' : result < 0 ? ' · piste jugée peu prometteuse.' : ' · résultat incertain.'))
    }
  }
  const place = (p: { x: number; y: number }) => 'x ' + coordinate.format(p.x) + ', y ' + coordinate.format(p.y)
  if (m.refuge) lines.push('Foyer en ' + place(m.refuge) +
    (m.refuge.trust > 0 ? ' · sécurité espérée face au loup.' : ' · sécurité mise en doute.'))
  if (m.breath?.choking) lines.push('Air irritant mémorisé en ' + place(m.breath.choking) + '.')
  if (m.breath?.clearer) lines.push('Respiration plus facile en ' + place(m.breath.clearer) + '.')
  if (!lines.length) return null
  return <section><h3>Indices et lieux éprouvés</h3>
    <ul className="breeding-reasons">{lines.map(line => <li key={line}>{line}</li>)}</ul>
  </section>
}

function SleepPanel({ memory, at }: { memory?: SleepMemory; at: number }) {
  const title = <h3>Apprentissage pendant le sommeil</h3>
  if (!memory) return <section>{title}
    <p>Après trois secondes de sommeil continu, cet humain peut revoir un souvenir personnel. Il peut en revoir jusqu’à trois par période de sommeil.</p>
  </section>
  const { last, session, nap } = memory
  const since = (time: number) => coordinate.format(Math.max(0, at - time))
  const next = session && sleepThresholds[session.rounds]
  const close = last && decimal.format(last.before) === decimal.format(last.after)
  return (
    <section>
      {title}
      {nap && <p className="obs-memory-example">
        <strong>{nap.active ? 'Repos en cours' : 'Dernier repos'} · {coordinate.format(nap.until - nap.since)} s</strong>
        Énergie +{coordinate.format(nap.gained)} · {coordinate.format(nap.longest)} s au maximum sans interruption.
        {nap.interrupted === 'injury' ? ' Une perte de santé a interrompu le sommeil continu.' :
          nap.interrupted === 'gap' ? ' Le suivi a été interrompu.' : null}
        {nap.episodes + nap.routes + nap.projects > 0 ?
          <> Révisions pendant ce repos · expériences {nap.episodes}, étapes {nap.routes}, projets {nap.projects}.</> :
          nap.longest + 1e-8 < sleepThresholds[0] ? ' Il faut 3 s de suite pour tenter une révision.' :
          ' Aucune expérience, route ou leçon de projet n’a été renforcée pendant ce repos.'}
      </p>}
      {session && <p>Sommeil continu · {since(session.since)} s
        {next && <> · Prochaine occasion à {next} s</>}
      </p>}
      <dl className="obs-memory-horizons">
        <div><dt>Expériences revues</dt><dd><strong className="obs-number">{memory.episodes}</strong></dd></div>
        <div><dt>Étapes de trajet réévaluées</dt><dd><strong className="obs-number">{memory.routes}</strong></dd></div>
      </dl>
      {last ? <p className="obs-memory-example">
        <strong>{experienceLabel(last.kind)} · souvenir revu il y a {since(last.at)} s</strong>
        Expérience vécue il y a {since(last.experiencedAt)} s.<br />
        {close ? <>Estimation {last.after > last.before ? 'en hausse' : 'en baisse'} de moins de 0,01.</>
          : <>Effet attendu dans ces conditions · {decimal.format(last.before)} → {decimal.format(last.after)} (de −1 à +1).</>}
      </p> : <p>Aucune expérience réexaminée pour l’instant. Il faut un souvenir personnel encore disponible.</p>}
    </section>
  )
}

function MemoryPanel({ human, at, contacts }: { human: Human; at: number; contacts: Record<string, string> }) {
  const memory = human.neuralMemory
  const windows = memoryWindows(human.illuminatedAtAge !== undefined)
  const { short, medium, long } = neuralMemoryCounts(memory, at)
  const latest = short ? memory?.recent.at(-1) : medium ? memory?.retained.at(-1) : undefined
  const horizons = [
    { name: 'Court terme', count: short, description: `Observations conservées jusqu’à ${windows.short} secondes simulées.` },
    { name: 'Moyen terme', count: medium, description: `Exemples retenus pendant au plus ${windows.medium} secondes simulées.` },
    { name: 'Long terme', count: long, description: 'Expériences ayant ajusté les connexions du réseau de neurones.' },
  ]
  return (
    <div className="obs-memory">
      <section>
        <h3>Mémoire des expériences</h3>
        {human.illuminatedAtAge !== undefined && <p>Depuis l’Illumination, les nouveaux souvenirs durent jusqu’à deux fois plus longtemps. Les anciens gardent leur durée initiale.</p>}
        <dl className="obs-memory-horizons">
          {horizons.map(({ name, count, description }) => <div key={name}>
            <dt>{name}</dt><dd><strong className="obs-number">{count}</strong><span>{description}</span></dd>
          </div>)}
        </dl>
        {latest && <p className="obs-memory-example"><strong>Dernière observation disponible</strong>
          {experienceLabel(latest.kind)}
          {' · '}{latest.reward > 0 ? 'effet favorable' : latest.reward < 0 ? 'effet défavorable' : 'effet neutre'}
          {latest.position && <> · x {coordinate.format(latest.position.x)}, y {coordinate.format(latest.position.y)}</>}
          {' · '}il y a {coordinate.format(at - latest.context.time)} s simulées.
        </p>}
      </section>
      <SleepPanel memory={human.consolidation} at={at} />
      {!!human.planning?.rows.length && <section>
        <h3>Anticipation des trajets</h3>
        <p>{human.planning.rows.length} transitions en mémoire · {human.planning.rehearsals} réévaluations.</p>
        <p>Un chemin qui a permis de boire ou de manger peut être préféré la prochaine fois. Il faut encore vérifier sur place.</p>
        {human.planning.rows.some(row => row.delivery && row.reward > 0) &&
          <p>Un trajet de livraison a été mémorisé. Il peut guider un prochain transport vers le même chantier.</p>}
        {human.planning.resumeIndex !== undefined &&
          <p>Le début du dernier trajet reste à réévaluer. Le sommeil peut aider à le faire.</p>}
      </section>}
      {!!human.decisionTrail?.length && <section>
        <h3>Du choix au résultat</h3>
        {human.decisionTrail.slice().reverse().map(trace => <p className="obs-memory-example" key={trace.at}>
          <strong>{evidenceLabels[trace.source]} · il y a {coordinate.format(Math.max(0, at - trace.at))} s</strong>
          {trace.choice && <>Projet retenu · {projectLabel[trace.choice[0]]}. Autre possibilité · {projectLabel[trace.choice[1]]}.<br /></>}
          {trace.interrupted && <>Plan interrompu. </>}{trace.intent} {traceResult(human, trace)}
          {trace.relief !== undefined && <> Le froid a ensuite diminué sous la peau.</>}
        </p>)}
      </section>}
      <SensoryLessons human={human} />
      {human.apparitionMemory && <section>
        <h3>Rencontres avec les apparitions</h3>
        {human.apparitionMemory.fright && <p className="obs-memory-example"><strong>Silhouette inquiétante aperçue</strong>
          Frayeur actuelle · {percent(frightLevel(human, at))}. Lieu mémorisé en x {coordinate.format(human.apparitionMemory.fright.x)}, y {coordinate.format(human.apparitionMemory.fright.y)}.
        </p>}
        {human.apparitionMemory.guide && <p className="obs-memory-example"><strong>Signe de l’ange</strong>
          Lieu indiqué en x {coordinate.format(human.apparitionMemory.guide.x)}, y {coordinate.format(human.apparitionMemory.guide.y)}.
          {' '}{responseLabels[human.apparitionMemory.guide.response]}
        </p>}
        {human.apparitionMemory.guideTrust && <p className="obs-memory-example"><strong>Expériences des signes</strong>
          Valeur {decimal.format(human.apparitionMemory.guideTrust.value)} · confiance {percent(human.apparitionMemory.guideTrust.confidence)}.
        </p>}
      </section>}
      {(human.cooperation?.sighting || human.cooperation?.warning) && <section>
        <h3>Rencontres avec les loups</h3>
        {([['sighting', SIGHTING_SECONDS], ['warning', WARNING_SECONDS]] as const).map(([kind, duration]) => {
          const observation = human.cooperation?.[kind]
          if (!observation) return null
          const age = Math.max(0, at - observation.at)
          return <p className="obs-memory-example" key={kind}>
            <strong>{'fromId' in observation ? `Alerte reçue de ${contacts[observation.fromId] ?? observation.fromId}` : 'Observation personnelle'}</strong>
            Loup aperçu en x {coordinate.format(observation.x)}, y {coordinate.format(observation.y)}, il y a {coordinate.format(age)} s simulées.
            {' '}{recent(observation.at, at, duration) ? 'Indice récent.' : 'Souvenir ancien.'}
            {'confirmed' in observation && observation.confirmed && ' Alerte corroborée par une observation.'}
          </p>
        })}
      </section>}
      <ObservedResources key={human.id} human={human} at={at} />
      {human.refuges?.length ? <section><h3>Refuges éprouvés</h3>
        <ul className="obs-places">{human.refuges.map((refuge, index) => {
          const label = { cave: 'Grotte', hut: 'Cabane', hearth: 'Bord du feu', cover: 'Couvert' }[refuge.kind]
          const issue = refuge.issue && { fire: 'En feu', smoke: 'Fumée', flood: 'Inondé', occupied: 'Complet',
            gone: 'Abri disparu', worse: 'Protection insuffisante' }[refuge.issue]
          return <li key={index}><MapPin size={18} aria-hidden="true" />
            <div><strong>{label} · {refuge.against === 'cold' ? 'froid' : 'chaleur'} −{coordinate.format(refuge.relief)}</strong>
              <span className="obs-number">x {coordinate.format(refuge.x)} · y {coordinate.format(refuge.y)}</span>
            </div>
            <small>{issue ?? (refuge.restedAt !== undefined ? 'Repos utile' : 'Soulagement')}<br />{percent(refuge.confidence)} de confiance</small>
          </li>
        })}</ul>
      </section> : null}
      <section><h3>Lieux mémorisés</h3><Places memories={human.spatialMemory} /></section>
    </div>
  )
}

export function DecisionHistory({ decisions, title }: { decisions?: readonly string[]; title: string }) {
  if (!decisions?.length) return null
  return <section className="natural-details"><h3>{title}</h3>
    <ol className="obs-journal">{decisions.map((decision, index) =>
      <li key={`${index}-${decision}`}>{decision}</li>)}</ol>
  </section>
}

function Journal({ logs }: { logs: string[] }) {
  if (!logs.length) return <p className="obs-empty"><Feather aria-hidden="true" size={25} />Aucune découverte consignée.</p>
  return <ol className="obs-journal">{logs.slice(-10).reverse().map((text, index) =>
    <li key={`${index}-${text}`}>{text}</li>)}</ol>
}

interface NearbyClimate {
  inCave?: boolean
  smoke?: number
  localDegrees: number
  airHumidity: number
  moisture: number
  snowCm: number
}

function ThermalConditions({ human, nearbyClimate, canopyCover, objectCover }: {
  human: Human; nearbyClimate: NearbyClimate; canopyCover: number; objectCover: number
}) {
  const load = human.thermalLoad ?? 0
  const magnitude = Math.abs(load)
  const consequence = Math.round(magnitude) === 0 ? 'Son corps est à l’équilibre.' :
    load < 0 ? 'Le froid accélère la baisse de sa nutrition et de son énergie.' :
      'Le corps perd son eau et son énergie plus vite par forte chaleur.'
  return <section className="natural-details obs-thermal">
    <h3>Ce que ressent {human.name}</h3>
    <p>{consequence} {magnitude > THERMAL_STRAIN_DAMAGE && 'Cette exposition menace sa santé.'}</p>
    <dl><div><dt>Corps mouillé</dt><dd>{Math.round(human.wetness ?? 0)} %</dd></div>
      {(human.smokeLoad ?? 0) > 0 && <div><dt>Irritation respiratoire</dt><dd>{percent(human.smokeLoad ?? 0)}</dd></div>}</dl>
    <h3>À cet endroit</h3>
    <dl>
      {nearbyClimate.inCave && <div><dt>Abri</dt><dd>Dans la grotte</dd></div>}
      {nearbyClimate.inCave && <div><dt>Fumée dans l’air</dt><dd>{percent(nearbyClimate.smoke ?? 0)}</dd></div>}
      <div><dt>Température de l’air</dt><dd>{coordinate.format(nearbyClimate.localDegrees)} °C</dd></div>
      <div><dt>Humidité de l’air</dt><dd>{nearbyClimate.airHumidity} %</dd></div>
      <div><dt>Humidité du sol</dt><dd>{percent(nearbyClimate.moisture)}</dd></div>
      <div><dt>Neige au sol</dt><dd>{coordinate.format(nearbyClimate.snowCm)} cm</dd></div>
      <div><dt>Couvert des arbres</dt><dd>{percent(canopyCover)}</dd></div>
      {objectCover > 0 && <div><dt>Couvert des objets</dt><dd>{percent(objectCover)}</dd></div>}
    </dl>
  </section>
}

const ordinaryTabs = ['Savoirs', 'Climat', 'Objets', 'Paroles', 'ADN', 'Famille', 'Mémoire', 'Journal'] as const
const illuminatedTabs = ['Conscience', ...ordinaryTabs] as const
type InspectorTab = (typeof illuminatedTabs)[number]

export interface HumanInspection {
  human: Human
  predictions?: string[]
  carried: CarriedSummary[]
  contacts: Record<string, string>
  initialTab?: 'Paroles'
  wordbook: World['wordbook']
  canopyCover: number
  objectCover: number
  nearbyClimate: NearbyClimate
  at: number
  calendar?: World['calendar']
  family: FamilyDetails
}

interface InspectorProps extends HumanInspection {
  pilot?: SmolPilot
  onPlay?(): void
  onInspectObject(id: string): void
  onSpeak: Speak
  onInspect(id: string): void
  onClose(): void
  onIlluminate(): Pick<GodResult, 'ok' | 'message'>
}

function InspectorContent({
  human, carried, predictions, contacts, onInspectObject, initialTab, wordbook, onSpeak, pilot, onPlay,
  canopyCover, objectCover, nearbyClimate, at, calendar, family, onInspect, onClose, onIlluminate,
}: InspectorProps) {
  const id = useId()
  const illuminated = human.illuminatedAtAge !== undefined
  const tabs: readonly InspectorTab[] = illuminated ? illuminatedTabs : ordinaryTabs
  const [activeTab, setActiveTab] = useState<InspectorTab>(initialTab ?? tabs[0])
  const [notice, setNotice] = useState('')
  const tabList = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const list = tabList.current
    const current = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
    if (!list || !current) return
    const revealTab = () => {
      const { left, right } = current.getBoundingClientRect()
      const bounds = list.getBoundingClientRect()
      if (left < bounds.left) list.scrollLeft += left - bounds.left
      else if (right > bounds.right) list.scrollLeft += right - bounds.right
    }
    revealTab()
    window.addEventListener('resize', revealTab)
    return () => window.removeEventListener('resize', revealTab)
  }, [activeTab, illuminated])
  const strain = Math.round(human.thermalLoad ?? 0)
  const sensation = strain < 0 ? 'Froid ressenti' : strain > 0 ? 'Chaleur ressentie' : 'Confort thermique'
  const alerts = vitalAlerts(human).slice(0, 3)
  const firstGeneration = human.generation === 1 && human.parentIds === null

  function showJournal() {
    setActiveTab('Journal')
    document.getElementById(`${id}-tab-${tabs.indexOf('Journal')}`)?.focus()
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    else return
    event.preventDefault()
    setActiveTab(tabs[next])
    document.getElementById(`${id}-tab-${next}`)?.focus()
  }

  return (
    <ObservationDialog variant="inspector" profile={illuminated ? 'illuminated' : 'human'} titleId={`${id}-title`} onClose={onClose}>
      <header className="obs-head">
        <span className="obs-seal">{illuminated ? <Sparkles aria-hidden /> : <Fingerprint aria-hidden />}</span>
        <div className="obs-head-copy"><p className="obs-eyebrow">{illuminated ? 'Illumination reçue' : 'Fiche individuelle'}</p>
          <h2 id={`${id}-title`}>{human.name}</h2>
          <p className="obs-subtitle">{formatIndividualAge(human.age)} <span>·</span> Génération {human.generation}
            {/^human-\d+$/.test(human.id) && <> <span>·</span> n°{human.id.slice(6)}</>}
            {human.activity === 'sleeping' && <> <span>·</span> Endormi</>}
          </p>
        </div>
        <CloseObservation onClose={onClose} />
      </header>
      <HumanVitals readings={readGauges(human)} />
      <section className="obs-exposure" aria-label="État du corps">
        {alerts.length > 0 && <p className="obs-vital-alert" role="status">{alerts.join(' · ')}</p>}
        <dl aria-label="Exposition à la météo">
          <div><dt><Droplets aria-hidden="true" size={14} />Corps mouillé</dt><dd>{Math.round(human.wetness ?? 0)} %</dd></div>
          <div><dt><Thermometer aria-hidden="true" size={14} />{sensation}</dt><dd>{strain ? `${Math.abs(strain)}/100` : 'Stable'}</dd></div>
        </dl>
      </section>
      <div ref={tabList} className="obs-tabs" role="tablist" aria-label="Informations individuelles">
        {tabs.map((tab, index) => (
          <button type="button" role="tab" key={tab} id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`}
            aria-selected={activeTab === tab} tabIndex={activeTab === tab ? 0 : -1}
            onClick={() => setActiveTab(tab)} onKeyDown={event => navigateTabs(event, index)}>{tab}</button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <section key={tab} tabIndex={0} role="tabpanel" id={`${id}-panel-${index}`}
          className="obs-scroll obs-tabpanel" hidden={tab !== activeTab} aria-labelledby={`${id}-tab-${index}`}>
          {tab === activeTab && (
            tab === 'Conscience' ? <ConsciousnessPanel human={human} at={at} pilot={pilot} onPlay={onPlay} /> :
              tab === 'Savoirs' ? <KnowledgePanel human={human} at={at} /> :
              tab === 'Climat' ? <ThermalConditions human={human} nearbyClimate={nearbyClimate} canopyCover={canopyCover} objectCover={objectCover} /> :
              tab === 'Objets' ? <HumanObjects human={human} objects={carried} predictions={predictions} onOpen={onInspectObject} onJournal={showJournal} /> :
              tab === 'Paroles' ? <SpeechPanel human={human} wordbook={wordbook} at={at} onSpeak={onSpeak} onJournal={showJournal} /> :
              tab === 'ADN' ? <>
                <TraitProfile dna={human.dna} />
                <section className="natural-details"><h3>Capacités actuelles</h3>
                  <dl><div><dt>Âge biologique</dt><dd>{formatIndividualAge(biologicalAge(human))}</dd></div>
                    <div><dt>Curiosité actuelle</dt><dd>{percent(effectiveCuriosity(human.dna, illuminated))}</dd></div>
                    <div><dt>Force effective</dt><dd>{decimal.format(effectiveStrength(human))}</dd></div></dl>
                </section>
              </> :
              tab === 'Famille' ? <>
                <section className="natural-details"><h3>Chronologie</h3>
                  <dl><div><dt>Date d’observation</dt><dd>{formatIslandDate(at, calendar)}</dd></div>
                    {firstGeneration && <div><dt>Origine</dt><dd>Fondateur ou origine non enregistrée</dd></div>}
                  </dl>
                  {firstGeneration && <p>Les fondateurs et les humains créés par votre pouvoir arrivent déjà adultes.</p>}
                </section>
                <FamilyPanel family={family} onInspect={onInspect} />
                {!!human.cooperation?.ties?.length && <section className="natural-details"><h3>Confiance après une alerte</h3>
                  <dl>{human.cooperation.ties.map(tie => <div key={tie.id}><dt>
                    {contacts[tie.id] ? <button className="material-link" onClick={() => onInspect(tie.id)}>{contacts[tie.id]}</button> : tie.id}
                  </dt><dd>{percent(tie.trust)}</dd></div>)}</dl>
                </section>}
                {(human.cooperation?.displayKnowledge || human.cooperation?.lastFollow) && <section className="natural-details"><h3>Action en groupe</h3>
                  {human.cooperation.displayKnowledge && <p>Dissuader un loup ensemble · valeur {decimal.format(human.cooperation.displayKnowledge.value)}, confiance {percent(human.cooperation.displayKnowledge.confidence)}.</p>}
                  {human.cooperation.lastFollow && <p>Dernière personne suivie · {contacts[human.cooperation.lastFollow.leaderId] ?? human.cooperation.lastFollow.leaderId}, il y a {coordinate.format(Math.max(0, at - human.cooperation.lastFollow.at))} s simulées.</p>}
                </section>}
                <section className="natural-details"><h3>Reproduction</h3>
                  <dl><div><dt>Sexe</dt><dd>{humanSex(human) === 'female' ? 'Féminin' : 'Masculin'}</dd></div></dl>
                  <p>Deux adultes de sexes différents, sans parenté proche et âgés d’au moins {PHYSIOLOGY.adultAge} ans, doivent choisir de se rejoindre à {PHYSIOLOGY.reproductionRadius} cases de distance au plus.</p>
                  <p>Chacun doit avoir plus de {PHYSIOLOGY.reproductionMinHealth} en santé, plus de {100 - PHYSIOLOGY.reproductionMaxHunger} en nutrition, plus de {100 - PHYSIOLOGY.reproductionMaxThirst} en hydratation et plus de {PHYSIOLOGY.reproductionMinEnergy} en énergie.</p>
                  <p>Les privations, le froid, la chaleur, un danger ressenti ou un abri sans place pour le nouveau-né peuvent interrompre la rencontre. Après la naissance, chacun attend {formatIslandDuration(PHYSIOLOGY.reproductionCooldown)}.</p>
                  {human.courtship && <p>Souhaite se rapprocher de {contacts[human.courtship.targetId] ?? human.courtship.targetId}.</p>}
                  {human.reproductionCooldown > 0 && <p>Repos restant pour {human.name} · {formatIslandDuration(human.reproductionCooldown)}</p>}
                </section>
              </> : tab === 'Mémoire' ? <MemoryPanel human={human} at={at} contacts={contacts} /> : <>
                <DamageSummary history={human.healthHistory} />
                <DecisionHistory decisions={human.illuminationMind?.history} title="Décisions successives de l’Illuminé" />
                {human.illuminationMind?.history?.length ? <h3>Événements récents</h3> : null}
                <Journal logs={human.logs} />
              </>
          )}
        </section>
      ))}
      {!illuminated && <footer className="obs-actions">
        <span className="obs-notice" role="status">{notice}</span>
        <button type="button" className="obs-primary"
          onClick={() => setNotice(onIlluminate().message)}>
          <Sparkles aria-hidden="true" size={16} />Illumination
        </button>
      </footer>}
    </ObservationDialog>
  )
}

export function InspectorSheet(props: InspectorProps) {
  return <InspectorContent key={props.human.id} {...props} />
}
