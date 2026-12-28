import { expect, test, type Locator, type Page } from '@playwright/test'
import type { LayoutNode } from '../../src/editor/modules/layout/layoutNode.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import { renameKinds, seedLayout, setSourceOf, sourceFieldOf, statOf, waitForRoomsEditor } from './support/editor.ts'

/**
 * The source of two open rooms: each room has a floor and no ceiling or wall, so neither is a closed volume.
 */
const OPEN_SOURCE = `define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 300 400 300 plane
room add 300 400 300 plane x++
`

/**
 * The source of two closed rooms, with a room-sized gap between them.
 */
const CLOSED_SOURCE = `pragma tile-size 100
room add 100 100 100 default
room add 100 100 100 default x++ x++
`

/**
 * The layout the tests seed: the rooms editor, the room inspector and the CSG widget, with the source and the
 * statistics of the old Editor test layout.
 *
 * @returns The tree of the layout.
 */
function layoutWithCsg(): LayoutNode {
  return renameKinds(testLayout, {
    [WIDGET_KINDS.groupInspector]: WIDGET_KINDS.roomInspector,
    [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor,
    [WIDGET_KINDS.selectionInspector]: WIDGET_KINDS.csgOperations,
  })
}

/**
 * The CSG widget on the dock.
 *
 * @param page The page to read.
 *
 * @returns The locator of the widget.
 */
function csgWidget(page: Page): Locator {
  return page.locator(`[data-widget-kind="${WIDGET_KINDS.csgOperations}"]`)
}

/**
 * The rows of the Room Inspector.
 *
 * @param page The page to read.
 *
 * @returns The locator of the room rows.
 */
function roomRows(page: Page): Locator {
  return page.locator(`[data-widget-kind="${WIDGET_KINDS.roomInspector}"] li.room`)
}

/**
 * Opens a blank level and builds the source in the rooms editor.
 *
 * @param page The page to drive.
 * @param source The source of the level.
 * @param faces The number of faces the source builds.
 */
async function openWithSource(page: Page, source: string, faces: number): Promise<void> {
  await page.setViewportSize({ width: 1631, height: 900 })
  await seedLayout(page, layoutWithCsg())
  await page.goto('/?map=blank-flat')
  await waitForRoomsEditor(page)

  await expect(csgWidget(page)).toBeVisible()
  await setSourceOf(sourceFieldOf(page), source)
  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 30_000 },
    )
    .toBe(faces)
  await expect(roomRows(page)).toHaveCount(2)

  // the source writes its steps and its draft after the rebuild; the history of the CSG step has to sit on a quiet
  // source, so the undo of the test takes the CSG step and not one of the source
  await page.waitForTimeout(800)
}

test.setTimeout(120_000)

test('an open selection is refused as a volume, and the operations wait for two closed ones', async ({ page }) => {
  await openWithSource(page, OPEN_SOURCE, 18)

  await roomRows(page).nth(0).click()
  await expect(roomRows(page).nth(0)).toHaveClass(/is-selected/u)
  await csgWidget(page).getByRole('button', { name: 'Use the selected faces as volume A' }).click()

  await expect(csgWidget(page).locator('[data-slot="a"]')).toHaveText('No volume')
  await expect(csgWidget(page).locator('.message')).toContainText('not a closed volume')
  await expect(csgWidget(page).locator('[data-operation="union"]')).toBeDisabled()
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(18)
})

test('subtracts one closed room from the other, and the undo puts both back', async ({ page }) => {
  await openWithSource(page, CLOSED_SOURCE, 12)

  await roomRows(page).nth(0).click()
  await expect(roomRows(page).nth(0)).toHaveClass(/is-selected/u)
  await csgWidget(page).getByRole('button', { name: 'Use the selected faces as volume A' }).click()
  await expect(csgWidget(page).locator('[data-slot="a"]')).toHaveText('Closed, 6 faces')

  await roomRows(page).nth(1).click()
  await expect(roomRows(page).nth(1)).toHaveClass(/is-selected/u)
  await csgWidget(page).getByRole('button', { name: 'Use the selected faces as volume B' }).click()
  await expect(csgWidget(page).locator('[data-slot="b"]')).toHaveText('Closed, 6 faces')
  await expect(csgWidget(page).locator('[data-operation="subtract"]')).toBeEnabled()

  await csgWidget(page).locator('[data-operation="subtract"]').click()

  // the two closed rooms are replaced by the first one: the second one is outside it
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(6)
  await expect(csgWidget(page).locator('[data-slot="a"]')).toHaveText('No volume')
  await expect(csgWidget(page).locator('[data-slot="b"]')).toHaveText('No volume')

  await page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]').click()

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(12)
})
