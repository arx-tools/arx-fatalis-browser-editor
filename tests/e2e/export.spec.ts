import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { FTS, LLF } from 'arx-convert'
import JSZip from 'jszip'
import { roomsLayout } from '../../src/editor/modules/layout/layoutPresets.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import { unpackArxFile } from '../../src/generator/files.ts'
import { LEVEL_FIXTURE_DIR } from './support/levelFixture.ts'
import {
  E2E_LEVEL,
  editorUrl,
  editorUrlForLevel,
  openImportDialog,
  openZip,
  readPose,
  renameKinds,
  seedLayout,
  seedLightingProfile,
  setSourceOf,
  statOf,
  waitForLevel,
  waitForUrlPose,
  writePose,
} from './support/editor.ts'

/**
 * The export: a dialog with the two values a mod is known by, and the archive the panel of the header used to write.
 *
 * @remarks
 * The owner's request (2026-11-06): the button opens a dialog first, so the **seed** (the one the url carries) and the
 * **level index** (the one the level was opened with) are the last look at the level before the bytes are written. The
 * index changes the paths inside the archive and the header of the description; the seed goes into the `manifest.json`
 * the loader of the zips reads. The archive is built from the map in the memory, so the test only needs the level on
 * the screen.
 */
test.setTimeout(120_000)

/**
 * The cube of the import, a unit wide in the file.
 */
const CUBE_OBJ = fileURLToPath(new URL('fixtures/import/cube.obj', import.meta.url))

/**
 * The scale the test gives the cube, so it stands over the edges of the map on every side.
 *
 * @remarks
 * The cube lands on the origin of a blank level (6000 on the X and the Z), and a face of it is this many units wide: the
 * four faces of the sides stand outside the map whole, and the top and the bottom cross it, so the export cuts two faces
 * down to the map and leaves four out (TODO 106).
 */
const OUT_OF_BOUNDS_SCALE = 30_000

test('the export dialog writes the level under the fields of the dialog', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })

  await seedLayout(page, testLayout)

  await page.goto(editorUrl())
  await waitForLevel(page)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  // the close button keeps the right edge of the header, and the title the left one: the button is not after the title
  // (it was, in a dialog without title actions, because the free space was made by those)
  const head = dialog.locator('.head')
  const title = head.locator('h2')
  const close = head.locator('.close')
  const titleBox = await title.boundingBox()
  const closeBox = await close.boundingBox()
  const headBox = await head.boundingBox()

  expect(titleBox).not.toBeNull()
  expect(closeBox).not.toBeNull()
  expect(headBox).not.toBeNull()

  if (titleBox !== null && closeBox !== null && headBox !== null) {
    expect(titleBox.x).toBeLessThan(headBox.x + 40)
    expect(closeBox.x + closeBox.width).toBeGreaterThan(headBox.x + headBox.width - 20)
  }

  // the seed of the url: the level of the test is opened without one, so the level made its own, and the url carries it
  const seed = await dialog.locator('#export-seed').inputValue()

  expect(seed).toMatch(/^\d+$/u)

  // the index field starts with the index the level was opened with
  const index = dialog.locator('#export-level-index')

  await expect(index).toHaveValue(String(E2E_LEVEL))

  // the two helper lines of the dialog: the seed, and how the game loads the map at the start of a quest
  await expect(dialog.locator('.helper').first()).toHaveText(
    'Used by the random number generator. Use any text as a seed, otherwise a number between 100.000.000 and 999.999.999 is automatically assigned.',
  )
  await expect(dialog.locator('.helper').nth(1)).toHaveText(
    'Set to 1 to make Arx Fatalis load the map upon starting a new quest.',
  )

  // the bar of the progress keeps its place while nothing runs, so the dialog does not jump
  await expect(dialog.locator('.progress')).toHaveClass(/is-hidden/u)

  // the level 13 of the dialog, and the author of the archive
  await index.fill('13')

  await dialog.locator('#export-author-name').fill("Lali's Workbench")
  await dialog.locator('#export-homepage').fill('https://example.com/lali')

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])

  expect(download.suggestedFilename()).toMatch(
    /^arx-fatalis-browser-editor-export-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.zip$/u,
  )

  const path = await download.path()
  const archive = await JSZip.loadAsync(await readFile(path ?? ''))
  const entries = Object.values(archive.files).map((entry) => {
    return entry.name
  })

  // the files are under the index of the dialog, and the manifest says what the level is made with
  expect(entries).toContain('game/graph/levels/level13/fast.fts')
  expect(entries).toContain('graph/levels/level13/level13.dlf')
  expect(entries).toContain('graph/levels/level13/level13.llf')
  expect(entries).toContain('manifest.json')

  const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
    readonly seed?: number
    readonly files?: readonly string[]
  }

  expect(manifest.seed).toBe(Number(seed))
  expect(manifest.files).toContain('game/graph/levels/level13/fast.fts')

  // the manifest says which build of the editor wrote the archive, with its code: one signing key, not two
  const signed = manifest as unknown as {
    readonly generator?: string
    readonly editor?: {
      readonly name?: string
      readonly version?: string
      readonly commit?: string
      readonly builtAt?: string
      readonly url?: string
      readonly exportedAt?: string
    }
  }

  expect(signed.generator).toBeUndefined()
  expect(signed.editor?.name).toBe('arx-fatalis-browser-editor')
  expect(signed.editor?.version).toMatch(/^\d+\.\d+\.\d+/u)
  expect(signed.editor?.commit).toMatch(/^(?:[0-9a-f]{7}|local)$/u)
  expect(signed.editor?.builtAt).toMatch(/^\d{4}-\d{2}-\d{2}$/u)
  expect(signed.editor?.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u)

  // the list of the files is the whole archive, the manifest itself excepted
  expect(manifest.files).toContain('editor/settings.json')

  // the author is a block of its own, and the page of the level goes under the project
  expect((manifest as unknown as { readonly author?: unknown }).author).toEqual({ name: "Lali's Workbench" })
  expect((manifest as unknown as { readonly project?: unknown }).project).toEqual({
    homepage: 'https://example.com/lali',
  })

  // the end of the export is on the button of the dialog
  await expect(dialog.locator('.export')).toHaveText('Downloaded')
})

