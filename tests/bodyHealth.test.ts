import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Animal } from '../src/types/simulation'
import { applyInjury } from '../src/engine/bodyHealth'

test('une dose rapporte exactement la perte de santé inscrite, même pour un ancien animal sans jauge', () => {
  const deer: Animal = { kind: 'prey', species: 'deer', id: 'animal-8', x: 2, y: 1 }
  const dose = 19.999999999999996
  const loss = applyInjury(deer, dose)
  assert.equal(loss, 100 - deer.health!)
  assert.equal(deer.health, 80)
  for (const invalid of [-1, 0, NaN, Infinity]) assert.equal(applyInjury(deer, invalid), 0)
  assert.equal(deer.health, 80)
  assert.equal(applyInjury(deer, 150), 80)
  assert.equal(applyInjury(deer, 1), 0)
  assert.equal(deer.health, 0)
})
