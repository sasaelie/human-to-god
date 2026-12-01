import { frightLevel } from '../engine/apparitionExperience'
import type { GuideResponse } from '../types/apparitionMemory'
import {
  useId, useLayoutEffect, useRef, useState,
  type KeyboardEvent, type ReactNode,
} from 'react'
import {
  Activity, Check, Cherry, ChevronLeft, Droplet, Droplets, Eye, Feather, Fingerprint,
  Footprints, Heart, MapPin, MessageCircle, Moon, PawPrint, Rabbit,
  Shield, ShoppingBasket, Snowflake, Sparkles, Sprout, Sun, Thermometer, UsersRound, Waves, Wheat, X, Zap, type LucideIcon,
} from 'lucide-react'
import type { GodResult } from '../engine/godPowers'
import { readTeachingKnowledge, teachingCatalog, teachingKinds, type TeachingKind } from '../engine/teaching'
import { MEDIUM_MEMORY_SECONDS, neuralMemoryCounts, SHORT_MEMORY_SECONDS } from '../engine/brain/neuralMemory'
import { gestureLabels } from '../engine/brain/materialLearning'
import { recent, SIGHTING_SECONDS, WARNING_SECONDS } from '../engine/brain/collectiveChoice'
import type { MaterialAction } from '../types/materials'
import type { NeuralKind } from '../types/neural'
import { THERMAL_STRAIN_DAMAGE } from '../engine/exposure'
import { HYDRATION, PHYSIOLOGY } from '../engine/constants'
import { animalNames, type FamilyDetails } from '../engine/family'
import { formatWorldYear, worldAgeYears } from '../engine/time'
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

const lessonGroups = ['Alimentation et faune', 'Eau et repos', 'Techniques'] as const
const teachingAppearance = {
  berry_safe: { group: 'Alimentation et faune', icon: Cherry, colour: '#f3b951' },
  berry_toxic: { group: 'Alimentation et faune', icon: Cherry, colour: '#c59be5' },
  prey: { group: 'Alimentation et faune', icon: Rabbit, colour: '#d8d5c3' },
  predator: { group: 'Alimentation et faune', icon: PawPrint, colour: '#ea9e88' },
  fresh_water: { group: 'Eau et repos', icon: Droplet, colour: '#8bdfcd' },
  salt_water: { group: 'Eau et repos', icon: Waves, colour: '#91b5d3' },
  rest: { group: 'Eau et repos', icon: Moon, colour: '#abc5cf' },
  basket: { group: 'Techniques', icon: ShoppingBasket, colour: '#d4b87b' },
  barkGuard: { group: 'Techniques', icon: Shield, colour: '#c6bd92' },
  hide: { group: 'Techniques', icon: PawPrint, colour: '#c6ad90' },
} satisfies Record<TeachingKind, { group: typeof lessonGroups[number]; icon: LucideIcon; colour: string }>

const groupedLessons = lessonGroups.map(name => ({
  name,
  kinds: teachingKinds.filter(kind => teachingAppearance[kind].group === name),
}))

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
  danger: { name: 'Danger', icon: Shield, colour: '#e9a08d' },
  water: { name: 'Point d’eau', icon: Droplet, colour: '#8bdfcd' },
} satisfies Record<SpatialMemory['kind'], { name: string; icon: LucideIcon; colour: string }>

interface DialogProps {
  variant: 'inspector' | 'stats' | 'island-journal' | 'weather'
  titleId: string
  onClose(): void
  children: ReactNode
}

