import { expect, test, type Locator, type Page } from '@playwright/test'
import { FLAT_ROOMS_SOURCE } from '../../src/editor/modules/level/blankLevel.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import { renameKinds, seedLayout, waitForLevel } from './support/editor.ts'

/**
 * The caret of the undo and the redo of a `.rooms` source.
 *
 * @remarks
 * The step of the source keeps the caret it was typed with, and the undo and the redo put it back on the place of the
 * change: in a source of hundreds of lines the author sees which line changed, and the scroll follows the step (TODO
 * 425). The level comes over the network, and the source is on the dock of the `.rooms` editor: the layout is the one of
 * the editor preset, with the source in the place of the polygon inspector.
 */

/**
 * The field of the `.rooms` source.
 *
 * @param page The page to read.
 *
 * @returns The textarea of the source.
 */
function sourceField(page: Page): Locator {
  return page.locator('[data-widget-kind="rooms-editor"] textarea')
}

/**
 * Reads the place of the caret in the field of the source.
 *
 * @param field The textarea of the source.
 *
 * @returns The offset of the caret from the start of the text.
 */
async function caretOf(field: Locator): Promise<number> {
  return await field.evaluate((element) => {
    return (element as HTMLTextAreaElement).selectionStart
  })
}

test('the undo and the redo of a source put the caret on the place of the change', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await expect(field).toBeEnabled({ timeout: 90_000 })

  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  // the source keeps the definition of the plane and takes a smaller room: the change starts at the size of it
  const editedSource = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '500 500 500')
  const editPoint = FLAT_ROOMS_SOURCE.indexOf('room add ') + 'room add '.length

  // the step is on the history when the rebuild of it is done, and the button of the undo is the sign of it
  await expect(undo).toBeDisabled()

  await field.fill(editedSource)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the caret of the step is the one the author typed the source with: the end of the text of the fill
  expect(await caretOf(field)).toBe(editedSource.length)

  // the author walks away from the change, and the undo puts the text of the level back and the caret on the first
  // character the two sources do not share
  await page.keyboard.press('Control+Home')

  await undo.click()
  await expect(field).toHaveValue(FLAT_ROOMS_SOURCE)
  expect(await caretOf(field)).toBe(editPoint)

  // the redo puts the source and the caret of the step again
  await redo.click()
  await expect(field).toHaveValue(editedSource)
  expect(await caretOf(field)).toBe(editedSource.length)
})
