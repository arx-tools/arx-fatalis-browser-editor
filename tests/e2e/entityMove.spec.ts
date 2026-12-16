import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import type { ArxInteractiveObject, ArxVector3 } from 'arx-convert/types'
import JSZip from 'jszip'
import { ArxMap } from '../../src/generator/ArxMap.ts'
import { PLAYER_EYE_HEIGHT } from '../../src/generator/Player.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { accordionValueOf, editorUrlForLevel, nextFrames, seedLayout, waitForLayoutSettled } from './support/editor.ts'

/**
 * The gizmo of an entity: the move and the turn of the model of the DLF, and the step each drag leaves.
 *
 * @remarks
 * The gizmo is the common `TransformControls` of the selection, at the center of the box of the whole selection: one
 * entity stands at the center of its model box, more stand at the middle of the box around their models. Its handles
 * are meshes of the scene and not in the DOM, so the tests read them through the scene seams and project them to the
 * canvas. The jump of the row puts the entity in the middle of the view; the box of a group can stand higher, so the
 * group tests find a point of the ring of the rotate. The place and the angles the
 * drag writes are read from the **export** of the level, the way the entity editor reads the drop: the DLF is what the
 * author takes out of the editor.
 */
const ENTITY_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
} as const

/**
 * The layout of the selection work: the entity list and the Selection Inspector, the two readers of the picks.
 */
const SELECTION_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.selectionInspector },
  ],
} as const

/**
 * The entity the tests drag: a `human_base` of the fixture data dir.
 */
const NPC_ENTITY_INDEX = 1

/**
 * The other `human_base` the tests select beside the first one.
 */
const SECOND_NPC_ENTITY_INDEX = 2

/**
 * The entities the group tests move and turn together.
 */
const MULTI_ENTITY_INDICES = [NPC_ENTITY_INDEX, SECOND_NPC_ENTITY_INDEX] as const

/**
 * The spawn of the player of the level the editor exports: the feet and the yaw.
 */
type SpawnState = {
  /**
   * The feet of the player, in the game's coordinates.
   */
  readonly position: ArxVector3
  /**
   * The way the player faces, in degrees, around the Y axis of the game.
   */
  readonly yaw: number
}

/**
 * A vector of the scene: the place of an object, or a vertex of a geometry.
 */
type GizmoVector = {
  readonly x: number
  readonly y: number
  readonly z: number
  /**
   * Copies the vector, so it can be changed without moving the object.
   *
   * @returns A copy of the vector.
   */
  readonly clone: () => GizmoVector
  /**
   * Reads a vertex of a geometry.
   *
   * @param attribute The position attribute of the geometry.
   * @param index The vertex, by its index in the attribute.
   *
   * @returns The vector at the vertex.
   */
  readonly fromBufferAttribute: (attribute: unknown, index: number) => GizmoVector
  /**
   * Moves the vector through a matrix of the scene.
   *
   * @param matrix The matrix of the object.
   *
   * @returns The vector in the world of the scene.
   */
  readonly applyMatrix4: (matrix: unknown) => GizmoVector
  /**
   * Projects the vector to the normalized device coordinates of the camera.
   *
   * @param camera The camera of the view.
   *
   * @returns The vector in the normalized device coordinates.
   */
  readonly project: (camera: unknown) => GizmoVector
}

/**
 * A layer of the scene the test reads back.
 */
type GizmoObject = {
  readonly name?: string
  readonly type?: string
  /**
   * Whether the object is on the screen.
   */
  readonly visible?: boolean
  readonly parent?: GizmoObject | null
  readonly children?: readonly GizmoObject[]
  /**
   * The place of the object, in the world of the view.
   */
  readonly position: GizmoVector
  /**
   * The turn of the object, when it has one.
   */
  readonly quaternion?: {
    readonly x: number
    readonly y: number
    readonly z: number
    readonly w: number
  }
  readonly matrixWorld?: unknown
  readonly geometry?: {
    readonly attributes: {
      readonly position: unknown
    }
    readonly parameters?: {
      readonly tubularSegments?: number
    }
  }
}

/**
 * The canvas of the view with the seams the test reads it through.
 */
type GizmoCanvas = HTMLCanvasElement & {
  readonly __arxViewScene?: {
    /**
     * Reads a named layer of the scene.
     *
     * @param name The name of the layer.
     *
     * @returns The layer, or `undefined` when the scene has none.
     */
    readonly getObjectByName: (name: string) => GizmoObject | undefined
  }
  readonly __arxViewCamera?: unknown
}

/**
 * Opens level 8 with the entity list filtered to the human bases, and the walkable view.
 *
 * @param page The page to drive.
 *
 * @returns The list and the canvas of the view.
 */
