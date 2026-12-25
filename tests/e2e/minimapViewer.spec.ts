import { Buffer } from 'node:buffer'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import JSZip from 'jszip'
import {
  MINIMAP_OFFSETS_PATH,
  blankBmpOf,
  blankMinimapOf,
  bmpSizeOf,
} from '../../src/editor/modules/level/minimap/minimap.ts'
import type { LayoutNode } from '../../src/editor/modules/layout/layoutNode.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import { LEVEL_FIXTURE_DIR } from './support/levelFixture.ts'
import { editorUrl, renameKinds, seedLayout, waitForLevel } from './support/editor.ts'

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
 * @param gameMap The bytes of level 0's map, when the level has one.
 * @param levelMap The bytes of level 8's own map, when the level has one.
 * @param offsets The text of `mini_offsets.ini`, when the level has one.
 *
 * @returns The zip, ready for the url.
 */
async function zipOfLevel8WithMaps(gameMap?: ArrayBuffer, levelMap?: ArrayBuffer, offsets?: string): Promise<Buffer> {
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
  const files = ['graph/levels/level8/fast.fts', 'graph/levels/level8/level8.dlf', 'graph/levels/level8/level8.llf']

  if (gameMap !== undefined) {
    archive.file('graph/levels/level0/map.bmp', gameMap)
    files.push('graph/levels/level0/map.bmp')
  }

  if (levelMap !== undefined) {
    archive.file('graph/levels/level8/map.bmp', levelMap)
    files.push('graph/levels/level8/map.bmp')
  }

  if (offsets !== undefined) {
    archive.file(MINIMAP_OFFSETS_PATH, Buffer.from(offsets, 'latin1'))
    files.push(MINIMAP_OFFSETS_PATH)
  }

  archive.file(
    'manifest.json',
    JSON.stringify({
      name: 'Minimap level',
      version: '1.0.0',
      files,
    }),
  )

  return await archive.generateAsync({ type: 'nodebuffer' })
}

/**
 * The layout of the tests with the minimap instead of the top view.
 */
const minimapLayout = renameKinds(testLayout, {
  [WIDGET_KINDS.fixedView]: WIDGET_KINDS.minimap,
})

/**
 * The optional maps and offsets of the minimap test level.
 */
type MinimapLevelMaps = {
  /**
   * The bytes of level 0's map.
   */
  readonly gameMap?: ArrayBuffer
  /**
   * The bytes of level 8's own map.
   */
  readonly levelMap?: ArrayBuffer
  /**
   * The text of `mini_offsets.ini`.
   */
  readonly offsets?: string
  /**
   * The camera rotation of the url, when the test wants a known heading.
   */
  readonly rotation?: string
  /**
   * The camera position of the url, when the test wants a known heading.
   */
  readonly position?: string
  /**
   * The layout to seed, when the test wants a widget beside the minimap.
   */
  readonly layout?: LayoutNode
}

/**
 * Opens the minimap test level in the editor.
 *
 * @param page The page of the test.
 * @param testInfo The info of the test, for the zip file.
 * @param maps The maps and offsets the level has, when the test puts some in the zip.
 *
 * @returns The zip path.
 */
async function openMinimapLevel(page: Page, testInfo: TestInfo, maps: MinimapLevelMaps = {}): Promise<string> {
  const zipPath = testInfo.outputPath('minimap-level.zip')
  const parameters = new URLSearchParams({ fromZip: zipPath, dataDir: LEVEL_FIXTURE_DIR })

  await writeFile(zipPath, await zipOfLevel8WithMaps(maps.gameMap, maps.levelMap, maps.offsets))

  if (maps.rotation !== undefined) {
    parameters.set('rotation', maps.rotation)
  }

  if (maps.position !== undefined) {
    parameters.set('position', maps.position)
  }

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, maps.layout ?? minimapLayout)
  await page.goto(`/?${parameters.toString()}`)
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

test('the minimap is a control in the widget picker', async ({ page }) => {
  await page.goto(editorUrl())
  await page.locator('button[aria-label="Add a widget"]').click()

  const picker = page.locator('.WidgetPicker')
  const controls = picker.locator('.group').filter({
    has: page.locator('.heading', { hasText: 'Controls' }),
  })
  const rendering = picker.locator('.group').filter({
    has: page.locator('.heading', { hasText: 'Rendering' }),
  })

  await expect(controls.locator(`[data-picker-kind="${WIDGET_KINDS.minimap}"] .name`)).toHaveText('Minimap Controls')
  await expect(rendering.locator(`[data-picker-kind="${WIDGET_KINDS.minimap}"]`)).toHaveCount(0)
})