export function ObservationDialog({ variant, titleId, onClose, children }: DialogProps) {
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

function Vitals({ human }: { human: Human }) {
  const gauges = [
    { name: 'Santé', value: human.health, icon: Heart, colour: '#9dcc9b' },
    { name: 'Faim', value: human.hunger, icon: Wheat, colour: '#e3b96d' },
    { name: 'Soif', value: human.thirst ?? HYDRATION.initialThirst, icon: Droplet, colour: '#8bdfcd' },
    { name: 'Énergie', value: human.energy, icon: Zap, colour: '#7dc8dc' },
  ]
  return (
    <dl className="obs-vitals" aria-label="Physiologie">
      {gauges.map(({ name, value, icon: Icon, colour }) => (
        <div key={name}>
          <dt><Icon aria-hidden="true" size={14} color={colour} />{name}</dt>
          <dd><span className="obs-number">{Math.round(value)}<small>/100</small></span>
            <span className="obs-track" aria-hidden="true"><i style={{ width: `${value}%`, background: colour }} /></span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

const experiencedBenefits = [
  ['hungerRelief', 'faim apaisée'], ['thirstRelief', 'soif apaisée'],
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
      <section className="obs-thought">
        <h3>Dernière décision</h3>
        {human.thought ? <><p>{human.thought.text}</p>
          <small>Il y a {coordinate.format(Math.max(0, at - human.thought.at))} s simulées.</small></> :
          <p>En attente de sa première décision observée.</p>}
      </section>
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
        <div><dt><PawPrint size={16} aria-hidden="true" />Peau portée</dt>
          <dd>{human.hide ? animalNames[human.hide] : 'Aucune'}</dd></div>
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
  if (isGesture(kind)) return gestureLabels[kind]
  if (kind === 'coldExposure') return 'Exposition au froid'
  if (kind === 'heatExposure') return 'Exposition à la chaleur'
  if (kind === 'human') return knowledgeTopics.human.name
  return teachingCatalog[kind].name
}

const responseLabels = {
  noticed: 'A remarqué le signe.', followed: 'A choisi de vérifier le lieu.', declined: 'A préféré poursuivre son activité.',
  helped: 'A éprouvé un effet favorable sur place.', hurt: 'A éprouvé un effet défavorable sur place.', neutral: 'A essayé sans ressentir de changement.',
} satisfies Record<GuideResponse,string>

function MemoryPanel({ human, at, contacts }: { human: Human; at: number; contacts: Record<string, string> }) {
  const memory = human.neuralMemory
  const { short, medium, long } = neuralMemoryCounts(memory, at)
  const latest = short ? memory?.recent.at(-1) : medium ? memory?.retained.at(-1) : undefined
  const horizons = [
    { name: 'Court terme', count: short, description: `Observations des ${SHORT_MEMORY_SECONDS} dernières secondes simulées.` },
    { name: 'Moyen terme', count: medium, description: `Exemples retenus pendant au plus ${MEDIUM_MEMORY_SECONDS} secondes simulées.` },
    { name: 'Long terme', count: long, description: 'Expériences ayant ajusté les connexions du réseau de neurones.' },
  ]
  return (
    <div className="obs-memory">
      <section>
        <h3>Mémoire des expériences</h3>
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
      <section><h3>Lieux mémorisés</h3><Places memories={human.spatialMemory} /></section>
    </div>
  )
}

function Journal({ logs }: { logs: string[] }) {
  if (!logs.length) return <p className="obs-empty"><Feather aria-hidden="true" size={25} />Aucune découverte consignée.</p>
  return <ol className="obs-journal">{logs.slice(-10).reverse().map((text, index) =>
    <li key={`${index}-${text}`}>{text}</li>)}</ol>
}

interface NearbyClimate {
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
    load < 0 ? 'Le froid augmente sa faim et le coût de ses efforts.' : 'La chaleur augmente ses besoins en eau.'
  return <section className="natural-details obs-thermal">
    <h3>Ce que ressent {human.name}</h3>
    <p>{consequence} {magnitude > THERMAL_STRAIN_DAMAGE && 'Cette exposition menace sa santé.'}</p>
    <dl><div><dt>Corps mouillé</dt><dd>{Math.round(human.wetness ?? 0)} %</dd></div></dl>
    <h3>À cet endroit</h3>
    <dl>
      <div><dt>Température de l’air</dt><dd>{coordinate.format(nearbyClimate.localDegrees)} °C</dd></div>
      <div><dt>Humidité de l’air</dt><dd>{nearbyClimate.airHumidity} %</dd></div>
      <div><dt>Humidité du sol</dt><dd>{percent(nearbyClimate.moisture)}</dd></div>
      <div><dt>Neige au sol</dt><dd>{coordinate.format(nearbyClimate.snowCm)} cm</dd></div>
      <div><dt>Couvert des arbres</dt><dd>{percent(canopyCover)}</dd></div>
      {objectCover > 0 && <div><dt>Couvert des objets</dt><dd>{percent(objectCover)}</dd></div>}
    </dl>
  </section>
}

const tabs = ['Savoirs', 'Climat', 'Objets', 'Paroles', 'ADN', 'Famille', 'Mémoire', 'Journal'] as const
type InspectorTab = (typeof tabs)[number]

export interface HumanInspection {
  human: Human
  carried: CarriedSummary[]
  contacts: Record<string, string>
  initialTab?: 'Paroles'
  wordbook: World['wordbook']
  canopyCover: number
  objectCover: number
  nearbyClimate: NearbyClimate
  at: number
  family: FamilyDetails
}

interface InspectorProps extends HumanInspection {
  onInspectObject(id: string): void
  onSpeak: Speak
  onInspect(id: string): void
  onClose(): void
  onTeach(kinds: readonly TeachingKind[]): Pick<GodResult, 'ok' | 'message'>
}

function InspectorContent({
  human, carried, contacts, onInspectObject, initialTab, wordbook, onSpeak,
  canopyCover, objectCover, nearbyClimate, at, family, onInspect, onClose, onTeach,
}: InspectorProps) {
  const id = useId()
  const [activeTab, setActiveTab] = useState<InspectorTab>(initialTab ?? 'Savoirs')
  const [teaching, setTeaching] = useState(false)
  const [selected, setSelected] = useState<readonly TeachingKind[]>([])
  const [notice, setNotice] = useState('')
  const teachOpener = useRef<HTMLButtonElement>(null)
  const firstChoice = useRef<HTMLInputElement>(null)
  const returnToTeach = useRef(false)
  const strain = Math.round(human.thermalLoad ?? 0)
  const sensation = strain < 0 ? 'Froid ressenti' : strain > 0 ? 'Chaleur ressentie' : 'Confort thermique'
  const firstGeneration = human.generation === 1 && human.parentIds === null

  useLayoutEffect(() => {
    if (teaching) firstChoice.current?.focus({ preventScroll: true })
    else if (returnToTeach.current) {
      teachOpener.current?.focus({ preventScroll: true })
      returnToTeach.current = false
    }
  }, [teaching])

  function finishTeaching() {
    returnToTeach.current = true
    setTeaching(false)
  }

  function showJournal() {
    setActiveTab('Journal')
    document.getElementById(`${id}-tab-${tabs.indexOf('Journal')}`)?.focus()
  }

  function toggleLesson(kind: TeachingKind) {
    setSelected(previous => previous.includes(kind) ? previous.filter(topic => topic !== kind) : [...previous, kind])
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
    <ObservationDialog variant="inspector" titleId={`${id}-title`} onClose={onClose}>
      <header className="obs-head">
        <span className="obs-seal"><Fingerprint aria-hidden="true" /></span>
        <div className="obs-head-copy"><p className="obs-eyebrow">Fiche individuelle</p>
          <h2 id={`${id}-title`}>{human.name}</h2>
          <p className="obs-subtitle">{formatIndividualAge(human.age)} <span>·</span> Génération {human.generation}
            {/^human-\d+$/.test(human.id) && <> <span>·</span> n°{human.id.slice(6)}</>}
            {human.activity === 'sleeping' && <> <span>·</span> Endormi</>}
          </p>
        </div>
        <CloseObservation onClose={onClose} />
      </header>
      {teaching ? (
        <>
          <div className="obs-scroll obs-teach-scroll">
            <fieldset className="obs-lessons">
              <legend>Choisir les savoirs à transmettre</legend>
              <p>Chaque savoir coché passera à 100 % de confiance.</p>
              {groupedLessons.map(({ name: group, kinds }) => <section key={group} className="obs-lesson-group">
                <h3>{group}</h3>
                <div className="obs-choices">
                  {kinds.map(kind => {
                    const { name, lesson } = teachingCatalog[kind]
                    const { icon: Icon, colour } = teachingAppearance[kind]
                    const choiceId = `${id}-lesson-${kind}`
                    const checked = selected.includes(kind)
                    return (
                      <label key={kind} className={`obs-choice${checked ? ' is-selected' : ''}`}>
                        <input type="checkbox" ref={kind === teachingKinds[0] ? firstChoice : undefined}
                          aria-labelledby={choiceId} aria-describedby={`${choiceId}-description ${choiceId}-confidence`}
                          checked={checked} onChange={() => toggleLesson(kind)} />
                        <Icon aria-hidden="true" color={colour} size={18} />
                        <span><strong id={choiceId}>{name}</strong>
                          <small id={`${choiceId}-description`}>{lesson.charAt(0).toLocaleUpperCase('fr-FR') + lesson.slice(1)}.</small>
                          <small className="obs-choice-confidence" id={`${choiceId}-confidence`}>Confiance actuelle {percent(readTeachingKnowledge(human, kind).confidence)}</small>
                        </span>
                        <span className="obs-checkbox" aria-hidden="true">{checked && <Check size={13} />}</span>
                      </label>
                    )
                  })}
                </div>
              </section>)}
            </fieldset>
          </div>
          {notice && <p className="obs-notice px-5 pt-1" role="alert">{notice}</p>}
          <footer className="obs-actions obs-teaching-actions">
            <div className="obs-selection-tools" role="group" aria-label="Modifier la sélection">
              <button type="button" disabled={selected.length === teachingKinds.length} onClick={() => setSelected(teachingKinds)}>Tout sélectionner</button>
              <button type="button" disabled={selected.length === 0} onClick={() => setSelected([])} aria-label="Effacer la sélection">Effacer</button>
            </div>
            <button type="button" className="obs-back" onClick={finishTeaching}><ChevronLeft size={15} />Retour</button>
            <span className="obs-sr-only" id={`${id}-count`} role="status">{selected.length} {selected.length > 1 ? 'savoirs sélectionnés' : 'savoir sélectionné'}</span>
            <button type="button" className="obs-primary" disabled={!selected.length} aria-describedby={`${id}-count`} onClick={() => {
              if (!selected.length) return
              const result = onTeach(selected)
              setNotice(result.message)
              if (!result.ok) return
              setActiveTab('Savoirs')
              finishTeaching()
            }}><Sparkles aria-hidden="true" size={16} />Transmettre <span className="obs-choice-count" aria-hidden="true">{selected.length}</span></button>
          </footer>
        </>
      ) : (
        <>
          <Vitals human={human} />
          <dl className="obs-exposure" aria-label="Exposition à la météo">
            <div><dt><Droplets aria-hidden="true" size={14} />Humidité corporelle</dt><dd>{Math.round(human.wetness ?? 0)} %</dd></div>
            <div><dt><Thermometer aria-hidden="true" size={14} />{sensation}</dt><dd>{strain ? `${Math.abs(strain)}/100` : 'Stable'}</dd></div>
          </dl>
          <div className="obs-tabs" role="tablist" aria-label="Informations individuelles">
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
                tab === 'Savoirs' ? <KnowledgePanel human={human} at={at} /> :
                  tab === 'Climat' ? <ThermalConditions human={human} nearbyClimate={nearbyClimate} canopyCover={canopyCover} objectCover={objectCover} /> :
                  tab === 'Objets' ? <HumanObjects human={human} objects={carried} onOpen={onInspectObject} onJournal={showJournal} /> :
                  tab === 'Paroles' ? <SpeechPanel human={human} wordbook={wordbook} at={at} onSpeak={onSpeak} onJournal={showJournal} /> : tab === 'ADN' ? <TraitProfile dna={human.dna} /> :
                  tab === 'Famille' ? <>
                    <section className="natural-details"><h3>Chronologie</h3>
                      <dl><div><dt>Date d’observation</dt><dd>{formatWorldYear(worldAgeYears(at))}</dd></div>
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
                      <p>Deux adultes d’au moins {PHYSIOLOGY.adultAge} ans, à {PHYSIOLOGY.reproductionRadius} cases de distance au plus, peuvent avoir un enfant si chacun a plus de {PHYSIOLOGY.reproductionMinHealth} de santé, moins de {PHYSIOLOGY.reproductionMaxHunger} de faim et plus de {PHYSIOLOGY.reproductionMinEnergy} d’énergie. Après la naissance, chacun attend {PHYSIOLOGY.reproductionCooldown} secondes simulées.</p>
                      {human.reproductionCooldown > 0 && <p>Repos restant pour {human.name} · {Math.ceil(human.reproductionCooldown)} s</p>}
                    </section>
                  </> : tab === 'Mémoire' ? <MemoryPanel human={human} at={at} contacts={contacts} /> : <Journal logs={human.logs} />
              )}
            </section>
          ))}
          <footer className="obs-actions">
            <span className="obs-notice" role="status">{notice}</span>
            <button ref={teachOpener} type="button" className="obs-primary" onClick={() => {
              setSelected([])
              setNotice('')
              setTeaching(true)
            }}><Sparkles aria-hidden="true" size={16} />Enseigner</button>
          </footer>
        </>
      )}
    </ObservationDialog>
  )
}

export function InspectorSheet(props: InspectorProps) {
  return <InspectorContent key={props.human.id} {...props} />
}
