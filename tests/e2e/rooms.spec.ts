import type { Buffer } from 'node:buffer'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { roomsLayout } from '../../src/editor/modules/layout/layoutPresets.ts'
import {
  clickCrosshair,
  editorUrl,
  editorUrlForLevel,
  lockPointer,
  nextFrames,
  screenshotDifference,
  seedExportGrid,
  seedLayout,
  selectionCount,
  statOf,
  waitForLevel,
  waitForLayoutSettled,
} from './support/editor.ts'

/**
 * The room list and the selection are one thing (TODO 175).
 *
 * @remarks
 * Picking a room in the `Room Inspector` selects its faces; a gesture of the view selects **faces**, and the rooms of
 * those faces are not picked (2026-12-05, the owner: one face selected painted the whole room). The level of the test is
 * the blank plane: every polygon of it is in room 1, so the row of the room and the count of the selection inspector
 * have to say the same number.
 */
test('a room of the list selects its faces, and a second click clears both', async ({ page }) => {
  test.setTimeout(120_000)

  // the rooms preset has the list and the selection inspector beside the level
  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const selectionInspector = page.locator('[data-widget-kind="selection-inspector"]')

  await expect(roomInspector).toBeVisible()

  const row = roomInspector.locator('li.room').first()

  await expect(row).toBeVisible()

  // the blank level has one room, and it holds every face of the level
  await expect(row).toContainText('room 1')

  /**
   * Reads one value of the selection inspector by its label.
   *
   * @param label The label of the row.
   *
   * @returns The text next to the label.
   */
  async function selectedOf(label: string): Promise<string> {
    const row = selectionInspector.locator('.AccordionRow', { hasText: label }).locator('.value').first()

    return (await row.textContent()) ?? ''
  }

  // nothing is selected before the pick
  expect(await selectedOf('Face Indices')).toBe('0')
  await expect(row).not.toHaveClass(/is-selected/u)

  await row.click()

  // the pick is the selection of the faces of the room, and the row shows it
  await expect(row).toHaveClass(/is-selected/u)
  // the blank plane is one large face of the source, so with the subdivision off the selection counts one face
  expect(await selectedOf('Face Indices')).toBe('1')

  // the pick does not turn the room map on: the switch of the map stays as the author left it
  const showRooms = roomInspector.getByRole('button', { name: 'Show the rooms' })

  await expect(showRooms).toBeVisible()
  await showRooms.hover()
  await expect(page.locator('.v-popper--theme-tooltip .v-popper__inner:visible')).toContainText(
    'Show the rooms (hotkey: R)',
  )
  await page.mouse.move(2, 2)
  await expect(page.locator('[data-widget-kind="3d-view"] .room-readout')).toHaveCount(0)

  // a second click clears the pick and the selection with it
  await row.click()

  await expect(row).not.toHaveClass(/is-selected/u)
  expect(await selectedOf('Face Indices')).toBe('0')
})

/**
 * One face of the view is a selection, not a pick of its room (2026-12-05, the owner).
 *
 * @remarks
 * The room map and the tint paint a room the author **picked** (the row of the list, the room map) and the room under
 * the pointer; a face selected in the walkable view is not a pick, so its room must not take the stronger color and the
 * row of the list must not read as selected. The selection inspector still says which room the faces are in.
 */
test('one face selected does not pick its room', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await seedExportGrid(page, true)
  // the pose is in the url: the crosshair looks down on a face of the plane (the rooms layout has no camera form)
  await page.goto('/?map=blank-flat&position=6000,-170,6000&rotation=60,180,0')
  await waitForLevel(page)

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()
  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const row = roomInspector.locator('li.room').first()

  await expect(row).toBeVisible()

  // the blank plane has one room, and it holds every face of the level
  await expect(row).toContainText('room 1')

  await lockPointer(page, view)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  // the one face is the selection; the room of it is not a pick of the list
  await expect(row).not.toHaveClass(/is-selected/u)

  // and the room list is still the place of the pick: a click selects the faces of the room and the row shows it. The
  // pointer lock keeps the widget clicks away (the browser sends them to the locked canvas), so the test leaves the
  // scene first; a synthesized Escape does not take the lock off in the headless chromium
  await page.locator('[data-widget-kind="3d-view"]').evaluate((element) => {
    element.ownerDocument.exitPointerLock()
  })
  await page.waitForTimeout(400)

  await row.click()

  await expect(row).toHaveClass(/is-selected/u)
  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBeGreaterThan(1)
})

/**
 * A room whose every face the view selected reads as selected in the list, and the list scrolls to its row.
 *
 * @remarks
 * The room map is on, so the double click of the walkable view takes the whole room under the crosshair. That is a
 * face selection, not a pick of the list; the row still has to show the room as selected, because the author can not
 * read the whole selection from the view. A long list also follows the selected row, as it follows the room under the
 * crosshair.
 */
