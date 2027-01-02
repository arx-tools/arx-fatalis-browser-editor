import { expect, test } from '@playwright/test'
import { FLAT_ROOMS_SOURCE } from '../../src/editor/modules/level/blankLevel.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  clickCrosshair,
  layoutWithClipboard,
  layoutWithSelectionInspector,
  lockPointer,
  readPose,
  seedExportGrid,
  seedLayout,
  selectionCount,
  renameKinds,
  setSourceOf,
  statOf,
  waitForLevel,
  waitForRoomsEditor,
  writePose,
} from './support/editor.ts'
import { sourceField } from './support/roomsEditor.ts'

/**
 * The clipboard of the editor: the copy of the selected faces and the paste of them.
 *
 * @remarks
 * The first slice puts the pasted faces where they were copied from, and selects them. A second paste comes from the
 * clipboard, not from the selection, so the count grows without a new copy. The Clipboard Inspector (TODO 303) says
 * what the copy took, and its buttons are the other door of the same two steps. A paste on another level puts the
 * content at the spawn of that level, with the faces in no room and the textures the target level lacks added.
 *
 * It runs only in chromium: the walkable view selects with a pointer lock, and the headless firefox of the suite does
 * not keep one.
 */
test('the copied face pastes at its place, is selected, and the undo takes it back', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  // the preset with the camera form (the aim goes back after the lock), the statistics and the Clipboard Inspector
  await seedLayout(page, layoutWithClipboard())
  await seedExportGrid(page, true)
  await page.goto('/?map=blank-flat&position=6000,-180,6000&rotation=35,180,0')

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  // the inspector is empty before the copy, and its buttons have nothing to do
  const clipboard = page.locator('[data-widget-kind="clipboard"]')

  await expect(clipboard).toContainText('The clipboard is empty')

  const copy = clipboard.locator('[data-action="copy-clipboard"]')
  const paste = clipboard.locator('[data-action="paste-clipboard"]')
  const clear = clipboard.locator('[data-action="clear-clipboard"]')

  await expect(copy).toBeDisabled()
  await expect(paste).toBeDisabled()
  await expect(clear).toBeDisabled()
  await expect(copy).toHaveAccessibleName(/^Copy \((?:Ctrl|⌘)\+C\)$/u)
  await expect(paste).toHaveAccessibleName(/^Paste \((?:Ctrl|⌘)\+V\)$/u)

  // the buttons keep their own width: the row has space left, it is not split into three full-width plates
  const actionWidths = await clipboard.locator('.actions').evaluate((actions) => {
    const row = actions.getBoundingClientRect()
    const buttons = [...actions.querySelectorAll<HTMLElement>('.step')]

    return {
      row: row.width,
      buttons: buttons.reduce((sum, button) => {
        return sum + button.getBoundingClientRect().width
      }, 0),
    }
  })

  expect(actionWidths.buttons).toBeLessThan(actionWidths.row)

  const spawn = await readPose(page)

  await lockPointer(page, view)

  // the browser locks the pointer asynchronously: the click of the crosshair has to wait for it
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return globalThis.document.pointerLockElement !== null
      })
    })
    .toBe(true)

  // the click that takes the lock turns the camera: the crosshair goes back to the pose of the link
  await writePose(page, spawn)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  const faces = (await statOf(page, 'Total faces')) ?? 0

  await page.keyboard.press('Control+c')

  // the inspector says what the copy took: the level it came from, the faces, and the texture they draw with
  await expect(clipboard.locator('[data-clipboard-faces]')).toHaveText('1 face, 1 quad and 0 triangles')
  await expect(clipboard.locator('[data-clipboard-source]')).toHaveText('Flat Plane')
  await expect(clipboard.locator('[data-clipboard-textures] li')).toHaveCount(1)
  await expect(clipboard.locator('[data-clipboard-textures] .count')).toHaveText('1')

  // the textures are grouped by their source, the way the selection inspector lists them
  await expect(clipboard.locator('[data-clipboard-textures] section')).toHaveCount(1)
  await expect(clipboard.locator('.textures .name')).toHaveText(['jorge-[stone].jpg'])
  await expect(clipboard.locator('.textures .thumb')).toHaveCount(1)

  await page.keyboard.press('Control+v')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(faces + 1)

  // the pasted face is the selection: the move gizmo takes it without a click
  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  // the pointer comes off the crosshair, so the buttons of the widget take the click
  await page.evaluate(() => {
    globalThis.document.exitPointerLock()
  })

  // the clear empties the clipboard; the copy takes the selection again, so the second paste has what to put in
  await clear.click()
  await expect(clipboard).toContainText('The clipboard is empty')
  await expect(copy).toBeEnabled()
  await copy.click()
  await expect(clipboard.locator('[data-clipboard-faces]')).toHaveText('1 face, 1 quad and 0 triangles')

  // a second paste comes from the clipboard, not from the selection: the button of the inspector is the other door
  await clipboard.locator('[data-action="paste-clipboard"]').click()

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(faces + 2)

  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(faces + 1)

  await page.keyboard.press('Control+y')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(faces + 2)

  // the clear empties the clipboard, and a paste has nothing to put in
  await clear.click()

  await expect(clipboard).toContainText('The clipboard is empty')
  await expect(paste).toBeDisabled()

  await page.keyboard.press('Control+v')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(faces + 2)
})

