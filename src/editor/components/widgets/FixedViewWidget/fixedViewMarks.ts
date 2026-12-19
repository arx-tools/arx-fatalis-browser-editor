import type { OrthographicCamera } from 'three'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { isScriptPreviewOn, scriptPreview } from '../../../modules/roomsDsl/scriptPreview.ts'
import { isEntitiesVisible, isFogsVisible, isLightsVisible } from '../shared/levelDisplay.ts'
import { DISABLED_MARKER_GRAY, DISABLED_MARKER_OPACITY, isLightDisabled, isLightMuted } from '../shared/lightMarkers.ts'
import type { ViewScene } from '../shared/viewScene.ts'
import { FOG_MARK_FILL, FOG_MARK_LINE_WIDTH, FOG_MARK_STROKE, fogCirclesOf } from './fogMarks.ts'
import type { FixedViewLevel } from './fixedViewLevel.ts'

/**
 * The canvas of the marks of a fixed view, with the view, the size and the level of it.
 */
type MarksCanvas = {
  /**
   * The 2D context of the overlay.
   */
  readonly context: CanvasRenderingContext2D
  /**
   * The view whose camera projects the marks.
   */
  readonly target: ViewScene<OrthographicCamera>
  /**
   * The width of the canvas, in pixels.
   */
  readonly width: number
  /**
   * The height of the canvas, in pixels.
   */
  readonly height: number
  /**
   * The level whose marks are drawn.
   */
  readonly level: FixedViewLevel | undefined
}

/**
 * The color of the dot of a light, in the fixed views.
 *
 * @remarks
 * One color for every light: the plan of the level says where the lights are, and the shape and the color of a light
 * are the business of the walkable view and of the Light Inspector (2026-11-19, the owner).
 */
const LIGHT_DOT_COLOR = '#ffd54a'

/**
 * The radius of a dot of a light, in pixels.
 */
const LIGHT_DOT_RADIUS = 1.5

/**
 * The lilac of the mark of the lines of the caret of the `.rooms` editor.
 *
 * @remarks
 * The same lilac the walkable view fills the faces with (`scriptPreviewOverlay`), so the ring of a light and the fill of
 * the box of a line of the source read as one mark (2026-12-08, the owner).
 */
const SCRIPT_PREVIEW_COLOR = '#d295e4'

/**
 * The color of the dot of an entity, in the fixed views.
 *
 * @remarks
 * The yellow is the light and the blue is the fog on the plan: the entity takes a red of its own, so the three reads of
 * the level are apart at a glance (2026-12-01, the owner).
 */
const ENTITY_DOT_COLOR = '#ff4a4a'

/**
 * The radius of a dot of an entity, in pixels.
 */
const ENTITY_DOT_RADIUS = 1.5

/**
 * Draws the dots of the entities into the overlay, or nothing while their switch is off.
 *
 * @remarks
 * A fixed view has no models of the entities: the dot says where an entity stands, at the place of the DLF (the feet of
 * the model, not its middle), so the plan reads like the map of the level (2026-12-01, the owner). The dots go **under**
 * the dots of the lights: an entity and a light at the same place are two reads, and the smaller mark wins.
 *
 * @param canvas The canvas of the marks: the context, the view, the size and the level.
 */
function drawEntityDots(canvas: MarksCanvas): void {
  const { context, target, width, height, level } = canvas

  if (!isEntitiesVisible.value) {
    return
  }

  const map = levelStore.map.value
  const halfWidth = width / 2
  const halfHeight = height / 2

  context.fillStyle = ENTITY_DOT_COLOR

  for (const mark of level?.entityMarks() ?? []) {
    if (map?.isHiddenEntity(mark.entity) === true) {
      continue
    }

    const point = mark.position.clone().project(target.camera)

    if (Math.abs(point.z) > 1) {
      continue
    }

    const x = Math.round((point.x + 1) * halfWidth)
    const y = Math.round((1 - point.y) * halfHeight)

    if (x < 0 || y < 0 || x >= width || y >= height) {
      continue
    }

    context.beginPath()
    context.arc(x, y, ENTITY_DOT_RADIUS, 0, Math.PI * 2)
    context.fill()
  }
}

/**
 * Draws the dots of the lights into the overlay, or nothing while their switch is off.
 *
 * @remarks
 * A dot is a small **circle**: the square of the first round read as a pixel of the map at some zooms (2026-11-19, the
 * owner). A light of a switched off layer is not drawn at all: its gray dot was unreadable on the gray faces of the plan,
 * and the author reads the layers that are on (2026-12-01, the owner). A static light of a profile with a light of its
 * own keeps a gray, half transparent dot: it is in the level, and the author has to find it.
 *
 * @param canvas The canvas of the marks: the context, the view, the size and the level.
 */
