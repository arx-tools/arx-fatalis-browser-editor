import type { Buffer } from 'node:buffer'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { lineCountOf } from '../../src/editor/modules/editorText/lines.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import {
  editorUrlForLevel,
  lockPointer,
  nextFrames,
  readPose,
  screenshotDifference,
  seedLayout,
  writePose,
  type CameraPoseFields,
  sourceOf,
} from './support/editor.ts'

/**
 * The layout of the entity work: the entity list (the row of the entity says what is picked), the walkable view and the
 * camera form (the aim of the pick is written through it).
 */
const ENTITY_LAYOUT = {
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
 * The entity of level 8 the tests pick: a `human_base` of the fixture data dir (the five npcs of the level share the
 * model, and the level has one in the room the camera of the load looks at).
 */
const NPC_ENTITY_INDEX = 1

/**
 * How much the tests look up above the feet of the entity, in degrees.
 *
 * @remarks
 * The jump of the row looks at the feet, where the model is not: the crosshair of that ray runs between the legs, and a
 * ray of the model reads triangles. The human of the game is 180 units tall, and the aim lands on the torso from 300
 * units away.
 */
const AIM_ABOVE_THE_FEET = 20

/**
 * The pieces of the page the tests read.
 */
type EntityRig = {
  readonly list: ReturnType<Page['locator']>
  readonly pose: CameraPoseFields
  readonly row: ReturnType<Page['locator']>
  readonly stage: ReturnType<Page['locator']>
}

/**
 * Opens level 8 with the entity list, and puts the camera in front of one npc.
 *
 * @remarks
 * The models arrive after the level (one FTL per model, read from the fixture data dir), so the tests wait for the view
 * to say how many of them are on the screen. The search of the list opens every folder and leaves the rows of the
 * `human_base` ones: the jump of the row puts the camera 300 units behind the entity, looking at its feet, and the aim
 * goes up a few degrees to the body.
 *
 * @param page The page to drive.
 *
 * @returns The row of the entity and the canvas of the view.
 */
async function openTheEntity(page: Page): Promise<EntityRig> {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')
  const stage = page.locator('[data-widget-kind="3d-view"] canvas.stage').first()
  // the view says how many models of the entities it placed (the attribute is the one of the widget itself)
  const view = page.locator('[data-widget-kind="3d-view"] [data-entity-models]').first()

  await expect(stage).toBeVisible()

  // the models of the entities of the level: the fixture data dir has two of the models of level 8 (five npcs and two
  // markers), and the view counts the instances it placed
  // the models are read one FTL at a time, and a loaded runner (twelve of them on the whole suite) takes a while: the
  // wait is generous, the test itself is bounded by its own timeout
  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-entity-models'))
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)

  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator(`[data-entity-index="${String(NPC_ENTITY_INDEX)}"]`)

  await expect(row).toHaveCount(1)
  await expect(row).toHaveAttribute('data-selected', 'false')

  // the jump of the row: the camera goes behind the entity, keeping its angles, so it looks at the feet of the npc
  await row.locator('.jump').click()
  await nextFrames(page, 2)

  const jump = await readPose(page)
  const pose = { ...jump, pitch: String(Number(jump.pitch) - AIM_ABOVE_THE_FEET) }

  await writePose(page, pose)
  await nextFrames(page, 2)

  return { list, pose, row, stage }
}

/**
 * Waits until the canvas draws another picture than the one given, and gives the new one.
 *
 * @remarks
 * The picture of the canvas is the one of the render the browser presented last: a frame asked for at the end of a
 * gesture may land after the screenshot of the moment (measured in firefox, 2026-11-28), so the test waits for the
 * picture to change instead of taking the frame count for it.
 *
 * @param page The page of the test.
 * @param stage The canvas of the view.
 * @param before The picture the view has to leave behind.
 *
 * @returns The new picture.
 */