test('the centered map is the default for a blank map, and not for a level of the game', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, testLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()
  await expect(dialog.locator('#export-center-map')).toBeChecked()
  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toBeHidden()

  // a level of the game keeps its own corners: the option stays off for it
  await page.goto(editorUrl())
  await waitForLevel(page)
  await page.locator('header button[aria-label="Export the level as a zip"]').click()
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('#export-center-map')).not.toBeChecked()
})

test('the author and the page of the dialog are the ones of the zip on the screen, and they leave with it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, testLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const exportDialog = page.locator('[role="dialog"][aria-label="Export Map"]')
  const author = exportDialog.locator('#export-author-name')
  const homepage = exportDialog.locator('#export-homepage')

  await page.locator('header button[aria-label="Export the level as a zip"]').click()
  await author.fill('Lali')
  await homepage.fill('https://example.com/lali')

  const [download] = await Promise.all([page.waitForEvent('download'), exportDialog.locator('.export').click()])
  const data = await readFile((await download.path()) ?? '')

  await exportDialog.locator('.close').click()

  // the archive is a zip the editor opens: its manifest carries the author and the page, and the dialog starts from them
  await openZip(page, 'mod.zip', data)
  await waitForLevel(page)
  await page.locator('header button[aria-label="Export the level as a zip"]').click()
  await expect(author).toHaveValue('Lali')
  await expect(homepage).toHaveValue('https://example.com/lali')

  // the values are the level's, not the browser's: nothing of them is written down
  const stored = await page.evaluate(() => {
    return [localStorage.getItem('exportAuthorName'), localStorage.getItem('exportProjectHomepage')]
  })

  expect(stored).toEqual([null, null])

  await exportDialog.locator('.close').click()

  // a blank level has no zip behind it: the fields are empty, the archive of the custom map leaves them behind
  await page.getByRole('combobox', { name: /The maps the editor can open/u }).selectOption('blank:flat')
  await waitForLevel(page)
  await page.locator('header button[aria-label="Export the level as a zip"]').click()
  await expect(author).toHaveValue('')
  await expect(homepage).toHaveValue('')
})

test('the steps of the level are an option of the dialog, and the settings are minified', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, testLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')
  const keep = dialog.locator('#export-history')

  // the steps stay out of the archive unless the author asks for them: a save of a big import is hundreds of megabytes
  await expect(keep).toBeVisible()
  await expect(keep).not.toBeChecked()

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const data = await readFile((await download.path()) ?? '')
  const archive = await JSZip.loadAsync(data)
  const text = (await archive.file('editor/settings.json')?.async('string')) ?? ''

  // the editor is the only reader of the settings: no indentation, and no steps without the tick
  expect(text).not.toContain('\n')
  expect((JSON.parse(text) as { readonly history?: unknown }).history).toBeUndefined()
})