test('a room selected whole in the view reads as selected and the list scrolls to it', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const list = roomInspector.locator('.rooms')
  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(roomInspector.locator('li.room.is-hovered')).toHaveCount(1)

  // the list starts at the top again: the double click of the room has to scroll it to the selected row
  await list.evaluate((element) => {
    element.scrollTop = 0
  })

  await roomInspector.getByRole('button', { name: 'Show the rooms' }).click()

  await lockPointer(page, view)
  await clickCrosshair(view, { clicks: 2 })

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBeGreaterThan(1)

  await expect(roomInspector.locator('li.room.is-selected')).toHaveCount(1)

  await expect
    .poll(async () => {
      return await roomInspector.evaluate((widget) => {
        const rooms = widget.querySelector<HTMLElement>('.rooms')
        const row = widget.querySelector<HTMLElement>('li.room.is-selected')

        if (rooms === null || row === null) {
          return false
        }

        const listBox = rooms.getBoundingClientRect()
        const rowBox = row.getBoundingClientRect()

        return rooms.scrollTop > 0 && rowBox.top >= listBox.top && rowBox.bottom <= listBox.bottom
      })
    })
    .toBe(true)
})

/**
 * The room inspector makes a room of the selection, and the undo takes the faces back (TODO 162, from the room mapper).
 *
 * @remarks
 * The blank plane has every face in room 1, so a pick of the room selects them, and the panel can make a new room of
 * them: the level then has room 2 with the faces, and room 1 without them. The step is the history's, so the undo takes
 * the faces back. The three buttons of the panel need a selection: without one they are off.
 */
test('the new room button makes a room of the selected faces, and the undo takes them back', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')

  const faces = await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const newRoomButton = roomInspector.getByRole('button', { name: 'Put into a new room' })

  // nothing is selected: the moves of the panel are off
  await expect(roomInspector.locator('.selection')).toContainText('No faces are selected')
  await expect(newRoomButton).toBeDisabled()

  // the pick of the room selects its faces, which is what the button moves
  await roomInspector.locator('li.room').first().click()
  await expect(roomInspector.locator('.selection')).toContainText(`${String(faces)} face(s) in room 1`)
  await expect(newRoomButton).toBeEnabled()

  await newRoomButton.click()

  await expect(roomInspector.locator('.selection')).toContainText('in room 2')

  // the list shows the rooms the level has a face in: room 1 is empty now, so the one row is the new room
  await expect(roomInspector.locator('li.room')).toHaveCount(1)
  await expect(roomInspector.locator('li.room').first()).toContainText('room 2')
  await expect(roomInspector.locator('li.room').first()).toContainText(String(faces))

  // the step is one of the history: the undo puts every face back into room 1
  await page.keyboard.press('ControlOrMeta+z')

  await expect(roomInspector.locator('.selection')).toContainText('in room 1')
})

/**
 * The list of the room inspector is a colored list, and a search narrows it (TODO 180, from the room mapper).
 *
 * @remarks
 * The rows are the rooms the room map paints, with the color of the map and the count of their faces. The search reads
 * the number and the name of a room, the list says when nothing matches, and the clear button empties the field. A `3`
 * typed into the field is a character, not the scale gizmo: the field is a field, and a hotkey must not eat its keys
 * (2026-11-15, the owner could not type a 3 into the search).
 */
test('the room inspector lists the rooms with the color of the map, and the search narrows them', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const rows = roomInspector.locator('li.room')
  const search = roomInspector.getByRole('searchbox', { name: 'Search rooms' })

  expect(await rows.count()).toBeGreaterThan(1)

  // the row of a room reads the number, the count of the faces, and the color of the room map
  const first = roomInspector.locator('li.room[data-room="1"]')

  await expect(first).toContainText('room 1')
  await expect(first).toContainText(/faces?/u)

  const swatch = await first.locator('.ColorSwatch').evaluate((element) => {
    return getComputedStyle(element).backgroundColor
  })

  expect(swatch).toMatch(/^rgb/u)

  const all = await rows.count()

  // a digit is typed into the search: the scale gizmo is a hotkey of the scene, not of a field
  await search.click()
  await search.press('3')

  await expect(search).toHaveValue('3')

  // the search narrows the list to the rooms whose number it reads
  await search.fill('room 12')

  await expect(rows.first()).toContainText('room 12')
  expect(await rows.count()).toBeLessThan(all)

  // a search that matches nothing leaves the list empty, and the panel says so
  await search.fill('no such room')

  await expect(rows).toHaveCount(0)
  await expect(roomInspector.locator('.EmptyMessage')).toContainText('No room matches the search')

  // the clear button empties the field, and the list comes back
  await roomInspector.getByRole('button', { name: 'Empty the search' }).click()

  await expect(search).toHaveValue('')
  expect(await rows.count()).toBe(all)
})

/**
 * The move takes the selected faces into the room of the dropdown (TODO 162, 180).
 *
 * @remarks
 * The three things the selection can become are one under the other (2026-11-15, the owner: the mode hid the other two):
 * a new room, the room of the dropdown, or no room at all. The check of the move row is off until a room is picked and
 * for the room of the selection already, and the move is the step of the history the undo takes back.
 */
test('the move takes the selection into the room of the dropdown', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const moveSelect = roomInspector.getByRole('combobox', { name: 'Move to' })
  const apply = roomInspector.getByRole('button', { name: 'Move the selection to the room' })

  // nothing is selected: the three moves are off
  await expect(apply).toBeDisabled()

  // the pick of the room selects its faces, which is what the move writes
  await roomInspector.locator('li.room[data-room="1"]').click()
  await expect(roomInspector.locator('.selection')).toContainText('in room 1')

  // the room of the selection is no target: its move would write the same room back
  await moveSelect.selectOption('1')
  await expect(apply).toBeDisabled()

  // a room of another one: the check takes the faces there
  await moveSelect.selectOption('12')
  await expect(apply).toBeEnabled()
  await apply.click()

  await expect(roomInspector.locator('.selection')).toContainText('in room 12')

  // the undo puts the faces back into room 1
  await page.keyboard.press('ControlOrMeta+z')
  await expect(roomInspector.locator('.selection')).toContainText('in room 1')
})

