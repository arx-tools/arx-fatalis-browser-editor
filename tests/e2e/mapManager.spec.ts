import { expect, test, type Locator, type Page } from '@playwright/test'
import { FLAT_ROOMS_SOURCE } from '../../src/editor/modules/level/blankLevel.ts'
import { roomsLayout } from '../../src/editor/modules/layout/layoutPresets.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  editorUrl,
  renameKinds,
  seedLayout,
  setSourceOf,
  sourceFieldOf,
  sourceOf,
  statOf,
  waitForLevel,
  waitForRoomsEditor,
} from './support/editor.ts'

/**
 * Opens the manager of the maps from the gear in the header.
 *
 * @param page The page to open it on.
 *
 * @returns The dialog.
 */
async function openManager(page: Page): Promise<Locator> {
  await page.locator('header button[aria-label="Manage Maps"]').click()

  const dialog = page.getByRole('dialog', { name: 'Manage Maps' })

  await expect(dialog).toBeVisible()

  return dialog
}

test('the map manager lists the maps, protects the read-only ones and manages the copies', async ({ page }) => {
  await page.goto(editorUrl())
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('arx:8')

  const dialog = await openManager(page)

  await expect(dialog.locator('.map-group h3')).toHaveText(['Blank maps', 'Original Arx levels'])
  await expect(dialog.locator('.map-row .map-name')).toHaveText([
    'Minimal',
    'Flat Plane',
    'Level 0',
    'Level 1',
    'Level 8',
    'Level 10',
    'Level 12',
  ])
  await expect(dialog.locator('.map-row[data-map="arx:8"] .mark svg')).toBeVisible()
  await expect(dialog.locator('.map-row').first().locator('.mark svg')).toHaveCount(0)

  // the blank and data-dir maps can be copied, but they can not be renamed or deleted
  const minimal = dialog.locator('.map-row[data-map="blank:minimal"]')
  const level8 = dialog.locator('.map-row[data-map="arx:8"]')

  await expect(minimal).toHaveCSS('user-select', 'none')
  await expect(level8).toHaveCSS('user-select', 'none')
  await expect(minimal.getByRole('button', { name: 'Duplicate Minimal' })).toBeVisible()
  await expect(minimal.getByRole('button', { name: /^Rename /u })).toHaveCount(0)
  await expect(minimal.getByRole('button', { name: /^Delete /u })).toHaveCount(0)
  await expect(level8.getByRole('button', { name: 'Duplicate Level 8' })).toBeVisible()
  await expect(level8.getByRole('button', { name: /^Rename /u })).toHaveCount(0)
  await expect(level8.getByRole('button', { name: /^Delete /u })).toHaveCount(0)

  // a copy goes into the custom group at the bottom of the list
  await minimal.getByRole('button', { name: 'Duplicate Minimal' }).click()
  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy.locator('.map-name')).toHaveText('Copy of Minimal')
  await expect(dialog.locator('.map-group h3')).toHaveText(['Blank maps', 'Original Arx levels', 'Custom maps'])
  await expect(copy.getByRole('button', { name: 'Duplicate Copy of Minimal' })).toBeVisible()
  await expect(copy.getByRole('button', { name: 'Rename Copy of Minimal' })).toBeVisible()
  await expect(copy.getByRole('button', { name: 'Delete Copy of Minimal' })).toBeVisible()

  // the copy renames in the row, and the double click does not switch the map
  await copy.locator('.map-name').dblclick()
  const input = dialog.getByRole('textbox', { name: 'The name of Copy of Minimal' })

  await expect(input).toBeVisible()
  await input.fill('My copy')
  await input.press('Enter')
  await expect(copy.locator('.map-name')).toHaveText('My copy')
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('arx:8')
  await expect(dialog).toBeVisible()

  // the custom map can be deleted, and the read-only maps stay
  await copy.getByRole('button', { name: 'Delete My copy' }).click()
  await expect(dialog.locator('.map-row[data-map="custom:0"]')).toHaveCount(0)
  await expect(dialog.locator('.map-group h3')).toHaveText(['Blank maps', 'Original Arx levels'])
})

test('a map row click opens the map, and deleting the active copy falls back to Flat Plane', async ({ page }) => {
  await page.goto(editorUrl())

  const dialog = await openManager(page)
  const minimal = dialog.locator('.map-row[data-map="blank:minimal"]')

  await minimal.getByRole('button', { name: 'Duplicate Minimal' }).click()
  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy).toBeVisible()
  await copy.locator('.map-name').click()

  // the row pick switches the map and closes the manager
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')

  // the copy is a level of its own: it opens, and its zip is the archive the copy made
  const again = await openManager(page)

  await again.getByRole('button', { name: 'Delete Copy of Minimal' }).click()
  await expect(again).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:flat')
})

