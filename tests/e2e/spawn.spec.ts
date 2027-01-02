import type { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { DLF } from 'arx-convert'
import JSZip from 'jszip'
import { jumpPoseOf } from '../../src/editor/components/widgets/camera/jumpPose.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { unpackArxFile } from '../../src/generator/files.ts'
import {
  clickCrosshair,
  editorUrlForLevel,
  gizmoArrowPoint,
  lockPointer,
  sourceOf,
  nextFrames,
  readPose,
  screenshotDifference,
  seedLayout,
  waitForLayoutSettled,
  writePose,
  type CameraPoseFields,
} from './support/editor.ts'

/**
 * The spawn of the player (TODO 172): the camera button of its row, and the pick of its model in the walkable view.
 *
 * @remarks
 * The spawn is not an entity of the DLF, and it is not on the screen as a number: the tests read it through the camera.
 * The jump of the row stands 300 units behind the eye of the player and keeps the angle of the camera, so the position
 * of the url after a jump is the spawn the level has (see `jumpPoseOf`). The level is the blank one: its spawn is in
 * the middle of the floor, and its one player is enough for both.
 */
const JUMP_DISTANCE = 300

/**
 * Opens the blank level with the entity list, and opens the row of the player.
 *
 * @param page The page to drive.
 * @param query The parameters of the pose the view starts at.
 *
 * @returns The row of the player, and the buttons of the history.
 */
async function openTheSpawn(
  page: Page,
  query: string,
): Promise<{
  readonly player: ReturnType<Page['locator']>
  readonly redo: ReturnType<Page['locator']>
  readonly undo: ReturnType<Page['locator']>
  readonly view: ReturnType<Page['locator']>
}> {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.goto(`/?map=blank-flat&${query}`)

  // the entity work has a layout of its own: the preset puts the list in the left column, the view in the middle and
  // the steps of the history on the right
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Entities' }).click()

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list.locator('.AccordionRow').first()).toContainText('Player')

  // the player starts folded away, the way the folders do
  await list.locator('.AccordionRow').first().locator('.head').click()

  const player = list.locator('.player-row')

  await expect(player).toHaveCount(1)

  return {
    player,
    redo: page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]'),
    undo: page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]'),
    view: page.locator('[data-widget-kind="3d-view"] canvas').first(),
  }
}

/**
 * The place of the camera the url carries.
 *
 * @param page The page to read.
 *
 * @returns The three coordinates of the position, or `undefined` when the url has none.
 */
function positionOf(page: Page): number[] | undefined {
  const value = new URL(page.url()).searchParams.get('position')

  if (value === null) {
    return undefined
  }

  return value.split(',').map(Number)
}

/**
 * The place the camera of the url stands at, when it jumps to the place given.
 *
 * @param page The page to read the angle of.
 * @param x The x of the place the jump goes to, in the game's coordinates.
 * @param y The y of the place.
 * @param z The z of the place.
 *
 * @returns The position of the url after the jump, rounded the way the url keeps it.
 */
function jumpedTo(page: Page, x: number, y: number, z: number): number[] {
  const rotation = new URL(page.url()).searchParams.get('rotation') ?? '0,0,0'
  const [pitch, yaw] = rotation.split(',').map(Number)
  const pose = jumpPoseOf({ position: { x, y, z }, angle: { pitch, yaw } }, { x, y, z }, JUMP_DISTANCE)

  return [pose.position.x, pose.position.y, pose.position.z].map((value) => {
    return Number(value.toFixed(2))
  })
}

/**
 * The place of the camera of the url, and another place, in one shape to compare: the url keeps two decimals.
 *
 * @param page The page to read the url of.
 * @param values The place to compare with, when the test names one.
 *
 * @returns The coordinates as a string, or the current place of the url.
 */
function urlPositionOf(page: Page, values?: readonly number[]): string | undefined {
  const position = values ?? positionOf(page)

  if (position === undefined) {
    return undefined
  }

  return position
    .map((value) => {
      return value.toFixed(2)
    })
    .join(',')
}