/**
 * The faces no room holds have a row of their own at the top of the list (2026-11-15, the owner: they could not be
 * picked from the list).
 *
 * @remarks
 * The blank plane has every face in room 1: the first button of the moves takes them out of it, and the row of the
 * faces without a room arrives with their count. The row is a pick like a room: a click selects the faces, another one
 * clears them, and the undo of the step puts the room back.
 */
test('the no room row picks the faces without a room', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')

  const faces = await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const rows = roomInspector.locator('li.room')

  const unset = roomInspector.getByRole('button', { name: 'Unset room data' })

  await roomInspector.locator('li.room').first().click()

  await expect(unset).toBeEnabled()

  await unset.click()

  await expect(roomInspector.locator('.selection')).toContainText(`${String(faces)} face(s) without a room`)

  // the whole selection is out already: the button has nothing to take out
  await expect(unset).toBeDisabled()

  // the faces no room holds have a row of their own at the top, with the count of the faces
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('no room')
  await expect(rows.first()).toContainText(String(faces))

  // the edit took the faces out of their room, so the pick of the room went with it: the row of the faces without a room
  // is not picked by the selection, only by a click (2026-12-05, the owner)
  await expect(rows.first()).not.toHaveClass(/is-selected/u)

  // a click picks the faces of the row
  await rows.first().click()
  await expect(roomInspector.locator('.selection')).toContainText(`${String(faces)} face(s) without a room`)
  await expect(rows.first()).toHaveClass(/is-selected/u)

  // the undo brings the room 1 back: the row of the faces without a room goes, and the selection is the faces of room 1
  await page.keyboard.press('ControlOrMeta+z')
  await expect(roomInspector.locator('.selection')).toContainText('in room 1')
})

/**
 * The list has no checkbox: the pointer previews a room, and the row click picks it.
 *
 * @remarks
 * The checkbox of TODO 176 went away with the persistent highlight it kept: the row click is the only gesture of the
 * list (the pick), and the pointer over a row lights the room while it is there without touching the selection.
 */
test('the pointer previews a room, and the row picks it without a checkbox', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const selectionInspector = page.locator('[data-widget-kind="selection-inspector"]')
  const row = roomInspector.locator('li.room').first()

  await expect(row).toBeVisible()
  await expect(row.locator('input[type="checkbox"]')).toHaveCount(0)

  /**
   * Reads one value of the selection inspector by its label.
   *
   * @param label The label of the row.
   *
   * @returns The text next to the label.
   */
  async function selectedOf(label: string): Promise<string> {
    const row = selectionInspector.locator('.AccordionRow', { hasText: label }).locator('.value').first()

    return (await row.textContent()) ?? ''
  }

  // the pointer over the row previews the room, but it is not a pick
  await row.hover()

  await expect(row).not.toHaveClass(/is-selected/u)
  expect(await selectedOf('Face Indices')).toBe('0')

  // the click is the pick, the one gesture the list has
  await row.click()

  await expect(row).toHaveClass(/is-selected/u)
})

/**
 * The view writes the room under the crosshair at the bottom of the canvas while the room map is on.
 *
 * @remarks
 * The map is the overlay that colors the rooms: the line names the room the crosshair is in, so the number and the
 * bright room of the map say the same thing. It stays away while the map is off. The number of the room comes from the
 * washed row of the list, which follows the crosshair without the map.
 */
test('the room under the crosshair is written on the view while the map is on', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrl())

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const view = page.locator('[data-widget-kind="3d-view"]')
  const readout = view.locator('.room-readout')

  // the map starts off: the view does not write a room
  await expect(readout).toHaveCount(0)

  // the list washes the row of the room the crosshair points at, once the view found one
  const washed = roomInspector.locator('li.room.is-hovered')

  await expect
    .poll(async () => {
      return await washed.count()
    })
    .toBe(1)

  // the name of the row is the number of the room: the count beside it is another cell of the row
  const name = washed.first().locator('.name')
  const room = /room (?<room>\d+)/u.exec((await name.textContent()) ?? '')?.groups?.room ?? ''

  // the map on: the readout writes the room the list washes
  await roomInspector.getByRole('button', { name: 'Show the rooms' }).click()

  await expect(readout).toContainText(`room ${room}`)

  // the map off: the line goes with it
  await roomInspector.getByRole('button', { name: 'Hide the rooms' }).click()

  await expect(readout).toHaveCount(0)
})

/**
 * A long room list follows the room under the crosshair, so the current row stays in the box.
 *
 * @remarks
 * Level 12 has 42 rooms; its crosshair room is near the end of the list, below the first screen. The row is washed and
 * the list scrolls to it, so the author reads the current room in the inspector and not only in the readout of the view.
 */