async function openHumanBases(page: Page): Promise<{
  readonly list: ReturnType<Page['locator']>
  readonly view: ReturnType<Page['locator']>
}> {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')
  const view = page.locator('[data-widget-kind="3d-view"] canvas.stage').first()

  await expect(view).toBeVisible()
  await waitForLayoutSettled(page)

  const models = page.locator('[data-widget-kind="3d-view"] [data-entity-models]')

  await expect
    .poll(
      async () => {
        return Number(await models.getAttribute('data-entity-models'))
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)

  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  return { list, view }
}

/**
 * Opens level 8 with the entity list and the Selection Inspector, the two readers of the picks.
 *
 * @param page The page to drive.
 *
 * @returns The list and the inspector of the selection.
 */
async function openSelectionList(page: Page): Promise<{
  readonly inspector: ReturnType<Page['locator']>
  readonly list: ReturnType<Page['locator']>
}> {
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SELECTION_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')
  const inspector = page.locator('[data-widget-kind="selection-inspector"]')

  await expect(list).toBeVisible()
  await expect(inspector).toBeVisible()
  await waitForLayoutSettled(page)

  const search = list.locator('input[aria-label="Search entities"]')

  await expect(search).toBeVisible()
  await search.fill('human_base')
  await expect
    .poll(async () => {
      return await list.locator('[data-entity-index]').count()
    })
    .toBeGreaterThan(0)

  return { inspector, list }
}

/**
 * Opens level 8 with the entity list, jumps to an entity, and gives the pieces of the page.
 *
 * @param page The page to drive.
 *
 * @returns The canvas of the view, the row of the entity, and the two coordinates of the middle of the canvas.
 */
async function openTheEntity(page: Page): Promise<{
  readonly middle: { readonly x: number; readonly y: number }
  readonly row: ReturnType<Page['locator']>
  readonly view: ReturnType<Page['locator']>
}> {
  test.setTimeout(120_000)

  const { list, view } = await openHumanBases(page)
  const row = list.locator(`[data-entity-index="${String(NPC_ENTITY_INDEX)}"]`)

  await expect(row).toHaveCount(1)
  await row.locator('.name').click()
  await expect(row).toHaveAttribute('data-selected', 'true')

  // the jump keeps the angles of the camera and looks at the feet of the entity: the gizmo is near the middle of the view
  await row.locator('.jump').click()
  await nextFrames(page, 3)

  const box = await view.boundingBox()

  if (box === null) {
    throw new Error('the view has no box')
  }

  return {
    middle: { x: (box.x + box.width) / 2, y: (box.y + box.height) / 2 },
    row,
    view,
  }
}

/**
 * Selects two human bases, so the gizmo is the group of both.
 *
 * @param page The page to drive.
 *
 * @returns The list and the canvas of the view.
 */
async function openTwoEntities(page: Page): Promise<{
  readonly list: ReturnType<Page['locator']>
  readonly view: ReturnType<Page['locator']>
}> {
  const { list, view } = await openHumanBases(page)
  const first = list.locator(`[data-entity-index="${String(NPC_ENTITY_INDEX)}"]`)
  const second = list.locator(`[data-entity-index="${String(SECOND_NPC_ENTITY_INDEX)}"]`)

  await expect(first).toHaveCount(1)
  await expect(second).toHaveCount(1)
  await first.locator('.name').click()
  await second.locator('.name').click({ modifiers: ['Shift'] })
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(2)

  // the jump keeps the angles of the camera and looks at one entity: the middle of the box of the two is near it
  await first.locator('.jump').click()
  await nextFrames(page, 3)

  return { list, view }
}

/**
 * Exports the level and reads the archive the editor wrote.
 *
 * @param page The page to drive.
 *
 * @returns The level of the archive, with the places and the angles the editor wrote.
 */
async function exportedMapOf(page: Page): Promise<ArxMap> {
  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  const levelIndex = await dialog.locator('#export-level-index').inputValue()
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

  const levelFolder = `graph/levels/level${levelIndex}`
  const gameFolder = `game/graph/levels/level${levelIndex}`

  return new ArxMap(
    await fileOf(`${levelFolder}/level${levelIndex}.dlf`),
    await fileOf(`${gameFolder}/fast.fts`),
    await fileOf(`${levelFolder}/level${levelIndex}.llf`),
  )
}

/**
 * Selects an entity and the spawn of the player, so the gizmo is the group of both.
 *
 * @param page The page to drive.
 *
 * @returns The list and the canvas of the view.
 */
async function openEntityAndSpawn(page: Page): Promise<{
  readonly list: ReturnType<Page['locator']>
  readonly view: ReturnType<Page['locator']>
}> {
  const { list, view } = await openHumanBases(page)

  await expect(page.locator('[data-widget-kind="3d-view"] [data-player-model]')).toHaveAttribute(
    'data-player-model',
    'true',
  )

  const row = list.locator(`[data-entity-index="${String(NPC_ENTITY_INDEX)}"]`)

  await expect(row).toHaveCount(1)
  await row.locator('.name').click()

  // the player is folded away at the start; open its row before the Shift picks it beside the entity
  const playerSection = list.locator('.AccordionRow', { hasText: 'Player' }).first()

  await playerSection.locator('.head').click()

  const player = list.locator('.player-row')

  await expect(player).toBeVisible()
  await player.locator('.name').click({ modifiers: ['Shift'] })
  await expect(player).toHaveAttribute('data-selected', 'true')
  await expect(row).toHaveAttribute('data-selected', 'true')

  // the jump keeps the angles of the camera and looks at the entity: the middle of the box of the group is near it
  await row.locator('.jump').click()
  await nextFrames(page, 3)

  return { list, view }
}

/**
 * Reads an entity of the level the editor exports.
 *
 * @param page The page to drive.
 * @param index The entity, by its index in the DLF.
 *
 * @returns The entity of the file, with the place and the angles the editor wrote.
 */
async function exportedEntityOf(page: Page, index: number): Promise<ArxInteractiveObject> {
  const map = await exportedMapOf(page)
  const entity = map.entities[index]

  if (entity === undefined) {
    throw new TypeError(`the level has no entity ${String(index)}`)
  }

  return entity
}

/**
 * Reads a group of entities of the level the editor exports, with one export.
 *
 * @param page The page to drive.
 * @param indices The entities, by their indices in the DLF.
 *
 * @returns The entities of the file, in the order of the indices.
 */
async function exportedEntitiesOf(page: Page, indices: readonly number[]): Promise<readonly ArxInteractiveObject[]> {
  const map = await exportedMapOf(page)

  return indices.map((index) => {
    const entity = map.entities[index]

    if (entity === undefined) {
      throw new TypeError(`the level has no entity ${String(index)}`)
    }

    return entity
  })
}

/**
 * Reads a group of entities and the spawn of the player from one export.
 *
 * @param page The page to drive.
 * @param indices The entities, by their indices in the DLF.
 *
 * @returns The entities of the file and the spawn of the player, with the feet at the spawn.
 */
async function exportedStateOf(
  page: Page,
  indices: readonly number[],
): Promise<{ readonly entities: readonly ArxInteractiveObject[]; readonly spawn: SpawnState }> {
  const map = await exportedMapOf(page)
  const entities = indices.map((index) => {
    const entity = map.entities[index]

    if (entity === undefined) {
      throw new TypeError(`the level has no entity ${String(index)}`)
    }

    return entity
  })
  const { position, orientation } = map.player

  return {
    entities,
    spawn: {
      position: { x: position.x, y: position.y + PLAYER_EYE_HEIGHT, z: position.z },
      yaw: orientation.b,
    },
  }
}

/**
 * Reads the entity gizmo from the scene of the view.
 *
 * @param view The canvas of the view.
 *
 * @returns The center of the box of the selection in the game's coordinates, and whether the box is drawn.
 */
async function selectionBoxStateOf(
  view: ReturnType<Page['locator']>,
): Promise<{ readonly center: ArxVector3; readonly visible: boolean }> {
  const state = await view.evaluate((node) => {
    const canvas = node as GizmoCanvas
    const scene = canvas.__arxViewScene
    const proxy = scene?.getObjectByName('selection-gizmo-proxy')
    const box = scene?.getObjectByName('selection-gizmo-box')

    if (proxy === undefined) {
      return undefined
    }

    return {
      center: { x: proxy.position.x, y: proxy.position.y, z: proxy.position.z },
      visible: box?.visible === true,
    }
  })

  if (state === undefined) {
    throw new TypeError('the view has no entity gizmo')
  }

  // the place of the proxy is in the scene, where the two first axes of the game are mirrored
  return { center: { x: -state.center.x, y: -state.center.y, z: state.center.z }, visible: state.visible }
}

/**
 * Reads the screen place of the center of the selection box of the entity gizmo.
 *
 * @param view The canvas of the view.
 *
 * @returns The place of the gizmo on the page, in the coordinates of the pointer.
 */
async function selectionBoxPointOf(
  view: ReturnType<Page['locator']>,
): Promise<{ readonly x: number; readonly y: number }> {
  const box = await view.boundingBox()

  if (box === null) {
    throw new Error('the view has no box')
  }

  const point = await view.evaluate((node) => {
    const canvas = node as GizmoCanvas
    const proxy = canvas.__arxViewScene?.getObjectByName('selection-gizmo-proxy')

    if (proxy === undefined) {
      return undefined
    }

    const projected = proxy.position.clone().project(canvas.__arxViewCamera)

    return {
      x: (projected.x + 1) * canvas.clientWidth * 0.5,
      y: (1 - projected.y) * canvas.clientHeight * 0.5,
    }
  })

  if (point === undefined) {
    throw new TypeError('the view has no entity gizmo')
  }

  return { x: box.x + point.x, y: box.y + point.y }
}

/**
 * Reads the turn of the proxy of the selection gizmo.
 *
 * @param view The canvas of the view.
 *
 * @returns The quaternion of the proxy.
 */
async function gizmoQuaternionOf(view: ReturnType<Page['locator']>): Promise<{
  readonly x: number
  readonly y: number
  readonly z: number
  readonly w: number
}> {
  const quaternion = await view.evaluate((node) => {
    const canvas = node as GizmoCanvas
    const found = canvas.__arxViewScene?.getObjectByName('selection-gizmo-proxy')?.quaternion

    if (found === undefined) {
      return undefined
    }

    return { w: found.w, x: found.x, y: found.y, z: found.z }
  })

  if (quaternion === undefined) {
    throw new TypeError('the view has no selection gizmo')
  }

  return quaternion
}

/**
 * Finds a point on the visible green ring of the rotate gizmo, and the tangent there.
 *
 * @remarks
 * The ring is a mesh of the helper of `TransformControls`, so the test reads it through the scene. The box of a group
 * can stand higher than the feet of the entities, where a fixed offset of the canvas does not hit the ring; a point of
 * the ring itself and the direction of its vertices give a drag that the ring catches. The green Y ring turns the group
 * around the vertical.
 *
 * @param view The canvas of the view.
 *
 * @returns The place of the ring on the page, and the unit tangent of the ring there.
 *
 * @throws When the view has no box, no rotate ring, or no tangent to the ring.
 */
async function rotateRingDragOf(view: ReturnType<Page['locator']>): Promise<{
  readonly point: { readonly x: number; readonly y: number }
  readonly tangent: { readonly x: number; readonly y: number }
}> {
  const box = await view.boundingBox()

  if (box === null) {
    throw new Error('the view has no box')
  }

  const ring = await view.evaluate((node) => {
    const canvas = node as GizmoCanvas
    const helper = canvas.__arxViewScene?.getObjectByName('selection-gizmo-helper')
    const camera = canvas.__arxViewCamera

    if (helper === undefined || camera === undefined) {
      return undefined
    }

    /**
     * Tells whether an object and its ancestors are visible.
     *
     * @param object The object to test.
     *
     * @returns True when the object is drawn.
     */
    function isVisible(object: GizmoObject): boolean {
      let current: GizmoObject | null | undefined = object

      while (current !== null && current !== undefined) {
        if (current.visible === false) {
          return false
        }

        current = current.parent
      }

      return true
    }

    /**
     * Finds the visible mesh of the Y ring of the rotate gizmo.
     *
     * @param object The object to look into.
     *
     * @returns The mesh of the ring, or `undefined` when the tree has none.
     */
    function findYRing(object: GizmoObject): GizmoObject | undefined {
      if (object.type === 'Mesh' && object.name === 'Y' && isVisible(object)) {
        return object
      }

      for (const child of object.children ?? []) {
        const found = findYRing(child)

        if (found !== undefined) {
          return found
        }
      }

      return undefined
    }

    const mesh = findYRing(helper)
    const geometry = mesh?.geometry
    const position = geometry?.attributes.position
    const tubularSegments = geometry?.parameters?.tubularSegments
    const matrixWorld = mesh?.matrixWorld

    if (mesh === undefined || position === undefined || tubularSegments === undefined || matrixWorld === undefined) {
      return undefined
    }

    let bestIndex: number | undefined
    let bestX = Number.NEGATIVE_INFINITY

    // the first row of the torus is the outer edge of the ring; the i index walks around it
    for (let index = 0; index < tubularSegments; index = index + 1) {
      const projected = mesh.position
        .clone()
        .fromBufferAttribute(position, index)
        .applyMatrix4(matrixWorld)
        .project(camera)

      if (projected.x > bestX) {
        bestX = projected.x
        bestIndex = index
      }
    }

    if (bestIndex === undefined) {
      return undefined
    }

    const start = mesh.position
      .clone()
      .fromBufferAttribute(position, bestIndex)
      .applyMatrix4(matrixWorld)
      .project(camera)
    const next = mesh.position
      .clone()
      .fromBufferAttribute(position, bestIndex + 1)
      .applyMatrix4(matrixWorld)
      .project(camera)

    return {
      point: { x: (start.x + 1) * canvas.clientWidth * 0.5, y: (1 - start.y) * canvas.clientHeight * 0.5 },
      tangent: { x: (next.x - start.x) * canvas.clientWidth, y: (start.y - next.y) * canvas.clientHeight },
    }
  })

  if (ring === undefined) {
    throw new TypeError('the view has no rotate ring')
  }

  const length = Math.hypot(ring.tangent.x, ring.tangent.y)

  if (length === 0) {
    throw new TypeError('the rotate ring has no tangent')
  }

  return {
    point: { x: box.x + ring.point.x, y: box.y + ring.point.y },
    tangent: { x: ring.tangent.x / length, y: ring.tangent.y / length },
  }
}

/**
 * Reads the names of the visible meshes of the helper of the entity gizmo.
 *
 * @remarks
 * The rotate gizmo draws one mesh for each ring: the X, the Y, the Z and the yellow E ring of the screen. The helper
 * hides the rings its mode does not use, so the names say which turn the gizmo offers.
 *
 * @param view The canvas of the view.
 *
 * @returns The names of the visible meshes, sorted.
 */
async function visibleGizmoMeshesOf(view: ReturnType<Page['locator']>): Promise<string[]> {
  return await view.evaluate((node) => {
    const canvas = node as GizmoCanvas
    const helper = canvas.__arxViewScene?.getObjectByName('selection-gizmo-helper')

    if (helper === undefined) {
      return []
    }

    /**
     * Tells whether an object and its ancestors are visible.
     *
     * @param object The object to test.
     *
     * @returns True when the object is drawn.
     */
    function isVisible(object: GizmoObject): boolean {
      let current: GizmoObject | null | undefined = object

      while (current !== null && current !== undefined) {
        if (current.visible === false) {
          return false
        }

        current = current.parent
      }

      return true
    }

    const names: string[] = []

    /**
     * Walks the tree of the helper and collects the names of the visible meshes.
     *
     * @param object The object to walk.
     */
    function walk(object: GizmoObject): void {
      if (object.type === 'Mesh' && object.name !== undefined && isVisible(object)) {
        names.push(object.name)
      }

      for (const child of object.children ?? []) {
        walk(child)
      }
    }

    walk(helper)

    return names.toSorted()
  })
}

/**
 * Reads the distance between two places of the level.
 *
 * @param one The first place.
 * @param other The second place.
 *
 * @returns The distance of the two.
 */
function distanceOf(one: ArxVector3, other: ArxVector3): number {
  return Math.hypot(one.x - other.x, one.y - other.y, one.z - other.z)
}

/**
 * Reads the turn of a yaw, in degrees, taking the shorter way around the circle.
 *
 * @param before The yaw before the turn.
 * @param after The yaw after the turn.
 *
 * @returns The turn between the two.
 */
function yawDeltaOf(before: number, after: number): number {
  return ((after - before + 540) % 360) - 180
}

/**
 * Reads the two entities of the group tests.
 *
 * @param entities The entities of the export.
 *
 * @returns The first two.
 *
 * @throws When the export has fewer than two entities.
 */
function pairOf(entities: readonly ArxInteractiveObject[]): readonly [ArxInteractiveObject, ArxInteractiveObject] {
  const one = entities[0]
  const two = entities[1]

  if (one === undefined || two === undefined) {
    throw new TypeError('the export has fewer than two entities')
  }

  return [one, two]
}

test('the gizmo moves the entity, and the undo takes it back', async ({ page }) => {
  const { view } = await openTheEntity(page)
  const before = await exportedEntityOf(page, NPC_ENTITY_INDEX)
  const point = await selectionBoxPointOf(view)

  // the red arrow of the gizmo, from the middle of the entity to the right
  await page.mouse.move(point.x + 20, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 80, point.y, { steps: 10 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  expect(after.position).not.toEqual(before.position)

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  expect(back.position).toEqual(before.position)
  expect(back.orientation).toEqual(before.orientation)
})

test('the gizmo turns the entity, and the undo takes it back', async ({ page }) => {
  const { view } = await openTheEntity(page)
  const before = await exportedEntityOf(page, NPC_ENTITY_INDEX)
  const point = await selectionBoxPointOf(view)

  await page.evaluate(() => {
    globalThis.document.addEventListener('pointermove', (event) => {
      console.log('PM', event.clientX, event.clientY, event.buttons, globalThis.document.pointerLockElement !== null)
    })
  })

  // the second edit mode: the rings of the rotate are at the middle of the entity
  await page.keyboard.press('2')
  await nextFrames(page, 2)

  // the green ring turns the model around the vertical axis: a drag along it, outward from the right edge
  await page.mouse.move(point.x + 70, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 140, point.y, { steps: 10 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  // the free turn is a real one, and not the normalization of the angles of the export (the `b` of the fixture is -90,
  // which the export writes as 270 even when nothing turned, 2026-12-06)
  const delta = ((after.orientation.b - before.orientation.b + 540) % 360) - 180

  expect(Math.abs(delta)).toBeGreaterThan(0)

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  expect(back.position).toEqual(before.position)
  expect(back.orientation).toEqual(before.orientation)
})

test('the Shift key steps the turned entity by 45 degrees', async ({ page }) => {
  const { view } = await openTheEntity(page)
  const before = await exportedEntityOf(page, NPC_ENTITY_INDEX)
  const point = await selectionBoxPointOf(view)

  // the second edit mode: the rings of the rotate are at the middle of the entity
  await page.keyboard.press('2')
  await nextFrames(page, 2)

  // Shift takes the rings to the coarse step (2026-12-06, the owner): a drag along the ring is a quarter of the turn,
  // and without the key the same drag stays free (the test of the free turn is above)
  await page.keyboard.down('Shift')
  await nextFrames(page, 2)

  await page.mouse.move(point.x + 70, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 140, point.y, { steps: 10 })
  await page.mouse.up()

  await page.keyboard.up('Shift')
  await nextFrames(page, 2)

  const after = await exportedEntityOf(page, NPC_ENTITY_INDEX)

  // the vertical turn is the `b` of the orientation: a turn of the ring is a whole number of the coarse step
  const delta = ((after.orientation.b - before.orientation.b + 540) % 360) - 180
  const steps = delta / 45

  expect(Math.abs(delta)).toBeGreaterThan(0)
  expect(Math.abs(steps - Math.round(steps))).toBeLessThan(0.01)
})

test('the gizmo moves every selected entity, with one undo and redo for the group', async ({ page }) => {
  test.setTimeout(180_000)

  const { list, view } = await openTwoEntities(page)
  const before = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)
  const box = await selectionBoxStateOf(view)

  // the box of the group is drawn, not only the outline of the entities
  expect(box.visible).toBe(true)

  const point = await selectionBoxPointOf(view)

  // the red arrow of the gizmo of the group, from the middle of the box to the right
  await page.mouse.move(point.x + 20, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 80, point.y, { steps: 10 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)
  let delta: ArxVector3 | undefined

  for (const [at, entity] of after.entries()) {
    const was = before[at]

    if (was === undefined) {
      throw new TypeError(`the export has no entity ${String(at)}`)
    }

    expect(entity.position).not.toEqual(was.position)
    expect(entity.orientation).toEqual(was.orientation)

    const step = {
      x: entity.position.x - was.position.x,
      y: entity.position.y - was.position.y,
      z: entity.position.z - was.position.z,
    }

    if (delta === undefined) {
      delta = step
    } else {
      expect(step.x).toBeCloseTo(delta.x, 5)
      expect(step.y).toBeCloseTo(delta.y, 5)
      expect(step.z).toBeCloseTo(delta.z, 5)
    }
  }

  if (delta === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  expect(Math.hypot(delta.x, delta.y, delta.z)).toBeGreaterThan(0)

  // the box of the group and the list keep the selection, and the center of the box follows the places
  const afterBox = await selectionBoxStateOf(view)

  expect(afterBox.visible).toBe(true)
  expect(afterBox.center.x - box.center.x).toBeCloseTo(delta.x, 3)
  expect(afterBox.center.y - box.center.y).toBeCloseTo(delta.y, 3)
  expect(afterBox.center.z - box.center.z).toBeCloseTo(delta.z, 3)
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(2)

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)

  expect(
    back.map((entity) => {
      return entity.position
    }),
  ).toEqual(
    before.map((entity) => {
      return entity.position
    }),
  )
  expect(
    back.map((entity) => {
      return entity.orientation
    }),
  ).toEqual(
    before.map((entity) => {
      return entity.orientation
    }),
  )

  await page.keyboard.press('ControlOrMeta+Shift+z')
  await nextFrames(page, 2)

  const redone = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)

  expect(
    redone.map((entity) => {
      return entity.position
    }),
  ).toEqual(
    after.map((entity) => {
      return entity.position
    }),
  )
  expect(
    redone.map((entity) => {
      return entity.orientation
    }),
  ).toEqual(
    after.map((entity) => {
      return entity.orientation
    }),
  )

  // one entity left: the box stays, now around the one entity
  await list.locator(`[data-entity-index="${String(SECOND_NPC_ENTITY_INDEX)}"] .name`).click()
  await nextFrames(page, 2)

  const single = await selectionBoxStateOf(view)

  expect(single.visible).toBe(true)
})

test('the gizmo turns every selected entity around the center of the box, with one undo and redo for the group', async ({
  page,
}) => {
  test.setTimeout(180_000)

  const { list, view } = await openTwoEntities(page)
  const before = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)
  const box = await selectionBoxStateOf(view)
  const [beforeOne, beforeTwo] = pairOf(before)

  expect(box.visible).toBe(true)
  // the center is the middle of the box of the group, not the place of either entity
  expect(distanceOf(box.center, beforeOne.position)).toBeGreaterThan(0)
  expect(distanceOf(box.center, beforeTwo.position)).toBeGreaterThan(0)

  await page.keyboard.press('2')
  await nextFrames(page, 2)

  // the green ring turns the group around the vertical axis: a point of the ring, and a drag along it
  const ring = await rotateRingDragOf(view)
  const step = { x: ring.tangent.x * 30, y: ring.tangent.y * 30 }
  const target = { x: ring.point.x + step.x, y: ring.point.y + step.y }

  await page.mouse.move(ring.point.x, ring.point.y)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 10 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)
  const [afterOne, afterTwo] = pairOf(after)
  let yawDelta: number | undefined

  for (const [at, entity] of after.entries()) {
    const was = before[at]

    if (was === undefined) {
      throw new TypeError(`the export has no entity ${String(at)}`)
    }

    expect(entity.orientation).not.toEqual(was.orientation)

    const delta = yawDeltaOf(was.orientation.b, entity.orientation.b)

    if (yawDelta === undefined) {
      yawDelta = delta
    } else {
      expect(delta).toBeCloseTo(yawDelta, 3)
    }

    // the place of the entity turned around the center of the box: the distance from it stays
    expect(Math.abs(distanceOf(entity.position, box.center) - distanceOf(was.position, box.center))).toBeLessThan(0.01)
  }

  if (yawDelta === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  expect(Math.abs(yawDelta)).toBeGreaterThan(0)
  // the group keeps its shape
  expect(
    Math.abs(distanceOf(afterOne.position, afterTwo.position) - distanceOf(beforeOne.position, beforeTwo.position)),
  ).toBeLessThan(0.01)

  // the box and the list keep the selection after the turn
  const turnedBox = await selectionBoxStateOf(view)

  expect(turnedBox.visible).toBe(true)
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(2)

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)

  expect(
    back.map((entity) => {
      return entity.position
    }),
  ).toEqual(
    before.map((entity) => {
      return entity.position
    }),
  )
  expect(
    back.map((entity) => {
      return entity.orientation
    }),
  ).toEqual(
    before.map((entity) => {
      return entity.orientation
    }),
  )

  await page.keyboard.press('ControlOrMeta+Shift+z')
  await nextFrames(page, 2)

  const redone = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)

  expect(
    redone.map((entity) => {
      return entity.position
    }),
  ).toEqual(
    after.map((entity) => {
      return entity.position
    }),
  )
  expect(
    redone.map((entity) => {
      return entity.orientation
    }),
  ).toEqual(
    after.map((entity) => {
      return entity.orientation
    }),
  )
})

test('a turn that goes out and comes back in one drag leaves every entity where it was', async ({ page }) => {
  test.setTimeout(180_000)

  const { view } = await openTwoEntities(page)
  const before = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)

  await page.keyboard.press('2')
  await nextFrames(page, 2)

  // the turn of one drag works, and the undo takes it back (the gesture of the owner's report)
  const ring = await rotateRingDragOf(view)
  const step = { x: ring.tangent.x * 80, y: ring.tangent.y * 80 }

  await page.mouse.move(ring.point.x, ring.point.y)
  await page.mouse.down()
  await page.mouse.move(ring.point.x + step.x, ring.point.y + step.y, { steps: 10 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const turned = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)

  expect(
    turned.map((entity) => {
      return entity.orientation
    }),
  ).not.toEqual(
    before.map((entity) => {
      return entity.orientation
    }),
  )

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const afterUndo = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)

  expect(
    afterUndo.map((entity) => {
      return entity.orientation
    }),
  ).toEqual(
    before.map((entity) => {
      return entity.orientation
    }),
  )

  // one gesture that turns out and comes back to the press leaves the entities where they started: on the way back
  // the total turn is the identity, and every kind has to follow it instead of keeping the turn of the frame before
  const again = await rotateRingDragOf(view)
  const out = { x: again.tangent.x * 80, y: again.tangent.y * 80 }
  const beforeQuaternion = await gizmoQuaternionOf(view)

  await page.mouse.move(again.point.x, again.point.y)
  await page.mouse.down()
  await page.mouse.move(again.point.x + out.x, again.point.y + out.y, { steps: 10 })

  const midQuaternion = await gizmoQuaternionOf(view)

  expect(midQuaternion).not.toEqual(beforeQuaternion)

  // Shift snaps the turn of the drag to the 45 degree step, so coming back to the press lands on the start pose
  await page.keyboard.down('Shift')
  await page.mouse.move(again.point.x, again.point.y, { steps: 10 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await nextFrames(page, 2)

  const after = await exportedEntitiesOf(page, MULTI_ENTITY_INDICES)

  expect(
    after.map((entity) => {
      return entity.position
    }),
  ).toEqual(
    before.map((entity) => {
      return entity.position
    }),
  )
  expect(
    after.map((entity) => {
      return entity.orientation
    }),
  ).toEqual(
    before.map((entity) => {
      return entity.orientation
    }),
  )
})

test('the gizmo moves the selected entity and the spawn together, with one undo and redo', async ({ page }) => {
  test.setTimeout(180_000)

  const { list, view } = await openEntityAndSpawn(page)
  const before = await exportedStateOf(page, [NPC_ENTITY_INDEX])
  const beforeEntity = before.entities.at(0)
  const box = await selectionBoxStateOf(view)

  if (beforeEntity === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  await expect
    .poll(async () => {
      const state = await selectionBoxStateOf(view)

      return state.visible
    })
    .toBe(true)
  expect(box.visible).toBe(true)

  const point = await selectionBoxPointOf(view)

  // the red arrow of the gizmo of the group, from the middle of the box to the right
  await page.mouse.move(point.x + 20, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 80, point.y, { steps: 10 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await exportedStateOf(page, [NPC_ENTITY_INDEX])
  const afterEntity = after.entities.at(0)

  if (afterEntity === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  // both moved, and the angles stayed: the spawn does not pitch or roll, and a move does not turn
  expect(afterEntity.position).not.toEqual(beforeEntity.position)
  expect(afterEntity.orientation).toEqual(beforeEntity.orientation)
  expect(after.spawn.position).not.toEqual(before.spawn.position)
  expect(after.spawn.yaw).toEqual(before.spawn.yaw)

  const entityDelta = {
    x: afterEntity.position.x - beforeEntity.position.x,
    y: afterEntity.position.y - beforeEntity.position.y,
    z: afterEntity.position.z - beforeEntity.position.z,
  }
  const spawnDelta = {
    x: after.spawn.position.x - before.spawn.position.x,
    y: after.spawn.position.y - before.spawn.position.y,
    z: after.spawn.position.z - before.spawn.position.z,
  }

  expect(spawnDelta.x).toBeCloseTo(entityDelta.x, 4)
  expect(spawnDelta.y).toBeCloseTo(entityDelta.y, 4)
  expect(spawnDelta.z).toBeCloseTo(entityDelta.z, 4)

  // the box of the group and the list keep the selection, and the center of the box follows the places
  const afterBox = await selectionBoxStateOf(view)

  expect(afterBox.visible).toBe(true)
  expect(afterBox.center.x - box.center.x).toBeCloseTo(entityDelta.x, 3)
  expect(afterBox.center.y - box.center.y).toBeCloseTo(entityDelta.y, 3)
  expect(afterBox.center.z - box.center.z).toBeCloseTo(entityDelta.z, 3)
  await expect(list.locator('.player-row')).toHaveAttribute('data-selected', 'true')
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(1)

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await exportedStateOf(page, [NPC_ENTITY_INDEX])
  const backEntity = back.entities.at(0)

  if (backEntity === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  expect(backEntity.position).toEqual(beforeEntity.position)
  expect(backEntity.orientation).toEqual(beforeEntity.orientation)
  expect(back.spawn.position).toEqual(before.spawn.position)
  expect(back.spawn.yaw).toEqual(before.spawn.yaw)

  await page.keyboard.press('ControlOrMeta+Shift+z')
  await nextFrames(page, 2)

  const redone = await exportedStateOf(page, [NPC_ENTITY_INDEX])
  const redoneEntity = redone.entities.at(0)

  if (redoneEntity === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  expect(redoneEntity.position).toEqual(afterEntity.position)
  expect(redoneEntity.orientation).toEqual(afterEntity.orientation)
  expect(redone.spawn.position).toEqual(after.spawn.position)
  expect(redone.spawn.yaw).toEqual(after.spawn.yaw)
})

test('the gizmo turns the selected entity and the spawn around the box center, on the Y axis only', async ({
  page,
}) => {
  test.setTimeout(180_000)

  const { list, view } = await openEntityAndSpawn(page)
  const before = await exportedStateOf(page, [NPC_ENTITY_INDEX])
  const beforeEntity = before.entities.at(0)
  const box = await selectionBoxStateOf(view)

  if (beforeEntity === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  await expect
    .poll(async () => {
      const state = await selectionBoxStateOf(view)

      return state.visible
    })
    .toBe(true)
  expect(box.visible).toBe(true)

  await page.keyboard.press('2')
  await nextFrames(page, 2)

  // the player has no pitch nor roll: the rotate offers the green Y ring only
  expect(await visibleGizmoMeshesOf(view)).toEqual(['Y'])

  const ring = await rotateRingDragOf(view)
  const step = { x: ring.tangent.x * 30, y: ring.tangent.y * 30 }
  const target = { x: ring.point.x + step.x, y: ring.point.y + step.y }

  await page.mouse.move(ring.point.x, ring.point.y)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 10 })
  await page.mouse.up()
  await nextFrames(page, 2)

  const after = await exportedStateOf(page, [NPC_ENTITY_INDEX])
  const afterEntity = after.entities.at(0)

  if (afterEntity === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  const entityYawDelta = yawDeltaOf(beforeEntity.orientation.b, afterEntity.orientation.b)
  const spawnYawDelta = yawDeltaOf(before.spawn.yaw, after.spawn.yaw)

  expect(Math.abs(entityYawDelta)).toBeGreaterThan(0)
  expect(spawnYawDelta).toBeCloseTo(entityYawDelta, 3)

  // the places turn around the center of the box, and the vertical stays
  expect(
    Math.abs(distanceOf(afterEntity.position, box.center) - distanceOf(beforeEntity.position, box.center)),
  ).toBeLessThan(0.01)
  expect(
    Math.abs(distanceOf(after.spawn.position, box.center) - distanceOf(before.spawn.position, box.center)),
  ).toBeLessThan(0.01)
  expect(afterEntity.position.y).toBeCloseTo(beforeEntity.position.y, 4)
  expect(after.spawn.position.y).toBeCloseTo(before.spawn.position.y, 4)
  expect(afterEntity.position).not.toEqual(beforeEntity.position)
  expect(after.spawn.position).not.toEqual(before.spawn.position)

  // the box and the list keep the selection after the turn
  const turnedBox = await selectionBoxStateOf(view)

  expect(turnedBox.visible).toBe(true)
  await expect(list.locator('.player-row')).toHaveAttribute('data-selected', 'true')
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(1)

  await page.keyboard.press('ControlOrMeta+z')
  await nextFrames(page, 2)

  const back = await exportedStateOf(page, [NPC_ENTITY_INDEX])
  const backEntity = back.entities.at(0)

  if (backEntity === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  expect(backEntity.position).toEqual(beforeEntity.position)
  expect(backEntity.orientation).toEqual(beforeEntity.orientation)
  expect(back.spawn.position).toEqual(before.spawn.position)
  expect(back.spawn.yaw).toEqual(before.spawn.yaw)

  await page.keyboard.press('ControlOrMeta+Shift+z')
  await nextFrames(page, 2)

  const redone = await exportedStateOf(page, [NPC_ENTITY_INDEX])
  const redoneEntity = redone.entities.at(0)

  if (redoneEntity === undefined) {
    throw new TypeError('the export has no entity of the group')
  }

  expect(redoneEntity.position).toEqual(afterEntity.position)
  expect(redoneEntity.orientation).toEqual(afterEntity.orientation)
  expect(redone.spawn.position).toEqual(after.spawn.position)
  expect(redone.spawn.yaw).toEqual(after.spawn.yaw)
})

test('the list and the Selection Inspector keep the spawn beside the entities', async ({ page }) => {
  test.setTimeout(120_000)

  const { inspector, list } = await openSelectionList(page)
  const row = list.locator(`[data-entity-index="${String(NPC_ENTITY_INDEX)}"]`)

  await row.locator('.name').click()

  // the player is folded away at the start; the Shift adds it to the entity
  const playerSection = list.locator('.AccordionRow', { hasText: 'Player' }).first()

  await playerSection.locator('.head').click()

  const player = list.locator('.player-row')

  await player.locator('.name').click({ modifiers: ['Shift'] })
  await expect(player).toHaveAttribute('data-selected', 'true')
  await expect(row).toHaveAttribute('data-selected', 'true')
  expect(await accordionValueOf(page, WIDGET_KINDS.selectionInspector, 'Entities')).toBe('2')

  // the spawn is a group under Entities, with the Player heading and the spawn as its row
  const entities = inspector.locator('.AccordionRow', { hasText: 'Entities' })

  await expect(entities.locator('.content')).toContainText('Player')
  await expect(entities.locator('.content')).toContainText('spawn')
  expect(await inspector.locator('.AccordionRow > .head .label').allTextContents()).toEqual([
    'Textures',
    'Lights',
    'Entities',
    'Face Indices',
  ])

  // Ctrl takes the spawn out and leaves the entity
  await player.locator('.name').click({ modifiers: ['Control'] })
  await expect(player).toHaveAttribute('data-selected', 'false')
  await expect(row).toHaveAttribute('data-selected', 'true')
  expect(await accordionValueOf(page, WIDGET_KINDS.selectionInspector, 'Entities')).toBe('1')
  await expect(entities.locator('.content')).not.toContainText('spawn')

  // Shift adds it back, and a plain click on the player replaces the selection with the spawn
  await player.locator('.name').click({ modifiers: ['Shift'] })
  await expect(player).toHaveAttribute('data-selected', 'true')
  await player.locator('.name').click()
  await expect(player).toHaveAttribute('data-selected', 'true')
  await expect(row).toHaveAttribute('data-selected', 'false')
  expect(await accordionValueOf(page, WIDGET_KINDS.selectionInspector, 'Entities')).toBe('1')
  await expect(entities.locator('.content')).toContainText('spawn')

  // the second plain click lets the spawn go
  await player.locator('.name').click()
  await expect(player).toHaveAttribute('data-selected', 'false')
  expect(await accordionValueOf(page, WIDGET_KINDS.selectionInspector, 'Entities')).toBe('0')
})
