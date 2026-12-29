import { Buffer } from 'node:buffer'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { createBlankLevelFiles, MINIMAL_PRESET } from '../../src/editor/modules/level/blankLevel.ts'
import { mapSlugOf } from '../../src/editor/modules/level/source/maps/mapId.ts'
import type { LayoutNode } from '../../src/editor/modules/layout/layoutNode.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import { editorUrl, seedLayout, statOf, waitForLevel } from './support/editor.ts'

/**
 * The cover of a level load: the step the load is on, and how far it is.
 *
 * @remarks
 * The cover is on the screen for the whole load, and on a level of the game that is ten seconds of work. The test holds
 * the scene of a level back, so the cover is on the screen long enough to be read: what it waits for and the percent of
 * the bar are the two things the author sees while the machine works (2026-11-27).
 */
test.setTimeout(120_000)

/**
 * The view and the statistics alone: no camera controls widget, so the camera readout of the view is on the screen.
 */
const SWAP_LAYOUT: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'auto', ratio: 1 },
    { kind: 'fixed', px: 320 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    { type: 'widget', kind: WIDGET_KINDS.mapStatistics },
  ],
}

/**
 * Watches the swap curtain of the view, and writes what it saw on the body dataset.
 *
 * @param page The page to watch.
 */
async function watchSwapCurtain(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { body } = globalThis.document

    function check(): void {
      const curtain = globalThis.document.querySelector('.View3DWidget .swap-curtain')

      if (curtain === null) {
        return
      }

      body.dataset.loadingSwapCurtain = 'true'

      const view = curtain.closest('.View3DWidget')
      if (view === null) {
        return
      }

      const children = [...view.children]
      const curtainAt = children.indexOf(curtain)
      const gizmo = view.querySelector('.gizmo')
      const cameraReadout = view.querySelector('.hud')

      if (
        curtainAt !== -1 &&
        gizmo !== null &&
        cameraReadout !== null &&
        curtainAt < children.indexOf(gizmo) &&
        curtainAt < children.indexOf(cameraReadout)
      ) {
        body.dataset.loadingSwapOverlaysAbove = 'true'
      }

      if (globalThis.document.querySelector('.LoadingOverlay .cover') === null) {
        body.dataset.loadingDimGone = 'true'
      }
    }

    // eslint-disable-next-line unicorn/no-unnecessary-global-this -- the isolated function of page.evaluate does not see the browser globals
    const observer = new globalThis.MutationObserver(check)
    observer.observe(body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
  })
}

/**
 * Clears the flags of the swap curtain probe before the next map switch.
 *
 * @param page The page to read.
 */
async function resetSwapCurtainProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { body } = globalThis.document
    body.dataset.loadingSwapCurtain = 'false'
    body.dataset.loadingSwapOverlaysAbove = 'false'
    body.dataset.loadingDimGone = 'false'
  })
}

/**
 * Writes the three files of the minimal blank level as a data directory.
 *
 * @param root The folder the data directory is built in.
 *
 * @returns The folder, ready for the `dataDir` parameter.
 */
async function dataDirOfABlankLevel(root: string): Promise<string> {
  const files = createBlankLevelFiles(MINIMAL_PRESET)
  const folder = join(root, 'graph', 'levels', 'level0')

  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'fast.fts'), Buffer.from(files.fts))
  await writeFile(join(folder, 'level0.dlf'), Buffer.from(files.dlf))
  await writeFile(join(folder, 'level0.llf'), Buffer.from(files.llf))

  return root
}

test('the cover says which step the load is on, and how far it is', async ({ page }, testInfo) => {
  const dataDir = await dataDirOfABlankLevel(testInfo.outputPath('data'))

  await seedLayout(page, testLayout)

  // the scene of the level is held back: the cover is read while the editor waits for the file. The development server
  // serves the folder on one route, with the path of the file in the query string
  await page.route('**/__local-data**', async (route) => {
    const path = new URL(route.request().url()).searchParams.get('path') ?? ''

    if (path.endsWith('fast.fts')) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 1500)
      })
    }

    await route.continue()
  })

  await page.goto(`/?map=${mapSlugOf('arx:0')}&dataDir=${encodeURIComponent(dataDir)}`)

  const overlay = page.locator('.LoadingOverlay')

  await expect(overlay).toBeVisible()
  await expect(overlay.locator('.title')).toHaveText('Loading the level…')
  // the first step is the files: the cover says what the load waits for, with the percentage of the load beside it
  await expect(overlay.locator('.step')).toHaveText(/^Reading the level files… \d+%$/)
  await expect(overlay.locator('.bar .fill')).toBeVisible()
  // the cover is still the dim of the old level: the black curtain closes only before the paint of the new textures
  await expect(overlay.locator('.cover')).toHaveCSS('opacity', '0.45')

  await waitForLevel(page)
})

test('the cover stays for the entity models, and says how many are in', async ({ page }) => {
  await seedLayout(page, testLayout)

  let delayed = false

  await page.route('**/__local-data**', async (route) => {
    const path = new URL(route.request().url()).searchParams.get('path') ?? ''

    if (!delayed && path.endsWith('.ftl')) {
      delayed = true

      await new Promise<void>((resolve) => {
        setTimeout(resolve, 1500)
      })
    }

    await route.continue()
  })

  await page.goto(editorUrl())

  const overlay = page.locator('.LoadingOverlay')

  await expect(overlay).toBeVisible()
  await expect(overlay.locator('.title')).toHaveText('Loading the entity models…')
  await expect(overlay.locator('.step')).toHaveText(/^\d+ \/ \d+ entity models$/)
  await expect(overlay.locator('.cover')).toBeVisible()
  await expect(overlay.locator('.bar .fill')).toBeVisible()

  await waitForLevel(page)

  const view = page.locator('[data-widget-kind="3d-view"] [data-entity-models]')

  await expect
    .poll(async () => {
      return Number(await view.getAttribute('data-entity-models'))
    })
    .toBeGreaterThan(0)
})

test('the black curtain covers only the view, under the compass and the camera readout, on every map switch', async ({
  page,
}) => {
  await seedLayout(page, SWAP_LAYOUT)
  await page.goto('/?map=blank:flat')
  await waitForLevel(page)

  await watchSwapCurtain(page)
  await resetSwapCurtainProbe(page)

  const select = page.getByRole('combobox', { name: /The maps the editor can open/u })

  await select.selectOption('blank:minimal')
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(1)
  await waitForLevel(page)
  expect(
    await page.evaluate(() => {
      return globalThis.document.body.dataset.loadingSwapCurtain
    }),
  ).toBe('true')
  expect(
    await page.evaluate(() => {
      return globalThis.document.body.dataset.loadingSwapOverlaysAbove
    }),
  ).toBe('true')
  expect(
    await page.evaluate(() => {
      return globalThis.document.body.dataset.loadingDimGone
    }),
  ).toBe('true')

  await resetSwapCurtainProbe(page)

  await select.selectOption('blank:flat')
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(121)
  await waitForLevel(page)
  expect(
    await page.evaluate(() => {
      return globalThis.document.body.dataset.loadingSwapCurtain
    }),
  ).toBe('true')
  expect(
    await page.evaluate(() => {
      return globalThis.document.body.dataset.loadingSwapOverlaysAbove
    }),
  ).toBe('true')
  expect(
    await page.evaluate(() => {
      return globalThis.document.body.dataset.loadingDimGone
    }),
  ).toBe('true')
})