test('the room inspector scrolls to the room under the crosshair', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const washed = roomInspector.locator('li.room.is-hovered')

  await expect(washed).toHaveCount(1)

  await expect
    .poll(async () => {
      return await roomInspector.evaluate((widget) => {
        const list = widget.querySelector<HTMLElement>('.rooms')
        const row = widget.querySelector<HTMLElement>('li.room.is-hovered')

        if (list === null || row === null) {
          return false
        }

        const listBox = list.getBoundingClientRect()
        const rowBox = row.getBoundingClientRect()

        return list.scrollTop > 0 && rowBox.top >= listBox.top && rowBox.bottom <= listBox.bottom
      })
    })
    .toBe(true)
})

/**
 * The crosshair washes the row of its room in the list, and the pointer adds a second wash.
 *
 * @remarks
 * The row of the room the camera points at takes the hover wash, so the list says where the camera is without a click
 * and without the map. The pointer over another row is a preview of that room, so its row joins the wash; leaving the
 * list takes it back, and the row of the crosshair keeps its own.
 */
test('the crosshair washes its row, and the pointer adds another one', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const rows = roomInspector.locator('li.room')
  const washed = roomInspector.locator('li.room.is-hovered')

  // the map is off: the row of the crosshair room is the only washed one
  await expect
    .poll(async () => {
      return await washed.count()
    })
    .toBe(1)

  const name = washed.first().locator('.name')
  const crosshair = /room (?<room>\d+)/u.exec((await name.textContent()) ?? '')?.groups?.room ?? ''

  expect(crosshair).toMatch(/^\d+$/u)

  // the pointer on a row of another room: a second wash, while the crosshair keeps its own
  const label = `room ${crosshair}`
  const texts = await rows.locator('.name').evaluateAll((all) => {
    return all.map((row) => {
      return (row.textContent ?? '').trim()
    })
  })
  const other = texts.findIndex((text) => {
    return text !== label && !text.startsWith(`${label} ·`)
  })

  expect(other).toBeGreaterThanOrEqual(0)

  await rows.nth(other).hover()

  await expect
    .poll(async () => {
      return await washed.count()
    })
    .toBe(2)

  // the pointer off the list: only the crosshair is left
  const heading = await roomInspector.locator('h2').boundingBox()

  if (heading === null) {
    throw new Error('the room inspector has no heading')
  }

  const halfWidth = heading.width / 2
  const halfHeight = heading.height / 2

  await page.mouse.move(heading.x + halfWidth, heading.y + halfHeight)

  await expect
    .poll(async () => {
      return await washed.count()
    })
    .toBe(1)
})

/**
 * `Shift` on a room of the list adds it to the selection, and `Ctrl` takes it away.
 *
 * @remarks
 * The list and the walkable view share the selection: a plain click picks the faces of one room, `Shift` adds another
 * room to them, and `Ctrl` takes one away. More than one row reads as selected, which is the set the map lights.
 */
test('shift on a room of the list adds it to the selection', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const rows = roomInspector.locator('li.room')
  const first = rows.nth(0)
  const second = rows.nth(1)

  await expect(first).toBeVisible()
  await expect(second).toBeVisible()

  // a plain click is the pick of one room
  await first.click()

  await expect(first).toHaveClass(/is-selected/u)
  await expect(second).not.toHaveClass(/is-selected/u)

  // shift adds the second room, and keeps the first one selected
  await second.click({ modifiers: ['Shift'] })

  await expect(first).toHaveClass(/is-selected/u)
  await expect(second).toHaveClass(/is-selected/u)

  // ctrl takes the first one away, and leaves the second in the selection
  await first.click({ modifiers: ['ControlOrMeta'] })

  await expect(first).not.toHaveClass(/is-selected/u)
  await expect(second).toHaveClass(/is-selected/u)
})

/**
 * A `Shift` click on a fixed view selects the room under the pointer, and the camera does not move.
 *
 * @remarks
 * The fixed views are the navigation: a plain click jumps the walkable camera to the place under the pointer. `Shift`
 * belongs to the room map instead: the press adds the room of the face under the pointer to the selection, the same
 * gesture the room list has, and the camera keeps its place. The marker of the top view is the place the walkable
 * camera stands, so the room under it is the one the press reads.
 */
test('a shift click on a fixed view selects a room, and the camera stays', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const hud = page.locator('[data-widget-kind="3d-view"] .hud')

  // the readout of the view holds the pose of the walkable camera: a click that navigates would move these numbers
  await expect
    .poll(async () => {
      return (await hud.textContent()) ?? ''
    })
    .toContain('position')

  const before = (await hud.textContent()) ?? ''

  // the Shift gestures belong to the room map: turn it on first
  await roomInspector.getByRole('button', { name: 'Show the rooms' }).click()

  const marker = page.locator('[data-widget-kind="fixed-view"] .camera-mark')
  const box = await marker.boundingBox()

  if (box === null) {
    throw new Error('the top view has no marker')
  }

  // Shift and a press: the room of the face under the marker joins the selection
  const halfWidth = box.width / 2
  const halfHeight = box.height / 2

  await page.keyboard.down('Shift')
  await page.mouse.click(box.x + halfWidth, box.y + halfHeight)
  await page.keyboard.up('Shift')

  await expect
    .poll(async () => {
      return await roomInspector.locator('li.room.is-selected').count()
    })
    .toBeGreaterThan(0)

  // Ctrl on the same place takes the room back out of the selection, and the camera still does not move
  await page.keyboard.down('Control')
  await page.mouse.click(box.x + halfWidth, box.y + halfHeight)
  await page.keyboard.up('Control')

  await expect
    .poll(async () => {
      return await roomInspector.locator('li.room.is-selected').count()
    })
    .toBe(0)

  // the readout still holds the same pose: neither press jumped
  await page.waitForTimeout(400)

  expect((await hud.textContent()) ?? '').toBe(before)
})

