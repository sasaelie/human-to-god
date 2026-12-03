import { FRESH_DECAY_LIMIT } from '../engine/organicDecay'
import { useId } from 'react'
import { Box, Droplets } from 'lucide-react'
import { brineConcentration, describeComposition } from '../engine/chemistry'
import { animalNames, archivedIndividual, individualLabel, remainsLabel } from '../engine/family'
import { inspectTree } from '../engine/forest'
import { implementLife } from '../engine/implementUse'
import { materialLabel, materialMass, materialNames, materialPosition, materialProperties, materialShelterAt } from '../engine/materials'
import { describePractice } from '../engine/brain/materialLearning'
import type { BrinePool } from '../types/chemistry'
import type { MaterialObject } from '../types/materials'
import type { Human, Position, World } from '../types/simulation'
import { CloseObservation, ObservationDialog } from './InspectorSheet'

const quantity = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
const coordinates = (p: Position) => `x ${quantity.format(p.x)} · y ${quantity.format(p.y)}`
const percentage = (n: number) => `${quantity.format(n * 100)} %`
export function mass(kg: number) {
  if (kg > 0 && kg < .00001) return '< 0,01 g'
  return kg >= 1 ? `${quantity.format(kg)} kg` : `${quantity.format(kg * 1000)} g`
}

export type MaterialLink = { kind: 'individual' | 'pool' | 'object'; id: string; label: string }
type Origin = { text: string; link?: MaterialLink }
export type CarriedSummary = { id: string; label: string; kg: number; worn: boolean }
export const summarizeObject = (object: MaterialObject): CarriedSummary => ({
  id: object.id, label: materialLabel(object), kg: materialMass(object), worn: object.location.kind === 'carried' && !!object.location.worn,
})

function originOf(world: World, id: string): Origin {
  if (id.startsWith('terrain-')) {
    const tile = Number(id.slice(8))
    if (Number.isInteger(tile) && tile >= 0 && tile < world.tiles.length) {
      return { text: `Terrain · ${coordinates({ x: tile % world.width + .5, y: Math.floor(tile / world.width) + .5 })}` }
    }
  }
  const pool = world.brinePools?.find(p => p.id === id)
  if (pool) return { text: 'Bassin côtier', link: { kind: 'pool', id, label: 'Voir le bassin d’origine' } }
  const tree = id.startsWith('tree-') ? inspectTree(world, id) : undefined
  const shrub = id.startsWith('resource-') ? world.resources.find(plant => plant.id === id) : undefined
  const body = world.remains?.find(item => item.sourceId === id)
  const label = tree?.label ?? (shrub && individualLabel(shrub)) ?? archivedIndividual(world, id)?.label ?? (body && remainsLabel(body))
  return label ? { text: label, link: { kind: 'individual', id, label: `Voir la fiche de ${label}` } } : { text: id }
}

export function materialDetails(world: World, object: MaterialObject) {
  const origins: Record<string, Origin> = {}
  const fragmentParents: Record<string, MaterialLink> = {}
  for (const part of object.parts) {
    if (part.sourceId && !origins[part.sourceId]) origins[part.sourceId] = originOf(world, part.sourceId)
    if (!part.fragmentOf) continue
    const parent = world.objects?.find(item => item.id !== object.id && item.parts.some(piece => piece.id === part.fragmentOf))
    if (parent) fragmentParents[part.fragmentOf] = { kind: 'object', id: parent.id, label: 'Voir l’objet d’origine' }
  }
  const location = object.location
  const carrier = location.kind === 'carried' ? world.humans.find(h => h.id === location.humanId) : undefined
  const basin = location.kind === 'ground' && world.brinePools?.find(pool =>
    Math.floor(pool.x) === Math.floor(location.x) && Math.floor(pool.y) === Math.floor(location.y))
  return {
    kind: 'object' as const, object: structuredClone(object), point: materialPosition(world, object), origins, fragmentParents,
    carrier: carrier && { kind: 'individual' as const, id: carrier.id, label: carrier.name },
    basinId: basin ? basin.id : undefined,
    localCover: location.kind === 'ground' ? materialShelterAt(world, location.x, location.y) : 0,
  }
}

export type MaterialSubject = ReturnType<typeof materialDetails> | { kind: 'pool'; pool: BrinePool; objects: CarriedSummary[]; spring: boolean }
type Open = (link: Pick<MaterialLink, 'kind' | 'id'>) => void