test('a copied large face stays one face in the clipboard and after the paste', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, layoutWithClipboard())
  await page.goto('/?map=blank-flat&position=6000,-180,6000&rotation=35,180,0')

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  await lockPointer(page, view)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  await page.keyboard.press('Control+c')

  // the clipboard holds the model face of the copy, not its baked tiles
  const clipboard = page.locator('[data-widget-kind="clipboard"]')

  await expect(clipboard.locator('[data-clipboard-faces]')).toHaveText('1 face, 1 quad and 0 triangles')
  await expect(clipboard.locator('[data-clipboard-textures] .count')).toHaveText('1')

  await page.keyboard.press('Control+v')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(2)
  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(1)

  await page.keyboard.press('Control+y')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(2)
})

test('a face copied on another level pastes at the spawn of the target', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, layoutWithClipboard())
  await seedExportGrid(page, true)
  await page.goto('/?map=blank-flat&position=6000,-180,6000&rotation=35,180,0')

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  const spawn = await readPose(page)

  await lockPointer(page, view)

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return globalThis.document.pointerLockElement !== null
      })
    })
    .toBe(true)

  await writePose(page, spawn)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  await page.keyboard.press('Control+c')

  const clipboard = page.locator('[data-widget-kind="clipboard"]')

  await expect(clipboard.locator('[data-clipboard-source]')).toHaveText('Flat Plane')

  // leave the pointer lock, and open the other blank level: the target has a single face
  await page.evaluate(() => {
    globalThis.document.exitPointerLock()
  })
  await page.getByRole('combobox', { name: /The maps the editor can open/u }).selectOption('blank:minimal')

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 30_000 },
    )
    .toBe(1)
  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 60_000 })

  // the clipboard still says where the face came from, and the button is the other door of the paste
  await expect(clipboard.locator('[data-clipboard-source]')).toHaveText('Flat Plane')
  await clipboard.locator('[data-action="paste-clipboard"]').click()

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(2)
  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  // the step in the stored history of the target: the box center of the face is the spawn, and the target's own
  // texture is used (the record adds no container)
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        const raw = localStorage.getItem('mapHistory:blank:minimal')

        if (raw === null) {
          return false
        }

        const history = JSON.parse(raw) as { records?: Array<{ kind?: string }> }

        return (
          history.records?.some((record) => {
            return record.kind === 'pasteFaces'
          }) ?? false
        )
      })
    })
    .toBe(true)

  const stored = await page.evaluate(() => {
    const raw = localStorage.getItem('mapHistory:blank:minimal')

    if (raw === null) {
      return undefined
    }

    const history = JSON.parse(raw) as {
      records?: Array<{
        kind?: string
        polygons?: Array<{ room: number; vertices: Array<{ x: number; y: number; z: number }> }>
        textures?: unknown[]
      }>
    }

    return history.records?.find((record) => {
      return record.kind === 'pasteFaces'
    })
  })

  if (stored === undefined) {
    throw new Error('the paste step is not in the stored history of the target map')
  }

  const polygon = stored.polygons?.[0]

  if (polygon === undefined) {
    throw new Error('the stored paste step has no face')
  }

  const xs = polygon.vertices.slice(0, 4).map((vertex) => {
    return vertex.x
  })
  const ys = polygon.vertices.slice(0, 4).map((vertex) => {
    return vertex.y
  })
  const zs = polygon.vertices.slice(0, 4).map((vertex) => {
    return vertex.z
  })
  const center = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
    z: (Math.min(...zs) + Math.max(...zs)) / 2,
  }

  expect(center.x).toBeCloseTo(6000, 5)
  expect(center.y).toBeCloseTo(0, 5)
  expect(center.z).toBeCloseTo(6000, 5)
  expect(stored.textures ?? []).toHaveLength(0)

  // the undo takes the pasted face back out
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(1)
})