/**
 * `Shift` alone lights the room under the pointer of a fixed view, without a move of the mouse.
 *
 * @remarks
 * The pointer of the top view stands on a face of another room, and only the key goes down: the room joins the hover of
 * the crosshair, and the release takes it away again. The point is over a room of level 12 that is not the one of the
 * crosshair, so the two highlights are apart.
 */
test('shift alone lights the room under the pointer of a fixed view', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')

  // the Shift gestures belong to the room map
  await roomInspector.getByRole('button', { name: 'Show the rooms' }).click()

  const top = page.locator('[data-widget-kind="fixed-view"] canvas.stage')
  const box = await top.boundingBox()

  if (box === null) {
    throw new Error('the top view has no canvas')
  }

  const hovered = roomInspector.locator('li.room.is-hovered')
  const before = await hovered.count()
  const alongX = box.width * 0.4
  const alongY = box.height * 0.3

  /**
   * Counts the rows the hover wash marks.
   *
   * @returns How many rows read as hovered.
   */
  async function hoveredCount(): Promise<number> {
    return await hovered.count()
  }

  // the pointer stands on a face of the top view and does not move: only the key goes down
  await page.mouse.move(box.x + alongX, box.y + alongY)

  await expect.poll(hoveredCount).toBe(before)

  await page.keyboard.down('Shift')

  await expect.poll(hoveredCount).toBeGreaterThan(before)

  await page.keyboard.up('Shift')

  await expect.poll(hoveredCount).toBe(before)
})

/**
 * The author names a room, and the list shows the name beside the id (TODO 177).
 *
 * @remarks
 * The name is metadata: it is not a step of the history, it does not touch the selection, and the row of the room keeps
 * the number the engine uses. The field under the list belongs to the picked room, which is the one the click selected.
 */
test('the name of a room is written on its row, with a double click', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const row = roomInspector.locator('li.room').first()

  await expect(row).toContainText('room 1')

  // there is no field under the list: the name is edited where it reads
  await expect(roomInspector.locator('.field')).toHaveCount(0)
  await expect(roomInspector.locator('#room-name')).toHaveCount(0)

  // a double click opens the field on the row: the row has no name, so the field is empty and the placeholder says the
  // default name (a click away must not name the room after the placeholder), and the rename does not pick the row
  const beforeBox = await row.boundingBox()
  const heightBefore = beforeBox?.height

  await row.dblclick()
  await expect(row).not.toHaveClass(/is-selected/u)

  const field = roomInspector.locator('#room-name')

  await expect(field).toBeVisible()
  const duringBox = await row.boundingBox()
  const heightDuring = duringBox?.height

  expect(heightDuring).toBeCloseTo(heightBefore ?? 0, 0)
  await expect(field).toHaveAttribute('placeholder', 'room 1')
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')

  await field.blur()

  await expect(field).toHaveCount(0)
  await expect(row).not.toContainText('Unnamed area')

  // the author types a name, and the Enter writes it on the row
  await row.dblclick()

  await field.fill('The yard')
  await field.press('Enter')

  await expect(row).toContainText('The yard')
  await expect(field).toHaveCount(0)

  // the Escape closes the field and keeps the name it had
  await row.dblclick()

  await expect(field).toHaveValue('The yard')

  await field.fill('The garden')
  await field.press('Escape')

  await expect(row).toContainText('The yard')

  // a name longer than the row is cut with the ellipsis in the list, but the field of its rename is whole, focused and
  // carries the whole name (2026-11-15, the owner: the field was cut with the row, and the ring of its focus with it)
  const longName = 'A name that is far too long for this narrow row of the list'

  await row.dblclick()
  await field.fill(longName)
  await field.press('Enter')

  await expect(row).toContainText(longName)

  await row.dblclick()

  await expect(field).toBeVisible()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue(longName)

  await field.press('Escape')

  // an empty field takes the name away, and the row says what it is: an area without a name
  await row.dblclick()
  await field.fill('')
  await field.press('Enter')

  await expect(row).not.toContainText(longName)

  // the tooltip of the row's name says what the area is: a room without a name is room 1 (the title attribute left the
  // editor with the tooltip round, 2026-11-21). The pointer goes away and back: the field was under it, and firefox does
  // not open the tooltip of the span that appears under a pointer that did not move.
  await page.mouse.move(2, 2)
  await row.locator('.name').hover()
  await expect(page.locator('.v-popper--theme-tooltip .v-popper__inner')).toContainText('room 1')
})

/**
 * A room rename is a step of the history, and the name stays in the browser.
 *
 * @remarks
 * The name is metadata: the step is not replayed on the level, the store of the names writes it into the browser, and a
 * reload finds it. The undo and the redo take the rename back and make it again like any other step of the level.
 */
