import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { AgentPerception, PerceivedEntity } from '../src/engine/brain/AgentBrain'
import { LocalLearningBrain } from '../src/engine/brain/LocalLearningBrain'
import { escapeRoute, routeTo, type IlluminationNavigation } from '../src/engine/illumination/routes'

const neutral = { value: 0, confidence: 0 }
function view(map: string[], x: number, y: number, nearby: PerceivedEntity[] = []): AgentPerception {
  const size = map.length
  const cells = Uint8Array.from(map.join(''), chr => chr === '.' ? 1 : chr === '~' ? 2 : 0)
  const navigation: IlluminationNavigation = { left: 0, top: 0, size, cells, speed: 2, slowSeconds: 0 }
  return { id:'sol', x, y, time:2, illuminated:true, energy:80, hunger:20, health:100,
    restKnowledge:neutral, dna: { curiosity:0.6, sociability:0.6, caution:0.6, speed:0.6, strength:0.6 },
    knowledge:{ berry_safe:neutral, berry_toxic:neutral, predator:{value:-1,confidence:1}, prey:neutral, human:neutral },
    spatialMemory:[], nearby, walkableDirections:[], navigation }
}

test('un Illuminé cesse de tourner sur un îlot entièrement observé et réagit aux baies qui y apparaissent', () => {
  const island = ['~~~~~', '~...~', '~...~', '~...~', '~~~~~']
  const observer = {
    ...view(island, 2.5, 2.5), hunger: 0, thirst: 0, energy: 100,
    walkableDirections: [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }],
  }
  const brain = new LocalLearningBrain()
  for (const firstDraw of [0.001, 0.99]) {
    const draws = [firstDraw, 0.99]
    assert.equal(brain.decide(observer, () => draws.shift() ?? 0.99).type, 'idle')
  }
  const ordinary = brain.decide({ ...observer, illuminated: false }, () => 0.99)
  assert.ok(ordinary.type === 'move' && ordinary.reason === 'explore')
  const berry: PerceivedEntity = { id: 'repousse', kind: 'berry_safe', x: 2.7, y: 2.5, inReach: true }
  const hungry = brain.decide({ ...observer, hunger: 90, nearby: [berry] }, () => 0.99)
  assert.deepEqual(hungry, { type: 'interact', targetId: berry.id })
})

test('la voie contourne la mer, atteint la berge et ne passe jamais en diagonale entre deux obstacles', () => {
  const corridor = ['~~~~~~~','~.....~','~.~~~.~','~.~~~.~','~.~~~.~','~.~~~.~','~~~~~~~']
  let walker = view(corridor,1.5,5.5)
  const berry = { x:5.5, y:5.5 }
  for (let i=0; i<32 && Math.hypot(walker.x-berry.x,walker.y-berry.y)>0.01; i++) {
    const path = routeTo(walker,berry)
    assert.ok(path?.complete)
    assert.equal(corridor[Math.floor(path.waypoint.y)][Math.floor(path.waypoint.x)],'.')
    walker = { ...walker, ...path.waypoint }
  }
  assert.equal(walker.x,berry.x)
  assert.equal(walker.y,berry.y)
  const isolated = view(['.~~','~.~','~~~'],0.5,0.5)
  assert.equal(routeTo(isolated,{x:1.5,y:1.5}),undefined)
  const shore = routeTo(view(corridor,1.5,5.5),{x:2.5,y:3.5},2)
  assert.ok(shore)
  assert.equal(corridor[Math.floor(shore.destination.y)][Math.floor(shore.destination.x)],'.')
})

test('le temps de voyage emploie la capacité actuelle et la durée restante du ralentissement', () => {
  const walker = view(Array<string>(11).fill('.'.repeat(11)),1.5,5.5)
  const normal = routeTo(walker,{x:8.5,y:5.5},1)
  assert.ok(normal)
  assert.equal(normal.distance,6)
  assert.equal(normal.seconds,3)
  const recovering = { ...walker, navigation:{ ...walker.navigation!,slowSeconds:2 } }
  assert.equal(routeTo(recovering,{x:8.5,y:5.5},1)?.seconds,4)
  const remembered = routeTo(walker,{x:35.5,y:5.5},1)
  assert.ok(remembered && !remembered.complete)
  assert.ok(remembered.destination.x<11 && remembered.seconds>10)
})

test('un repli peut commencer par un pas vers le loup pour sortir d’une impasse', () => {
  const size = 17
  const grid = Array.from({length:size},()=>Array<string>(size).fill('~'))
  for (let x=2;x<=5;x++) grid[5][x] = '.'
  for (let y=1;y<=5;y++) grid[y][3] = '.'
  for (let x=3;x<size-1;x++) grid[1][x] = '.'
  const wolf: PerceivedEntity = { id:'wolf',kind:'predator',species:'wolf',x:5.5,y:5.5,inReach:false }
  const walker = view(grid.map(row=>row.join('')),2.5,5.5,[wolf])
  const exit = escapeRoute(walker,[wolf])
  assert.ok(exit)
  assert.equal(exit.waypoint.x,3.5)
  assert.equal(exit.waypoint.y,5.5)
  assert.ok(Math.hypot(exit.destination.x-wolf.x,exit.destination.y-wolf.y)>Math.hypot(walker.x-wolf.x,walker.y-wolf.y))
})
