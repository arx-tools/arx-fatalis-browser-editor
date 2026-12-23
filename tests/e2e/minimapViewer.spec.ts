import type { Buffer } from 'node:buffer'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import JSZip from 'jszip'
import { blankBmpOf, blankMinimapOf } from '../../src/editor/modules/level/minimap/minimap.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import { LEVEL_FIXTURE_DIR } from './support/levelFixture.ts'
import { renameKinds, seedLayout, waitForLevel } from './support/editor.ts'

/**
 * The minimap widget, and the map the export writes.
 *
 * @remarks
 * The level of the test is the fixture level 8, opened from a zip that carries two maps: level 0 (the map the game loads
 * for level 8) and level 8's own map. The two have different pixel colors, so the test can tell which one the viewer
 * shows and which one the export writes. The data directory of the fixture supplies the real level's scene for the
 * marker, and the models of the level.
 */
test.setTimeout(180_000)

const GAME_MAP_COLOR = { red: 20, green: 80, blue: 160 }
const LEVEL_MAP_COLOR = { red: 180, green: 70, blue: 20 }
const MAP_WIDTH = 532
const MAP_HEIGHT = 440

/**
 * Builds a solid colored 24 bit bitmap.
 *
 * @param red The red channel.
 * @param green The green channel.
 * @param blue The blue channel.
 *
 * @returns The bytes of the bitmap.
 */
function solidBmpOf(red: number, green: number, blue: number): ArrayBuffer {
  const bytes = blankBmpOf(MAP_WIDTH, MAP_HEIGHT)
  const view = new Uint8Array(bytes)
  const rowSize = Math.ceil((MAP_WIDTH * 3) / 4) * 4

  for (let y = 0; y < MAP_HEIGHT; y = y + 1) {
    for (let x = 0; x < MAP_WIDTH; x = x + 1) {
      const rowOffset = y * rowSize
      const rowStart = 54 + rowOffset
      const cellOffset = x * 3
      const offset = rowStart + cellOffset

      view[offset] = blue
      view[offset + 1] = green
      view[offset + 2] = red
    }
  }

  return bytes
}

/**
 * Builds a zip of the fixture level 8 with the two maps.
 *
 * @param gameMap The bytes of level 0's map.
 * @param levelMap The bytes of level 8's own map.
 *
 * @returns The zip, ready for the url.
 */
async function zipOfLevel8WithMaps(gameMap: ArrayBuffer, levelMap: ArrayBuffer): Promise<Buffer> {
  const archive = new JSZip()
  const level = 8
  const levelName = `level${String(level)}`
  const folder = join(LEVEL_FIXTURE_DIR, 'graph', 'levels', levelName)
  const fts = await readFile(join(folder, 'fast.fts'))
  const dlf = await readFile(join(folder, `${levelName}.dlf`))
  const llf = await readFile(join(folder, `${levelName}.llf`))

  archive.file(`graph/levels/${levelName}/fast.fts`, fts)
  archive.file(`graph/levels/${levelName}/${levelName}.dlf`, dlf)
  archive.file(`graph/levels/${levelName}/${levelName}.llf`, llf)
  archive.file('graph/levels/level0/map.bmp', gameMap)
  archive.file('graph/levels/level8/map.bmp', levelMap)
  archive.file(
    'manifest.json',
    JSON.stringify({
      name: 'Minimap level',
      version: '1.0.0',
      files: [
        'graph/levels/level8/fast.fts',
        'graph/levels/level8/level8.dlf',
        'graph/levels/level8/level8.llf',
        'graph/levels/level0/map.bmp',
        'graph/levels/level8/map.bmp',
      ],
    }),
  )

  return await archive.generateAsync({ type: 'nodebuffer' })
}

/**
 * The layout of the tests with the minimap instead of the top view.
 */
const minimapLayout = renameKinds(testLayout, {
  [WIDGET_KINDS.topView]: WIDGET_KINDS.minimap,
})

/**
 * Opens the minimap test level in the editor.
 *
 * @param page The page of the test.
 * @param testInfo The info of the test, for the zip file.
 * @param gameMap The bytes of the game's map.
 * @param levelMap The bytes of the level's own map.
 *
 * @returns The zip path.
 */
async function openMinimapLevel(
  page: Page,
  testInfo: TestInfo,
  gameMap: ArrayBuffer,
  levelMap: ArrayBuffer,
): Promise<string> {
  const zipPath = testInfo.outputPath('minimap-level.zip')

  await writeFile(zipPath, await zipOfLevel8WithMaps(gameMap, levelMap))
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, minimapLayout)
  await page.goto(`/?fromZip=${encodeURIComponent(zipPath)}&dataDir=${encodeURIComponent(LEVEL_FIXTURE_DIR)}`)
  await waitForLevel(page)

  return zipPath
}

/**
 * Reads the bytes of a file of an archive.
 *
 * @param archive The zip to read.
 * @param path The path inside it.
 *
 * @returns The bytes, or `undefined` when the archive has no such file.
 */
async function bytesOf(archive: JSZip, path: string): Promise<Uint8Array | undefined> {
  const file = archive.file(path)

  if (file === null) {
    return undefined
  }

  return await file.async('uint8array')
}