test('the camera button puts the spawn where the camera stands, and the undo takes it back', async ({ page }) => {
  const rig = await openTheSpawn(page, 'position=6000,-170,6150&rotation=0,180,0')

  // the selection is not a step of the history: only the move of the spawn is
  await expect(rig.undo).toBeDisabled()

  await rig.player.locator('.from-camera').click()

  // the spawn of the blank level was in the middle of the floor: the camera stands 150 units away, so the step moved it
  await expect(rig.undo).toBeEnabled()

  // the jump of the row goes behind the eye of the player: the spawn is the eye the camera gave it
  await rig.player.locator('.jump').click()
  await expect
    .poll(() => {
      return urlPositionOf(page)
    })
    .toBe(urlPositionOf(page, jumpedTo(page, 6000, -170, 6150)))

  // the undo puts the spawn back under the middle of the floor, and the jump goes there
  await rig.undo.click()
  await rig.player.locator('.jump').click()
  await expect
    .poll(() => {
      return urlPositionOf(page)
    })
    .toBe(urlPositionOf(page, jumpedTo(page, 6000, -170, 6000)))

  // and the redo brings the one of the camera back
  await rig.redo.click()
  await rig.player.locator('.jump').click()
  await expect
    .poll(() => {
      return urlPositionOf(page)
    })
    .toBe(urlPositionOf(page, jumpedTo(page, 6000, -170, 6150)))
})

test('the gizmo moves the spawn, and the undo takes it back', async ({ page }) => {
  // the camera looks at the middle of the player from 150 units away and 80 down
  const rig = await openTheSpawn(page, 'position=6000,-170,6150&rotation=28.1,180,0')

  await rig.player.locator('.name').click()
  await expect(rig.player).toHaveAttribute('data-selected', 'true')

  // the selection is not a step of the history: only the drag is
  await expect(rig.undo).toBeDisabled()

  // the handle of the gizmo stands on a corner of the box of the model, and the green arrow reaches up from it
  await expect(page.locator('[data-widget-kind="3d-view"] [data-player-model]')).toHaveAttribute(
    'data-player-model',
    'true',
  )
  await nextFrames(page, 3)

  const arrow = await gizmoArrowPoint(rig.view)

  await page.mouse.move(arrow.x, arrow.y)
  await page.mouse.down()
  await page.mouse.move(arrow.x, arrow.y - 80, { steps: 8 })
  await page.mouse.up()

  await expect(rig.undo).toBeEnabled()

  // the jump of the row goes behind the eye of the player: the place of the url is the spawn the drag left
  await rig.player.locator('.jump').click()
  await expect
    .poll(() => {
      return urlPositionOf(page)
    })
    .not.toBe(urlPositionOf(page, jumpedTo(page, 6000, -170, 6000)))

  // the undo puts the spawn back under the middle of the floor
  await rig.undo.click()
  await rig.player.locator('.jump').click()
  await expect
    .poll(() => {
      return urlPositionOf(page)
    })
    .toBe(urlPositionOf(page, jumpedTo(page, 6000, -170, 6000)))
})

test('the export writes the spawn the camera gave the level', async ({ page }) => {
  const rig = await openTheSpawn(page, 'position=6000,-170,6150&rotation=0,180,0')

  await rig.player.locator('.from-camera').click()

  // the export dialog of the header writes the archive of the level, and the dialog knows the index of the files
  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const index = await dialog.locator('#export-level-index').inputValue()
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))
  const packed = await archive.file(`graph/levels/level${index}/level${index}.dlf`)?.async('arraybuffer')

  if (packed === undefined) {
    throw new TypeError('the archive has no level of the export')
  }

  // the description of the level keeps the eye of the player, in the space of the level: the camera stands at the spawn,
  // and the scene position of the level shifts the world the url carries (6000, 0, 6000 on the blank level)
  const dlf = DLF.load(unpackArxFile(packed, 'dlf'))

  expect(dlf.header.player.position).toEqual({ x: 0, y: -170, z: 150 })
  expect(dlf.header.player.orientation.b).toBe(180)
})

