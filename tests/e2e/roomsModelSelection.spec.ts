import { expect, test } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  clickCrosshair,
  layoutWithSelectionInspector,
  lockPointer,
  readPose,
  renameKinds,
  seedLayout,
  selectionCount,
  waitForLevel,
  writePose,
} from './support/editor.ts'

/**
 * The model view chooses by the large face of the source, not by the baked tile under the crosshair.
 *
 * @remarks
 * The flat level has one model face and a hundred and twenty-one baked tiles: a click of the model view has to take
 * the whole floor. The click runs under the pointer lock, so only chromium keeps one here, the way the other selection
 * tests do.
 */
test('a click in the model view takes the whole model face', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, layoutWithSelectionInspector())
  await page.goto('/?map=blank-flat')

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  const spawn = await readPose(page)
  spawn.pitch = '90'

  await lockPointer(page, view)
  await writePose(page, spawn)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(121)
})

/**
 * A selection made of tiles grows to the model faces that cover them when the export grid is turned off.
 *
 * @remarks
 * The other way around the whole face already holds its tiles, so turning the grid on leaves the selection as it is.
 * The toggle is a view change: this step only fills in the whole model face of a partial tile selection.
 */
test('turning the export grid off expands a tile selection to the model face', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  await page.keyboard.press('x')

  const toggle = page.locator('[data-widget-kind="rooms-editor"] button[aria-label="Export grid"]')

  await expect(toggle).toBeEnabled()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  const spawn = await readPose(page)
  spawn.pitch = '90'

  await lockPointer(page, view)
  await writePose(page, spawn)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  await page.evaluate(() => {
    globalThis.document.exitPointerLock()
  })
  await toggle.click()

  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(121)
})
