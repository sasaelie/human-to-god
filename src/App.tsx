import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSmolPilot } from './lab/useSmolPilot'
import { Fingerprint, PawPrint, Sprout } from 'lucide-react'
import { GameCanvas, type GameCanvasHandle, type MapHit } from './components/GameCanvas'
import { ApparitionInspector } from './components/ApparitionInspector'
import { caveSmokeAt } from './engine/caveSmoke'
import { windDirectionAt } from './engine/wind'
import { directionName } from './renderer/sensoryIllustration'
import { caveClimateTemperature, shelteredCave } from './engine/caves'
import { canHarvestMeat } from './engine/cooking'
import { cellAt } from './engine/disasterTerrain'
import { CompassRose } from './components/CompassRose'
import { GodDock, initialChoices } from './components/GodDock'
import { InspectorSheet, type HumanInspection } from './components/InspectorSheet'
import { SelectedHumanPanel, type SelectedHuman } from './components/SelectedHumanPanel'
import { LandmarkInspector, surveyLandmark, type LandmarkView } from './components/LandmarkInspector'
import type { LandmarkHit } from './renderer/landmarkIllustration'
import { MaterialInspector, materialDetails, summarizeObject, type MaterialLink, type MaterialSubject } from './components/MaterialInspector'
import { NatureInspector, type NatureSubject } from './components/NatureInspector'
import { IslandJournalSheet } from './components/IslandJournalSheet'
import { WeatherSheet } from './components/WeatherSheet'
import { IslandStatsModal } from './components/IslandStatsModal'
import { MapControls } from './components/MapControls'
import { MapLegend } from './components/MapLegend'
import { NavigationGuide } from './components/NavigationGuide'
import type { GuideSectionId } from './components/guideContent'
import { TopBar } from './components/TopBar'
import { readIslandClock } from './components/worldDate'
import { isChargeablePower, type MapPower } from './engine/godPowers'
import { GameMenu } from './components/GameMenu'
import { CatchUpScreen, HomeScreen, LegacyAbsenceScreen, formatAbsence } from './components/HomeScreen'
import { consciousnessPreview, useWorldSession } from './hooks/useWorldSession'
import { inspectAnimalBreeding } from './engine/animalSociety'
import { availableForage } from './engine/forage'
import { inAnimalHabitat } from './engine/fauna'
import { climateOf, localAirTemperature, snowDepthAt, soilMoistureAt } from './engine/climate'
import { availableShrubFiber } from './engine/systems/resourceSystem'
import { canopyCoverAt } from './engine/exposure'
import { archivedIndividual, familyDetails, familyRecord, type FamilyDetails } from './engine/family'
import { inspectTree } from './engine/forest'
import { carriedObjects, materialOpportunities, materialShelterAt } from './engine/materials'
import { describeGesture } from './engine/brain/materialLearning'
import type { LanguageCommand } from './engine/language'
import type { SimulationEngine } from './engine/SimulationEngine'
import type { MapLayers } from './renderer/CanvasRenderer'
import type { MapView } from './renderer/camera'
import type { DivineApparition, IslandJournalEntry, Position, WeatherControl, World, WorldStats } from './types/simulation'

function entityCounts(world: World) {
  return {
    humans: world.humans.length,
    animals: world.animals.length,
    resources: world.resources.length,
  }
}

function readSelectedHuman(world: World, id: string, previous: SelectedHuman | null = null): SelectedHuman | null {
  const human = world.humans.find(candidate => candidate.id === id && candidate.health > 0)
  if (!human) return null
  const health = Math.round(human.health)
  const hunger = Math.round(human.hunger)
  const thirst = human.thirst === undefined ? undefined : Math.round(human.thirst)
  const energy = Math.round(human.energy)
  if (previous?.id === id && previous.name === human.name && previous.health === health &&
      previous.hunger === hunger && previous.thirst === thirst && previous.energy === energy) return previous
  return { id, name: human.name, health, hunger, thirst, energy }
}

type Observation = ({ kind: 'person' } & HumanInspection) |
  { kind: 'apparition'; sign: DivineApparition; at: number } |
  { kind: 'landmark'; subject: LandmarkView } |
  { kind: 'material'; subject: MaterialSubject } |
  { kind: 'nature'; subject: NatureSubject; family: FamilyDetails } | { kind: 'stats'; stats: WorldStats }