test('the map manager undoes and redoes a step of a map, without switching to it', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const room = page.locator('[data-widget-kind="room-inspector"] li.room').first()

  await room.dblclick()
  await room.locator('.rename').fill('Hall')
  await room.locator('.rename').press('Enter')
  await expect(room).toContainText('Hall')

  const dialog = await openManager(page)
  const flat = dialog.locator('.map-row[data-map="blank:flat"]')
  const undo = flat.getByRole('button', { name: 'Undo the Flat Plane map' })
  const redo = flat.getByRole('button', { name: 'Redo the Flat Plane map' })

  await expect(undo).toBeEnabled()
  await expect(redo).toBeDisabled()

  // switching away keeps the step of the map: its row still offers the undo
  await dialog.locator('.map-row[data-map="blank:minimal"] .map-name').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:minimal')

  const again = await openManager(page)
  const flatAgain = again.locator('.map-row[data-map="blank:flat"]')

  await expect(flatAgain.getByRole('button', { name: 'Undo the Flat Plane map' })).toBeEnabled()
  await flatAgain.getByRole('button', { name: 'Undo the Flat Plane map' }).click()

  // the undo of another row comes back to the map on the screen
  await expect(flatAgain.getByRole('button', { name: 'Redo the Flat Plane map' })).toBeEnabled()
  await expect(flatAgain.getByRole('button', { name: 'Undo the Flat Plane map' })).toBeDisabled()
  await expect(again).toBeVisible()
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:minimal')
  await expect(again.locator('.map-row[data-map="blank:minimal"] .mark svg')).toBeVisible()
  await expect(flatAgain.locator('.mark svg')).toHaveCount(0)

  await again.getByRole('button', { name: 'Close' }).click()

  // opening the map later shows the step taken back
  const third = await openManager(page)

  await third.locator('.map-row[data-map="blank:flat"] .map-name').click()
  await expect(third).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:flat')
  await waitForLevel(page)
  await expect(room).not.toContainText('Hall')

  // the redo puts the name back on the map
  const fourth = await openManager(page)
  const flatFourth = fourth.locator('.map-row[data-map="blank:flat"]')

  await flatFourth.getByRole('button', { name: 'Redo the Flat Plane map' }).click()
  await expect(flatFourth.getByRole('button', { name: 'Undo the Flat Plane map' })).toBeEnabled()
  await expect(flatFourth.getByRole('button', { name: 'Redo the Flat Plane map' })).toBeDisabled()

  await fourth.getByRole('button', { name: 'Close' }).click()
  await expect(room).toContainText('Hall')
})

test('a custom map and its name survive a reload, and its id is not handed out again', async ({ page }) => {
  await page.goto(editorUrl())

  const dialog = await openManager(page)
  const minimal = dialog.locator('.map-row[data-map="blank:minimal"]')

  await minimal.getByRole('button', { name: 'Duplicate Minimal' }).click()

  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy).toBeVisible()
  await copy.locator('.map-name').dblclick()

  const input = dialog.getByRole('textbox', { name: 'The name of Copy of Minimal' })

  await input.fill('My copy')
  await input.press('Enter')
  await expect(copy.locator('.map-name')).toHaveText('My copy')

  await copy.locator('.map-name').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')

  // a reload reads the custom map and its name back from the browser
  await page.reload()
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')

  const again = await openManager(page)

  await expect(again.locator('.map-row[data-map="custom:0"] .map-name')).toHaveText('My copy')

  // the delete is kept too, and the id of the removed map is not used again after the reload
  await again.locator('.map-row[data-map="custom:0"]').getByRole('button', { name: 'Delete My copy' }).click()
  await expect(again).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:flat')

  await page.reload()

  const after = await openManager(page)

  await expect(after.locator('.map-row[data-map="custom:0"]')).toHaveCount(0)
  await after.locator('.map-row[data-map="blank:minimal"]').getByRole('button', { name: 'Duplicate Minimal' }).click()
  await expect(after.locator('.map-row[data-map="custom:1"]')).toBeVisible()
})