test('the minimap widget shows the game map, lets the source be switched, and keeps the map visible when switched off', async ({
  page,
}, testInfo) => {
  const gameMap = solidBmpOf(GAME_MAP_COLOR.red, GAME_MAP_COLOR.green, GAME_MAP_COLOR.blue)
  const levelMap = solidBmpOf(LEVEL_MAP_COLOR.red, LEVEL_MAP_COLOR.green, LEVEL_MAP_COLOR.blue)

  await openMinimapLevel(page, testInfo, gameMap, levelMap)

  const widget = page.locator(`[data-widget-kind="${WIDGET_KINDS.minimap}"] .MinimapWidget`)
  const image = widget.locator('.minimap-image')

  // the game map is the default source: level 8 draws level 0's map
  await expect(widget).toHaveAttribute('data-minimap-source', 'game')
  await expect(widget).toHaveAttribute('data-minimap-path', 'graph/levels/level0/map.bmp')
  await expect(image).toBeVisible()
  await expect
    .poll(async () => {
      return await image.evaluate((element) => {
        if (element instanceof HTMLImageElement) {
          return element.naturalWidth
        }

        return 0
      })
    })
    .toBe(MAP_WIDTH)

  // the raw stock maps are negative colored; the widget inverts them the way the game draws them
  const filter = await image.evaluate((element) => {
    return getComputedStyle(element).filter
  })

  expect(filter).toContain('invert(1)')
  await expect(widget.locator('.camera-mark')).toBeVisible()

  await widget.getByRole('button', { name: 'Level map' }).click()

  await expect(widget).toHaveAttribute('data-minimap-source', 'level')
  await expect(widget).toHaveAttribute('data-minimap-path', 'graph/levels/level8/map.bmp')
  await expect(image).toBeVisible()
  await expect
    .poll(async () => {
      return await image.evaluate((element) => {
        if (element instanceof HTMLImageElement) {
          return element.naturalWidth
        }

        return 0
      })
    })
    .toBe(MAP_WIDTH)

  // the wheel zooms the view, and a drag of the zoomed view pans it
  const viewport = widget.locator('.viewport')
  const box = await viewport.boundingBox()

  expect(box).not.toBeNull()

  if (box !== null) {
    const halfWidth = box.width / 2
    const halfHeight = box.height / 2
    const center = { x: box.x + halfWidth, y: box.y + halfHeight }

    await page.mouse.move(center.x, center.y)
    await page.mouse.wheel(0, -600)

    await expect(widget.locator('.zoom')).not.toHaveText('1.0×')

    const before = await image.getAttribute('style')

    await page.mouse.move(center.x, center.y)
    await page.mouse.down()
    await page.mouse.move(center.x + 40, center.y + 20)
    await page.mouse.up()

    await expect
      .poll(async () => {
        return await image.getAttribute('style')
      })
      .not.toBe(before)
  }

  // the power switch is on by default; off keeps the map on the screen and marks the state
  const power = widget.getByRole('button', { name: 'Minimap' })

  await expect(power).toHaveAttribute('aria-pressed', 'true')
  await power.click()
  await expect(power).toHaveAttribute('aria-pressed', 'false')
  await expect(widget).toHaveAttribute('data-minimap-enabled', 'false')
  await expect(widget.locator('.off-chip')).toHaveText('Minimap off')
  await expect(image).toBeVisible()

  // the source choice is per map, and survives a reload
  await page.reload()
  await waitForLevel(page)

  await expect(page.locator(`[data-widget-kind="${WIDGET_KINDS.minimap}"] .MinimapWidget`)).toHaveAttribute(
    'data-minimap-source',
    'level',
  )
  await expect(
    page
      .locator(`[data-widget-kind="${WIDGET_KINDS.minimap}"] .MinimapWidget`)
      .getByRole('button', { name: 'Minimap' }),
  ).toHaveAttribute('aria-pressed', 'false')
})

test('the minimap export writes the selected map, or a black map, to the real level', async ({ page }, testInfo) => {
  const gameMap = solidBmpOf(GAME_MAP_COLOR.red, GAME_MAP_COLOR.green, GAME_MAP_COLOR.blue)
  const levelMap = solidBmpOf(LEVEL_MAP_COLOR.red, LEVEL_MAP_COLOR.green, LEVEL_MAP_COLOR.blue)

  await openMinimapLevel(page, testInfo, gameMap, levelMap)

  const widget = page.locator(`[data-widget-kind="${WIDGET_KINDS.minimap}"] .MinimapWidget`)

  await widget.getByRole('button', { name: 'Level map' }).click()
  await expect(widget).toHaveAttribute('data-minimap-path', 'graph/levels/level8/map.bmp')

  // the selected map goes to the map of the real level (level index 8 uses level 0)
  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))
  const map = await bytesOf(archive, 'graph/levels/level0/map.bmp')

  expect(map).toEqual(new Uint8Array(levelMap))
  expect(archive.file('graph/levels/level8/map.bmp')).toBeNull()

  const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
    readonly files?: readonly string[]
  }

  expect(manifest.files?.includes('graph/levels/level0/map.bmp')).toBe(true)

  await dialog.locator('.close').click()
  await expect(dialog).toBeHidden()

  // when the minimap is switched off, the export writes an empty black bitmap to the same path
  const power = widget.getByRole('button', { name: 'Minimap' })

  await power.click()
  await expect(power).toHaveAttribute('aria-pressed', 'false')

  await page.locator('header button[aria-label="Export the level as a zip"]').click()
  const secondDialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(secondDialog).toBeVisible()

  const [secondDownload] = await Promise.all([page.waitForEvent('download'), secondDialog.locator('.export').click()])
  const secondArchive = await JSZip.loadAsync(await readFile((await secondDownload.path()) ?? ''))
  const secondMap = await bytesOf(secondArchive, 'graph/levels/level0/map.bmp')

  expect(secondMap).toEqual(new Uint8Array(blankMinimapOf(levelMap)))

  const secondManifest = JSON.parse((await secondArchive.file('manifest.json')?.async('string')) ?? '{}') as {
    readonly files?: readonly string[]
  }

  expect(secondManifest.files?.includes('graph/levels/level0/map.bmp')).toBe(true)
})
