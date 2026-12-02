import { useId } from 'react'
import { Flame, Mountain, PawPrint } from 'lucide-react'
import { caveAt, shelteredCave, worldCaves } from '../engine/caves'
import { caveSmokeReadings, directionName } from '../renderer/sensoryIllustration'
import { animalNames } from '../engine/family'
import type { LandmarkHit } from '../renderer/landmarkIllustration'
import type { World } from '../types/simulation'
import { CloseObservation, ObservationDialog } from './InspectorSheet'
import { mass, summarizeObject } from './MaterialInspector'

export function surveyLandmark(world: World, site: LandmarkHit) {
  if (site.kind === 'track') {
    const mark = world.tracks?.find(t => t.x === site.x && t.y === site.y && t.at === site.at)
    if (!mark) return
    const direction = directionName({ x: Math.cos(mark.heading), y: Math.sin(mark.heading) })
    return { kind: 'track' as const, species: animalNames[mark.species], surface: mark.surface === 'snow' ? 'Neige' : 'Boue',
      direction, age: Math.floor(Math.max(0, world.elapsedSeconds - mark.at)), strength: Math.round(mark.strength * 100) }
  }
  if (site.kind === 'hearth') {
    const fire = world.fires?.find(entry => entry.hearth && entry.cell === site.cell)
    if (!fire) return
    const objects = (world.objects ?? []).filter(({ location }) => location.kind === 'ground' &&
      Math.floor(location.x) + Math.floor(location.y) * world.width === site.cell).map(summarizeObject)
    return { kind: 'hearth' as const, intensity: fire.intensity, fuelKg: fire.fuel, objects }
  }
  const cave = worldCaves(world).find(entry => entry.id === site.id)
  if (!cave) return
  const residents = [
    ...world.humans.filter(person => person.health > 0 && shelteredCave(world, person)?.id === cave.id)
      .map(person => ({ id: person.id, label: person.name })),
    ...world.animals.filter(animal => shelteredCave(world, animal)?.id === cave.id)
      .map(animal => ({ id: animal.id, label: animalNames[animal.species] })),
  ]
  const objects = (world.objects ?? []).filter(({ location }) => location.kind === 'ground' &&
    caveAt(world, location.x, location.y)?.id === cave.id).map(summarizeObject)
  const smoke = caveSmokeReadings(world, cave)
  return { kind: 'cave' as const, capacity: cave.capacity, residents, objects,
    entranceSmoke: Math.round(smoke.entrance * 100), interiorSmoke: Math.round(smoke.interior * 100) }
}

export type LandmarkView = NonNullable<ReturnType<typeof surveyLandmark>>

export function LandmarkInspector({ subject, onIndividual, onObject, onClose }: {
  subject: LandmarkView; onIndividual(id: string): void; onObject(id: string): void; onClose(): void
}) {
  const title = useId()
  const Icon = subject.kind === 'cave' ? Mountain : subject.kind === 'hearth' ? Flame : PawPrint
  return <ObservationDialog variant="inspector" titleId={title} onClose={onClose}>
    <header className="obs-head">
      <span className="obs-seal"><Icon aria-hidden="true" /></span>
      <div className="obs-head-copy"><h2 id={title}>{subject.kind === 'cave' ? 'Grotte' : subject.kind === 'hearth' ? 'Foyer' : 'Empreinte'}</h2></div>
      <CloseObservation onClose={onClose} />
    </header>
    <div className="obs-scroll obs-tabpanel material-sheet" tabIndex={0} aria-label="État du lieu">
      {subject.kind === 'track' ? <>
        <dl className="material-properties">
          <div><dt>Animal passé</dt><dd>{subject.species}</dd></div>
          <div><dt>Sol du passage</dt><dd>{subject.surface}</dd></div>
          <div><dt>Direction au passage</dt><dd>Vers {subject.direction}</dd></div>
          <div><dt>Âge de la trace</dt><dd>{subject.age} s simulées</dd></div>
          <div><dt>Relief conservé</dt><dd>{subject.strength} %</dd></div>
        </dl>
      </> : subject.kind === 'cave' ? <>
        <p>La roche abrite ses occupants du vent et des précipitations et atténue le froid. Humains et animaux se partagent les places.</p>
        <dl className="material-properties"><div><dt>Fumée à l’entrée</dt><dd>{subject.entranceSmoke} %</dd></div>
          <div><dt>Fumée au fond</dt><dd>{subject.interiorSmoke} %</dd></div></dl>
        <section><h3>Occupants · {subject.residents.length} / {subject.capacity}</h3>
          {subject.residents.length > 0 ? <ul className="material-parts">{subject.residents.map(resident =>
            <li key={resident.id}><button className="material-link" onClick={() => onIndividual(resident.id)}>{resident.label}</button></li>)}</ul> :
            <p>La grotte est libre.</p>}
        </section>
      </> : <>
        <dl className="material-properties"><div><dt>Intensité du feu</dt><dd>{Math.round(subject.intensity * 100)} %</dd></div>
          <div><dt>Combustible restant</dt><dd>{mass(subject.fuelKg)}</dd></div></dl>
        <p>La chaleur se ressent autour du foyer. Se tenir dans les flammes brûle. Au contact des braises, la viande cuit et une branche peut s’enflammer.</p>
      </>}
      {subject.kind !== 'track' && <section><h3>{subject.kind === 'cave' ? 'Au sol dans la grotte' : 'Sur le foyer'}</h3>
        {subject.objects.length ? <ul className="material-parts">{subject.objects.map(object =>
          <li key={object.id}><button className="material-link" onClick={() => onObject(object.id)}>{object.label} · {mass(object.kg)}</button></li>)}</ul> :
          <p>Aucun objet déposé.</p>}
      </section>}
    </div>
  </ObservationDialog>
}