test('deleting a custom map removes its stored history, pose, names, groups and settings', async ({ page }) => {
  await seedLayout(page, roomsLayout)

  await page.addInitScript(() => {
    localStorage.setItem(
      'minimapChoices',
      JSON.stringify({
        'custom:0': { enabled: false, source: 'level' },
        'blank:flat': { enabled: true, source: 'game' },
      }),
    )
    localStorage.setItem('anchorModes', JSON.stringify({ 'custom:0': 'original', 'blank:flat': 'keep-all' }))
    localStorage.setItem(
      'mapPoses',
      JSON.stringify({
        'custom:0:test:1': { position: [0, 0, 0], rotation: [0, 0, 0] },
        'blank:flat': { position: [0, 0, 0], rotation: [0, 0, 0] },
      }),
    )
    localStorage.setItem(
      'faceGroups',
      JSON.stringify({
        version: 3,
        maps: {
          'custom:0': { title: 'Custom', versions: {} },
          'blank:flat': { title: 'Blank', versions: {} },
        },
      }),
    )
    localStorage.setItem(
      'roomNames',
      JSON.stringify({
        version: 2,
        maps: {
          'custom:0': { versions: {} },
          'blank:flat': { versions: {} },
        },
      }),
    )
    localStorage.setItem('roomsDraft:custom:0:test', 'draft of the custom map')
    localStorage.setItem('roomsDraft:blank:flat:test', 'draft of the blank map')
  })

  await page.goto(editorUrl())

  const dialog = await openManager(page)

  await dialog.locator('.map-row[data-map="blank:flat"]').getByRole('button', { name: 'Duplicate Flat Plane' }).click()

  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy).toBeVisible()
  await copy.locator('.map-name').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')

  const room = page.locator('[data-widget-kind="room-inspector"] li.room').first()

  await expect(room).toBeVisible()
  await room.dblclick()
  await room.locator('.rename').fill('Hall')
  await room.locator('.rename').press('Enter')
  await expect(room).toContainText('Hall')

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('mapHistory:custom:0') !== null
      })
    })
    .toBe(true)

  const before = await page.evaluate(() => {
    const names = JSON.parse(localStorage.getItem('roomNames') ?? '{}') as { maps?: Record<string, unknown> }
    const index = JSON.parse(localStorage.getItem('mapHistory:index') ?? '{}') as Record<string, unknown>
    return {
      names: names.maps?.['custom:0'] !== undefined,
      index: index['custom:0'] !== undefined,
    }
  })

  expect(before).toEqual({ names: true, index: true })

  const again = await openManager(page)

  await again
    .locator('.map-row[data-map="custom:0"]')
    .getByRole('button', { name: 'Delete Copy of Flat Plane' })
    .click()
  await expect(again).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:flat')

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('mapHistory:custom:0') === null
      })
    })
    .toBe(true)

  const after = await page.evaluate(() => {
    function parse(key: string): Record<string, unknown> {
      return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>
    }

    const poses = parse('mapPoses')
    const names = parse('roomNames') as { maps?: Record<string, unknown> }
    const groups = parse('faceGroups') as { maps?: Record<string, unknown> }
    const minimap = parse('minimapChoices')
    const anchors = parse('anchorModes')
    const index = parse('mapHistory:index')
    const drafts = Object.keys(localStorage).filter((key) => {
      return key.startsWith('roomsDraft:')
    })

    return {
      history: localStorage.getItem('mapHistory:custom:0'),
      index,
      poses,
      names: Object.keys(names.maps ?? {}),
      groups: Object.keys(groups.maps ?? {}),
      minimap,
      anchors,
      drafts,
    }
  })

  expect(after.history).toBeNull()
  expect(Object.keys(after.index)).not.toContain('custom:0')
  expect(
    Object.keys(after.poses).filter((key) => {
      return key === 'custom:0' || key.startsWith('custom:0:')
    }),
  ).toEqual([])
  expect(after.poses['blank:flat']).not.toBeUndefined()
  expect(after.names).not.toContain('custom:0')
  expect(after.names).toContain('blank:flat')
  expect(after.groups).not.toContain('custom:0')
  expect(after.groups).toContain('blank:flat')
  expect(after.minimap['custom:0']).toBeUndefined()
  expect(after.minimap['blank:flat']).not.toBeUndefined()
  expect(after.anchors['custom:0']).toBeUndefined()
  expect(after.anchors['blank:flat']).toBe('keep-all')
  expect(
    after.drafts.filter((key) => {
      return key.startsWith('roomsDraft:custom:0:')
    }),
  ).toEqual([])
  expect(after.drafts).toContain('roomsDraft:blank:flat:test')
})

test('the copy carries the current state and the history of the map', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')

  await roomInspector
    .locator('li.room')
    .first()
    .getByRole('button', { name: /^Delete /u })
    .click()
  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe(0)

  const dialog = await openManager(page)

  await dialog.locator('.map-row[data-map="blank:flat"]').getByRole('button', { name: 'Duplicate Flat Plane' }).click()

  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy).toBeVisible()
  await copy.locator('.map-name').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')
  await waitForLevel(page)

  // the copy is the state of the original now: the room is gone
  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe(0)

  // the history came with the copy: the undo of the copy brings the room back
  await page.keyboard.press('ControlOrMeta+z')
  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe(1)
})

