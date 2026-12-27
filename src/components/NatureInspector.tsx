import { DamageSummary } from './DamageSummary'
import { useId, type ReactNode } from 'react'
import { Bone, Leaf, PawPrint } from 'lucide-react'
import type { Animal, FamilyRecord, Remains, Resource, World } from '../types/simulation'
import { treeSizeNames, type TreeDetails } from '../engine/forest'
import { fauna } from '../engine/fauna'
import { plantStage, SHRUB_STRESS_SECONDS } from '../engine/systems/resourceSystem'
import { individualLabel, remainsLabel, speciesLabel, type FamilyDetails } from '../engine/family'
import { decayStage } from '../engine/remains'
import { availableBones } from '../engine/materials'
import { animalHunger, predatorSeeksFood, predatorSeeksGame, type AnimalBreedingDetails } from '../engine/animalSociety'
import { mass } from './MaterialInspector'
import { hasReachedAge } from '../engine/time'
import { formatIslandDate, formatIslandDuration } from './worldDate'
import { formatIndividualAge } from './formatIndividualAge'
import { CloseObservation, DecisionHistory, ObservationDialog } from './InspectorSheet'
import { FamilyPanel } from './FamilyPanel'

type Grazing = { available: number; habitat: boolean }
export type NatureSubject = { kind: 'animal'; animal: Animal; breeding: AnimalBreedingDetails; at: number; grazing?: Grazing } |
  { kind: 'shrub'; plant: Resource; at: number; fiberKg: number } | { kind: 'tree'; tree: TreeDetails } |
  { kind: 'deceased'; id: string; body?: Remains; record?: FamilyRecord }

const stages = { fresh: 'Dépouille fraîche', decaying: 'En décomposition', bones: 'Ossements' } as const
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
const foragePercent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 })