test('a room rename is a step of the history, and the name stays in the browser', async ({ page }) => {
  test.setTimeout(120_000)
  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')
  const row = rows.first()

  await row.dblclick()

  const field = row.locator('.rename')

  await field.fill('Hall')
  await field.press('Enter')

  await expect(row).toContainText('Hall')

  // the undo takes the name back, the redo writes it again
  await page.keyboard.press('ControlOrMeta+z')
  await expect(row).not.toContainText('Hall')
  await expect(row).toContainText('room 1')

  await page.keyboard.press('ControlOrMeta+y')
  await expect(row).toContainText('Hall')

  // a reload reads the name from the browser
  await page.reload()
  await waitForLevel(page)

  const reloaded = page.locator('[data-widget-kind="room-inspector"] li.room').first()

  await expect(reloaded).toContainText('Hall')

  // the rename is on the stored history too: a reload keeps the step, and the undo takes it back
  await page.keyboard.press('ControlOrMeta+z')
  await expect(reloaded).not.toContainText('Hall')

  await page.keyboard.press('ControlOrMeta+y')
  await expect(reloaded).toContainText('Hall')

  // the delete takes the room with its name, and the undo brings both back
  await reloaded.locator('button[aria-label^="Delete "]').click()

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

  await expect(page.locator('[data-widget-kind="room-inspector"] li.room').first()).toContainText('Hall')
})

/**
 * The trash of a row takes the room out, and the faces stay.
 *
 * @remarks
 * A room is the faces that name it: the step writes `-1` into them, so the level keeps every face and only loses the area.
 * The row of the faces without a room arrives with the count of the faces the room held.
 */
test('the trash takes a room out, and the faces stay', async ({ page }) => {
  test.setTimeout(120_000)
  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  // the flat plane is 121 baked tiles: the room edit splits the model face into them
  const tiles = 121
  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')

  await expect(rows).toHaveCount(1)

  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe(1)

  await rows.first().locator('button[aria-label^="Delete "]').click()

  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe(0)

  // the dummy row of the faces no room holds is the only one left, and it holds every face of the level
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('no room')
  await expect(rows.first()).toContainText(`${String(tiles)} faces`)
  expect(await statOf(page, 'Total faces')).toBe(tiles)
})

/**
 * The pencil of a row opens the name, without a double click.
 */
test('the pencil of a room opens its name', async ({ page }) => {
  test.setTimeout(120_000)
  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const row = page.locator('[data-widget-kind="room-inspector"] li.room').first()

  await row.locator('button[aria-label^="Rename "]').click()

  const field = row.locator('.rename')

  await expect(field).toBeVisible()
  await expect(field).toBeFocused()

  await field.fill('Hall')
  await field.press('Enter')

  await expect(row).toContainText('Hall')
})

/**
 * `Delete` takes the picked rooms out while the list of the rooms has the keyboard, and the undo puts them back with
 * their portals.
 *
 * @remarks
 * The portals name their rooms, so the rooms take them with them: a portal to a room that is not there is not a portal of
 * the level. One step of the history does both halves, so one undo is the rooms again. The level of the test is level 12:
 * it has forty one rooms and fifty four portals, so a delete of a few rooms has a portal to take with it.
 */
test('Delete takes the picked rooms out, and the undo puts them back with their portals', async ({ page }) => {
  test.setTimeout(120_000)
  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  const faces = await waitForLevel(page)

  const roomsBefore = await statOf(page, 'Rooms')
  const portalsBefore = await statOf(page, 'Portals')
  const realRows = page.locator('[data-widget-kind="room-inspector"] li.room').filter({ hasNotText: 'no room' })

  expect(roomsBefore).toBeGreaterThan(3)
  expect(portalsBefore).toBeGreaterThan(0)

  // three rooms of the list: the click picks the first, the two shifts add the others, so the selection spans three rooms
  await realRows.nth(0).click()
  await realRows.nth(1).click({ modifiers: ['Shift'] })
  await realRows.nth(2).click({ modifiers: ['Shift'] })
  await expect(realRows.nth(0)).toHaveClass(/is-selected/u)
  await expect(realRows.nth(1)).toHaveClass(/is-selected/u)
  await expect(realRows.nth(2)).toHaveClass(/is-selected/u)

  await page.keyboard.press('Delete')

  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe((roomsBefore ?? 0) - 3)

  await expect
    .poll(async () => {
      return await statOf(page, 'Portals')
    })
    .toBeLessThan(portalsBefore ?? 0)

  // the faces of the three rooms stay in the level, without a room
  expect(await statOf(page, 'Total faces')).toBe(faces)

  await page.keyboard.press('ControlOrMeta+z')

  await expect
    .poll(async () => {
      return await statOf(page, 'Rooms')
    })
    .toBe(roomsBefore)

  await expect
    .poll(async () => {
      return await statOf(page, 'Portals')
    })
    .toBe(portalsBefore)
})

/**
 * The names of another version of the level are kept, and not applied.
 *
 * @remarks
 * A level number opens more than one file (the final release, a demo), and a room id is only the same room in the same
 * file: the storage keys the names by the fingerprint of that file. A level that opens from another file starts without
 * the names of the first one, the inspector says why, and the names stay with their own version (a visit back to it
 * finds them again). The stored steps of the level go with their own file too, so the test drops them: a step of the
 * names is metadata, and its fingerprint is the one of the version it was made on.
 */