/**
 * The layout of the pick: the entity list (the row of the player is the answer), the walkable view and the camera form
 * (the camera has to leave the body of the player, or the model is not a target).
 */
const PICK_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
    { kind: 'fixed', px: 300 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    { type: 'widget', kind: WIDGET_KINDS.cameraControls },
  ],
} as const

/**
 * Opens the blank level with the model of the player on the screen, from a step back.
 *
 * @remarks
 * The camera of a level starts at the spawn, inside the body of the player: the model fades and the first person variant
 * stands in its place. The test steps 400 units back along the forward, so the whole model is in the view and the lines
 * of the outline are readable.
 *
 * @param page The page of the test.
 *
 * @returns The row of the player, the canvas of the view, and the pose the camera stands at.
 */
async function openThePlayerModel(page: Page): Promise<{
  readonly player: ReturnType<Page['locator']>
  readonly pose: CameraPoseFields
  readonly stage: ReturnType<Page['locator']>
}> {
  await seedLayout(page, PICK_LAYOUT)
  await page.goto('/?map=blank-flat')

  const list = page.locator('[data-widget-kind="entity-list"]')
  const stage = page.locator('[data-widget-kind="3d-view"] canvas.stage').first()

  await expect(list.locator('.AccordionRow').first()).toContainText('Player')
  await waitForLayoutSettled(page)
  await list.locator('.AccordionRow').first().locator('.head').click()

  const player = list.locator('.player-row')

  await expect(player).toHaveCount(1)
  await expect(player).toHaveAttribute('data-selected', 'false')
  await expect(page.locator('[data-widget-kind="3d-view"] [data-player-model]')).toHaveAttribute(
    'data-player-model',
    'true',
  )

  const pose = await readPose(page)
  const eye = { x: Number(pose.x), y: Number(pose.y), z: Number(pose.z) }
  const angle = { pitch: Number(pose.pitch), yaw: Number(pose.yaw) }
  const stepped = jumpPoseOf({ position: eye, angle }, eye, 400)
  const from = { ...pose, x: String(stepped.position.x), y: String(stepped.position.y), z: String(stepped.position.z) }

  await writePose(page, from)
  await nextFrames(page, 3)

  return { player, pose: from, stage }
}

/**
 * Waits until the canvas draws another picture than the one given, and gives the new one.
 *
 * @param page The page of the test.
 * @param stage The canvas of the view.
 * @param before The picture the view has to leave behind.
 *
 * @returns The new picture.
 */
