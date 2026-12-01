import type { Human, Position, World } from '../../types/simulation'
import { WILDLIFE } from '../constants'

const span = Math.max(WILDLIFE.preySight, WILDLIFE.wolfSight)

/** Each bin lists the humans in it and its eight neighbors, in original world order. */
class HumanNeighbors {
  private bins: Human[][] = []
  private people: Human[] = []
  private cells: number[] = []
  constructor(readonly columns: number, readonly rows: number) {}

  private cell(point: Position): number {
    return Math.floor(point.y / span) * this.columns + Math.floor(point.x / span)
  }

  update(people: Human[]): void {
    let changed = people.length !== this.people.length
    for (let i = 0; i < people.length; i++) {
      const cell = this.cell(people[i])
      if (cell === this.cells[i] && people[i] === this.people[i]) continue
      this.cells[i] = cell
      this.people[i] = people[i]
      changed = true
    }
    if (!changed) return
    this.cells.length = this.people.length = people.length
    for (const bin of this.bins) if (bin) bin.length = 0
    for (let i = 0; i < people.length; i++) {
      const cell = this.cells[i], cx = cell % this.columns, cy = Math.floor(cell / this.columns)
      for (let y = Math.max(0, cy - 1); y <= Math.min(this.rows - 1, cy + 1); y++) {
        for (let x = Math.max(0, cx - 1); x <= Math.min(this.columns - 1, cx + 1); x++) {
          const index = y * this.columns + x
          const bin = this.bins[index] ??= []
          bin.push(people[i])
        }
      }
    }
  }

  at(point: Position): readonly Human[] { return this.bins[this.cell(point)] ?? empty }
}
const empty: readonly Human[] = []
const neighborhoods = new WeakMap<World, HumanNeighbors>()

/** Positions and health are always read from live humans by the final range and visibility checks. */
export function wildlifeNeighbors(world: World): HumanNeighbors | undefined {
  if (world.humans.length < 24) return
  const cols = Math.ceil(world.width / span), rows = Math.ceil(world.height / span)
  let index = neighborhoods.get(world)
  if (!index || index.columns !== cols || index.rows !== rows) {
    index = new HumanNeighbors(cols, rows)
    neighborhoods.set(world, index)
  }
  index.update(world.humans)
  return index
}