test('the archive carries the textures the game does not have', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto('/?map=blank-flat')

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))
  const path = 'graph/obj3d/textures/jorge-[stone].jpg'
  const texture = archive.file(path)

  // the placeholder of the generator is not in the data directory of the game: the archive of the level brings it
  expect(texture).not.toBeUndefined()

  const bytes = (await texture?.async('uint8array')) ?? new Uint8Array()

  // a JPEG file, so the picture and not an empty entry
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8])

  const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
    readonly files?: readonly string[]
  }

  expect(manifest.files).toContain(path)

  // the dialog has no note on the textures: the button says the export is done, and the textures of the archive are the
  // business of the archive (2026-11-27, the owner)
  await expect(dialog.locator('.summary')).toHaveCount(0)
})

test('the export leaves the lights of a switched off layer out, and a static-off level dark', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })

  await seedLayout(page, testLayout)
  // the export of a dark level is about the palette the profile baked from the lights, so the profile reads them
  await seedLightingProfile(page)
  await page.goto(editorUrl())
  await waitForLevel(page)

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await page.waitForTimeout(300)

  // the static layer off; the dynamic one is off by default
  const statics = page.locator('#static-lights')

  await expect(statics).toHaveAttribute('aria-pressed', 'true')
  await statics.click()
  await expect(statics).toHaveAttribute('aria-pressed', 'false')

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))
  const path = `graph/levels/level${String(E2E_LEVEL)}/level${String(E2E_LEVEL)}.llf`
  const bytes = await archive.file(path)?.async('uint8array')

  if (bytes === undefined) {
    throw new TypeError(`the archive has no ${path}`)
  }

  const packed = new Uint8Array(bytes.length)

  packed.set(bytes)

  const llf = LLF.load(unpackArxFile(packed.buffer, 'llf'))

  // both layers are off, so no light takes part in the file, and the palette is black: the game draws the dark level
  expect(llf.lights).toEqual([])
  expect(llf.colors.length).toBeGreaterThan(0)
  expect(
    llf.colors.every((color) => {
      return color.r === 0 && color.g === 0 && color.b === 0
    }),
  ).toBe(true)
})

test('a level of a zip opens on the camera pose the export wrote', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, testLayout)
  // the view the level is left at: the link carries it, so the store of the camera has it from the load, and the export
  // reads the store (the form reaches it through a debounce, which a write just before a click can lose)
  await page.goto('/?map=blank-flat&position=120,-60,430&rotation=10,45,0')
  await waitForLevel(page)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const data = await readFile((await download.path()) ?? '')
  const archive = await JSZip.loadAsync(data)
  const settings = JSON.parse((await archive.file('editor/settings.json')?.async('string')) ?? '{}') as {
    readonly camera?: { readonly position?: readonly number[]; readonly rotation?: readonly number[] }
  }

  // the camera of the level is in the settings of the editor, and it is not the spawn of the player
  expect(settings.camera?.position?.[0]).toBeCloseTo(120, 1)
  expect(settings.camera?.position?.[1]).toBeCloseTo(-60, 1)
  expect(settings.camera?.position?.[2]).toBeCloseTo(430, 1)
  expect(settings.camera?.rotation?.[1]).toBeCloseTo(45, 1)

  // the dialog goes, and the camera is taken somewhere else: the pose of the archive is not the one on the screen any more
  await dialog.locator('.close').click()

  await writePose(page, { x: '6000', y: '-180', z: '6000', pitch: '0', yaw: '180', roll: '0' })
  // the camera store follows the form through a debounce, and the url is the mirror of it
  await waitForUrlPose(page, [6000, -180, 6000])

  // the zip opens on the pose it was written with
  await openZip(page, 'mod.zip', data)

  await expect
    .poll(async () => {
      const shown = await readPose(page)

      return [shown.x, shown.y, shown.z, shown.yaw]
    })
    .toEqual(['120.00', '-60.00', '430.00', '45.00'])

  await expect(page.getByRole('combobox', { name: /The maps the editor can open/u })).toHaveValue('custom:0')
})

/**
 * The names of the rooms and the groups of the faces travel in the archive, and come back with it.
 *
 * @remarks
 * Both are the editor's metadata: they go into `editor/rooms.json` and `editor/groups.json`, and a zip that carries them
 * opens with the names and the groups on the level. The test makes the two on the flat level, exports it, reads the two
 * files out of the bytes, and opens the archive again.
 */