test('the copy of a map that is not on the screen carries its stored state and history', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')

  await roomInspector
    .locator('li.room')
    .first()
    .getByRole('button', { name: /^Delete /u })
    .click()
  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe(0)

  const dialog = await openManager(page)

  await dialog.locator('.map-row[data-map="blank:minimal"] .map-name').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:minimal')

  const again = await openManager(page)

  await again.locator('.map-row[data-map="blank:flat"]').getByRole('button', { name: 'Duplicate Flat Plane' }).click()

  const copy = again.locator('.map-row[data-map="custom:0"]')

  await expect(copy).toBeVisible()
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:minimal')

  await copy.locator('.map-name').click()
  await expect(again).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')
  await waitForLevel(page)

  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe(0)

  await page.keyboard.press('ControlOrMeta+z')
  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe(1)
})

test('a copied map keeps its own history and position, independent of the original', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const room = page.locator('[data-widget-kind="room-inspector"] li.room').first()

  for (const name of ['A', 'B', 'C', 'D']) {
    await room.dblclick()
    await room.locator('.rename').fill(name)
    await room.locator('.rename').press('Enter')
    await expect(room).toContainText(name)
  }

  // the original stands on C: D is the redo of the original
  await page.keyboard.press('ControlOrMeta+z')
  await expect(room).toContainText('C')

  const dialog = await openManager(page)

  await dialog.locator('.map-row[data-map="blank:flat"]').getByRole('button', { name: 'Duplicate Flat Plane' }).click()

  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy).toBeVisible()
  await copy.locator('.map-name').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')
  await waitForLevel(page)

  // the copy stands on C too, and carries the whole line beside the position
  await expect(page.locator('[data-widget-kind="room-inspector"] li.room').first()).toContainText('C')

  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('[data-widget-kind="room-inspector"] li.room').first()).toContainText('B')
  await page.keyboard.press('ControlOrMeta+y')
  await expect(page.locator('[data-widget-kind="room-inspector"] li.room').first()).toContainText('C')
  await page.keyboard.press('ControlOrMeta+y')
  await expect(page.locator('[data-widget-kind="room-inspector"] li.room').first()).toContainText('D')

  // the undo and redo of the copy left the original where it stood
  const again = await openManager(page)

  await again.locator('.map-row[data-map="blank:flat"] .map-name').click()
  await expect(again).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:flat')
  await waitForLevel(page)
  await expect(page.locator('[data-widget-kind="room-inspector"] li.room').first()).toContainText('C')
})

test('the source history of a copied map is its own, separate from the original', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)
  const steps = ['1000 500 1000', '900 500 900', '800 500 800', '700 500 700']
  const texts = steps.map((step) => {
    return FLAT_ROOMS_SOURCE.replace('1100 500 1100', () => {
      return step
    })
  })
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  for (const text of texts) {
    await setSourceOf(field, text)
    await page.waitForTimeout(700)
  }

  await undo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(texts[2])

  const dialog = await openManager(page)

  await dialog.locator('.map-row[data-map="blank:flat"]').getByRole('button', { name: 'Duplicate Flat Plane' }).click()

  const copy = dialog.locator('.map-row[data-map="custom:0"]')

  await expect(copy).toBeVisible()

  // the copied history is on the row before the map itself is opened
  await expect(copy.getByRole('button', { name: 'Undo the Copy of Flat Plane map' })).toBeEnabled()
  await expect(copy.getByRole('button', { name: 'Redo the Copy of Flat Plane map' })).toBeEnabled()

  await copy.locator('.map-name').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(texts[2])

  // the copy has the redo of the original, and its own text
  await redo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(texts[3])

  // the original stays on C when the copy goes to D
  const again = await openManager(page)

  await again.locator('.map-row[data-map="blank:flat"] .map-name').click()
  await expect(again).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('blank:flat')
  await waitForLevel(page)
  await waitForRoomsEditor(page)
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(texts[2])

  // an undo of the original leaves the copy on its own D
  await undo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(texts[1])

  const third = await openManager(page)

  await third.locator('.map-row[data-map="custom:0"] .map-name').click()
  await expect(third).toHaveCount(0)
  await expect(page.locator('header .MapsToOpen select')).toHaveValue('custom:0')
  await waitForLevel(page)
  await waitForRoomsEditor(page)
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(texts[3])
})