function ObjectDetails({ subject, onOpen }: { subject: ReturnType<typeof materialDetails>; onOpen: Open }) {
  const { object, origins, point, carrier } = subject
  return <>
    <dl className="material-properties">
      <div><dt>Emplacement</dt><dd>{carrier ? <button className="material-link" onClick={() => onOpen(carrier)}>Porté par {carrier.label}</button> : 'Au sol'}</dd></div>
      {object.location.kind === 'carried' && object.location.worn && <div><dt>Port</dt><dd>Sur les épaules</dd></div>}
      {object.implement && <div><dt>Utilisations restantes</dt><dd>{object.implement.uses} sur {implementLife}</dd></div>}
      {object.location.tool && <div><dt>Façonnage</dt><dd>{object.location.tool === 'basket' ? 'Panier tressé' : 'Brassard d’écorce'}</dd></div>}
      {object.location.kind === 'ground' && object.location.tool === 'basket' && <div><dt>Contenu du panier</dt><dd>{object.location.berry === 'berry_safe' ? 'Baie ambre' : object.location.berry === 'berry_toxic' ? 'Baie pourpre' : 'Vide'}</dd></div>}
      {point && <div><dt>Position</dt><dd>{coordinates(point)}</dd></div>}
      {subject.basinId && <div><dt>Terrain</dt><dd><button className="material-link" onClick={() => {
        if (subject.basinId) onOpen({kind: 'pool', id: subject.basinId})
      }}>Voir le bassin côtier</button></dd></div>}
      <div><dt>Masse des pièces</dt><dd>{mass(materialMass(object))}</dd></div>
      <div><dt>Humidité</dt><dd>{percentage(object.wetness)}</dd></div>
      <div><dt>Surface abrasée</dt><dd>{percentage(object.abrasion)}</dd></div>
      {subject.localCover > 0 && <div><dt>Couvert des objets à cet endroit</dt><dd>{percentage(subject.localCover)}</dd></div>}
    </dl>
    <section><h3>Pièces et origines</h3>
      <ul className="material-parts">{object.parts.map(part => {
        const origin = part.sourceId ? origins[part.sourceId] : undefined
        const originLink = origin?.link
        const parent = part.fragmentOf ? subject.fragmentParents[part.fragmentOf] : undefined
        const properties = materialProperties[part.kind]
        return <li key={part.id}><strong>{part.kind === 'branch' && part.woodForm === 'billet' ? 'Bois débité' : materialNames[part.kind]} · {mass(part.mass)}</strong>
          {part.fireStone && <p>Pierre à feu · peut servir à l’allumage.</p>}
          {part.lit && <p>Le bois brûle.</p>}
          {part.kind === 'meat' && <p>{(part.decay ?? 0) >= FRESH_DECAY_LIMIT ? 'Viande avariée' : 'Viande comestible'} · décomposition {percentage(part.decay ?? 0)}</p>}
          {part.kind === 'meat' && <p>Cuisson · {(part.cooked ?? 0) >= 1 ? 'Cuite' : part.cooked ? `${percentage(part.cooked)} de la cuisson` : 'Crue'}</p>}
          {part.species && <p>Espèce d’origine · {animalNames[part.species]}</p>}
          <p>Origine · {origin?.text ?? 'Non consignée'}</p>
          {originLink && <button className="material-link" onClick={() => onOpen(originLink)}>{originLink.label}</button>}
          {part.fragmentOf && <p>Fragment de la pièce {part.fragmentOf}.</p>}
          {parent && <button className="material-link" onClick={() => onOpen(parent)}>{parent.label}</button>}
          <details className="material-relative"><summary>Propriétés mécaniques de la matière</summary>
            <p>Échelle relative du jeu, de 0 à 1.</p>
            <dl className="material-properties">
              <div><dt>Dureté</dt><dd>{quantity.format(properties.hardness)}</dd></div>
              <div><dt>Rugosité initiale</dt><dd>{quantity.format(properties.roughness)}</dd></div>
              <div><dt>Souplesse</dt><dd>{quantity.format(properties.flexibility)}</dd></div>
            </dl>
          </details>
        </li>
      })}</ul>
    </section>
    <section><h3>Composition</h3>
      <ul className="material-parts">{describeComposition(object).map(item =>
        <li key={item.label}><strong>{item.label}{item.formula && ` · ${item.formula}`}</strong>{item.note && <p>{item.note}</p>}</li>)}</ul>
    </section>
  </>
}

function ObjectLinks({ objects, onOpen }: { objects: CarriedSummary[]; onOpen(id: string): void }) {
  return <ul className="material-parts">{objects.map(item => <li key={item.id}>
    <button className="material-link" onClick={() => onOpen(item.id)}>{item.label} · {mass(item.kg)}{item.worn && ' · sur les épaules'}</button>
  </li>)}</ul>
}