test('the names of the rooms and the groups travel in the zip, and come back with it', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })

  // the room inspector of the rooms preset, and the group inspector through the picker
  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  await page.locator('button[aria-label="Add a widget"]').click()

  const picker = page.locator('.WidgetPicker [data-picker-kind="group-inspector"]')
  const pickerBox = await picker.boundingBox()
  const view = page.locator('[data-widget-kind="3d-view"]').first()
  const viewBox = await view.boundingBox()

  if (pickerBox === null || viewBox === null) {
    throw new Error('the picker or the view has no box')
  }

  const pickerHalfWidth = pickerBox.width / 2
  const pickerHalfHeight = pickerBox.height / 2
  const viewHalfWidth = viewBox.width / 2
  const viewHalfHeight = viewBox.height / 2
  const pickerX = pickerBox.x + pickerHalfWidth
  const pickerY = pickerBox.y + pickerHalfHeight
  const viewX = viewBox.x + viewHalfWidth
  const viewY = viewBox.y + viewHalfHeight

  await page.mouse.move(pickerX, pickerY)
  await page.mouse.down()
  await page.mouse.move(pickerX + 20, pickerY, { steps: 5 })
  await page.mouse.move(viewX, viewY, { steps: 15 })
  await page.mouse.up()

  const roomRow = page.locator('[data-widget-kind="room-inspector"] li.room').first()

  await roomRow.click()
  await expect(roomRow).toHaveClass(/is-selected/u)
  await page.keyboard.press('ControlOrMeta+g')

  // a name for the room and a name for the group
  await roomRow.dblclick()

  const roomField = roomRow.locator('.rename')

  await roomField.fill('Hall')
  await roomField.press('Enter')

  const groupRow = page.locator('[data-widget-kind="group-inspector"] li.group').first()

  await groupRow.dblclick()

  const groupField = groupRow.locator('.rename')

  await groupField.fill('Floor')
  await groupField.press('Enter')

  // the export, and the two files of the metadata in the archive
  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const data = await readFile((await download.path()) ?? '')
  const archive = await JSZip.loadAsync(data)
  const rooms = JSON.parse((await archive.file('editor/rooms.json')?.async('string')) ?? '{}') as {
    readonly roomNames?: Readonly<Record<string, string>>
  }
  const groups = JSON.parse((await archive.file('editor/groups.json')?.async('string')) ?? '{}') as {
    readonly groups?: ReadonlyArray<{ readonly name: string }>
  }

  expect(rooms.roomNames?.['1']).toBe('Hall')
  expect(groups.groups?.[0]?.name).toBe('Floor')

  // the dialog goes: the header takes the click of the zip
  await dialog.locator('.close').click()

  // opening the archive again finds the two
  await openZip(page, 'mod.zip', data)
  await waitForLevel(page)

  await expect(page.locator('[data-widget-kind="room-inspector"] li.room').first()).toContainText('Hall')
  await expect(page.locator('[data-widget-kind="group-inspector"] li.group').first()).toContainText('Floor')
})

test('the faces that stand past the map are cut down to it at the export', async ({ page }) => {
  // the huge imported cube is split into nearly two hundred thousand faces: under the load of the full suite this test
  // needs more than the shared 120 seconds
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 1631, height: 850 })

  await seedLayout(page, testLayout)
  // the test is about the clip of the export, not the generated anchor graph of the huge imported cube: the default
  // keep-all graph of a blank level would cover the whole map and take too long for the export of this test
  await page.addInitScript(() => {
    localStorage.setItem('anchorModes', JSON.stringify({ 'blank:flat': 'original' }))
  })
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  // a cube of the units of the file, scaled to stand over the edges of the map on every side: the game has a cell of the
  // map for a face inside it only, and the export cuts the ones that stand past it
  const importDialog = await openImportDialog(page)

  await page.locator('.ImportObj input[type="file"]').setInputFiles(CUBE_OBJ)
  await importDialog.locator('#import-obj-scale').fill(String(OUT_OF_BOUNDS_SCALE))
  await importDialog.getByRole('button', { name: 'Import mesh' }).click()
  await expect(importDialog).toBeHidden({ timeout: 90_000 })

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))

  // the dialog says what the map cut, in a notice of its own under the summary
  await expect(dialog.locator('.notices')).toContainText(
    '148638 faces are truncated from the export due to partially or fully being out of bounds.',
  )
  await expect(dialog.locator('.summary')).toHaveCount(0)

  // and the file carries no corner outside the square of the map, which is what the game can place
  const index = await dialog.locator('#export-level-index').inputValue()
  const bytes = await archive.file(`game/graph/levels/level${index}/fast.fts`)?.async('arraybuffer')
  const scene = FTS.load(unpackArxFile(bytes ?? new ArrayBuffer(0), 'fts'))
  const outside = scene.polygons.filter((polygon) => {
    return polygon.vertices.some((vertex) => {
      return vertex.x < 0 || vertex.x > 15_999 || vertex.z < 0 || vertex.z > 15_999
    })
  })

  expect(outside).toHaveLength(0)
})

