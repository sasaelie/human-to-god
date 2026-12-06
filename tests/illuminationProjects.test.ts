import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { describeThought } from '../src/engine/brain/describeThought'
import { NeuralLearningBrain } from '../src/engine/brain/NeuralLearningBrain'
import { chooseProject, validShelterProject } from '../src/engine/illumination/projects'
import { createFounder } from '../src/engine/mapGenerator'
import { depositMaterial, materialShelterAt } from '../src/engine/materials'
import { moveHuman } from '../src/engine/systems/humanMovement'
import { applyDecision, perceive } from '../src/engine/systems/interactionSystem'
import type { World } from '../src/types/simulation'

function camp(): World {
  const pos = { x: 1.5, y: 0.5 }, human = createFounder('h-1', 'Ayo', pos, () => 0.5)
  Object.assign(human, { energy: 90, health: 100, hunger: 0, thirst: 0, age: 25, illuminatedAtAge: 25 })
  const world: World = { width: 10, height: 1, elapsedSeconds: 1, seed: 2, randomState: 2, humans: [human],
    islands: [{ id: 'main', name: 'Camp', ...pos }], resources: [{ id: 'fruit', kind: 'berry_safe', regrowthRemaining: 0, ...pos }],
    animals: [], nextHumanId: 2, maxGeneration: 1, weatherControl: 'dry', objects: [],
    tiles: Array.from({ length: 10 }, () => ({ biome: 'grass', island: 'main', elevation: 0.4 })) }
  world.tiles[0].freshwater = 'spring'
  depositMaterial(world, 'branch', pos, 0.6)
  depositMaterial(world, 'hide', { x: 7.5, y: 0.5 }, 1.4)
  return world
}

test('un Illuminé transporte de vraies pièces à son camp, reprend après une soif urgente et éprouve le toit à la pluie', () => {
  const world = camp(), human = world.humans[0], brain = new NeuralLearningBrain()
  const original = world.objects!.flatMap(item => item.parts.map(p => p.id)).sort()
  let interrupted = false, transported = false, travelled = false
  for (let i = 0; i < 250 && human.illuminationMind?.project?.phase !== 'verify'; i++) {
    const view = perceive(world, human)
    const choice = chooseProject(view)
    assert.ok(choice, 'le but stable se poursuit en temps sec en présence d’eau et de nourriture accessibles')
    if (choice.decision.type === 'manipulate') {
      assert.equal(view.shelter, undefined)
      assert.equal(human.shelterLesson, undefined)
      assert.equal(describeThought(view, choice.decision, choice.thought), choice.thought)
    }
    const project = (human.illuminationMind ??= {}).project = choice.project
    if (choice.decision.type === 'move') {
      travelled = true
      assert.ok(choice.excursionSeconds! > 0)
      if (world.objects!.some(o => o.parts.length > 1 && o.location.kind === 'carried')) transported = true
      if (!interrupted && human.x > 3) {
        human.thirst = 97
        assert.equal(chooseProject(perceive(world, human)), undefined)
        assert.deepEqual(human.illuminationMind.project.site, project.site)
        human.thirst = 0
        interrupted = true
      }
    }
    applyDecision(world, human, choice.decision, brain, () => 0.99)
    if (choice.decision.type === 'move') moveHuman(world, human, choice.decision.direction, 0.12)
    world.elapsedSeconds += 0.12
  }
  assert.ok(travelled && transported && interrupted)
  const project = human.illuminationMind?.project
  assert.ok(project && project.phase === 'verify' && validShelterProject(project, world.width, world.height))
  const roof = world.objects!.find(item => item.id === project.roofId)
  assert.ok(roof?.location.kind === 'ground')
  assert.deepEqual(roof.parts.map(part => part.id).sort(), original)
  assert.ok(Math.hypot(roof.location.x - project.site.x, roof.location.y - project.site.y) <= 0.29)
  assert.ok(materialShelterAt(world, human.x, human.y) > 0.3)
  assert.equal(chooseProject(perceive(world, human)), undefined, 'aucune attente artificielle de pluie sur place')
  world.weatherControl = 'wet'
  const measured = chooseProject(perceive(world, human))
  assert.equal(measured?.project.phase, 'ready')
  assert.ok((measured?.project.measuredCover ?? 0) > 0.3)

  world.objects!.splice(world.objects!.indexOf(roof), 1)
  const gone = chooseProject(perceive(world, human))
  assert.equal(gone?.project.measuredCover, undefined, 'un toit disparu ne fournit pas de protection observée')
})

test('la création d’un camp prend en compte les sources connues et la portée des sens', () => {
  const world = camp(), human = world.humans[0]
  delete world.tiles[0].freshwater
  assert.equal(chooseProject(perceive(world, human)), undefined)
  delete human.illuminatedAtAge
  assert.equal(perceive(world, human).illuminationProject, undefined)
  assert.equal(validShelterProject({ kind: 'roof', phase: 'build', site: { x: Infinity, y: 0 } }, 10, 1), false)
})

test('un toit trop faible peut être renforcé avec une matière nouvelle et le gain reste à vérifier sous la pluie', () => {
  const world = camp(), human = world.humans[0], brain = new NeuralLearningBrain()
  const items = world.objects!, [pole, skin] = items
  items.splice(items.indexOf(skin), 1)
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'take', targetId: pole.id } }, brain, () => 0.99)
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'detach', targetId: 'fruit', material: 'fiber' } }, brain, () => 0.99)
  const fibre = items.find(item => item.parts[0].kind === 'fiber')
  assert.ok(fibre)
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'join', targetId: pole.id, otherId: fibre.id } }, brain, () => 0.99)
  applyDecision(world, human, { type: 'manipulate', action: { gesture: 'drop', targetId: pole.id } }, brain, () => 0.99)
  human.illuminationMind = { project: { kind: 'roof', site: { x: human.x, y: human.y }, phase: 'verify', roofId: pole.id } }
  world.weatherControl = 'wet'
  const first = chooseProject(perceive(world, human))
  assert.ok(first?.project.measuredCover && first.project.measuredCover < 0.35)
  human.illuminationMind.project = first.project
  skin.location = { kind: 'ground', x: human.x, y: human.y }
  items.push(skin)
  world.weatherControl = 'dry'
  let placed = false
  for (let i = 0; i < 6 && !placed; i++) {
    const next = chooseProject(perceive(world, human))
    assert.ok(next, 'l’amélioration en cours doit pouvoir aller jusqu’au dépôt')
    human.illuminationMind.project = next.project
    applyDecision(world, human, next.decision, brain, () => 0.99)
    placed = next.project.phase === 'verify'
  }
  assert.ok(placed)
  assert.equal(chooseProject(perceive(world, human)), undefined)
  world.weatherControl = 'wet'
  const second = chooseProject(perceive(world, human))
  assert.ok(second?.project.measuredCover && second.project.measuredCover > first.project.measuredCover + 0.1)
})
