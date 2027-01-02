import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import JSZip from 'jszip'
import type { ArxPolygon } from 'arx-convert/types'
import { ArxMap } from '../../src/generator/ArxMap.ts'
import { MAP_GUARD_CORNERS } from '../../src/editor/modules/level/mapGuards.ts'
import { NO_ROOM } from '../../src/editor/modules/rooms/roomList.ts'
import { testLayout } from '../support/layouts.ts'
import { openImportDialog, seedLayout, selectionCount, statOf, waitForLevel } from './support/editor.ts'

/**
 * The OBJ import (TODO 304): the dialog of the header, the faces of the file in the level, the step of the history and
 * the export.
 *
 * @remarks
 * The file is a cube of six quads and one unit on a side, so the scale of the dialog is a number the test can read back
 * from the file it exports: at a scale of ten the cube is ten units wide, and the corners of the exported level sit
 * around the origin of the blank level (which is the middle of its floor, the scene position of the tiles).
 */
test.setTimeout(120_000)

/**
 * The OBJ the test imports.
 */
const CUBE_OBJ = fileURLToPath(new URL('fixtures/import/cube.obj', import.meta.url))

/**
 * The OBJ, its material library and the texture of the material, for the MTL import.
 */
const TEXTURED_OBJ = fileURLToPath(new URL('fixtures/import/textured.obj', import.meta.url))
const TEXTURED_MTL = fileURLToPath(new URL('fixtures/import/textured.mtl', import.meta.url))
const TEXTURED_TEXTURE = fileURLToPath(
  new URL('fixtures/textures/npc_human_chainmail_sacred_body.jpg', import.meta.url),
)

/**
 * The faces of the cube: one per side.
 */
const CUBE_FACES = 6

/**
 * The scale the test writes into the dialog: one unit of the file in ten units of the level.
 */
const CUBE_SCALE = 10

/**
 * How far the corners of the cube stand from its middle, in the units of the level.
 */
const CUBE_HALF = CUBE_SCALE / 2

/**
 * Reads the level the editor exports as a zip.
 *
 * @param page The page to read.
 *
 * @returns The level of the archive.
 */
async function exportedLevelOf(page: Page): Promise<ArxMap> {
  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const index = await dialog.locator('#export-level-index').inputValue()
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

  return new ArxMap(
    await fileOf(`graph/levels/level${index}/level${index}.dlf`),
    await fileOf(`game/graph/levels/level${index}/fast.fts`),
    await fileOf(`graph/levels/level${index}/level${index}.llf`),
  )
}

test('an OBJ file comes into the level, and the undo takes it out', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, testLayout)
  await page.goto('/?map=blank-flat')

  const before = await waitForLevel(page)

  const dialog = await openImportDialog(page)

  const importButton = dialog.getByRole('button', { name: 'Import mesh' })

  // the dialog waits for a file: the button can not run before one is chosen
  await expect(importButton).toBeDisabled()
  await expect(dialog.locator('.ImportObj .file-name')).toHaveText('no file chosen')
  // the scale starts on the units of the file: a model made in the units of the game needs no number
  await expect(dialog.locator('#import-obj-scale')).toHaveValue('1')

  await page.locator('.ImportObj input[type="file"]').setInputFiles(CUBE_OBJ)
  await expect(dialog.locator('.ImportObj .file-name')).toHaveText('cube.obj')

  await dialog.locator('#import-obj-scale').fill(String(CUBE_SCALE))
  await expect(importButton).toBeEnabled()

  await importButton.click()
  await expect(dialog).toBeHidden()

  // the six faces of the cube are in the level, and they are the selection
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(before + CUBE_FACES)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(CUBE_FACES)

  // the dialog says the imported faces are in no room: the game draws the faces of a room only
  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const exportDialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(exportDialog.locator('.warning')).toHaveText('6 faces have no room: the game never draws them.')
  await exportDialog.locator('button[aria-label="Close"]').click()
  await expect(exportDialog).toBeHidden()

  // the file carries the cube around the origin of the level, with the one container of the level
  const imported = await exportedLevelOf(page)

  // the blank map is centered in the world by default: the export adds the two guard quads beside the faces of the level
  expect(imported.polygons.length).toBe(121 + CUBE_FACES + MAP_GUARD_CORNERS.length)

  // the export sorts the faces of the level into the cells of the file, so the faces of the cube are the ones with no
  // room (the blank level has its floor in room 1, and an imported mesh is out of every room until the author moves it)
  const scene = imported.scenePosition
  const cube = imported.polygons.filter((polygon) => {
    return (
      polygon.room === NO_ROOM &&
      polygon.vertices.every((vertex) => {
        return Math.abs(vertex.x - scene.x) <= CUBE_HALF + 1 && Math.abs(vertex.z - scene.z) <= CUBE_HALF + 1
      })
    )
  })
  const places = cube.flatMap((polygon) => {
    return polygon.vertices
  })

  expect(
    Math.min(
      ...places.map((vertex) => {
        return vertex.x
      }),
    ),
  ).toBeCloseTo(scene.x - CUBE_HALF, 1)
  expect(
    Math.max(
      ...places.map((vertex) => {
        return vertex.x
      }),
    ),
  ).toBeCloseTo(scene.x + CUBE_HALF, 1)
  // the game's Y points down: the up of the file is the smaller y of the level
  expect(
    Math.min(
      ...places.map((vertex) => {
        return vertex.y
      }),
    ),
  ).toBeCloseTo(scene.y - CUBE_HALF, 1)
  expect(
    Math.max(
      ...places.map((vertex) => {
        return vertex.y
      }),
    ),
  ).toBeCloseTo(scene.y + CUBE_HALF, 1)

  // the cube is out of every room (the author moves it into the rooms of the level), and the level keeps its own
  expect(cube.length).toBe(CUBE_FACES)
  expect(
    new Set(
      cube.map((polygon) => {
        return polygon.room
      }),
    ),
  ).toEqual(new Set([NO_ROOM]))
  expect(
    new Set(
      imported.polygons
        .filter((polygon) => {
          return polygon.room !== NO_ROOM
        })
        .map((polygon) => {
          return polygon.room
        }),
    ),
  ).toEqual(new Set([1]))

  // the blank level draws with the missing texture already: the import reuses its container (the id 1 of the generator)
  expect(imported.fts.textureContainers.length).toBe(1)
  expect(
    cube.every((polygon) => {
      return polygon.textureContainerId === 1
    }),
  ).toBe(true)

  // the step is one of the history: the undo takes the faces out again
  await page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]').click()

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(before)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(0)
})