test('the archive stands the placeholder for a custom texture and leaves the arx one to the game', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  // the data directory of the run: a name the editor does not find there is a file nobody has, and not a texture of the
  // game the editor can not read without the folder
  await page.goto(`/?map=blank-flat&dataDir=${encodeURIComponent(LEVEL_FIXTURE_DIR)}`)
  await waitForLevel(page)

  const field = page.locator('[data-widget-kind="rooms-editor"] .cm-content')

  await expect(field).toHaveAttribute('contenteditable', 'true', { timeout: 90_000 })
  await setSourceOf(
    field,
    `define room {
  floor arx aliciaroom_mur02.jpg
  wall custom nowhere-to-be-found.jpg
  ceiling custom nowhere-to-be-found.jpg
}

room add 500 400 500 room
`,
  )
  // the six faces of the room, in the squares of the tile size: 25 floor and ceiling of 5x5, and 20 of 5x4 on its sides
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(6)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))

  // the dialog names the texture no source of the editor has, and the archive draws it with the placeholder
  await expect(dialog.locator('.notices')).toContainText('nowhere-to-be-found.jpg')

  const index = await dialog.locator('#export-level-index').inputValue()
  const bytes = await archive.file(`game/graph/levels/level${index}/fast.fts`)?.async('arraybuffer')
  const scene = FTS.load(unpackArxFile(bytes ?? new ArrayBuffer(0), 'fts'))

  // the texture the source marks `arx` is a file of the game, and the placeholder stands for the custom one only
  expect(
    scene.textureContainers.map((container) => {
      return container.filename
    }),
  ).toEqual(['aliciaroom_mur02.jpg', 'jorge-[stone].jpg'])
  expect(archive.file('graph/obj3d/textures/jorge-[stone].jpg')).not.toBeNull()
  expect(archive.file('graph/obj3d/textures/aliciaroom_mur02.jpg')).toBeNull()
})

test('the export says which entities have no floor under them', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })

  await seedLayout(page, testLayout)

  // the level 0 is the intro of the game, and it kept the entities of the design it had before the rebuild: the level
  // has no floor under some of them (the palace lamps), and the game draws an entity in the room it stands in
  await page.goto(editorUrlForLevel(0))
  await waitForLevel(page)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  // the two fixed objects the design of the palace left outside the level, and the dialog reads them when it opens: the
  // author sees the report before the archive is written (2026-11-28, the owner). The items and the cameras of a cutscene
  // are not read (a script puts an item into an inventory), and the order is the one of the DLF
  const stranded =
    '2 entities stand outside the level (nothing is under them or near them), so the game may not show them: public_notice_0018, lamp_human_palace_room_0002.'

  await expect(dialog.locator('.notices')).toContainText(stranded)

  await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])

  // the report of the export adds its own lines beside the one of the level, and does not write it twice: the fixture
  // data dir of the suite has no textures, so every name of the level takes the placeholder, and the dialog says it
  await expect(dialog.locator('.notice')).toHaveCount(2)
  await expect(dialog.locator('.notices')).toContainText(stranded)
  await expect(dialog.locator('.notices')).toContainText('The level names textures no source has')
})

test('the export warns about the valid parts of a .rooms source with problems', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })

  // the numbers of the level and the source on one dock: the statistics read the built level
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const field = page.locator('[data-widget-kind="rooms-editor"] .cm-content')

  await expect(field).toHaveAttribute('contenteditable', 'true', { timeout: 90_000 })
  await setSourceOf(field, 'room add oops\n')

  await expect(page.locator('[data-widget-kind="rooms-editor"] footer')).toContainText('1 error')

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  // the partial level is exported, but the dialog says what it is (2026-12-07, the owner)
  await expect(dialog.locator('.warnings')).toContainText(
    'The .rooms source has 1 error: the export contains only the valid parts of the level.',
  )
})