test('the names of another version of the level are kept, and not applied', async ({ page }) => {
  test.setTimeout(120_000)
  await seedLayout(page, roomsLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const row = roomInspector.locator('li.room').first()

  await row.dblclick()

  const field = row.locator('.rename')

  await field.fill('Hall')
  await field.press('Enter')
  await expect(row).toContainText('Hall')

  // the storage keys the names by the fingerprint of the file the level was loaded from
  const fingerprint = await page.evaluate(() => {
    const parsed = JSON.parse(localStorage.getItem('roomNames') ?? '{}') as {
      maps?: Record<string, { versions?: Record<string, unknown> }>
    }

    return Object.keys(parsed.maps?.['blank:flat']?.versions ?? {})[0] ?? ''
  })

  expect(fingerprint).toMatch(/^[0-9a-f]{8}:[0-9a-f]+$/u)

  // the level opens from another file: the names are on another fingerprint, and they are not applied
  await page.evaluate((used) => {
    const parsed = JSON.parse(localStorage.getItem('roomNames') ?? '{}') as {
      maps: Record<string, { versions: Record<string, unknown> }>
    }
    const { versions } = parsed.maps['blank:flat']

    parsed.maps['blank:flat'].versions = { 'deadbeef:1': versions[used] }
    localStorage.setItem('roomNames', JSON.stringify(parsed))
    localStorage.removeItem('mapHistory:blank:flat')
  }, fingerprint)

  await page.reload()
  await waitForLevel(page)

  const after = roomInspector.locator('li.room').first()

  await expect(after).not.toContainText('Hall')
  await expect(after).toContainText('room 1')
  await expect(roomInspector.locator('.version-note')).toHaveText(
    'Room names of another version of this level are kept, and not shown.',
  )

  // the names of the other version are on the storage all along
  const kept = await page.evaluate(() => {
    const parsed = JSON.parse(localStorage.getItem('roomNames') ?? '{}') as {
      maps?: Record<string, { versions?: Record<string, unknown> }>
    }

    return Object.keys(parsed.maps?.['blank:flat']?.versions ?? {})
  })

  expect(kept).toEqual(['deadbeef:1'])

  // a visit back to the version the names were made on finds them again
  await page.evaluate((used) => {
    const parsed = JSON.parse(localStorage.getItem('roomNames') ?? '{}') as {
      maps: Record<string, { versions: Record<string, unknown> }>
    }
    const { versions } = parsed.maps['blank:flat']

    parsed.maps['blank:flat'].versions = { [used]: versions['deadbeef:1'] }
    localStorage.setItem('roomNames', JSON.stringify(parsed))
  }, fingerprint)

  await page.reload()
  await waitForLevel(page)

  await expect(roomInspector.locator('li.room').first()).toContainText('Hall')
  await expect(roomInspector.locator('.version-note')).toHaveCount(0)
})

/**
 * The picked room reads with a stronger color than the room under the pointer (TODO 378).
 *
 * @remarks
 * The room map has three steps of the same color: the room away from the author is dimmed, the room of the pointer and
 * of the crosshair keeps its color, and the picked room takes the step of the hover again. The test aims the two states
 * apart on level 12, whose forty one rooms give a pair of rows to pick and to point at.
 */
test('the picked room reads stronger than the room under the pointer', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)
  await waitForLayoutSettled(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')

  // the map paints the rooms only while it is on
  await roomInspector.getByRole('button', { name: 'Show the rooms' }).click()

  const view = page.locator('[data-widget-kind="fixed-view"] canvas.stage').first()
  const rows = roomInspector.locator('li.room').filter({ hasNotText: 'no room' })

  // a room is picked: its faces take the active color of the map
  await rows.nth(0).click()

  await expect
    .poll(async () => {
      return await roomInspector.locator('li.room.is-selected').count()
    })
    .toBe(1)

  await nextFrames(page, 3)

  const picked = await view.screenshot()

  // the pick goes away, and the pointer of another row lights it with the hover color
  await rows.nth(0).click()

  await expect
    .poll(async () => {
      return await roomInspector.locator('li.room.is-selected').count()
    })
    .toBe(0)

  await nextFrames(page, 3)

  const unpicked = await view.screenshot()
  const pickedDifference = await screenshotDifference(page, picked, unpicked)

  expect(pickedDifference.differing).toBeGreaterThan(0)

  await rows.nth(1).hover()

  await expect
    .poll(async () => {
      return await roomInspector.locator('li.room.is-hovered').count()
    })
    .toBeGreaterThan(0)

  await nextFrames(page, 3)

  const hovered = await view.screenshot()
  const hoverDifference = await screenshotDifference(page, unpicked, hovered)

  expect(hoverDifference.differing).toBeGreaterThan(0)

  // the row begins to be renamed: the room takes the half step over its hover color, which is a picture of its own
  await rows.nth(1).locator('button[aria-label^="Rename "]').click()

  await expect(roomInspector.locator('.rename')).toBeVisible()

  await nextFrames(page, 3)

  const renaming = await view.screenshot()
  const renameDifference = await screenshotDifference(page, hovered, renaming)

  expect(renameDifference.differing).toBeGreaterThan(0)
})

/**
 * Waits until a canvas draws another picture than the one given, and gives the new one.
 *
 * @param page The page of the test.
 * @param stage The canvas of the view.
 * @param before The picture the view has to leave behind.
 *
 * @returns The new picture.
 */
