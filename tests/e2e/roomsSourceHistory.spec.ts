import { expect, test, type Locator, type Page } from '@playwright/test'
import { FLAT_ROOMS_SOURCE } from '../../src/editor/modules/level/blankLevel.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  caretOf,
  renameKinds,
  seedLayout,
  setCaretOf,
  setSourceOf,
  sourceFieldOf,
  sourceOf,
  waitForLevel,
  waitForRoomsEditor,
} from './support/editor.ts'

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
 * @returns The element the source is written in.
 */
function sourceField(page: Page): Locator {
  return sourceFieldOf(page)
}

test('the undo and the redo of a source put the caret on the place of the change', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  // the source keeps the definition of the plane and takes a smaller room: the change starts at the size of it
  const editedSource = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '500 500 500')
  const editPoint = FLAT_ROOMS_SOURCE.indexOf('room add ') + 'room add '.length

  // the step is on the history when the rebuild of it is done, and the button of the undo is the sign of it
  await expect(undo).toBeDisabled()

  await setSourceOf(field, editedSource)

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
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(FLAT_ROOMS_SOURCE)
  expect(await caretOf(field)).toBe(editPoint)

  // the redo puts the source and the caret of the step again
  await redo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(editedSource)
  expect(await caretOf(field)).toBe(editedSource.length)
})

test('the undo and the redo of a source survive a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  const editedSource = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '500 500 500')

  await setSourceOf(field, editedSource)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the steps of the level are written down after a short wait: the reload waits for the write, not for a guess of its
  // length
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('mapHistory:blank:flat') !== null
      })
    })
    .toBe(true)

  // the level is loaded again: the text of the source comes back from the draft, and the step of it from the stored
  // history of the level (2026-12-12, the owner: the text stayed and the undo was lost)
  await page.reload()
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  expect(await sourceOf(sourceField(page))).toBe(editedSource)
  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the restored step is a real one: the undo puts the source of the level back, and the redo writes the edit again
  await undo.click()
  await expect
    .poll(async () => {
      return await sourceOf(sourceField(page))
    })
    .toBe(FLAT_ROOMS_SOURCE)

  await redo.click()
  await expect
    .poll(async () => {
      return await sourceOf(sourceField(page))
    })
    .toBe(editedSource)
})

test('the Ctrl+Z of the source is the undo of the level, and the buttons follow it', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  await expect(undo).toBeDisabled()

  // the owner's steps: a line break at the start of the source, and the rebuild that records the step
  await setCaretOf(field, 0)
  await page.keyboard.press('Enter')

  const broken = `\n${FLAT_ROOMS_SOURCE}`

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(broken)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the key inside the field is the undo of the level: the text goes back, and the buttons of the widget with it
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(FLAT_ROOMS_SOURCE)

  await expect(undo).toBeDisabled()
  await expect(redo).toBeEnabled()

  // the redo of the field is the redo of the level
  await page.keyboard.press('Control+y')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(broken)

  await expect(undo).toBeEnabled()
  await expect(redo).toBeDisabled()
})

test('the reset of a blank level puts the source of the level back, and drops the history', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')
  const reset = page.locator('.reset-source')
  const dialog = page.locator('.Modal .dialog')

  // the reset of the source is an action of the blank level, and it is in the footer of the field
  await expect(reset).toHaveCount(1)

  const editedSource = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '500 500 500')

  await setSourceOf(field, editedSource)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the dialog asks first: the escape leaves the text and the history alone
  await reset.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await sourceOf(field)).toBe(editedSource)
  await expect(undo).toBeEnabled()

  // the reset puts the source of the level back, and the history goes with it: nothing to undo or to make again
  await reset.click()
  await dialog.getByRole('button', { name: 'Reset the source' }).click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(FLAT_ROOMS_SOURCE)

  await expect(undo).toBeDisabled()
  await expect(redo).toBeDisabled()

  // the draft of the level and the stored history of the map go too
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return Object.keys(localStorage).filter((key) => {
          return key.startsWith('roomsDraft:')
        }).length
      })
    })
    .toBe(0)

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('mapHistory:blank:flat')
      })
    })
    .toBeNull()

  // and a reload opens the source of the level, without a history of the text
  await page.reload()
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  expect(await sourceOf(sourceField(page))).toBe(FLAT_ROOMS_SOURCE)
})