test('a selected text of the page is what Ctrl+C copies, not the faces', async ({ page, browserName, context }) => {
  // the clipboard of the browser is read here, and the pointer lock of the walkable view is chromium in this suite
  test.skip(browserName !== 'chromium', 'the clipboard of the browser and the pointer lock need chromium here')
  test.setTimeout(120_000)

  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await seedLayout(page, layoutWithSelectionInspector())
  await seedExportGrid(page, true)
  await page.goto('/?map=blank-flat&position=6000,-180,6000&rotation=35,180,0')

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  const spawn = await readPose(page)

  await lockPointer(page, view)

  // a face is selected: Ctrl+C would copy it
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return globalThis.document.pointerLockElement !== null
      })
    })
    .toBe(true)

  await writePose(page, spawn)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  const faces = (await statOf(page, 'Total faces')) ?? 0

  // the author selects a text of the page: the statistics of the level, the way the name of an entity is selected
  const selected = await page.evaluate(() => {
    const { document } = globalThis
    const node = document.querySelector('[data-widget-kind="map-statistics"]')

    if (node === null) {
      return ''
    }

    const range = document.createRange()

    range.selectNodeContents(node)

    const selection = globalThis.getSelection()

    selection?.removeAllRanges()
    selection?.addRange(range)

    return selection?.toString() ?? ''
  })

  expect(selected).toContain('Total faces')

  await page.keyboard.press('Control+c')

  // the browser copied the text, and the editor did not take the key from it
  await expect
    .poll(async () => {
      return await page.evaluate(async () => {
        return await navigator.clipboard.readText()
      })
    })
    .toContain('Total faces')

  // the clipboard of the editor stayed empty: a paste adds nothing to the level
  await page.keyboard.press('Control+v')

  await page.waitForTimeout(500)
  expect(await statOf(page, 'Total faces')).toBe(faces)
})

test('a copied face survives a reload while the level has a rooms draft', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.groupInspector]: WIDGET_KINDS.roomsEditor }))
  await seedExportGrid(page, true)
  await page.goto('/?map=blank-flat&position=6000,-180,6000&rotation=35,180,0')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const source = `${FLAT_ROOMS_SOURCE}\n// a draft of the same plane\n`

  await setSourceOf(field, source)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(121)

  // the draft of the source is written before the reload
  await expect
    .poll(async () => {
      return await page.evaluate((expected) => {
        return Object.keys(localStorage).some((key) => {
          return key.startsWith('roomsDraft:') && localStorage.getItem(key) === expected
        })
      }, source)
    })
    .toBe(true)

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()
  const spawn = await readPose(page)

  await lockPointer(page, view)
  await writePose(page, spawn)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBeGreaterThan(0)

  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(122)

  const afterPaste = await statOf(page, 'Total faces')

  await page.waitForTimeout(400)
  await page.reload()
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  // the draft is the level the steps were made on: the copy of the face comes back on it (TODO 581)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(afterPaste)
})
