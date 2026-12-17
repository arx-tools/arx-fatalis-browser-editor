import { expect, test, type Page } from '@playwright/test'
import { testLayout } from '../support/layouts.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import {
  type CameraPoseFields,
  clickCrosshair,
  editorUrl,
  editorUrlForLevel,
  gizmoArrowPoint,
  layoutWithSelectionInspector,
  lockPointer,
  nextFrames,
  readPose,
  renameKinds,
  seedLayout,
  selectionCount,
  waitForLevel,
  waitForLayoutSettled,
  writePose,
} from './support/editor.ts'

/**
 * The common gizmo of the selection: one handle and one box around every kind that is selected.
 *
 * @remarks
 * The box and the pivot stand at the center of the box of the whole selection, while the handle and its arrows follow
 * the camera on a point of the selection. The test selects an entity of the entity list and a light of the Light
 * Inspector, checks the one helper and the one box, moves both with one drag, and checks that one undo takes both back.
 * It runs in both browsers: no pointer lock is needed, the jump of the entity puts the selection in the middle of the
 * view.
 */
const MIXED_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [
        { kind: 'auto', ratio: 1 },
        { kind: 'auto', ratio: 1 },
      ],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.entityList },
        { type: 'widget', kind: WIDGET_KINDS.lightInspector },
      ],
    },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
} as const

/**
 * The layout of the face and the entity: the entity list on the left, the view in the middle and the selection
 * inspector on the right, where the test reads the faces.
 */
const FACE_ENTITY_LAYOUT = renameKinds(testLayout, {
  [WIDGET_KINDS.groupInspector]: WIDGET_KINDS.entityList,
})

/**
 * The entity and the light of the test: a human base and a light close to it in level 8.
 */
const ENTITY_INDEX = 1
const LIGHT_INDEX = 10

/**
 * A point of the world of the view.
 */
type ScenePoint = {
  readonly x: number
  readonly y: number
  readonly z: number
}

/**
 * A node of the scene the test reads back.
 */
type SceneNode = {
  readonly name?: string
  readonly visible?: boolean
  readonly children?: readonly SceneNode[]
  readonly userData?: {
    readonly entityIndex?: unknown
    readonly lightIndex?: unknown
  }
  readonly position: ScenePoint
  readonly scale: ScenePoint
}

/**
 * The part of the scene the test reads.
 */
type SceneLike = {
  readonly traverse: (visitor: (node: SceneNode) => void) => void
  readonly getObjectByName: (name: string) => SceneNode | undefined
}

/**
 * The canvas of the walkable view, with the scene seam the tests read.
 */
type ViewCanvasLike = HTMLCanvasElement & {
  readonly __arxViewScene?: SceneLike
}

/**
 * What the scene of the view says about the selection.
 */
type SelectionState = {
  readonly helpers: number
  readonly boxes: number
  readonly boxVisible: boolean
  readonly center: ScenePoint
  readonly size: ScenePoint
  readonly entity: ScenePoint
  readonly light: ScenePoint
}

/**
 * Reads the selection state of the view: the helpers and the boxes of the scene, the box, the entity and the light.
 *
 * @param view The canvas of the walkable view.
 *
 * @returns What the scene of the view holds of the selection.
 */
async function selectionStateOf(view: ReturnType<Page['locator']>): Promise<SelectionState> {
  const state = await view.evaluate(
    (node, indices) => {
      const canvas = node as ViewCanvasLike
      const scene = canvas.__arxViewScene

      if (scene === undefined) {
        return undefined
      }

      let helpers = 0
      let boxes = 0

      scene.traverse((object) => {
        if (object.name === 'selection-gizmo-helper') {
          helpers = helpers + 1
        } else if (object.name === 'selection-gizmo-box') {
          boxes = boxes + 1
        }
      })

      const proxy = scene.getObjectByName('selection-gizmo-proxy')
      const box = scene.getObjectByName('selection-gizmo-box')
      const models = scene.getObjectByName('entity-models')
      const markers = scene.getObjectByName('light-markers')
      const model = models?.children?.find((child) => {
        return child.userData?.entityIndex === indices.entityIndex
      })
      const marker = markers?.children?.find((child) => {
        return child.userData?.lightIndex === indices.lightIndex
      })

      if (proxy === undefined || box === undefined || model === undefined || marker === undefined) {
        return undefined
      }

      return {
        boxVisible: box.visible === true,
        boxes,
        center: box.position,
        entity: model.position,
        helpers,
        light: marker.position,
        size: box.scale,
      }
    },
    { entityIndex: ENTITY_INDEX, lightIndex: LIGHT_INDEX },
  )

  if (state === undefined) {
    throw new TypeError('the view has no selection of an entity and a light')
  }

  return state
}