export function MaterialInspector({ subject, onOpen, onClose }: { subject: MaterialSubject; onOpen: Open; onClose(): void }) {
  const id = useId()
  const Icon = subject.kind === 'pool' ? Droplets : Box
  return <ObservationDialog variant="inspector" titleId={id} onClose={onClose}>
    <header className="obs-head">
      <span className="obs-seal"><Icon aria-hidden="true" /></span>
      <div className="obs-head-copy"><p className="obs-eyebrow">{subject.kind === 'pool' ? 'Eaux de l’archipel' : 'Matière de l’archipel'}</p>
        <h2 id={id}>{subject.kind === 'pool' ? 'Bassin côtier' : !subject.object.implement && subject.object.parts.length > 1 ?
          `Assemblage de ${subject.object.parts.length} pièces` : materialLabel(subject.object)}</h2>
      </div>
      <CloseObservation onClose={onClose} />
    </header>
    <div className="obs-scroll obs-tabpanel material-sheet" tabIndex={0} aria-label="Propriétés observées">
      {subject.kind === 'object' ? <ObjectDetails subject={subject} onOpen={onOpen} /> : <>
        <dl className="material-properties">
          <div><dt>État</dt><dd>{subject.pool.waterKg > 0 ? 'En eau' : 'À sec'}</dd></div>
          <div><dt>Position</dt><dd>{coordinates(subject.pool)}</dd></div>
          <div><dt>Eau</dt><dd>{mass(subject.pool.waterKg)}</dd></div>
          <div><dt>Capacité en eau</dt><dd>{mass(subject.pool.capacityKg)}</dd></div>
          {subject.spring && <div><dt>Apport d’eau douce</dt><dd>Source active</dd></div>}
          <div><dt>Sel dissous</dt><dd>{mass(subject.pool.dissolvedSaltKg)}</dd></div>
          {subject.pool.waterKg > 0 && <div><dt>Sel en proportion de la solution</dt><dd>{percentage(brineConcentration(subject.pool))}</dd></div>}
          {!!subject.pool.runoffSaltKg && <div><dt>Sel emporté par débordement (cumul)</dt><dd>{mass(subject.pool.runoffSaltKg)}</dd></div>}
        </dl>
        <p>La pluie apporte de l’eau douce. L’évaporation concentre le sel et peut laisser des cristaux au sol. Quand le bassin déborde, l’eau emporte du sel dissous.</p>
        {subject.objects.length > 0 && <section><h3>Objets sur place</h3>
          <ObjectLinks objects={subject.objects} onOpen={id => onOpen({kind: 'object', id})} /></section>}
      </>}
    </div>
  </ObservationDialog>
}

export function HumanObjects({ human, objects, predictions, onOpen, onJournal }: {
  human: Human; objects: CarriedSummary[]; predictions?: string[]; onOpen(id: string): void; onJournal(): void
}) {
  const practices = human.materialKnowledge ?? []
  return <div className="material-sheet">
    <section><h3>Objets transportés</h3>
      {objects.length ? <ObjectLinks objects={objects} onOpen={onOpen} /> : <p>Aucun objet matériel transporté.</p>}
    </section>
    {predictions && <section><h3>Gestes prévus par l’Illumination</h3>
      {predictions.length ? <ul className="material-parts">{predictions.map(line => <li key={line}>{line}</li>)}</ul> :
        <p>Aucune paire de pièces à comparer à portée de ses mains.</p>}
    </section>}
    <section><h3>Gestes et découvertes</h3>
      {human.shelterLesson && <p>Abri essayé avec {human.shelterLesson.materials.map(kind => materialNames[kind]).join(' + ')}.
        {' '}Confiance dans cet assemblage · {percentage(human.shelterLesson.confidence)}.</p>}
      {!!human.implementMemory?.length && <ul className="material-parts">{human.implementMemory.map(practice =>
        <li key={practice.parts.join('+')}>{practice.parts.map(kind => materialNames[kind]).join(' + ')}
          {' · '}{practice.trials} {practice.trials === 1 ? 'essai' : 'essais'} en chasse ou en défense ·
          {' '}utilité observée {quantity.format(practice.value)}</li>)}</ul>}
      {practices.length ? <ul className="material-parts">{practices.map((practice, index) =>
        <li key={index}><p>{describePractice(practice)}</p><small>Confiance · {percentage(practice.confidence)}</small></li>)}</ul> :
        <p>Aucune expérience de manipulation mémorisée.</p>}
      <button className="material-link" onClick={onJournal}>Lire le journal individuel</button>
    </section>
  </div>
}
