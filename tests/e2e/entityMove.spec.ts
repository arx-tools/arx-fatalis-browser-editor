import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import type { ArxInteractiveObject } from 'arx-convert/types'
import JSZip from 'jszip'
import { ArxMap } from '../../src/generator/ArxMap.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { editorUrlForLevel, nextFrames, seedLayout, waitForLayoutSettled } from './support/editor.ts'

/**
 * The gizmo of an entity: the move and the turn of the model of the DLF, and the step each drag leaves.
 *
 * @remarks
 * The gizmo is a `TransformControls` at the entity, so its handles are at a place of the view and not in the DOM. The
 * jump of the row puts the entity in the middle of the view, which is where the handles are. The place and the angles
 * the drag writes are read from the **export** of the level, the way the entity editor reads the drop: the DLF is what
 * the author takes out of the editor.
 */
const ENTITY_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
} as const

/**
 * The entity the tests drag: a `human_base` of the fixture data dir.
 */
const NPC_ENTITY_INDEX = 1

/**
 * Opens level 8 with the entity list, jumps to an entity, and gives the pieces of the page.
 *
 * @param page The page to drive.
 *
 * @returns The canvas of the view, the row of the entity, and the two coordinates of the middle of the canvas.
 */
async function openTheEntity(page: Page): Promise<{
  readonly middle: { readonly x: number; readonly y: number }
  readonly row: ReturnType<Page['locator']>
  readonly view: ReturnType<Page['locator']>
}> {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')
  const view = page.locator('[data-widget-kind="3d-view"] canvas.stage').first()

  await expect(view).toBeVisible()
  await waitForLayoutSettled(page)

  const models = page.locator('[data-widget-kind="3d-view"] [data-entity-models]')

  await expect
    .poll(
      async () => {
        return Number(await models.getAttribute('data-entity-models'))
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)

  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator(`[data-entity-index="${String(NPC_ENTITY_INDEX)}"]`)

  await expect(row).toHaveCount(1)
  await row.locator('.name').click()
  await expect(row).toHaveAttribute('data-selected', 'true')

  // the jump keeps the angles of the camera and looks at the feet of the entity: the gizmo is at the middle of the view
  await row.locator('.jump').click()
  await nextFrames(page, 3)

  const box = await view.boundingBox()

  if (box === null) {
    throw new Error('the view has no box')
  }

  const halfWidth = box.width / 2
  const halfHeight = box.height / 2

  return {
    middle: { x: box.x + halfWidth, y: box.y + halfHeight },
    row,
    view,
  }
}

/**
 * Reads an entity of the level the editor exports.
 *
 * @param page The page to drive.
 * @param index The entity, by its index in the DLF.
 *
 * @returns The entity of the file, with the place and the angles the editor wrote.
 */
async function exportedEntityOf(page: Page, index: number): Promise<ArxInteractiveObject> {
  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const levelIndex = await dialog.locator('#export-level-index').inputValue()
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toBeHidden()

  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))

  /**
   * Reads one file of the archive.
   *
   * @param path The path of the file inside the archive.
   *
   * @returns The bytes of the file.
   */
  async function fileOf(path: string): Promise<ArrayBuffer> {
    const packed = await archive.file(path)?.async('arraybuffer')

    if (packed === undefined) {
      throw new TypeError(`the archive has no ${path}`)
    }

    return packed
  }

  const levelFolder = `graph/levels/level${levelIndex}`
  const gameFolder = `game/graph/levels/level${levelIndex}`

  const map = new ArxMap(
    await fileOf(`${levelFolder}/level${levelIndex}.dlf`),
    await fileOf(`${gameFolder}/fast.fts`),
    await fileOf(`${levelFolder}/level${levelIndex}.llf`),
  )
  const entity = map.entities[index]

  if (entity === undefined) {
    throw new TypeError(`the level has no entity ${String(index)}`)
  }

  return entity
}

test('the gizmo moves the entity, and the undo takes it back', async ({ page }) => {
  const { middle } = await openTheEntity(page)
  const before = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  // the red arrow of the gizmo, from the middle of the entity to the right
  await page.mouse.move(middle.x + 20, middle.y)
  await page.mouse.down()
  await page.mouse.move(middle.x + 80, middle.y, { steps: 10 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  expect(after.position).not.toEqual(before.position)

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  expect(back.position).toEqual(before.position)
  expect(back.orientation).toEqual(before.orientation)
})

test('the gizmo turns the entity, and the undo takes it back', async ({ page }) => {
  const { middle } = await openTheEntity(page)
  const before = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  // the second edit mode: the rings of the rotate are at the middle of the entity
  await page.keyboard.press('2')
  await nextFrames(page, 2)

  // the green ring turns the model around the vertical axis: a drag of the right edge of it, upward
  await page.mouse.move(middle.x + 70, middle.y)
  await page.mouse.down()
  await page.mouse.move(middle.x + 70, middle.y - 70, { steps: 10 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  expect(after.orientation).not.toEqual(before.orientation)

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  expect(back.position).toEqual(before.position)
  expect(back.orientation).toEqual(before.orientation)
})