/**
 * The faces of the imported cube, by the room they have and the box they stand in.
 *
 * @param level The level of the export.
 *
 * @returns The six faces of the cube.
 */
function cubeFacesOf(level: ArxMap): ArxPolygon[] {
  const scene = level.scenePosition
  const half = CUBE_HALF + 1

  return level.polygons.filter((polygon) => {
    return (
      polygon.room === NO_ROOM &&
      polygon.vertices.every((vertex) => {
        return Math.abs(vertex.x - scene.x) <= half && Math.abs(vertex.z - scene.z) <= half
      })
    )
  })
}

/**
 * The lowest and the highest y of the cube, in the game's coordinates.
 *
 * @param level The level of the export.
 *
 * @returns The smallest and the largest y of its corners.
 */
function cubeYRangeOf(level: ArxMap): { readonly maxY: number; readonly minY: number } {
  const places = cubeFacesOf(level).flatMap((polygon) => {
    return polygon.vertices
  })
  const ys = places.map((vertex) => {
    return vertex.y
  })

  return { maxY: Math.max(...ys), minY: Math.min(...ys) }
}

test('the imported OBJ mesh drops to the floor, and the undo takes it back', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, testLayout)
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const dialog = await openImportDialog(page)

  await page.locator('.ImportObj input[type="file"]').setInputFiles(CUBE_OBJ)
  await dialog.locator('#import-obj-scale').fill(String(CUBE_SCALE))
  await dialog.getByRole('button', { name: 'Import mesh' }).click()
  await expect(dialog).toBeHidden()

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(CUBE_FACES)

  const selection = page.locator('[data-widget-kind="selection-inspector"]')
  const drop = selection.locator('.drop')

  await expect(drop).toBeEnabled()

  const before = await exportedLevelOf(page)
  const beforeRange = cubeYRangeOf(before)

  await drop.click()

  await expect(page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')).toBeEnabled()

  const dropped = await exportedLevelOf(page)
  const droppedRange = cubeYRangeOf(dropped)

  // the floor of the blank level is at y 0 in its own space: the bottom of the cube rests on it, and the cube is still
  // ten units tall
  expect(droppedRange.maxY).toBeCloseTo(0, 1)
  expect(droppedRange.minY).toBeCloseTo(-CUBE_SCALE, 1)
  expect(droppedRange.minY).not.toBe(beforeRange.minY)

  await page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]').click()

  const undone = await exportedLevelOf(page)
  const undoneRange = cubeYRangeOf(undone)

  expect(undoneRange).toEqual(beforeRange)
})

test('an OBJ with an MTL brings its material text', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, testLayout)
  await page.goto('/?map=blank-flat')

  const before = await waitForLevel(page)

  const dialog = await openImportDialog(page)
  await page.locator('.ImportObj input[type="file"]').setInputFiles([TEXTURED_OBJ, TEXTURED_MTL, TEXTURED_TEXTURE])
  await expect(dialog.locator('.ImportObj .file-name')).toHaveText('textured.obj (+2 file(s))')

  await dialog.getByRole('button', { name: 'Import mesh' }).click()
  await expect(dialog).toBeHidden()

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(before + 1)

  const imported = await exportedLevelOf(page)
  const container = imported.fts.textureContainers.find((entry) => {
    return entry.filename === 'npc_human_chainmail_sacred_body.jpg'
  })
  const face = imported.polygons.find((polygon) => {
    return polygon.room === NO_ROOM && polygon.textureContainerId === container?.id
  })

  expect(container).toBeDefined()
  expect(face?.textureContainerId).toBe(container?.id)
  expect(imported.fts.textureContainers.length).toBe(2)
})
