import { expect, test, type Page } from '@playwright/test'
import { testLayout } from '../support/layouts.ts'
import {
  clickCrosshair,
  editorUrl,
  lockPointer,
  nextFrames,
  readPose,
  seedLayout,
  selectionCount,
  waitForLevel,
  writePose,
} from './support/editor.ts'

/**
 * Reads a row of the polygon inspector by its label.
 *
 * @remarks
 * The labels are the same before and after a face arrives, so a test can read the row it means, and the dash of an empty
 * row is the mark of a crosshair that hit nothing.
 *
 * @param page The page of the editor.
 * @param label The label of the row, which is the same before and after a face arrives.
 *
 * @returns The text of the value beside the label, in the row the label names.
 */
async function rowOf(page: Page, label: string): Promise<string> {
  const inspector = page.locator('[data-widget-kind="polygon-inspector"]')
  const index = await inspector.locator('dt').evaluateAll((cells, wanted) => {
    return cells.findIndex((cell) => {
      return cell.textContent === wanted
    })
  }, label)

  return (await inspector.locator('dd').nth(index).textContent()) ?? ''
}

test('a hidden level has nothing under the crosshair, and the wireframe brings it back', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, testLayout)
  await page.goto(editorUrl())
  await waitForLevel(page)

  // the level is on: the crosshair stands on a face, and the inspector describes it
  await expect
    .poll(async () => {
      return await rowOf(page, 'Index')
    })
    .toMatch(/^\d+$/u)

  // the mesh and the wireframe are off: the level is not drawn, and a face the author does not see is not a target
  await page.keyboard.press('m')
  await expect
    .poll(async () => {
      return await rowOf(page, 'Index')
    })
    .toBe('-')

  // the wireframe is the shape of the level on the screen: the face under the crosshair is a face the author sees
  await page.keyboard.press('x')
  await expect
    .poll(async () => {
      return await rowOf(page, 'Index')
    })
    .toMatch(/^\d+$/u)

  // back to the plain level, and the crosshair finds the face again
  await page.keyboard.press('x')
  await page.keyboard.press('m')

  await expect
    .poll(async () => {
      return await rowOf(page, 'Index')
    })
    .toMatch(/^\d+$/u)
})

test('a click on the hidden level selects nothing, and the wireframe lets the area click through', async ({
  page,
  browserName,
}) => {
  // the pick of the walkable view reads the gesture under the pointer lock: that is chromium only in this suite
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, testLayout)
  await page.goto(editorUrl())
  await waitForLevel(page)

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()
  const spawn = await readPose(page)

  await lockPointer(page, view)
  await writePose(page, spawn)
  await nextFrames(page, 3)

  // the mesh and the wireframe are off: the area click finds no face to take, and the selection stays empty
  await page.keyboard.press('m')
  await nextFrames(page, 2)
  await clickCrosshair(view, { clicks: 2 })

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(0)

  // the wireframe on: the level is a shape on the screen, and the area click takes the texture of the face under it
  await page.keyboard.press('x')
  await nextFrames(page, 2)
  await clickCrosshair(view, { clicks: 2 })

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBeGreaterThan(0)
})
