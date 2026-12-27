// Run npm test and npm run build, then start the preview server in another terminal.
// node scripts/check-sleep.mjs http://127.0.0.1:4173/
// BROWSER=webkit node scripts/check-sleep.mjs http://127.0.0.1:4173/
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { chromium, webkit } from '@playwright/test'

const require = createRequire(import.meta.url)
const { generateWorld } = require('../node_modules/.cache/human-to-god-tests/src/engine/mapGenerator.js')
const { Camera } = require('../node_modules/.cache/human-to-god-tests/src/renderer/camera.js')
const address = new URL(process.argv[2] || 'http://127.0.0.1:4173/')
assert.ok(['localhost', '127.0.0.1'].includes(address.hostname))
const seed = 920
address.search = '?seed=' + seed + '&layout=landscape'

const family = process.env.BROWSER || 'chromium'
assert.ok(family === 'webkit' || family === 'chromium')
const browser = family === 'webkit' ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'fr-FR' })
const page = await context.newPage()
const errors = [], requests = []
page.on('pageerror', err => errors.push(err.message))
context.on('request', r => {
  const url = new URL(r.url())
  if (url.hostname.endsWith('huggingface.co') || /smol\.worker|\.wasm/.test(url.pathname)) requests.push(url.pathname)
})
page.setDefaultTimeout(90_000)
const button = name => page.getByRole('button', { name, exact: true })
try {
  await page.goto(address.href)
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated')
  await page.reload()
  console.log(family, 'service worker actif')
  await button('Nouvelle partie').click()
  await button('Pause').click()
  // Initial locations only. No injected game state, scripted actions or clock manipulation.
  const world = generateWorld(seed)
  const bounds = { left: world.width, top: world.height, right: 0, bottom: 0 }
  for (const [i, tile] of world.tiles.entries()) {
    if (!tile.island || tile.biome.includes('water')) continue
    const x = i % world.width, y = Math.floor(i / world.width)
    bounds.left = Math.min(bounds.left, x)
    bounds.top = Math.min(bounds.top, y)
    bounds.right = Math.max(bounds.right, x + 1)
    bounds.bottom = Math.max(bounds.bottom, y + 1)
  }
  const canvas = await page.locator('canvas').first().boundingBox()
  assert.ok(canvas)
  const camera = new Camera(bounds)
  camera.resize(canvas.width, canvas.height)
  const p = camera.toScreen(world.humans.find(person => person.name === 'Naïa'))
  await page.touchscreen.tap(canvas.x + p.x, canvas.y + p.y)
  await button('Fiche de Naïa').waitFor()
  console.log(family, 'Naïa sélectionnée')
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '-start.png' })
  await button('Vitesse ×10').click()
  await page.locator('.god-world-date').filter({ hasText: /Jour 1 · 1[0-3] h/ }).waitFor()
  await button('Pause').click()
  await button('Fiche de Naïa').click()
  await page.getByRole('tab', { name: 'Mémoire' }).click()
  const section = page.locator('.obs-memory section').filter({ hasText: 'Apprentissage pendant le sommeil' })
  await section.scrollIntoViewIfNeeded()
  const lesson = await section.innerText()
  console.log(lesson)
  assert.match(lesson, /Expériences revues\s+[1-9]/)
  assert.match(lesson, /0,69 → 0,73/)
  assert.match(lesson, /eau douce/i)
  assert.equal(await page.locator('.lab-smol').count(), 0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '-sleep.png' })
  await context.setOffline(true)
  await page.reload()
  await button('Continuer').waitFor()
  await button('Continuer').click()
  await page.locator('.god-world-date').filter({ hasText: /Jour 1 · 1[0-4] h/ }).waitFor()
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log('Reprise hors ligne réussie, aucun fichier du laboratoire demandé.')
} catch (error) {
  console.error((await page.locator('body').innerText()).slice(-800))
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '-error.png' })
  throw error
} finally {
  await browser.close()
}