async function picturedAfter(page: Page, stage: ReturnType<Page['locator']>, before: Buffer): Promise<Buffer> {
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
 * Picks the spawn of the level under the crosshair of the walkable view.
 *
 * @remarks
 * The camera of a level starts at the spawn, that is, inside the body of the player: the model is not a target there, so
 * the camera steps 60 units back along its own forward first (the jump of a row, without the row). The click of the
 * crosshair then lands on the model, and the row of the player says it is picked.
 *
 * @param page The page of the test.
 */
async function pickTheSpawn(page: Page): Promise<void> {
  const list = page.locator('[data-widget-kind="entity-list"]')
  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(list.locator('.AccordionRow').first()).toContainText('Player')
  await waitForLayoutSettled(page)

  // the row of the player starts folded away: the pick opens it, and the row says it is picked
  await list.locator('.AccordionRow').first().locator('.head').click()

  const player = list.locator('.player-row')

  await expect(player).toHaveCount(1)
  await expect(player).toHaveAttribute('data-selected', 'false')

  // the model of the player arrives after the level, and the pick needs it on the screen: the view says when it is placed
  await expect(page.locator('[data-widget-kind="3d-view"] [data-player-model]')).toHaveAttribute(
    'data-player-model',
    'true',
  )

  const pose = await readPose(page)
  const eye = { x: Number(pose.x), y: Number(pose.y), z: Number(pose.z) }
  const angle = { pitch: Number(pose.pitch), yaw: Number(pose.yaw) }
  const stepped = jumpPoseOf({ position: eye, angle }, eye, 60)

  await writePose(page, {
    ...pose,
    x: String(stepped.position.x),
    y: String(stepped.position.y),
    z: String(stepped.position.z),
  })

  await lockPointer(page, view)

  // a click under the pointer lock reads the crosshair, which stands on the model. The click is made again while the
  // row is not picked: the model of the view changes to the whole one on a frame of its own (the camera left the body),
  // and the first click can land before that frame (2026-11-26, the textures of the model made the frame later)
  await expect
    .poll(
      async () => {
        await page.mouse.down()
        await page.mouse.up()
        await nextFrames(page, 2)

        return await player.getAttribute('data-selected')
      },
      { timeout: 5000 },
    )
    .toBe('true')
}

test('the model of the player picks the spawn with a click of the walkable view', async ({ page, browserName }) => {
  // the pick of the walkable view reads the gesture under the pointer lock: that is chromium only in this suite
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  // the fixture data dir carries the `human_base` model of the game, so the walkable view draws the player of the level
  await seedLayout(page, PICK_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  await pickTheSpawn(page)
})

test('the model of the generator picks the spawn of a blank level', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  // a level made from nothing has no data directory: the model of the player comes from the build of the generator
  await seedLayout(page, PICK_LAYOUT)
  await page.goto('/?map=blank-flat')

  await pickTheSpawn(page)
})

test('a double click on the model of the player opens the script of the player', async ({ page, browserName }) => {
  // the double click of the walkable view reads the target under the pointer lock: that is chromium only in this suite
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, PICK_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  await pickTheSpawn(page)

  // the double click of the crosshair reads the model under it, and the player is not an entity of the DLF: its own
  // single script opens (2026-12-06, the owner). The pointer is locked, so the event is dispatched where the view reads
  // it, the way the double click of the entity model does it
  await expect
    .poll(
      async () => {
        await page.evaluate(() => {
          globalThis.document.dispatchEvent(new Event('dblclick', { bubbles: true }))
        })
        await nextFrames(page, 2)

        return await page.locator('[role="dialog"]').count()
      },
      { timeout: 5000 },
    )
    .toBe(1)

  const dialog = page.locator('[role="dialog"]')

  await expect(dialog).toHaveAttribute('aria-label', 'Scripts of player')

  // the player has no instance script: one panel, with the script the game loads for the player
  await expect(dialog.locator('.panel')).toHaveCount(1)
  await expect(dialog.locator('[data-panel="instance"]')).toHaveCount(0)
  await expect(dialog.locator('[data-panel="main"] h3')).toHaveText('Player script')
  await expect(dialog.locator('[data-script-path="main"]')).toHaveText('graph/obj3d/interactive/player/player.asl')
  await expect(dialog.locator('[data-panel="main"] [data-mark="missing"]')).toHaveCount(0)

  const field = dialog.locator('[data-script="main"] .cm-content')

  await expect(field).toBeEditable()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toContain('ON INIT {')
  await expect(dialog.locator('[data-script="main"] .cm-lineNumbers')).not.toHaveText('')
})

/**
 * The model of the spawn takes the yellow line of a selection, the way the models of the entities do.
 *
 * @remarks
 * The spawn is not an entity of the DLF, so its model had no outline: the pick selected it and the gizmo showed, but the
 * model itself said nothing (2026-11-30, the owner). The outline is the one of the entity models: the selection is the
 * yellow line, and it goes when the pick goes.
 */
test('the entity list draws the outline of the selected spawn', async ({ page }) => {
  test.setTimeout(120_000)

  const { player, stage } = await openThePlayerModel(page)
  const plain = await stage.screenshot()

  await player.click()
  await expect(player).toHaveAttribute('data-selected', 'true')

  await picturedAfter(page, stage, plain)

  await player.click()
  await expect(player).toHaveAttribute('data-selected', 'false')
  await nextFrames(page, 3)

  const back = await stage.screenshot()
  const restored = await screenshotDifference(page, plain, back)

  expect(restored.differing).toBe(0)
})

/**
 * The crosshair puts the white line of a hover on the model of the spawn.
 *
 * @remarks
 * The hover is the pick of the crosshair, not the selection: it follows the pointer, and it goes when the crosshair
 * leaves the model (2026-11-30, the owner). The line is the same one the models of the entities show.
 */
test('the crosshair hovers the model of the spawn', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  const { pose, stage } = await openThePlayerModel(page)
  const view = page.locator('[data-widget-kind="3d-view"] [data-player-hover]')

  await lockPointer(page, stage)
  await writePose(page, pose)
  await nextFrames(page, 3)

  const playerRow = page.locator('[data-widget-kind="entity-list"] .player-row')

  await expect(view).toHaveAttribute('data-player-hover', 'true')
  await expect(playerRow).toHaveClass(/is-hovered/u)

  await writePose(page, { ...pose, yaw: '90' })
  await nextFrames(page, 3)

  await expect(view).toHaveAttribute('data-player-hover', 'false')
  await expect(playerRow).not.toHaveClass(/is-hovered/u)
})

