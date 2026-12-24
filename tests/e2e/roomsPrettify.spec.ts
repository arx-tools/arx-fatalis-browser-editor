import { expect, test } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  renameKinds,
  seedLayout,
  setSourceOf,
  sourceOf,
  statOf,
  waitForLevel,
  waitForRoomsEditor,
} from './support/editor.ts'
import { sourceField } from './support/roomsEditor.ts'

test.setTimeout(120_000)

test('the prettify button formats the source as one step, and the undo takes it back', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const source =
    'define plane {\n\tceiling   off\n\twall off\n\tfloor custom jorge-[stone].jpg   \n}\n\n\nroom add 500 500 500 plane\n'
  const formatted =
    'define plane {\n  ceiling off\n  wall off\n  floor custom jorge-[stone].jpg\n}\n\nroom add 500 500 500 plane\n'

  await setSourceOf(field, source)
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(source)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  const prettify = page.locator('[data-widget-kind="rooms-editor"] .prettify-source')

  await expect(prettify).toBeEnabled()
  await prettify.click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(formatted)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  await undo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(source)

  await redo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(formatted)
})