function AnimalDetails({ animal, breeding, at, grazing, calendar }: Extract<NatureSubject, { kind: 'animal' }> & { calendar?: World['calendar'] }) {
  const age = animal.age ?? breeding.minimumAge
  const adult = hasReachedAge(age, breeding.minimumAge)
  const reserve = Math.floor((animal.breedingReserve ?? 1) * 100)
  const strain = Math.round(animal.thermalLoad ?? 0)
  const thermalDescription = strain < 0 ? `Refroidissement (−${-strain})` : strain > 0 ? `Surchauffe (+${strain})` : 'Confort (0)'
  const activities = { drinking: 'Boit', resting: 'Se repose', sheltering: 'S’abrite' } as const
  return <>
    <section className="natural-details"><h3>Habitat et alimentation</h3>
      <dl><div><dt>Habitat</dt><dd>{fauna[animal.species].habitat}</dd></div>
        <div><dt>Santé</dt><dd>{number.format(animal.health ?? 100)} / 100</dd></div>
        <div><dt>Faim</dt><dd>{number.format(animalHunger(animal))} / 100</dd></div>
        <div><dt>Soif</dt><dd>{number.format(animal.thirst ?? 20)} / 100</dd></div>
        <div><dt>Énergie</dt><dd>{number.format(animal.energy ?? 90)} / 100</dd></div>
        <div><dt>Stress thermique</dt><dd>{thermalDescription}</dd></div>
        {animal.bodyActivity && <div><dt>Activité observée</dt><dd>{activities[animal.bodyActivity]}</dd></div>}
        {grazing && <>
          <div><dt>Fourrage sur cette case</dt><dd>{grazing.available > 0 && grazing.available < .0005 ? '< 0,1 %' : foragePercent.format(grazing.available)}</dd></div>
          <div><dt>Pâturage ici</dt><dd>{!grazing.habitat ? 'Hors de son habitat' : grazing.available === 0 ? 'Fourrage épuisé ou absent' :
            'Possible au calme'}</dd></div>
        </>}</dl>
      <p>{fauna[animal.species].description}</p>
      {grazing && <p>Le stock de la case x {Math.floor(animal.x)}, y {Math.floor(animal.y)} diminue quand un herbivore y broute. La végétation repousse avec le temps.</p>}
      {animal.kind === 'predator' && <p>{!adult ? 'Le jeune suit ses parents.' : predatorSeeksFood(animal) ?
        'Sa faim peut le pousser à chercher un repas.' : predatorSeeksGame(animal) ?
        'Il peut chercher de la nourriture pour reconstituer ses réserves.' : 'Il est assez rassasié pour patrouiller.'}</p>}
    </section>
    <section className="natural-details"><h3>Reproduction</h3>
      {breeding.reasons.length > 0 ? <>
        <p>Ce qui retarde une naissance</p>
        <ul className="breeding-reasons">{breeding.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
      </> : <p>Les conditions sont réunies pour une naissance{breeding.partner ? ` avec ${breeding.partner}` : ''}.</p>}
      <dl>
        <div><dt>Âge</dt><dd>{formatIndividualAge(age)} · {adult ? 'Adulte' : 'Juvénile'}</dd></div>
        <div><dt>Date d’observation</dt><dd>{formatIslandDate(at, calendar)}</dd></div>
        <div><dt>Réserves de reproduction</dt><dd>{reserve} %</dd></div>
        {(animal.reproductionCooldown ?? 0) > 0 && <div><dt>Délai restant</dt><dd>{formatIslandDuration(animal.reproductionCooldown ?? 0)}</dd></div>}
        {breeding.island && <div><dt>Population de l’espèce sur l’île</dt><dd>{breeding.population} / {breeding.capacity}</dd></div>}
      </dl>
      <p>La maturité arrive à {formatIndividualAge(breeding.minimumAge)}.
        {' '}Deux adultes de la même espèce peuvent avoir un petit au calme, à {number.format(breeding.partnerRange)} cases ou moins,
        avec au moins {number.format(breeding.minimumReserve * 100)} % de réserves chacun.
        {' '}{animal.kind === 'predator' ? 'Ce prédateur refait ses réserves en capturant une proie.' : 'Cet herbivore refait ses réserves en se nourrissant dans son habitat.'}</p>
    </section>
    <section className="natural-details"><h3>Journal de l’animal</h3>
      {animal.fireInjury && <p>Dernière brûlure il y a {number.format(Math.max(0, at - animal.fireInjury.at))} s de simulation.</p>}
      {(animal.smokeLoad ?? 0) > 0 && <p>Irritation respiratoire · {foragePercent.format(animal.smokeLoad ?? 0)}</p>}
      {animal.logs?.length ? <ol className="obs-journal">{animal.logs.slice().reverse().map((entry, i) => <li key={i}>{entry}</li>)}</ol> :
        <p>Aucun événement observé pour le moment.</p>}
    </section>
  </>
}

function BodyDetails({ body }: { body: Remains }) {
  const stage = decayStage(body.decay)
  return <section className="natural-details"><h3>Sur le terrain</h3>
    <dl><div><dt>État</dt><dd>{stage === 'bones' && !availableBones(body) ? 'Os tous prélevés' : stages[stage]}</dd></div>
      {stage === 'bones' && <div><dt>Os détachables restants</dt><dd>{availableBones(body)}</dd></div>}
      {body.species !== 'human' && <div><dt>Peau</dt><dd>{body.hideTaken ? 'Déjà prélevée' : stage === 'bones' ? 'Décomposée' : 'Disponible'}</dd></div>}
    </dl>
    {body.species !== 'human' && <p>{stage === 'bones' ? 'Les os encore présents peuvent être détachés et transportés.' :
      !body.hideTaken ? 'Un humain qui explore cette dépouille peut en prélever la peau et la porter.' : 'La dépouille poursuit sa décomposition.'}</p>}
  </section>
}

const plantStages = { seed: 'Graine en terre', sapling: 'Jeune pousse', regrowing: 'Baies en croissance', ripe: 'Baies mûres' } as const
function ShrubDetails({ plant, at, fiberKg }: Extract<NatureSubject, { kind: 'shrub' }>) {
  const alert = plant.stressSignal
  return <><section className="natural-details"><h3>Reproduction</h3>
    <dl><div><dt>État</dt><dd>{plantStages[plantStage(plant, at)]}</dd></div>
      <div><dt>Fibres disponibles</dt><dd>{mass(fiberKg)}</dd></div></dl>
    <p>Deux buissons mûrs de la même espèce peuvent échanger du pollen. Leur graine peut germer sur un terrain favorable à proximité.</p>
    {plant.pollination && <p>Dernière pollinisation avec {speciesLabel(plant.kind, plant.pollination.partnerId)} à {number.format(plant.pollination.at)} s.</p>}
  </section>
    <section className="natural-details"><h3>Communication</h3>
      <p>{alert ? `Signal de stress de ${speciesLabel(plant.kind, alert.fromId)} à ${number.format(alert.at)} s.` : 'Aucun signal de stress reçu.'}</p>
      {alert && at < alert.at + SHRUB_STRESS_SECONDS && <p>La floraison est suspendue pour {Math.ceil(alert.at + SHRUB_STRESS_SECONDS - at)} s.</p>}
    </section>
  </>
}

export function NatureInspector({ subject, calendar, family, onClose, onInspect }: {
  subject: NatureSubject; calendar?: World['calendar']; family: FamilyDetails; onClose(): void; onInspect(id: string): void
}) {
  const title = useId()
  let name: string, generation: number | undefined, eyebrow: string
  let details: ReactNode
  let Icon = Leaf
  switch (subject.kind) {
    case 'animal':
      name = individualLabel(subject.animal)
      generation = subject.animal.generation ?? 1
      eyebrow = 'Faune de l’archipel'
      Icon = PawPrint
      details = <AnimalDetails {...subject} calendar={calendar} />
      break
    case 'shrub':
      name = individualLabel(subject.plant)
      generation = subject.plant.generation ?? 1
      eyebrow = 'Flore de l’archipel'
      details = <ShrubDetails {...subject} />
      break
    case 'tree': {
      const { tree } = subject
      name = tree.label
      generation = tree.generation
      eyebrow = 'Forêt de l’archipel'
      const stage = { adult: 'Arbre adulte', sapling: 'Jeune pousse', dead: 'Bois mort' } as const
      const cut = tree.woodcut
      const fallen = cut?.fallenAt !== undefined
      const title = fallen ? (cut.remainingKg > 0 ? 'Arbre abattu' : 'Souche') : tree.stage !== 'dead' && cut ? 'Arbre en cours de coupe' : stage[tree.stage]
      details = <section className="natural-details"><h3>{title}</h3>
        <dl>
          <div><dt>Taille</dt><dd>{treeSizeNames[tree.size]}</dd></div>
          {!fallen && <div><dt>Largeur de la couronne</dt><dd>{number.format(tree.crownWidth)} cases</dd></div>}
          {!fallen && <div><dt>Branches disponibles</dt><dd>{mass(tree.branchMass)}</dd></div>}
          {cut && !fallen && <div><dt>Avancement de la coupe</dt><dd>{Math.floor(cut.progress * 100)} %</dd></div>}
          {cut && <div><dt>{fallen ? 'Bois restant dans le tronc' : 'Bois du tronc'}</dt><dd>{mass(cut.remainingKg)}</dd></div>}
          {cut?.fallenAt !== undefined && <div><dt>Abattu le</dt><dd>{formatIslandDate(cut.fallenAt, calendar)}</dd></div>}
          <div><dt>Origine</dt><dd>{{ wild: 'Arbre sauvage fondateur', seed: 'Semis naturel', divine: 'Plantation divine' }[tree.origin]}</dd></div>
          {tree.appearedAt !== null && <div><dt>Apparition</dt><dd>{formatIslandDate(tree.appearedAt, calendar)}</dd></div>}
        </dl>
        {fallen ? <p>{cut.remainingKg > 0 ? 'Le tronc couché peut être débité sur place. Chaque morceau détaché apparaît au sol et peut être transporté.' :
          'Le stock du tronc est épuisé. La souche marque l’emplacement de l’arbre.'}</p> :
          tree.stage !== 'dead' && <p>Au printemps, deux arbres adultes de la même espèce peuvent échanger du pollen et donner naissance à une pousse.</p>}
        {tree.logs.length > 0 && <ol className="obs-journal">{tree.logs.slice().reverse().map((entry, i) => <li key={i}>{entry}</li>)}</ol>}
      </section>
      break
    }
    case 'deceased':
      name = subject.record?.label ?? (subject.body ? remainsLabel(subject.body) : subject.id)
      generation = subject.record?.generation
      eyebrow = 'Individu décédé'
      Icon = Bone
      details = <>
        {(subject.record?.death || (subject.record?.species ?? subject.body?.species) === 'human') && <section className="natural-details">
          <h3>Journal individuel</h3>
          {subject.record?.death ? <>
            <dl>
              <div><dt>Cause du décès</dt><dd>A succombé {subject.record.death.cause}.</dd></div>
              {subject.record.death.age !== undefined && <div><dt>Âge au décès</dt><dd>{formatIndividualAge(subject.record.death.age)}</dd></div>}
              <div><dt>Date du décès</dt><dd>{formatIslandDate(subject.record.death.at, calendar)}</dd></div>
            </dl>
            <DamageSummary history={subject.record.death.healthHistory} />
            <ol className="obs-journal">{subject.record.death.logs.slice().reverse().map((entry, i) => <li key={i}>{entry}</li>)}</ol>
          </> : <p>Cette ancienne archive ne précise pas la cause du décès.</p>}
        </section>}
        <DecisionHistory decisions={subject.record?.death?.decisions} title="Décisions successives avant le décès" />
        {subject.body && <BodyDetails body={subject.body} />}
      </>
      break
  }
  return <ObservationDialog variant="inspector" titleId={title} onClose={onClose}>
    <header className="obs-head">
      <span className="obs-seal"><Icon aria-hidden="true" /></span>
      <div className="obs-head-copy"><p className="obs-eyebrow">{eyebrow}</p>
        <h2 id={title}>{name}</h2>
        {generation && <p className="obs-subtitle">Génération {generation}</p>}
      </div>
      <CloseObservation onClose={onClose} />
    </header>
    <div className="obs-scroll obs-tabpanel natural-profile">
      {details}
      <h3 className="family-heading">Famille</h3>
      <FamilyPanel family={family} onInspect={onInspect} />
    </div>
  </ObservationDialog>
}
