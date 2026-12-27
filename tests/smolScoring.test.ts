import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import type { ProjectMemoryHint, ProjectOffer, ProjectQuestion } from '../src/engine/illumination/projectObservation'
import { files, type Part } from '../src/lab/assets'
import { projectUtility, relevanceText } from '../src/lab/choice'

const hut: ProjectOffer = { pursuit: 'hut', action: 'move', seconds: 2.8 }
const survey: ProjectOffer = { pursuit: 'survey', action: 'move', seconds: 4, novelty: 3, riskSeconds: 1 }
const question: ProjectQuestion = {
  health: 80, hunger: 20, thirst: 31, thermal: -25, energy: 56, food: 'seen', water: 'remembered',
  options: [hut, survey],
}
const recall: ProjectMemoryHint = { pursuit: 'hut', attempts: 2, value: -0.5, last: 'setback', reviewed: false }

test('chaque projet reçoit la même question quel que soit son rang et sans fuite de l’autre choix', () => {
  const withRecall = { ...question, memories: [recall] }
  const reversed: ProjectQuestion = { ...withRecall, options: [survey, hut] }
  const first = relevanceText(withRecall, hut)
  const second = relevanceText(withRecall, survey)
  assert.notEqual(first, second)
  assert.equal(first, relevanceText(reversed, reversed.options[1]))
  assert.equal(second, relevanceText(reversed, reversed.options[0]))
  assert.equal(first, relevanceText({ ...withRecall, options: [hut, { ...survey, novelty: 90 }] }, hut))
  assert.doesNotMatch(first, /Explore for resources|new cells|selected|A or B/)
  assert.match(second, /danger 1s, 3 new cells/)
  assert.match(second, /Cold.*Food seen, water remembered/)
  assert.notEqual(second, relevanceText({ ...question, water: 'unknown' }, survey))
  assert.notEqual(second, relevanceText({ ...question, thermal: 25 }, survey))
})

test('une révision du sommeil et une nouvelle conséquence ne changent que le rappel du projet concerné', () => {
  const attempt = { ...question, memories: [recall] }
  const rested = { ...question, memories: [{ ...recall, reviewed: true }] }
  const success: ProjectQuestion = { ...question, memories: [{ ...recall, last: 'completed', value: 0.6 }] }
  assert.match(relevanceText(question, hut), /No record/)
  assert.match(relevanceText(attempt, hut), /2 tries.*setback.*negative/)
  assert.doesNotMatch(relevanceText(attempt, hut), /Reviewed/)
  assert.match(relevanceText(rested, hut), /2 tries.*setback.*Reviewed in sleep/)
  assert.match(relevanceText(success, hut), /completed.*positive/)
  for (const q of [attempt, rested, success]) assert.equal(relevanceText(q, survey), relevanceText(question, survey))
})

test('le soutien du modèle est borné, sensible à la différence des logits et refuse les sorties invalides', () => {
  assert.equal(projectUtility(0, 0), 0.5)
  assert.equal(projectUtility(100, 99), projectUtility(1, 0))
  assert.ok(projectUtility(1, 0)! > projectUtility(0, 1)!)
  assert.equal(projectUtility(-1000, 1000), 0)
  assert.equal(projectUtility(1000, -1000), 1)
  assert.equal(projectUtility(Infinity, 1), null)
  assert.equal(projectUtility(1, NaN), null)
})

// Optional real-model check. SMOL_ASSETS points to the pinned directory, including onnx/.
// No network request or model download during the suite.
const assets = process.env.SMOL_ASSETS
if (assets) test('SmolLM2 réel conserve les scores à la permutation et réagit au souvenir du projet concerné', async t => {
  const { smolRanker } = await import('../src/lab/model')
  const { preferredProject } = await import('../src/engine/illumination/strategy')
  async function bytes(key: Part) {
    const file = files[key]
    const path = key === 'wasm' ? require.resolve('onnxruntime-web/' + file.path) : resolve(assets!, file.path)
    const content = await readFile(path)
    assert.equal(content.byteLength, file.size)
    assert.equal(createHash('sha256').update(content).digest('hex'), file.sha)
    return content
  }
  const ranker = await smolRanker(await bytes('weights'), JSON.parse((await bytes('vocab')).toString()),
    JSON.parse((await bytes('config')).toString()), new Uint8Array(await bytes('wasm')).buffer)
  t.after(() => ranker.release())
  // Same observations as seed 4115 at 6 s, varying only the personal history of toolmaking.
  const workshop: ProjectOffer = { pursuit: 'workshop', action: 'move', seconds: 5.42 }
  const shelter: ProjectOffer = { pursuit: 'shelter', action: 'move', seconds: 8.01 }
  const q: ProjectQuestion = { health: 100, hunger: 26, thirst: 27, energy: 87, thermal: -34,
    food: 'unknown', water: 'unknown', options: [workshop, shelter] }
  const prior: ProjectMemoryHint = { pursuit: 'workshop', value: 0.8, last: 'completed', attempts: 3, reviewed: false }
  const positive = { ...q, memories: [prior] }
  const negative: ProjectQuestion = { ...q, memories: [{ ...prior, last: 'setback', value: -0.8 }] }
  const first = await ranker.evaluate(positive)
  const reversed = await ranker.evaluate({ ...positive, options: [shelter, workshop] })
  const second = await ranker.evaluate(negative)
  assert.deepEqual(reversed, [first[1], first[0]])
  assert.equal(first[1], second[1])
  assert.ok(first[0] !== null && second[0] !== null && first[0] > second[0])
  assert.equal(preferredProject(positive, first), 'workshop')
  assert.equal(preferredProject(negative, second), 'shelter')
})