async function pictureAfter(page: Page, stage: Locator, before: Buffer): Promise<Buffer> {
  let picture = await stage.screenshot()

  await expect
    .poll(
      async () => {
        await nextFrames(page, 2)

        picture = await stage.screenshot()

        const difference = await screenshotDifference(page, before, picture)

        return difference.differing
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0)

  return picture
}

/**
 * The room of the inspector paints the textured level while the map is off (TODO 380).
 *
 * @remarks
 * The room map replaces the art of the level with its flat colors; the author who wants to keep the art reads the room
 * of the inspector as a tint over the textures: the hover is the half of the room color, the room being renamed a step
 * stronger, and the pick the strongest. The map switch stays off through the gesture.
 */
test('the room of the inspector tints the textured level while the map is off', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)
  await waitForLayoutSettled(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const view = page.locator('[data-widget-kind="3d-view"] canvas.stage').first()
  // the row the crosshair lights is the room under it: the faces the camera shows, so the tint has something to paint
  const row = roomInspector.locator('li.room.is-hovered').first()

  // the map is off: the tint is the only thing the rooms paint on the level
  const mapToggle = roomInspector.getByRole('button', { name: 'Show the rooms' })

  await expect(mapToggle).toHaveAttribute('aria-pressed', 'false')
  await expect(row).toBeVisible()

  const plain = await view.screenshot()

  // the pointer of the row paints its room over the textures
  await row.hover()
  const hovered = await pictureAfter(page, view, plain)

  // the row begins to be renamed: the room takes the half step over the hover
  await row.locator('button[aria-label^="Rename "]').click()

  await expect(roomInspector.locator('.rename')).toBeVisible()

  await pictureAfter(page, view, hovered)

  // the pointer leaves the field and the row: the tint goes with it, and the level is the one the tint covered
  await page.keyboard.press('Escape')
  await page.mouse.move(2, 2)

  const cleared = await view.screenshot()
  const gone = await screenshotDifference(page, plain, cleared)

  expect(gone.differing).toBe(0)
})

/**
 * The room of the inspector tints the flat level of the fixed views as well (TODO 380).
 *
 * @remarks
 * The small views draw the level with a flat, neutral material: the room map replaces it when it is on, and the tint
 * paints the hover and the pick over it when it is off. The plan shows the whole level, so the room of the crosshair is
 * on its canvas whichever way the camera looks.
 */
test('the room of the inspector tints the fixed views as well', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(12))

  await waitForLevel(page)
  await waitForLayoutSettled(page)

  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')
  const plan = page.locator('[data-widget-kind="fixed-view"] canvas.stage').first()
  const row = roomInspector.locator('li.room.is-hovered').first()

  await expect(row).toBeVisible()

  const plain = await plan.screenshot()

  // the pointer of the row paints its room over the flat level of the plan
  await row.hover()
  const hovered = await pictureAfter(page, plan, plain)

  // the row begins to be renamed: the room takes the half step over the hover
  await row.locator('button[aria-label^="Rename "]').click()

  await expect(roomInspector.locator('.rename')).toBeVisible()

  await pictureAfter(page, plan, hovered)

  // the pointer leaves the field and the row: the tint goes with it
  await page.keyboard.press('Escape')
  await page.mouse.move(2, 2)

  const cleared = await plan.screenshot()
  const gone = await screenshotDifference(page, plain, cleared)

  expect(gone.differing).toBe(0)
})

/**
 * A map switch in the room map takes the room map of the level before it out of the scene.
 *
 * @remarks
 * The room map is a mesh of its own, and not a mesh of the level: the detach of the level removed the tint and the
 * meshes of the level but not the room map, so the rooms of the level that went stayed in the scene, shifted by the
 * offset of its files (2026-12-14, the owner: level 1 → level 4 in the room view left the old rooms over the new
 * level, and they could not be picked). The scene of the view is read through the seam of the widget.
 */
test('a map switch in the room map leaves no room map of the level before in the scene', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, roomsLayout)
  await page.goto(editorUrlForLevel(1))

  const facesBefore = await waitForLevel(page)

  await waitForLayoutSettled(page)

  const view = page.locator('[data-widget-kind="3d-view"] canvas.stage').first()
  const roomInspector = page.locator('[data-widget-kind="room-inspector"]')

  // the room map of the level is on: the switch of the inspector changes its label with the press, so the test reads
  // the button by its class
  const mapToggle = roomInspector.locator('.map-toggle')

  await mapToggle.click()
  await expect(mapToggle).toHaveAttribute('aria-pressed', 'true')

  /**
   * The number of the room maps of the scene.
   *
   * @returns The number of the meshes the scene names `room-map`.
   */
  async function roomMapsInScene(): Promise<number> {
    return await view.evaluate((node) => {
      const scene = (node as HTMLCanvasElement & { __arxViewScene?: { children: Array<{ name: string }> } })
        .__arxViewScene

      return (
        scene?.children.filter((child) => {
          return child.name === 'room-map'
        }).length ?? -1
      )
    })
  }

  expect(await roomMapsInScene()).toBe(1)

  // the map switch: level 1 → level 8 (both in the fixture data dir)
  await page.getByRole('combobox', { name: /The maps the editor can open/u }).selectOption('arx:8')

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 60_000 },
    )
    .not.toBe(facesBefore)

  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 60_000 })

  // the room map of the level before it is not a layer of the scene any more
  expect(await roomMapsInScene()).toBe(1)
})
