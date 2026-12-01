import type { OrthographicCamera } from 'three'
import { fogRadiusOf } from '../shared/fogOverlay.ts'
import type { FogMark } from './fixedViewLevel.ts'

/**
 * The blue of a fog on the overlay of a fixed view.
 *
 * @remarks
 * The walkable view draws the fogs in the blue of the game's debug lines (`fogOverlay.ts`), and the fixed view keeps that
 * blue: the color of a fog is the business of the level, the mark is a read of it (2026-12-01, the owner).
 */
export const FOG_MARK_STROKE = '#0000ff'

/**
 * The fill of a fog on the overlay of a fixed view.
 *
 * @remarks
 * The same share of the inside as the fill of a zone (0.22, see `zoneOverlay.ts`): the mark is a read of the volume and
 * not a surface of the level, so the mesh under it has to stay readable (2026-12-01, the owner).
 */
export const FOG_MARK_FILL = 'rgba(0, 0, 255, 0.22)'

/**
 * The width of the outline of a fog, in pixels.
 */
export const FOG_MARK_LINE_WIDTH = 1.5

/**
 * A circle of a fog on the overlay of a fixed view, in the pixels of the canvas.
 */
export type FogCircle = {
  /**
   * The horizontal place of the center, in pixels from the left of the canvas.
   */
  readonly x: number
  /**
   * The vertical place of the center, in pixels from the top of the canvas.
   */
  readonly y: number
  /**
   * The radius, in pixels.
   */
  readonly radius: number
}

/**
 * What the circles of a view read.
 */
export type FogCircleOptions = {
  /**
   * The fogs of the level, with the place of each in the space of the meshes.
   */
  readonly marks: readonly FogMark[]
  /**
   * The camera of the view, which projects the places into the canvas.
   */
  readonly camera: OrthographicCamera
  /**
   * The width of the canvas, in pixels.
   */
  readonly width: number
  /**
   * The height of the canvas, in pixels.
   */
  readonly height: number
}

/**
 * How many pixels a unit of the level takes in a fixed view.
 *
 * @remarks
 * A fixed view is **orthographic**: the whole level is on one scale, whatever the depth of a point, so one number is
 * enough for the radius of a fog. The frame of the camera is the box of the level and the zoom shrinks the visible part
 * of it, so the scale is the pixels of the canvas over the visible height in world units.
 *
 * @param camera The camera of the view.
 * @param height The height of the canvas, in pixels.
 *
 * @returns The pixels of a unit, or zero while the canvas or the camera has no size.
 */
export function pixelScaleOf(camera: OrthographicCamera, height: number): number {
  if (height <= 0) {
    return 0
  }

  const visibleHeight = (camera.top - camera.bottom) / camera.zoom

  if (visibleHeight <= 0) {
    return 0
  }

  return height / visibleHeight
}

/**
 * Projects the fogs of a level into the circles of a fixed view.
 *
 * @remarks
 * A fog of the game is a sphere, and a sphere is a circle from every direction. The fixed views used to draw the
 * latitude rings of it, and a top view reads those rings edge-on, as a row of lines (2026-12-01, the owner). A circle
 * that faces the camera is the plan of the volume instead: the center is projected like the dot of a light, and the
 * radius is the `size` of the fog at the scale of the view.
 *
 * The overlay of the view is 2D, so the circle goes **over** the dots of the lights: a fog covers the lights of its
 * volume, and its translucent fill leaves a dot readable under it.
 *
 * @param options The fogs of the level and the camera of the view.
 *
 * @returns The circles, in the pixels of the canvas, in the order of the level.
 */
export function fogCirclesOf(options: FogCircleOptions): readonly FogCircle[] {
  const scale = pixelScaleOf(options.camera, options.height)
  const circles: FogCircle[] = []

  for (const mark of options.marks) {
    const point = mark.position.clone().project(options.camera)

    // a fog behind the camera has no place on the canvas: the projection mirrors it to the front
    if (Math.abs(point.z) > 1) {
      continue
    }

    circles.push({
      x: ((point.x + 1) / 2) * options.width,
      y: ((1 - point.y) / 2) * options.height,
      radius: fogRadiusOf(mark.fog) * scale,
    })
  }

  return circles
}
