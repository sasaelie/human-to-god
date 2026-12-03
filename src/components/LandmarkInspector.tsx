import { useId } from 'react'
import { Flame, House, Mountain, PawPrint, Sailboat } from 'lucide-react'
import { caveAt, shelteredCave, worldCaves } from '../engine/caves'
import { caveSmokeReadings, directionName } from '../renderer/sensoryIllustration'
import { CANOE_WOOD, CANOE_FIBER, canoeReady } from '../engine/illumination/canoes'
import { dryHutGround, HUT_CAPACITY, HUT_COVER_KG, HUT_FRAME_KG, hutComplete, hutOccupants } from '../engine/hutStructure'
import { animalNames, archivedIndividual } from '../engine/family'
import type { LandmarkHit } from '../renderer/landmarkIllustration'
import type { World } from '../types/simulation'
import { CloseObservation, ObservationDialog } from './InspectorSheet'
import { mass, summarizeObject } from './MaterialInspector'

export function surveyLandmark(world: World, site: LandmarkHit) {
  function person(id: string) {
    const human = world.humans.find(candidate => candidate.id === id)
    const label = human?.name ?? archivedIndividual(world, id)?.label
    return { id, label: label ?? id, identified: !!label }
  }
  if (site.kind === 'hut') {
    const hut = world.huts?.find(entry => entry.id === site.id)
    if (!hut) return
    return { kind: 'hut' as const, ready: hutComplete(hut), usable: dryHutGround(world, hut), frame: hut.frameKg, cover: hut.coverKg, builder: person(hut.builderId),
      residents: hutOccupants(world, hut).map(person) }
  }
  if (site.kind === 'canoe') {
    const boat = world.canoes?.find(entry => entry.id === site.id)
    if (!boat) return
    return { kind: 'canoe' as const, ready: canoeReady(boat), wood: boat.wood, fiber: boat.fiber, formed: boat.formed,
      builder: person(boat.builderId), pilot: boat.pilotId ? person(boat.pilotId) : undefined }
  }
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
  const Icon = { cave: Mountain, hut: House, canoe: Sailboat, hearth: Flame, track: PawPrint }[subject.kind]
  const label = { cave: 'Grotte', hut: 'Cabane', canoe: 'Pirogue', hearth: 'Foyer', track: 'Empreinte' }[subject.kind]
  function personLink(person: { id: string; label: string; identified: boolean }) {
    return person.identified ? <button className="material-link" onClick={() => onIndividual(person.id)}>{person.label}</button> : person.label
  }
  return <ObservationDialog variant="inspector" titleId={title} onClose={onClose}>
    <header className="obs-head">
      <span className="obs-seal"><Icon aria-hidden="true" /></span>
      <div className="obs-head-copy"><h2 id={title}>{label}</h2></div>
      <CloseObservation onClose={onClose} />
    </header>
    <div className="obs-scroll obs-tabpanel material-sheet" tabIndex={0} aria-label="État du lieu">
      {subject.kind === 'hut' ? <>
        <dl className="material-properties">
          <div><dt>État</dt><dd>{!subject.usable ? 'Terrain exposé au feu ou inondé' : subject.ready ? 'Habitable' : 'En construction'}</dd></div>
          <div><dt>Constructeur</dt><dd>{personLink(subject.builder)}</dd></div>
          {subject.ready ? <div><dt>Places libres</dt><dd>{subject.usable ? Math.max(0, HUT_CAPACITY - subject.residents.length) : 0} sur {HUT_CAPACITY}</dd></div> : <>
            <div><dt>Bois de la charpente</dt><dd>{mass(subject.frame)} / {mass(HUT_FRAME_KG)}</dd></div>
            <div><dt>Couverture posée</dt><dd>{mass(subject.cover)} / {mass(HUT_COVER_KG)}</dd></div>
          </>}
        </dl>
        {subject.ready && <section><h3>Occupants · {subject.residents.length} / {HUT_CAPACITY}</h3>
          {subject.residents.length ? <ul className="material-parts">{subject.residents.map(resident =>
            <li key={resident.id}>{personLink(resident)}</li>)}</ul> : <p>{subject.usable ? 'La cabane est libre.' : 'La cabane est évacuée.'}</p>}
        </section>}
      </> : subject.kind === 'canoe' ? <>
        <dl className="material-properties">
          <div><dt>État</dt><dd>{subject.pilot ? 'En navigation' : subject.ready ? 'Libre' : 'En construction'}</dd></div>
          <div><dt>Constructeur</dt><dd>{personLink(subject.builder)}</dd></div>
          {subject.pilot && <div><dt>À bord</dt><dd>{personLink(subject.pilot)}</dd></div>}
          {!subject.ready && <>
            <div><dt>Bois de la coque</dt><dd>{mass(subject.wood)} / {mass(CANOE_WOOD)}</dd></div>
            <div><dt>Fibres incorporées</dt><dd>{mass(subject.fiber)} / {mass(CANOE_FIBER)}</dd></div>
            <div><dt>Façonnage de la coque</dt><dd>{Math.round(subject.formed * 100)} %</dd></div>
          </>}
        </dl>
      </> : subject.kind === 'track' ? <>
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
      {(subject.kind === 'hearth' || subject.kind === 'cave') && <section><h3>{subject.kind === 'cave' ? 'Au sol dans la grotte' : 'Sur le foyer'}</h3>
        {subject.objects.length ? <ul className="material-parts">{subject.objects.map(object =>
          <li key={object.id}><button className="material-link" onClick={() => onObject(object.id)}>{object.label} · {mass(object.kg)}</button></li>)}</ul> :
          <p>Aucun objet déposé.</p>}
      </section>}
    </div>
  </ObservationDialog>
}