async function picturedAfter(page: Page, stage: Locator, before: Buffer): Promise<Buffer> {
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

test('the view draws the models of the entities, and the E key takes them off the frame', async ({ page }) => {
  // the picture of the canvas comes a frame after the key, and a loaded runner may take a few: the test waits for the
  // frames it needs instead of counting them
  test.setTimeout(120_000)

  const rig = await openTheEntity(page)

  const shown = await rig.stage.screenshot()

  await page.keyboard.press('e')

  // the models of the npcs are the only thing the switch takes away: the picture changes where they stand
  const hidden = await picturedAfter(page, rig.stage, shown)

  await page.keyboard.press('e')

  const back = await picturedAfter(page, rig.stage, hidden)
  const restored = await screenshotDifference(page, shown, back)

  // the models come back exactly: a still camera draws the same picture with them on
  expect(restored.differing).toBe(0)
})

test('the entity list draws the outline of the selected entity on its model', async ({ page }) => {
  test.setTimeout(120_000)

  const rig = await openTheEntity(page)

  const plain = await rig.stage.screenshot()

  await rig.row.locator('.name').click()
  await expect(rig.row).toHaveAttribute('data-selected', 'true')

  // the selection is a line around the model, a few pixels wide: the picture changes where it runs (the frame of the
  // widget may come a moment after the click, so the test waits for it, not for a count of frames)
  const picked = await picturedAfter(page, rig.stage, plain)

  // the switch of the entities takes the model and its outline away together
  await page.keyboard.press('e')
  await picturedAfter(page, rig.stage, picked)
})

test('the entity list draws the hover of its row on the model', async ({ page }) => {
  test.setTimeout(120_000)

  const rig = await openTheEntity(page)

  // the jump button left the pointer on the row, and the camera looks at the model: take both away before the
  // baseline, so the white line of the row hover is the only picture the test adds
  await page.mouse.move(2, 2)
  await writePose(page, { ...rig.pose, yaw: String(Number(rig.pose.yaw) + 30) })
  await nextFrames(page, 2)
  await expect(rig.row).not.toHaveClass(/is-hovered/u)

  const plain = await rig.stage.screenshot()

  await rig.row.hover()
  await expect(rig.row).toHaveClass(/is-hovered/u)

  const hovered = await picturedAfter(page, rig.stage, plain)

  await page.mouse.move(2, 2)
  await expect(rig.row).not.toHaveClass(/is-hovered/u)
  await picturedAfter(page, rig.stage, hovered)
})

test('the row of the entity under the crosshair reads as hovered', async ({ page }) => {
  test.setTimeout(120_000)

  const rig = await openTheEntity(page)

  // the pointer is not on the row, so the hover comes from the crosshair
  await page.mouse.move(2, 2)

  await expect(rig.row).toHaveClass(/is-hovered/u)
})

test('a double click on the model opens the scripts of the entity', async ({ page, browserName }) => {
  // the double click of the walkable view reads the model under the pointer lock: that is chromium only in this suite
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  const rig = await openTheEntity(page)

  await lockPointer(page, rig.stage)
  await writePose(page, rig.pose)
  await nextFrames(page, 2)

  // the double click of the crosshair reads the model under it: the dialog of the scripts of the entity opens. The
  // pointer is locked, and a mouse move of the test would turn the camera away, so the event is dispatched where the
  // view reads it: the walkable view takes the double click from the document, under the lock
  await expect
    .poll(
      async () => {
        await page.evaluate(() => {
          // a plain event: the handler reads the entity under the crosshair, not the mouse's place
          globalThis.document.dispatchEvent(new Event('dblclick', { bubbles: true }))
        })
        await nextFrames(page, 2)

        return await page.locator('[role="dialog"]').count()
      },
      { timeout: 5000 },
    )
    .toBe(1)

  await expect(page.locator('[role="dialog"] h2')).toContainText('Scripts of')
  await expect(page.locator('[data-script="main"]')).toHaveCount(1)
  await expect(page.locator('[data-script="instance"]')).toHaveCount(1)

  // the panels are line numbered, the main one holds every line of the file of the fixture (`wc -l` of the CRLF file):
  // the code mirror draws the window of the document, so the count comes from the text, and the first number of the
  // window is the 1 (2026-12-10)
  const mainField = page.locator('[data-script="main"] .cm-content')

  await expect
    .poll(async () => {
      return lineCountOf(await sourceOf(mainField))
    })
    .toBe(2196)

  const firstNumber = await page
    .locator('[data-script="main"] .cm-lineNumbers .cm-gutterElement')
    .evaluateAll((elements) => {
      const first = elements.find((element) => {
        return globalThis.getComputedStyle(element).visibility !== 'hidden'
      })

      return (first?.textContent ?? '').trim()
    })

  expect(firstNumber).toBe('1')

  // the tokens of the language: the commands, the comments, the events, and the sigils of the game's scripts, which the
  // dialog reads as the variables they are (TODO 374). The field colors them with the pieces of the shared editor under
  // its text, so the field keeps its own value and the browser its own undo (2026-12-06, the owner)
  const tokens = await page.evaluate(() => {
    const script = globalThis.document.querySelector('[data-script="main"]')

    function textsOf(kind: string): string[] {
      return [...(script?.querySelectorAll(`.segment-asl-${kind}`) ?? [])].map((piece) => {
        return piece.textContent ?? ''
      })
    }

    return {
      command: textsOf('command'),
      comment: textsOf('comment'),
      event: textsOf('event'),
      variable: textsOf('variable'),
    }
  })

  expect(tokens.command.length).toBeGreaterThan(0)
  expect(tokens.comment.length).toBeGreaterThan(0)
  expect(tokens.event).toContain('INIT')
  expect(tokens.variable).toContain('£voice')
  expect(tokens.variable).toContain('§player_enemy_send')
  // the instance script of the entity is not in the fixture data dir: its panel has no text, the empty panel the dialog
  // shows for a missing file
  await expect
    .poll(async () => {
      return await sourceOf(page.locator('[data-script="instance"] .cm-content'))
    })
    .toBe('')

  // the line the owner reads stays 80 characters wide beside the gutter of the numbers (2026-12-03, the 80+ chars of the
  // main script of a human_base)
  const characters = await page.locator('[data-script="main"] .cm-content').evaluate((field) => {
    const style = getComputedStyle(field)
    const canvas = document.createElement('canvas').getContext('2d')

    if (canvas === null) {
      return 0
    }

    canvas.font = `${style.fontSize} ${style.fontFamily}`

    const charWidth = canvas.measureText('M').width
    const width = field.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)

    return Math.floor(width / charWidth)
  })

  expect(characters).toBeGreaterThanOrEqual(80)

  // the dialog takes the pointer: the lock of the walkable view goes with the open, so the panels take the mouse
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return globalThis.document.pointerLockElement === null
      })
    })
    .toBe(true)
})