/**
 * The switch of the entities takes the model of the spawn off the frame, the way it takes the entity models.
 *
 * @remarks
 * The model of the player is not an entity of the DLF, so the switch missed it: the models of the entities went off and
 * the spawn stayed in front of the camera (2026-11-30, the owner). It is a model of the level too, so the `E` switch
 * hides it and shows it back with the others.
 */
test('the entity list draws the hover of its player row on the model', async ({ page }) => {
  test.setTimeout(120_000)

  const { player, pose, stage } = await openThePlayerModel(page)

  // the camera points at the player from the helper: move the pointer away and turn the crosshair off the model,
  // so the row hover is the only white line the test adds
  await page.mouse.move(2, 2)
  await writePose(page, { ...pose, yaw: String(Number(pose.yaw) + 30) })
  await nextFrames(page, 3)
  await expect(player).not.toHaveClass(/is-hovered/u)

  const plain = await stage.screenshot()

  await player.hover()
  await expect(player).toHaveClass(/is-hovered/u)

  await picturedAfter(page, stage, plain)
})

test('the entity switch takes the model of the spawn off with the entities', async ({ page }) => {
  test.setTimeout(120_000)

  const { stage } = await openThePlayerModel(page)
  const shown = await stage.screenshot()

  await page.keyboard.press('e')

  await picturedAfter(page, stage, shown)

  await page.keyboard.press('e')
  await nextFrames(page, 3)

  const back = await stage.screenshot()
  const restored = await screenshotDifference(page, shown, back)

  expect(restored.differing).toBe(0)
})

test('a Shift click of the player model adds the spawn beside the selected entity', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, PICK_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')
  const view = page.locator('[data-widget-kind="3d-view"] canvas.stage').first()

  await expect(list.locator('.AccordionRow').first()).toContainText('Player')
  await waitForLayoutSettled(page)

  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator('[data-entity-index="1"]')

  await expect(row).toHaveCount(1)
  await row.locator('.name').click()

  // the player is folded away at the start: open its row, and jump the camera to the model without picking it
  const playerSection = list.locator('.AccordionRow', { hasText: 'Player' }).first()

  await playerSection.locator('.head').click()

  const player = list.locator('.player-row')

  await expect(player).toHaveAttribute('data-selected', 'false')
  await player.locator('.jump').click()
  await nextFrames(page, 3)
  await expect(page.locator('[data-widget-kind="3d-view"] [data-player-model]')).toHaveAttribute(
    'data-player-model',
    'true',
  )

  await lockPointer(page, view)
  await clickCrosshair(view, { shift: true })

  await expect(player).toHaveAttribute('data-selected', 'true')
  await expect(row).toHaveAttribute('data-selected', 'true')
})