/**
 * Tells whether a point stands inside the box of the selection.
 *
 * @param point The point in the world of the view.
 * @param state The state of the selection.
 *
 * @returns True when the point is inside the box.
 */
function isInsideBoxOf(point: ScenePoint, state: SelectionState): boolean {
  const halfX = state.size.x / 2
  const halfY = state.size.y / 2
  const halfZ = state.size.z / 2

  return (
    Math.abs(point.x - state.center.x) <= halfX + 1e-6 &&
    Math.abs(point.y - state.center.y) <= halfY + 1e-6 &&
    Math.abs(point.z - state.center.z) <= halfZ + 1e-6
  )
}

/**
 * A node of the scene the tests read back with its place and its size.
 */
type GizmoNodeLike = {
  readonly position: {
    readonly x: number
    readonly y: number
    readonly z: number
    readonly clone: () => {
      readonly project: (camera: unknown) => { readonly x: number; readonly y: number; readonly z: number }
    }
  }
  readonly scale: ScenePoint
  readonly visible?: boolean
}

/**
 * The canvas of the walkable view, with the scene and camera seams the gizmo tests read.
 */
type GizmoCanvasLike = HTMLCanvasElement & {
  readonly __arxViewScene?: {
    readonly getObjectByName: (name: string) => GizmoNodeLike | undefined
  }
  readonly __arxViewCamera?: unknown
}

/**
 * What the scene says about the handle and the box of the selection.
 */
type GizmoState = {
  readonly box: ScenePoint
  readonly handle: ScenePoint
  readonly helperVisible: boolean
  readonly projected: ScenePoint
  readonly size: ScenePoint
}

/**
 * Reads the handle, the box and the helper of the selection gizmo.
 *
 * @param view The canvas of the walkable view.
 *
 * @returns The state of the gizmo: the handle and its projection, the center and the size of the box, and whether the
 * helper of it is drawn.
 */
async function gizmoStateOf(view: ReturnType<Page['locator']>): Promise<GizmoState> {
  const state = await view.evaluate((node) => {
    const canvas = node as GizmoCanvasLike
    const scene = canvas.__arxViewScene
    const camera = canvas.__arxViewCamera
    const proxy = scene?.getObjectByName('selection-gizmo-proxy')
    const box = scene?.getObjectByName('selection-gizmo-box')
    const helper = scene?.getObjectByName('selection-gizmo-helper')

    if (proxy === undefined || box === undefined || helper === undefined || camera === undefined) {
      return undefined
    }

    return {
      box: box.position,
      handle: proxy.position,
      helperVisible: helper.visible === true,
      projected: proxy.position.clone().project(camera),
      size: box.scale,
    }
  })

  if (state === undefined) {
    throw new TypeError('the view has no selection gizmo')
  }

  return state
}