test('the crosshair picks the model of an entity, and the list follows', async ({ page, browserName }) => {
  // the pick of the walkable view reads the gesture under the pointer lock: that is chromium only in this suite
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  const rig = await openTheEntity(page)

  // the lock is a click of its own, and chromium moves the pointer into the middle of the locked element with it: the
  // aim of the jump is written again under the lock, so the crosshair stands on the body of the npc
  await lockPointer(page, rig.stage)
  await writePose(page, rig.pose)
  await nextFrames(page, 2)

  // the click of the crosshair reads the model under it: a frame of the view may come after the press, so the click is
  // made again while the row says nothing is picked
  await expect
    .poll(
      async () => {
        await page.mouse.down()
        await page.mouse.up()
        await nextFrames(page, 2)

        return await rig.row.getAttribute('data-selected')
      },
      { timeout: 5000 },
    )
    .toBe('true')
})

test('the camera entity is picked over the light that stands on it', async ({ page, browserName }) => {
  // the pick of the walkable view reads the gesture under the pointer lock: that is chromium only in this suite
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_LAYOUT)

  // the level 10 of the game: the camera_0074 entity of the `system` folder, and light 22 ten units above it. The pose is
  // the one the author stood at when the light ate the entity: the eye is at the place of the camera model, looking along
  // the corridor (TODO 373)
  await page.goto(`${editorUrlForLevel(10)}&position=5562.90,451.59,7791.19&rotation=10.77,304.58,0`)

  const list = page.locator('[data-widget-kind="entity-list"]')
  const stage = page.locator('[data-widget-kind="3d-view"] canvas.stage').first()
  const view = page.locator('[data-widget-kind="3d-view"] [data-entity-models]').first()

  await expect(stage).toBeVisible()

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-entity-models'))
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)

  await list.locator('input[aria-label="Search entities"]').fill('camera_0074')
  await list.locator('input[aria-label="Search entities"]').blur()

  const row = list.locator('[data-entity-index="25"]')

  await expect(row).toHaveCount(1)
  await expect(row).toHaveAttribute('data-selected', 'false')

  // the lock click moves the camera: the aim of the link is written again under the lock, so the crosshair stands on the
  // camera model the way the author left it
  await lockPointer(page, stage)

  const pose = await readPose(page)

  await writePose(page, { ...pose, pitch: '10.77', yaw: '304.58' })
  await nextFrames(page, 3)

  // the light 22 is under the crosshair too: the nearest target wins, and the model of the entity is the nearer one. The
  // press reads the ray of the frame before it, so the test presses again while the row says nothing is picked
  await expect
    .poll(
      async () => {
        await page.mouse.down()
        await page.mouse.up()
        await nextFrames(page, 2)

        return await row.getAttribute('data-selected')
      },
      { timeout: 5000 },
    )
    .toBe('true')
})
