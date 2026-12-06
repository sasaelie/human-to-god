import type { Animal, FamilyRecord, Human, Remains, Resource, World } from '../types/simulation'

export const animalNames = { rabbit: 'Lapin', deer: 'Cerf', wolf: 'Loup', ibex: 'Bouquetin', beaver: 'Castor', fox: 'Renard' } as const
const shrubNames = { berry_safe: 'Buisson ambré', berry_toxic: 'Buisson pourpre' } as const
type Individual = Animal | Human | Resource

export function speciesLabel(species: Animal['species'] | Resource['kind'], id: string): string {
  const serial = /^(?:animal|resource)-(\d+)$/.exec(id)
  const name = species === 'berry_safe' || species === 'berry_toxic' ? shrubNames[species] : animalNames[species]
  return serial ? `${name} n°${serial[1]}` : `${name} · ${id}`
}

export function individualLabel(entity: Individual): string {
  if (entity.kind === 'human') return entity.name
  return speciesLabel('species' in entity ? entity.species : entity.kind, entity.id)
}

export function remainsLabel(body: Remains): string {
  return body.species === 'human' ? body.name ?? body.sourceId : speciesLabel(body.species, body.sourceId)
}

export function familyRecord(entity: Individual): FamilyRecord {
  return {
    id: entity.id, label: individualLabel(entity), species: 'species' in entity ? entity.species : entity.kind,
    parentIds: entity.parentIds ? [...entity.parentIds] : null, generation: entity.generation ?? 1,
  }
}

const immutableRecords = new WeakSet<object>()

/** Archived facts stay fixed. Storage can reuse them when capturing later saves. */
export function freezeFamilyRecord(record: FamilyRecord): void {
  if (record.parentIds) Object.freeze(record.parentIds)
  if (record.death) {
    Object.freeze(record.death.logs)
    if (record.death.decisions) Object.freeze(record.death.decisions)
    Object.freeze(record.death)
  }
  Object.freeze(record)
  immutableRecords.add(record)
}

export function isFrozenFamilyRecord(record: object): boolean {
  return immutableRecords.has(record)
}

export function archiveDeath(world: World, entity: Individual, death?: FamilyRecord['death']): void {
  const archive = world.familyArchive ??= []
  const record = {
    ...familyRecord(entity),
    ...(death && { death: { ...death, logs: [...death.logs],
      ...(death.decisions && { decisions: [...death.decisions] }) } }),
  }
  freezeFamilyRecord(record)
  archive.push(record)
}

export interface Relative {
  id: string
  label: string
  status: 'living' | 'dead' | 'unknown'
}

export interface FamilyDetails {
  parents: Relative[]
  children: Relative[]
  hasRecord: boolean
}

// Archive entries are immutable and append-only. A long-running island can outlive
// many generations, so an open inspector indexes each death only once.
interface ArchiveIndex {
  length: number
  byId: Map<string, FamilyRecord>
  byParent: Map<string, FamilyRecord[]>
}
const archiveIndexes = new WeakMap<FamilyRecord[], ArchiveIndex>()
function archiveIndex(entries?: FamilyRecord[]): ArchiveIndex | undefined {
  if (!entries?.length) return undefined
  let index = archiveIndexes.get(entries)
  if (!index) {
    index = { length: 0, byId: new Map(), byParent: new Map() }
    archiveIndexes.set(entries, index)
  }
  while (index.length < entries.length) {
    const record = entries[index.length++]
    index.byId.set(record.id, record)
    for (const parent of record.parentIds ?? []) {
      const children = index.byParent.get(parent)
      if (children) children.push(record)
      else index.byParent.set(parent, [record])
    }
  }
  return index
}

export function archivedIndividual(world: Pick<World, 'familyArchive'>, id: string): FamilyRecord | undefined {
  return archiveIndex(world.familyArchive)?.byId.get(id)
}

function relative(world: World, id: string): Relative {
  const entity = world.humans.find(h => h.id === id) ?? world.animals.find(a => a.id === id) ?? world.resources.find(r => r.id === id)
  if (entity) return { id, label: individualLabel(entity), status: 'living' }
  const archived = archivedIndividual(world, id)
  if (archived) return { id, label: archived.label, status: 'dead' }
  const body = world.remains?.find(body => body.sourceId === id)
  if (body) return { id, label: remainsLabel(body), status: 'dead' }
  return { id, label: id, status: 'unknown' }
}

export function familyDetails(world: World, id: string, record?: FamilyRecord): FamilyDetails {
  const children: Relative[] = []
  for (const entity of [...world.humans, ...world.animals, ...world.resources]) {
    if (entity.parentIds?.includes(id)) children.push({ id: entity.id, label: individualLabel(entity), status: 'living' })
  }
  for (const entry of archiveIndex(world.familyArchive)?.byParent.get(id) ?? []) {
    children.push({ id: entry.id, label: entry.label, status: 'dead' })
  }
  return { parents: (record?.parentIds ?? []).map(parent => relative(world, parent)), children, hasRecord: !!record }
}