function drawLightDots(canvas: MarksCanvas): void {
  const { context, target, width, height, level } = canvas

  if (!isLightsVisible.value) {
    return
  }

  const map = levelStore.map.value
  const halfWidth = width / 2
  const halfHeight = height / 2

  let previewLights = new Set<number>()

  if (isScriptPreviewOn.value) {
    previewLights = new Set(scriptPreview.value.lights)
  }

  for (const [index, mark] of (level?.lightMarks() ?? []).entries()) {
    if (map?.isHiddenLight(mark.light) === true) {
      continue
    }

    const point = mark.position.clone().project(target.camera)

    if (Math.abs(point.z) > 1) {
      continue
    }

    const x = Math.round((point.x + 1) * halfWidth)
    const y = Math.round((1 - point.y) * halfHeight)

    if (x < 0 || y < 0 || x >= width || y >= height) {
      continue
    }

    // a light of a switched off layer is not on the plan: the dot of the layer that is off would say the opposite
    if (isLightDisabled(mark.light)) {
      continue
    }

    // a static light of a profile with a light of its own is not lit there: its dot stays, half transparent, so the
    // author finds it and can turn it into a semi-dynamic one (2026-11-23, the owner)
    let color = LIGHT_DOT_COLOR
    let alpha = 1

    if (isLightMuted(mark.light)) {
      color = DISABLED_MARKER_GRAY
      alpha = DISABLED_MARKER_OPACITY
    }

    context.globalAlpha = alpha
    context.fillStyle = color
    context.beginPath()
    context.arc(x, y, LIGHT_DOT_RADIUS, 0, Math.PI * 2)
    context.fill()

    // the light of a `with light` line of the caret of the `.rooms` editor takes the ring of the mark (TODO 426)
    if (previewLights.has(index)) {
      context.globalAlpha = 1
      context.strokeStyle = SCRIPT_PREVIEW_COLOR
      context.lineWidth = 2
      context.beginPath()
      context.arc(x, y, LIGHT_DOT_RADIUS + 3, 0, Math.PI * 2)
      context.stroke()
    }
  }

  context.globalAlpha = 1
}

/**
 * Draws a circle of the fogs of the level into the overlay, or nothing while their switch is off.
 *
 * @remarks
 * A circle faces the camera, so the plan of the volume is the same in a top view and in a front one (2026-12-01, the
 * owner). It is drawn **after** the dots of the lights: the fog is over them in the overlay, and its translucent fill
 * leaves the dots readable under it.
 *
 * @param canvas The canvas of the marks: the context, the view and the level.
 */
function drawFogCircles(canvas: MarksCanvas): void {
  const { context, target, level } = canvas

  if (!isFogsVisible.value) {
    return
  }

  const stage = target.renderer.domElement
  const circles = fogCirclesOf({
    marks: level?.fogMarks() ?? [],
    camera: target.camera,
    width: stage.clientWidth,
    height: stage.clientHeight,
  })

  context.strokeStyle = FOG_MARK_STROKE
  context.fillStyle = FOG_MARK_FILL
  context.lineWidth = FOG_MARK_LINE_WIDTH

  for (const circle of circles) {
    context.beginPath()
    context.arc(circle.x, circle.y, circle.radius, 0, Math.PI * 2)
    context.fill()
    context.stroke()
  }
}

/**
 * Draws the marks of the level over the scene: the dots of the entities, the dots of the lights and the circles of the
 * fogs.
 *
 * @remarks
 * The marks are reads of the level on a 2D canvas above the scene, so they stay a pixel wide at every zoom of the view.
 * The order is the size of the marks: the entities under the lights, and the fog over both.
 * The frame is redrawn on every change of a switch, and the canvas is cleared first: a mark that is switched off leaves
 * nothing behind.
 *
 * @param target The view whose camera projects the marks.
 * @param overlay The canvas of the marks, or `null` before the view is built.
 * @param level The level whose marks are drawn.
 */
export function drawFixedViewMarks(
  target: ViewScene<OrthographicCamera>,
  overlay: HTMLCanvasElement | null,
  level: FixedViewLevel | undefined,
): void {
  if (overlay === null) {
    return
  }

  const stage = target.renderer.domElement
  const width = stage.clientWidth
  const height = stage.clientHeight

  if (overlay.width !== width || overlay.height !== height) {
    overlay.width = width
    overlay.height = height
  }

  const context = overlay.getContext('2d')

  if (context === null) {
    return
  }

  context.clearRect(0, 0, overlay.width, overlay.height)

  const canvas = { context, target, width, height, level }

  drawEntityDots(canvas)
  drawLightDots(canvas)
  drawFogCircles(canvas)
}