test('one common gizmo and one box move an entity and a light together', async ({ page }) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, MIXED_LAYOUT)
  await page.goto(editorUrlForLevel(8))
  await waitForLayoutSettled(page)

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()
  const entities = page.locator('[data-widget-kind="entity-list"]')
  const lights = page.locator('[data-widget-kind="light-inspector"]')

  await expect(view).toBeVisible()
  await expect
    .poll(
      async () => {
        return Number(
          await page.locator('[data-widget-kind="3d-view"] [data-entity-models]').getAttribute('data-entity-models'),
        )
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)

  // the entity of the list, and the light of the Light Inspector, with Shift adding the light
  await entities.locator('input[aria-label="Search entities"]').fill('human_base')

  const entity = entities.locator(`[data-entity-index="${String(ENTITY_INDEX)}"]`)

  await expect(entity).toHaveCount(1)
  await entity.locator('.name').click()
  await expect(entity).toHaveAttribute('data-selected', 'true')

  await lights.locator('input[type="search"]').fill(`#${String(LIGHT_INDEX)}`)

  const lightIndex = page.locator('.index', { hasText: new RegExp(`^light ${String(LIGHT_INDEX)}$`, 'u') })
  const light = lights.locator('.light').filter({ has: lightIndex })

  await expect(light).toHaveCount(1)
  await light.click({ modifiers: ['Shift'] })
  await expect(light).toHaveClass(/is-selected/u)
  await expect(entity).toHaveAttribute('data-selected', 'true')

  // the jump puts the entity in the middle of the view, and the light stands beside it
  await entity.locator('.jump').click()
  await nextFrames(page, 3)

  const before = await selectionStateOf(view)
  const handle = await gizmoStateOf(view)

  // exactly one helper and one box of the selection, and the box holds both kinds
  expect(before.helpers).toBe(1)
  expect(before.boxes).toBe(1)
  expect(before.boxVisible).toBe(true)
  expect(isInsideBoxOf(before.entity, before)).toBe(true)
  expect(isInsideBoxOf(before.light, before)).toBe(true)
  // the handle stands on the surface of the box under the crosshair, not on one of its corners
  expect(Math.abs(handle.projected.x)).toBeLessThan(0.05)
  expect(Math.abs(handle.projected.y)).toBeLessThan(0.05)

  const arrow = await gizmoArrowPoint(view)

  await page.mouse.move(arrow.x, arrow.y)
  await page.mouse.down()
  await page.mouse.move(arrow.x, arrow.y - 80, { steps: 8 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await selectionStateOf(view)

  // the common drag moves the entity, the light and the box by the same offset
  const entityDelta = {
    x: after.entity.x - before.entity.x,
    y: after.entity.y - before.entity.y,
    z: after.entity.z - before.entity.z,
  }
  const lightDelta = {
    x: after.light.x - before.light.x,
    y: after.light.y - before.light.y,
    z: after.light.z - before.light.z,
  }

  expect(Math.hypot(entityDelta.x, entityDelta.y, entityDelta.z)).toBeGreaterThan(0)
  expect(lightDelta.x).toBeCloseTo(entityDelta.x, 3)
  expect(lightDelta.y).toBeCloseTo(entityDelta.y, 3)
  expect(lightDelta.z).toBeCloseTo(entityDelta.z, 3)
  expect(after.center.x - before.center.x).toBeCloseTo(entityDelta.x, 3)
  expect(after.center.y - before.center.y).toBeCloseTo(entityDelta.y, 3)
  expect(after.center.z - before.center.z).toBeCloseTo(entityDelta.z, 3)

  // the selection stays whole, and one undo puts both kinds back
  await expect(light).toHaveClass(/is-selected/u)
  await expect(entity).toHaveAttribute('data-selected', 'true')

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await selectionStateOf(view)

  expect(back.entity.x).toBeCloseTo(before.entity.x, 3)
  expect(back.entity.y).toBeCloseTo(before.entity.y, 3)
  expect(back.entity.z).toBeCloseTo(before.entity.z, 3)
  expect(back.light.x).toBeCloseTo(before.light.x, 3)
  expect(back.light.y).toBeCloseTo(before.light.y, 3)
  expect(back.light.z).toBeCloseTo(before.light.z, 3)
})

test('a face and an entity move together with the common gizmo, and one undo takes both back', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, FACE_ENTITY_LAYOUT)
  await page.goto(editorUrl())

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  const spawn = await readPose(page)

  await lockPointer(page, view)
  await writePose(page, spawn)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  // the click of the row is a click of the widget, so the pointer lock goes first
  await page.evaluate(() => {
    globalThis.document.exitPointerLock()
  })
  await page.waitForTimeout(500)

  const entities = page.locator('[data-widget-kind="entity-list"]')

  await entities.locator('input[aria-label="Search entities"]').fill('human_base')

  const entity = entities.locator(`[data-entity-index="${String(ENTITY_INDEX)}"]`)

  await expect(entity).toHaveCount(1)
  await entity.locator('.name').click({ modifiers: ['Shift'] })
  await expect(entity).toHaveAttribute('data-selected', 'true')
  expect(await selectionCount(page)).toBe(1)

  // the jump of the entity puts the selection in the middle of the view
  await entity.locator('.jump').click()
  await nextFrames(page, 3)

  await expect
    .poll(async () => {
      return Number(
        await page.locator('[data-widget-kind="3d-view"] [data-entity-models]').getAttribute('data-entity-models'),
      )
    })
    .toBeGreaterThan(0)

  const before = await selectionStateOf(view)

  expect(before.helpers).toBe(1)
  expect(before.boxes).toBe(1)
  expect(before.boxVisible).toBe(true)
  expect(isInsideBoxOf(before.entity, before)).toBe(true)

  const arrow = await gizmoArrowPoint(view)

  await page.mouse.move(arrow.x, arrow.y)
  await page.mouse.down()
  await page.mouse.move(arrow.x, arrow.y - 80, { steps: 8 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await selectionStateOf(view)
  const entityDelta = {
    x: after.entity.x - before.entity.x,
    y: after.entity.y - before.entity.y,
    z: after.entity.z - before.entity.z,
  }

  expect(Math.hypot(entityDelta.x, entityDelta.y, entityDelta.z)).toBeGreaterThan(0)
  // the box of the face and the entity moves by the same offset as the entity: the face moved with it
  expect(after.center.x - before.center.x).toBeCloseTo(entityDelta.x, 3)
  expect(after.center.y - before.center.y).toBeCloseTo(entityDelta.y, 3)
  expect(after.center.z - before.center.z).toBeCloseTo(entityDelta.z, 3)
  expect(await selectionCount(page)).toBe(1)
  await expect(entity).toHaveAttribute('data-selected', 'true')

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await selectionStateOf(view)

  expect(back.entity.x).toBeCloseTo(before.entity.x, 3)
  expect(back.entity.y).toBeCloseTo(before.entity.y, 3)
  expect(back.entity.z).toBeCloseTo(before.entity.z, 3)
  expect(back.center.x).toBeCloseTo(before.center.x, 3)
  expect(back.center.y).toBeCloseTo(before.center.y, 3)
  expect(back.center.z).toBeCloseTo(before.center.z, 3)
})

/**
 * Opens the editor and selects the face under the crosshair of the spawn.
 *
 * @param page The page of the test.
 *
 * @returns The canvas of the walkable view and the camera pose of the selection.
 */
async function selectFaceAtCrosshair(
  page: Page,
): Promise<{ readonly pose: CameraPoseFields; readonly view: ReturnType<Page['locator']> }> {
  await seedLayout(page, layoutWithSelectionInspector())
  await page.goto(editorUrl())

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  const spawn = await readPose(page)

  await lockPointer(page, view)
  await writePose(page, spawn)
  await clickCrosshair(view)

  await expect
    .poll(async () => {
      return await selectionCount(page)
    })
    .toBe(1)

  await page.evaluate(() => {
    globalThis.document.exitPointerLock()
  })
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return globalThis.document.pointerLockElement === null
      })
    })
    .toBe(true)

  return { pose: await readPose(page), view }
}

