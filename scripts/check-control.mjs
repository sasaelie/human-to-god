// Run against npm run preview. Default checks the consent screen without a model download.
// SMOL_DOWNLOAD=1 tests the pinned 155 MB installation, choice and offline restart.
// SMOL_PREVIEW_URL can supply a private Vercel share link without storing it in this file.
import assert from 'node:assert/strict'
import { chromium, webkit } from '@playwright/test'

const url = new URL(process.env.SMOL_PREVIEW_URL || process.argv[2] || 'http://127.0.0.1:4173/')
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) ||
  (url.protocol === 'https:' && url.hostname.endsWith('.vercel.app') && url.searchParams.has('_vercel_share')))
for (const [key, value] of Object.entries({ conscience: '1', seed: '2403', layout: 'landscape' })) {
  url.searchParams.set(key, value)
}
const isWebKit = process.env.BROWSER === 'webkit'
const browser = isWebKit ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH }) :
  await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'fr-FR' })
const page = await context.newPage()
page.setDefaultTimeout(30_000)
const files = [], errors = []
const button = name => page.getByRole('button', { name, exact: true })
const capture = async label => {
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '-' + label + '.png', animations: 'disabled' })
}
page.on('pageerror', err => errors.push(err.message))
context.on('request', request => {
  const part = new URL(request.url())
  if (part.hostname.endsWith('huggingface.co') || /smol\.worker|\.wasm/.test(part.pathname)) {
    files.push(part.pathname.split('/').pop())
    console.log('Chargement', files.at(-1))
  }
})
try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' }).catch(() => {
    throw new Error('Préversion inaccessible. Vérifier la validité du lien.')
  })
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated')
  await page.reload()
  await button('Nouvelle partie').click()
  await button('Illumination').waitFor()
  await capture('kael')
  await button('Illumination').click()
  await page.getByRole('tab', { name: 'Conscience', selected: true }).waitFor()
  await button('Charger et confier les projets').waitFor()
  const budget = page.locator('.lab-budget')
  const summary = budget.locator('summary')
  await summary.click()
  assert.match(await budget.innerText(), /0 \/ 8/)
  assert.match(await budget.innerText(), /0 \/ 9/)
  assert.doesNotMatch(await budget.innerText(), /Plus grande demande/)
  await summary.click()
  assert.deepEqual(files, [])
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  await capture('conscience')
  console.log('Fiche Conscience accessible. Aucun téléchargement du modèle avant accord.')
  if (process.env.SMOL_DOWNLOAD === '1') {
    await button('Charger et confier les projets').click()
    await page.locator('.lab-smol').filter({ hasText: /Jouer à ×1|Le cerveau local reste actif/ }).waitFor({ timeout: 195_000 })
    console.log(files, await page.locator('.lab-smol').innerText())
    assert.ok(await button('Jouer à ×1').isVisible(), 'Le moteur doit charger et émettre un avis sur la préversion')
    await capture('ready')
    await summary.click()
    const peak = (await budget.innerText()).match(/(\d+) \/ 1024 octets/)
    assert.ok(peak && Number(peak[1]) > 0 && Number(peak[1]) <= 1024)
    console.log('Demande locale de Kael', peak[0])
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
    await capture('budget')
    await summary.click()
    await button('Jouer à ×1').click()
    await button('Fiche de Kael').click()
    const history = page.locator('.lab-episodes')
    await history.filter({ hasText: 'SmolLM2' }).waitFor({ timeout: 12_000 })
    const kael = history.locator('li').filter({ hasText: 'SmolLM2' }).filter({ hasText: 'Cabane' }).first()
    await kael.filter({ hasText: 'Progrès' }).waitFor({ timeout: 12_000 })
    assert.match(await kael.innerText(), /Autre choix du cerveau local · Outillage/)
    await kael.filter({ hasText: 'La couverture a avancé' }).waitFor({ timeout: 35_000 })
    await kael.getByText('En cours', { exact: true }).waitFor({ state: 'hidden', timeout: 15_000 })
    assert.match(await kael.innerText(), /90 g/)
    console.log(await history.innerText())
    await kael.scrollIntoViewIfNeeded()
    await capture('applied')
    await button('Arrêter le pilotage').click()
    await page.getByRole('button', { name: 'Fermer', exact: true }).click()
    await button('Pause').click()
    await context.setOffline(true)
    await page.reload()
    await button('Continuer').click()
    await page.getByRole('button', { name: 'Reprendre à ×1', exact: true }).waitFor()
    console.log('Partie reprise hors ligne.')
    assert.ok(!await page.locator('.lab-smol progress').count())
  }
  assert.deepEqual(errors, [])
} catch (error) {
  console.error(files, errors, (await page.locator('body').innerText()).slice(-1550))
  await capture('error')
  throw error
} finally {
  await browser.close()
}