test('the minimap widget shows the game map, lets the source be switched, and keeps the map visible when switched off', async ({
  page,
}, testInfo) => {
  const gameMap = solidBmpOf(GAME_MAP_COLOR.red, GAME_MAP_COLOR.green, GAME_MAP_COLOR.blue)
  const levelMap = solidBmpOf(LEVEL_MAP_COLOR.red, LEVEL_MAP_COLOR.green, LEVEL_MAP_COLOR.blue)

  await openMinimapLevel(page, testInfo, { gameMap, levelMap })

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

  // the generated map comes from the current mesh, and the stock maps stay a click away
  await widget.getByRole('button', { name: 'Generated map' }).click()

  await expect(widget).toHaveAttribute('data-minimap-source', 'generated')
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
    .toBeGreaterThan(0)

  await widget.getByRole('button', { name: 'Level map' }).click()

  await expect(widget).toHaveAttribute('data-minimap-source', 'level')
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

  await openMinimapLevel(page, testInfo, { gameMap, levelMap })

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

test('the minimap is generated from the mesh when the level has no map, and the export corrects the offsets', async ({
  page,
}, testInfo) => {
  const offsetsLines = Array.from({ length: 29 }, (_, index) => {
    if (index === 2) {
      return 'Level2 0 4'
    }

    if (index === 8) {
      return 'Level8 50 20'
    }

    return `Level${index} 0 0`
  })

  await openMinimapLevel(page, testInfo, { offsets: offsetsLines.join('\n') })

  const widget = page.locator(`[data-widget-kind="${WIDGET_KINDS.minimap}"] .MinimapWidget`)
  const image = widget.locator('.minimap-image')

  // no bitmap is in the zip or the data dir: the viewer falls back to the map generated from the mesh
  await expect(widget).toHaveAttribute('data-minimap-source', 'generated')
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
    .toBeGreaterThan(0)

  const shown = await image.evaluate((element) => {
    if (element instanceof HTMLImageElement) {
      return { width: element.naturalWidth, height: element.naturalHeight }
    }

    return { width: 0, height: 0 }
  })

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))
  const map = await archive.file('graph/levels/level0/map.bmp')?.async('arraybuffer')

  expect(bmpSizeOf(map ?? new ArrayBuffer(0))).toEqual(shown)
  expect(
    new Uint8Array(map ?? new ArrayBuffer(0), 54).some((byte) => {
      return byte !== 0
    }),
  ).toBe(true)
  expect(map?.byteLength).toBeGreaterThan(54)
  expect(archive.file('graph/levels/level8/map.bmp')).toBeNull()

  // the generated map starts at the mesh bounds: the full offsets file keeps the other levels, and zeroes level 8
  const offsets = (await archive.file(MINIMAP_OFFSETS_PATH)?.async('string')) ?? ''
  const lines = offsets.split(/\r?\n/u)

  expect(lines[2]).toBe('Level2 0 4')
  expect(lines[8]).toBe('Level8 0 0')
  expect(
    lines.filter((line) => {
      return line !== ''
    }),
  ).toHaveLength(29)

  await expect(dialog).toContainText('sets the minimap offset of level 8 to 0 0')

  const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
    readonly files?: readonly string[]
  }

  expect(manifest.files?.includes('graph/levels/level0/map.bmp')).toBe(true)
  expect(manifest.files?.includes(MINIMAP_OFFSETS_PATH)).toBe(true)
})

test('a blank flat map is centered on the minimap already while editing', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, minimapLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const widget = page.locator(`[data-widget-kind="${WIDGET_KINDS.minimap}"] .MinimapWidget`)

  await expect(widget).toHaveAttribute('data-minimap-source', 'generated')

  const image = widget.locator('.minimap-image')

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
    .toBe(640)

  const marker = widget.locator('.camera-mark')

  await expect(marker).toBeVisible()

  const imageBox = await image.boundingBox()
  const markerBox = await marker.boundingBox()

  if (imageBox === null || markerBox === null) {
    throw new TypeError('the minimap image or its marker has no box')
  }

  const markerHalfWidth = markerBox.width / 2
  const markerHalfHeight = markerBox.height / 2
  const markerCenterX = markerBox.x + markerHalfWidth
  const markerCenterY = markerBox.y + markerHalfHeight
  const ratioX = (markerCenterX - imageBox.x) / imageBox.width
  const ratioY = (markerCenterY - imageBox.y) / imageBox.height

  // the blank map stands at 6000 of the 16000 world, and the guard corners put it at 37.5 percent of the sheet both
  // ways, instead of the top left corner where the bounds of the mesh alone would anchor it
  expect(ratioX).toBeGreaterThan(0.33)
  expect(ratioX).toBeLessThan(0.42)
  expect(ratioY).toBeGreaterThan(0.33)
  expect(ratioY).toBeLessThan(0.42)
})

test('the minimap marker turns left with the camera, the way the plan view does', async ({ page }, testInfo) => {
  const bothLayout = renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.minimap })
  const gameMap = solidBmpOf(GAME_MAP_COLOR.red, GAME_MAP_COLOR.green, GAME_MAP_COLOR.blue)
  const levelMap = solidBmpOf(LEVEL_MAP_COLOR.red, LEVEL_MAP_COLOR.green, LEVEL_MAP_COLOR.blue)

  await openMinimapLevel(page, testInfo, {
    gameMap,
    levelMap,
    layout: bothLayout,
    position: '5500,500,11000',
    rotation: '0,90,0',
  })

  const minimap = page.locator(`[data-widget-kind="${WIDGET_KINDS.minimap}"] .MinimapWidget`)
  const minimapMarker = minimap.locator('.camera-mark')
  const topMarker = page.locator('[data-widget-kind="fixed-view"] .camera-mark')

  await expect(minimapMarker).toBeVisible()
  await expect(topMarker).toBeVisible()

  // yaw 90 looks to the west, which is the left of both the plan view and the map: 270 degrees in CSS
  await expect
    .poll(async () => {
      return await minimapMarker.getAttribute('style')
    })
    .toContain('rotate(270deg)')
  await expect
    .poll(async () => {
      return await topMarker.getAttribute('style')
    })
    .toContain('rotate(270deg)')
})