test('the handle follows the camera while the box and the pivot stay on the selection', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  const { pose, view } = await selectFaceAtCrosshair(page)
  const before = await gizmoStateOf(view)

  // the click of the face stood under the crosshair, so the handle stands in the middle of the view
  expect(before.helperVisible).toBe(true)
  expect(Math.abs(before.projected.x)).toBeLessThan(0.05)
  expect(Math.abs(before.projected.y)).toBeLessThan(0.05)

  // turn the camera: the handle reads a new point of the selection, the box and the pivot stay
  const yaw = ((Number(pose.yaw) + 12) % 360).toFixed(2)

  await writePose(page, { ...pose, yaw })

  await expect
    .poll(async () => {
      const state = await gizmoStateOf(view)

      return Math.hypot(
        state.handle.x - before.handle.x,
        state.handle.y - before.handle.y,
        state.handle.z - before.handle.z,
      )
    })
    .toBeGreaterThan(0.001)

  const after = await gizmoStateOf(view)

  expect(after.helperVisible).toBe(true)
  expect(after.box.x).toBeCloseTo(before.box.x, 3)
  expect(after.box.y).toBeCloseTo(before.box.y, 3)
  expect(after.box.z).toBeCloseTo(before.box.z, 3)
  expect(after.size.x).toBeCloseTo(before.size.x, 3)
  expect(after.size.y).toBeCloseTo(before.size.y, 3)
  expect(after.size.z).toBeCloseTo(before.size.z, 3)
})

test('the handle slides to the margin of the view when the selection is behind the camera', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  const { pose, view } = await selectFaceAtCrosshair(page)
  const before = await gizmoStateOf(view)

  // look the other way: the selected face has no point on the view, and the handle waits on the margin of it
  const yaw = ((Number(pose.yaw) + 180) % 360).toFixed(2)

  await writePose(page, { ...pose, yaw })

  await expect
    .poll(async () => {
      const state = await gizmoStateOf(view)

      return Math.abs(state.projected.x) <= 0.56 && Math.abs(state.projected.y) <= 0.56 && state.projected.z <= 1
    })
    .toBe(true)

  const after = await gizmoStateOf(view)

  // the handle is still drawn, and it left the place it had over the face; the box stayed on the selection
  expect(after.helperVisible).toBe(true)
  expect(
    Math.hypot(after.handle.x - before.handle.x, after.handle.y - before.handle.y, after.handle.z - before.handle.z),
  ).toBeGreaterThan(0.001)
  expect(after.box.x).toBeCloseTo(before.box.x, 3)
  expect(after.box.y).toBeCloseTo(before.box.y, 3)
  expect(after.box.z).toBeCloseTo(before.box.z, 3)
})