type ObservationTarget = { kind: 'landmark'; site: LandmarkHit } | { kind: 'apparition'; id: string } | { kind: 'person' | 'nature'; id: string; initialTab?: 'Paroles' } |
  { kind: 'object' | 'pool'; id: string; partIds?: readonly string[] } | { kind: 'stats' }

interface GameProps {
  simulation: SimulationEngine
  restored: boolean
  game: ReturnType<typeof useWorldSession>
}

function weatherReadings(world: World) {
  return {
    windTowards: directionName(windDirectionAt(world.seed, world.elapsedSeconds, world.calendar)),
    moisture: Math.round((world.surfaceMoisture ?? 0) * 100) / 100,
    maxSnowCm: Math.round(Math.max(0, ...(world.groundClimate?.snowCm ?? [])) * 10) / 10,
  }
}

function Game({ simulation, restored, game }: GameProps) {
  const { world, speed } = simulation
  const pilot = useSmolPilot(simulation)
  const { catchUp, returnSummary, onFrame } = game
  const catchingUp = catchUp !== null
  const [dismissedSummary, setDismissedSummary] = useState<typeof returnSummary>(null)
  const summary = !catchingUp && returnSummary !== dismissedSummary ? returnSummary : null
  const [counts, setCounts] = useState(() => entityCounts(world))
  const [view, setView] = useState<MapView>()
  const [layers, setLayers] = useState<MapLayers>({ relief: true, entities: true, labels: true })
  const [power, setPower] = useState<MapPower>('inspect')
  const [movingId, setMovingId] = useState<string | null>(null)
  const [angelOrigin, setAngelOrigin] = useState<Position | null>(null)
  const [choices, setChoices] = useState(initialChoices)
  const [climate, setClimate] = useState(() => climateOf(world))
  const [groundReadings, setGroundReadings] = useState(() => weatherReadings(world))
  const [clock, setClock] = useState(() => readIslandClock(world.elapsedSeconds, world.calendar))
  const [effectiveSpeed, setEffectiveSpeed] = useState<number>()
  const [showSignals, setShowSignals] = useState(true)
  const [guidePilot] = useState(() => !restored && consciousnessPreview())
  const [showWelcome, setShowWelcome] = useState(!restored && !guidePilot)
  const [menuOpen, setMenuOpen] = useState(false)
  const [islandPanel, setIslandPanel] = useState<'journal' | 'weather' | null>(null)
  const [journalEntries, setJournalEntries] = useState<readonly IslandJournalEntry[]>([])
  const [notice, setNotice] = useState<{ text: string; teaching?: boolean } | null>(null)
  const [guideSection, setGuideSection] = useState<GuideSectionId | null>(null)
  const [observation, setObservation] = useState<Observation | null>(null)
  const [selectedHuman, setSelectedHuman] = useState<SelectedHuman | null>(() =>
    guidePilot && world.humans[0] ? readSelectedHuman(world, world.humans[0].id) : null)
  const target = useRef<ObservationTarget | null>(guidePilot && selectedHuman ? { kind: 'person', id: selectedHuman.id } : null)
  const canvas = useRef<GameCanvasHandle>(null)

  const refreshCounts = useCallback(() => {
    setCounts((previous) =>
      previous.humans === world.humans.length &&
      previous.animals === world.animals.length &&
      previous.resources === world.resources.length
        ? previous
        : entityCounts(world),
    )
  }, [world])

  const closeObservation = useCallback(() => {
    target.current = null
    setObservation(null)
  }, [])

  // Sample the calendar and the observed individual together, including on an inspection between frames.
  const refreshSnapshot = useCallback(() => {
    pilot.checkOwner()
    const at = world.elapsedSeconds
    const date = readIslandClock(at, world.calendar)
    setClock(previous => previous.years === date.years && previous.day === date.day && previous.hour === date.hour ? previous : date)
    const next = climateOf(world, at)
    setClimate(previous => previous.season === next.season && previous.weather === next.weather &&
      previous.temperature === next.temperature && previous.windKph === next.windKph &&
      previous.relativeHumidity === next.relativeHumidity ? previous : next)
    setSelectedHuman(previous => previous && readSelectedHuman(world, previous.id, previous))
    const watching = target.current
    if (!watching) return
    if (watching.kind === 'landmark') {
      const subject = surveyLandmark(world, watching.site)
      if (subject) setObservation({ kind: 'landmark', subject })
      else { closeObservation(); setNotice({ text: watching.site.kind === 'track' ? 'Cette empreinte s’est effacée ou a été recouverte.' :
        watching.site.kind === 'hearth' ? 'Le foyer s’est éteint.' : 'L’observation de la grotte est terminée.' }) }
      return
    }
    if (watching.kind === 'stats') {
      setObservation({ kind: 'stats', stats: simulation.getStats() })
      return
    }
    if (watching.kind === 'object' || watching.kind === 'pool') {
      if (watching.kind === 'object') {
        const object = world.objects?.find(item => item.id === watching.id) ??
          world.objects?.find(item => item.parts.some(part => watching.partIds?.includes(part.id)))
        if (object) {
          target.current = { kind: 'object', id: object.id, partIds: object.parts.map(part => part.id) }
          setObservation({ kind: 'material', subject: materialDetails(world, object) })
          return
        }
      } else {
        const pool = world.brinePools?.find(item => item.id === watching.id)
        if (pool) {
          const objects = (world.objects ?? []).filter(({ location }) => location.kind === 'ground' &&
            Math.floor(location.x) === Math.floor(pool.x) && Math.floor(location.y) === Math.floor(pool.y)).map(summarizeObject)
          const spring = world.tiles[Math.floor(pool.y) * world.width + Math.floor(pool.x)]?.freshwater === 'spring'
          setObservation({ kind: 'material', subject: { kind: 'pool', pool: { ...pool }, objects, spring } })
          return
        }
      }
      closeObservation()
      setNotice({ text: 'L’observation de cette matière est terminée.' })
      return
    }
    if (watching.kind === 'apparition') {
      const sign = world.apparitions?.find(item => item.id === watching.id && at < item.expiresAt)
      if (sign) setObservation({ kind: 'apparition', sign: structuredClone(sign), at })
      else { closeObservation(); setNotice({ text: 'Cette apparition s’est dissipée.' }) }
      return
    }
    if (watching.kind === 'person') {
      const human = world.humans.find(candidate => candidate.id === watching.id && candidate.health > 0)
      if (human) {
        const contacts: Record<string, string> = {}
        const ids = new Set(human.cooperation?.ties?.map(tie => tie.id))
        if (human.cooperation?.warning) ids.add(human.cooperation.warning.fromId)
        if (human.cooperation?.lastFollow) ids.add(human.cooperation.lastFollow.leaderId)
        for (const id of ids) {
          const name = world.humans.find(person => person.id === id)?.name ?? archivedIndividual(world, id)?.label
          if (name) contacts[id] = name
        }
        const cell = cellAt(world, human)
        const inCave = !!shelteredCave(world, human)
        const outdoors = localAirTemperature(world, cell, next.temperature)
        const predictions = human.illuminatedAtAge === undefined ? undefined : [...new Set(
          materialOpportunities(world, human).flatMap(option => option.revealedChange === undefined ? [] :
            [describeGesture(option) + (option.revealedChange ? ' · modifierait les pièces' : ' · sans effet sur ces pièces')]),
        )]
        setObservation({
          predictions,
          nearbyClimate: { inCave, smoke: inCave ? caveSmokeAt(world, human.x, human.y) : 0,
            localDegrees: inCave ? caveClimateTemperature(outdoors) : outdoors, snowCm: inCave ? 0 : snowDepthAt(world, cell),
            moisture: soilMoistureAt(world, cell), airHumidity: next.relativeHumidity },
          kind: 'person', human: structuredClone(human), family: familyDetails(world, human.id, familyRecord(human)),
          canopyCover: canopyCoverAt(world, human.x, human.y), objectCover: materialShelterAt(world, human.x, human.y), at,
          wordbook: world.wordbook?.slice(), initialTab: watching.initialTab,
          carried: carriedObjects(world, human.id).map(summarizeObject), contacts,
        })
        return
      }
      // Keep the open journal on the same person when the living profile becomes an archive.
      target.current = { kind: 'nature', id: watching.id }
    }
    const animal = world.animals.find(candidate => candidate.id === watching.id)
    if (animal) {
      setObservation({
        kind: 'nature',
        subject: { kind: 'animal', animal: structuredClone(animal), breeding: inspectAnimalBreeding(world, animal), at,
          grazing: animal.kind === 'prey' ? {
            available: availableForage(world, animal, at), habitat: inAnimalHabitat(world, animal.species, animal.x, animal.y),
          } : undefined,
        },
        family: familyDetails(world, animal.id, familyRecord(animal)),
      })
      return
    }
    const shrub = world.resources.find(candidate => candidate.id === watching.id)
    if (shrub) {
      setObservation({ kind: 'nature', subject: { kind: 'shrub', plant: structuredClone(shrub), at, fiberKg: availableShrubFiber(world, shrub) }, family: familyDetails(world, shrub.id, familyRecord(shrub)) })
      return
    }
    if (watching.id.startsWith('tree-')) {
      const tree = inspectTree(world, watching.id)
      if (tree) {
        const lookup = (id: string) => {
          const entry = inspectTree(world, id)
          return { id, label: entry?.label ?? id, status: !entry ? 'unknown' as const : entry.stage === 'dead' ? 'dead' as const : 'living' as const }
        }
        setObservation({ kind: 'nature', subject: { kind: 'tree', tree }, family: {
          parents: (tree.parentIds ?? []).map(lookup), children: tree.children.map(lookup), hasRecord: true,
        } })
        return
      }
    }
    const record = archivedIndividual(world, watching.id)
    const body = world.remains?.find(candidate => candidate.sourceId === watching.id)
    if (!record && !body) { closeObservation(); return }
    setObservation({ kind: 'nature', subject: { kind: 'deceased', id: watching.id, record, body: body && { ...body } }, family: familyDetails(world, watching.id, record) })
  }, [world, simulation, closeObservation, pilot])

  const updateScale = useCallback((next: MapView) => {
    setView((previous) =>
      previous?.scale === next.scale && previous.zoomPercent === next.zoomPercent ? previous : next,
    )
  }, [])

  useEffect(() => {
    if (catchingUp) return
    return simulation.subscribeEvents((event) => canvas.current?.showEvent(event))
  }, [simulation, catchingUp])

  useEffect(() => {
    if (!summary) return
    const timer = window.setTimeout(() => setDismissedSummary(summary), 10_000)
    return () => window.clearTimeout(timer)
  }, [summary])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 2800)
    return () => window.clearTimeout(timer)
  }, [notice])

  useLayoutEffect(() => {
    if (catchingUp) return
    let lastHUD = -Infinity
    function refreshFrame() {
      canvas.current?.refreshEntities()
      const time = performance.now()
      if (time - lastHUD < 200) return
      lastHUD = time
      refreshCounts()
      refreshSnapshot()
      if (islandPanel === 'weather') {
        const readings = weatherReadings(world)
        setGroundReadings(previous => previous.moisture === readings.moisture && previous.maxSnowCm === readings.maxSnowCm &&
          previous.windTowards === readings.windTowards ? previous : readings)
      }
      if (islandPanel === 'journal') {
        const entries = world.journal ?? []
        setJournalEntries(previous => previous.at(-1) === entries.at(-1) ? previous : entries.slice())
      }
    }
    // Speed changes, including automatic pause, publish the settled tick before paint.
    refreshFrame()
    return onFrame(refreshFrame)
  }, [speed, world, onFrame, catchingUp, refreshCounts, refreshSnapshot, islandPanel])

  useLayoutEffect(() => {
    setEffectiveSpeed(undefined)
    if (speed !== 50 || catchingUp) return
    let wallAtSample = performance.now()
    let worldAtSample = world.elapsedSeconds
    return onFrame(() => {
      const now = performance.now()
      const wallSeconds = (now - wallAtSample) / 1000
      if (wallSeconds < 1) return
      const worldSeconds = world.elapsedSeconds - worldAtSample
      const observedSpeed = Math.min(speed, worldSeconds / wallSeconds)
      setEffectiveSpeed(observedSpeed < 10 ? Math.round(observedSpeed * 10) / 10 : Math.round(observedSpeed))
      wallAtSample = now
      worldAtSample = world.elapsedSeconds
    })
  }, [speed, catchingUp, onFrame, world])

  function cancelAngel() {
    setAngelOrigin(null)
    setNotice({ text: 'Placement de l’ange annulé.' })
  }

  useEffect(() => {
    if (!angelOrigin && !movingId) return
    const cancel = () => {
      if (angelOrigin) cancelAngel()
      else { setMovingId(null); setNotice({ text: 'Déplacement de l’objet annulé.' }) }
    }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel() }
    const hide = () => { if (document.hidden) cancel() }
    window.addEventListener('keydown', escape)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('keydown', escape)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [angelOrigin, movingId])

  function selectPower(next: MapPower) {
    setMovingId(null)
    setAngelOrigin(null)
    if (isChargeablePower(next)) {
      setChoices(previous => previous.phenomenon === next ? previous : { ...previous, phenomenon: next })
    }
    if (next === 'spawn_human' || next === 'illuminate' || next === 'spawn_angel' || next === 'spawn_dread') {
      setChoices(previous => previous.presence === next ? previous : { ...previous, presence: next })
    }
    setPower(next)
    setNotice(null)
    if (next === 'spawn_tree' || next === 'spawn_food') {
      setChoices(previous => previous.flora === next ? previous : { ...previous, flora: next })
    }
    if (next === 'spawn_tree') setLayers(previous => previous.relief ? previous : { ...previous, relief: true })
    if (next === 'move_object' || next === 'spawn_prey' || next === 'spawn_predator' || next === 'spawn_food' ||
        next === 'spawn_human' || next === 'illuminate' || next === 'spawn_dread' || next === 'spawn_angel') {
      setLayers(previous => previous.entities ? previous : { ...previous, entities: true })
    }
  }

  function inspectIndividual(id: string, initialTab?: 'Paroles') {
    const person = readSelectedHuman(world, id)
    setSelectedHuman(person)
    target.current = { kind: person ? 'person' : 'nature', id, initialTab }
    refreshSnapshot()
  }

  function inspectMaterial(link: Pick<MaterialLink, 'kind' | 'id'>) {
    if (link.kind === 'individual') { inspectIndividual(link.id); return }
    target.current = { kind: link.kind, id: link.id }
    setNotice(null)
    refreshSnapshot()
  }

  function mapTap(point: Position, radius: number, hit: MapHit, charge?: number) {
    setShowWelcome(false)
    if (power === 'move_object') {
      if (!movingId) {
        const object = hit.objectId && world.objects?.find(item => item.id === hit.objectId && item.location.kind === 'ground')
        const body = hit.remainsId && world.remains?.find(item => item.sourceId === hit.remainsId && canHarvestMeat(item))
        if (object) setMovingId(object.id)
        else if (body) setMovingId(body.sourceId)
        setNotice({ text: object ? 'Touchez le sol où déposer cet objet.' : body ? 'Touchez le sol où déposer la portion de viande.' :
          'Touchez un objet au sol ou une dépouille animale fraîche.' })
      } else {
        const result = game.onPower({ power: 'move_object', targetId: movingId, point, radius })
        if (result.ok || !(world.objects?.some(item => item.id === movingId && item.location.kind === 'ground') ||
          world.remains?.some(body => body.sourceId === movingId && canHarvestMeat(body)))) setMovingId(null)
        setNotice({ text: result.message })
        refreshSnapshot()
        canvas.current?.refreshEntities()
      }
      return
    }
    if (power === 'inspect' && hit.landmark) {
      setSelectedHuman(null)
      target.current = { kind: 'landmark', site: hit.landmark }
      setNotice(null)
      refreshSnapshot()
      return
    }
    if (power === 'illuminate') {
      if (hit.entityId && world.humans.some(person => person.id === hit.entityId)) illuminate(hit.entityId)
      else setNotice({ text: 'Touchez un humain vivant pour lui donner l’Illumination.' })
      return
    }
    if (power === 'inspect' && !layers.entities && !hit.treeId) {
      setSelectedHuman(null)
      setNotice({ text: 'Touchez un arbre visible ou activez le calque Habitants et ressources.' })
      return
    }
    if (power === 'spawn_angel' && !angelOrigin) {
      if (cellAt(world, point) < 0) { setNotice({ text: 'Choisissez un point dans la carte.' }); return }
      setAngelOrigin({ ...point })
      setNotice(null)
      return
    }
    const targetId = power === 'inspect' ? hit.apparitionId ?? hit.entityId ?? hit.objectId ?? hit.remainsId ?? hit.poolId ?? hit.treeId : power === 'smite' ? hit.entityId : undefined
    // A miss between two sprites strikes the ground under the pointer.
    const terrainOnly = power === 'smite' && (!layers.entities || !targetId)
    const impact = terrainOnly && hit.treePoint ? hit.treePoint : point
    const placement = { point: impact, radius, targetId, terrainOnly }
    const result = power === 'spawn_angel' && angelOrigin ? game.onPower({ ...placement, power, point: angelOrigin, destination: point }) :
      isChargeablePower(power) ? game.onPower({ ...placement, power, charge }) :
      power === 'spawn_tree' ? game.onPower({ ...placement, power, treeSpecies: choices.tree, treeSize: choices.treeSize }) :
      power === 'spawn_prey' ? game.onPower({ ...placement, power, species: choices.prey }) :
      power === 'spawn_predator' ? game.onPower({ ...placement, power, species: choices.predator }) :
      power === 'spawn_food' ? game.onPower({ ...placement, power, berryKind: choices.berry }) : game.onPower({ ...placement, power })
    if (power === 'spawn_angel' && result.ok) setAngelOrigin(null)
    if (power === 'inspect') {
      if (result.humanId && result.ok) {
        if (selectedHuman?.id === result.humanId) inspectIndividual(result.humanId)
        else setSelectedHuman(readSelectedHuman(world, result.humanId))
        setNotice(null)
        return
      }
      setSelectedHuman(null)
      if (!result.ok && selectedHuman) { setNotice(null); return }
    }
    if (power === 'inspect' && result.ok && result.apparitionId) {
      target.current = { kind: 'apparition', id: result.apparitionId }
      setNotice(null)
      refreshSnapshot()
      return
    }
    if (power === 'inspect' && result.ok && (result.objectId || result.poolId)) {
      if (result.objectId) inspectMaterial({ kind: 'object', id: result.objectId })
      else if (result.poolId) inspectMaterial({ kind: 'pool', id: result.poolId })
      return
    }
    const inspectedId = result.animalId ?? result.plantId ?? result.remainsId
    if (power === 'inspect' && result.ok && inspectedId) {
      target.current = { kind: 'nature', id: inspectedId }
      setNotice(null)
    } else {
      setNotice({ text: result.message })
    }
    refreshSnapshot()
    refreshCounts()
    canvas.current?.refreshEntities()
  }

  function illuminate(humanId: string) {
    const result = game.onPower({ power: 'illuminate', humanId })
    setNotice({ text: result.message, teaching: result.ok })
    if (result.ok) {
      setSelectedHuman(readSelectedHuman(world, humanId))
      if (guidePilot && target.current?.kind === 'person' && target.current.id === humanId) refreshSnapshot()
      else closeObservation()
      setIslandPanel(null)
      setLayers(previous => previous.entities ? previous : { ...previous, entities: true })
      window.requestAnimationFrame(() => canvas.current?.focusMap())
    }
    return result
  }

  function changeWeather(mode: WeatherControl) {
    const result = game.onPower({ power: 'weather', mode })
    setNotice({ text: result.message })
    refreshSnapshot()
    canvas.current?.refreshEntities()
  }

  function speak(command: LanguageCommand) {
    if (target.current?.kind !== 'person' || target.current.id !== command.humanId) {
      return { ok: false, message: 'Cette personne n’est plus sélectionnée.' }
    }
    const result = game.onPower(command)
    if (result.ok) refreshSnapshot()
    return result
  }

  function openJournal() {
    setJournalEntries(world.journal?.slice() ?? [])
    setIslandPanel('journal')
  }

  function openStats() {
    target.current = { kind: 'stats' }
    refreshSnapshot()
  }

  if (catchUp) return <CatchUpScreen {...catchUp} onHome={game.onHome} onPlayNowPaused={game.onPlayNowPaused} />

  function dismissReturnSummary() {
    if (summary) setDismissedSummary(summary)
  }

  let returnMessage = ''
  if (summary) {
    const { seconds, populationBefore, populationAfter } = summary
    const people = populationAfter > 1 ? 'humains' : 'humain'
    const outcome = populationBefore === populationAfter
      ? `l’île compte toujours ${populationAfter} ${people}.`
      : `la population est passée de ${populationBefore} à ${populationAfter} ${people}.`
    returnMessage = `Après le rejeu de ${formatAbsence(seconds)} d’absence, ${outcome}`
  }
  const message = notice?.text || returnMessage ||
    (showWelcome ? 'Mode Dieu actif — touchez un humain pour observer son apprentissage' : '')
  return (
    <div
      className="atlas-shell flex flex-col"
      onClickCapture={() => { setShowWelcome(false); dismissReturnSummary() }}
      onPointerDownCapture={dismissReturnSummary}
      onKeyDownCapture={dismissReturnSummary}
      onWheelCapture={dismissReturnSummary}
    >
      <TopBar
        speed={speed}
        effectiveSpeed={effectiveSpeed}
        resumeSpeed={simulation.resumeSpeed}
        clock={clock}
        climate={climate}
        population={counts.humans}
        showSignals={showSignals}
        onSpeedChange={game.onSpeedChange}
        onToggleSignals={() => {
          setShowSignals(!showSignals)
          setNotice({ text: showSignals ? 'Micro-icônes masquées.' : 'Micro-icônes affichées.' })
        }}
        onStats={openStats}
        onJournal={openJournal}
        onWeather={() => { setGroundReadings(weatherReadings(world)); setIslandPanel('weather') }}
        onHelp={() => setGuideSection('pouvoirs')}
        onGame={() => setMenuOpen(true)}
        hasSaveError={game.status === 'error'}
      />
      <main className="map-stage">
        <GameCanvas
          ref={canvas}
          speed={speed}
          world={world}
          layers={layers}
          onViewChange={updateScale}
          onTap={mapTap}
          selectedId={selectedHuman?.id}
          inspecting={power === 'inspect'}
          movingObjects={power === 'move_object'}
          movingSourceId={movingId}
          angelOrigin={angelOrigin}
          chargePower={isChargeablePower(power) ? power : undefined}
          chargeMode={choices.chargeMode}
          showSignals={showSignals}
        />
        <div className="map-vignette" aria-hidden="true" />
        <div className="chart-frame" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        {selectedHuman ? (
          <SelectedHumanPanel human={selectedHuman} onInspect={() => inspectIndividual(selectedHuman.id)}
            onClear={() => { setSelectedHuman(null); canvas.current?.focusMap() }} />
        ) : <section className="map-title">
          <div className="eyebrow">
            <span />
            Atlas du monde
          </div>
          <h1>Archipel d’Auréa</h1>
          <div className="map-summary">
            <span>{world.islands.length} îles</span>
            <i />6 biomes
          </div>
        </section>}
        <CompassRose />
        <MapLegend onGuide={() => setGuideSection('carte')} />
        <MapControls
          layers={layers}
          view={view}
          onLayer={(key) => setLayers((previous) => ({ ...previous, [key]: !previous[key] }))}
          onReset={() => canvas.current?.resetView()}
          onZoomIn={() => canvas.current?.zoomIn()}
          onZoomOut={() => canvas.current?.zoomOut()}
        />
        <div className={notice?.teaching ? 'sr-only' : 'map-notice' + (message ? ' visible' : '')} role="status">
          {message}
        </div>
        <GodDock movingObject={!!movingId} active={power} choices={choices} placingAngel={!!angelOrigin} onCancelAngel={cancelAngel} onSelect={selectPower} onChange={(next, selected) => {
          setChoices(next)
          selectPower(selected)
        }} />
      </main>
      <footer className="status-bar">
        {notice?.teaching && <p className="map-notice visible teaching-notice" aria-hidden="true">{notice.text}</p>}
        <div className="counts">
          <span title="Faune présente">
            <PawPrint />
            <b>{counts.animals}</b> animaux
          </span>
          <span title="Plants de baies">
            <Sprout />
            <b>{counts.resources}</b> ressources
          </span>
        </div>
        <div className="seed">
          <Fingerprint />
          <span>Graine</span>
          <b>{String(world.seed).padStart(6, '0')}</b>
        </div>
      </footer>
      {islandPanel === 'weather' && (
        <WeatherSheet climate={climate} {...groundReadings} mode={world.weatherControl ?? 'natural'}
          onChange={changeWeather} onClose={() => setIslandPanel(null)} />
      )}
      {islandPanel === 'journal' && (
        <IslandJournalSheet calendar={world.calendar} entries={journalEntries} humans={world.humans} archive={world.familyArchive}
          onInspect={inspectIndividual}
          onClose={() => setIslandPanel(null)} />
      )}
      {observation?.kind === 'landmark' && <LandmarkInspector subject={observation.subject} onClose={closeObservation}
        onIndividual={inspectIndividual} onObject={id => inspectMaterial({ kind: 'object', id })} />}
      {observation?.kind === 'apparition' && <ApparitionInspector sign={observation.sign} at={observation.at} onClose={closeObservation} />}
      {observation?.kind === 'person' && (
        <InspectorSheet
          key={observation.human.id + (observation.human.illuminatedAtAge === undefined ? '' : '-illuminated')}
          pilot={pilot}
          onPlay={() => { closeObservation(); game.onSpeedChange(1) }}
          human={observation.human}
          carried={observation.carried}
          predictions={observation.predictions}
          contacts={observation.contacts}
          onInspectObject={id => inspectMaterial({ kind: 'object', id })}
          initialTab={observation.initialTab}
          wordbook={observation.wordbook}
          onSpeak={speak}
          canopyCover={observation.canopyCover}
          objectCover={observation.objectCover}
          nearbyClimate={observation.nearbyClimate}
          at={observation.at}
          calendar={world.calendar}
          family={observation.family}
          onInspect={inspectIndividual}
          onClose={closeObservation}
          onIlluminate={() => illuminate(observation.human.id)}
        />
      )}
      {observation?.kind === 'nature' && (
        <NatureInspector key={target.current?.kind === 'nature' ? target.current.id : undefined}
          subject={observation.subject} calendar={world.calendar} family={observation.family} onInspect={inspectIndividual} onClose={closeObservation} />
      )}
      {observation?.kind === 'material' && <MaterialInspector
        key={observation.subject.kind === 'pool' ? observation.subject.pool.id : observation.subject.object.id}
        subject={observation.subject} onOpen={inspectMaterial} onClose={closeObservation} />}
      {observation?.kind === 'stats' && (
        <IslandStatsModal stats={observation.stats} clock={clock} onClose={closeObservation} />
      )}
      {guideSection && (
        <NavigationGuide initialSection={guideSection} onClose={() => setGuideSection(null)}
          onSelectPower={(next) => {
            selectPower(next)
            setGuideSection(null)
            window.requestAnimationFrame(() => canvas.current?.focusMap())
          }}
        />
      )}
      {menuOpen && (
        <GameMenu
          status={game.status}
          lastSavedAt={game.lastSavedAt}
          error={game.error}
          confirmRestore={game.confirmRestore}
          onSave={game.onSave}
          onHome={game.onHome}
          onRetry={game.onRetry}
          onReset={game.onReset}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </div>
  )
}
export default function App() {
  const game = useWorldSession()
  if (game.screen === 'home' || !game.session) {
    return (
      <HomeScreen
        canContinue={game.session !== null}
        hasProgress={game.session !== null || game.hasUnreadableSave}
        lastSavedAt={game.lastSavedAt}
        busy={game.status === 'loading' || game.status === 'saving' || game.status === 'resetting'}
        error={game.error}
        canSave={game.played && !game.confirmRestore && !game.session?.awaitingSavedChoice}
        confirmRestore={game.played && game.confirmRestore}
        onContinue={game.onContinue}
        onConfirmContinue={game.onConfirmContinue}
        onNew={game.onReset}
        onSave={game.onSave}
        onRetry={game.onRetry}
      />
    )
  }
  if (game.pendingAbsence) return <LegacyAbsenceScreen {...game.pendingAbsence}
    busy={game.status === 'saving'} error={game.error} onResolve={game.onResolveAbsence} onHome={game.onHome} />
  return (
    <Game
      key={game.session.id}
      simulation={game.session.engine}
      restored={game.session.restored}
      game={game}
    />
  )
}
