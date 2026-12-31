/**
 * The record types of the face steps.
 */

import type { ArxPolygon, ArxVector3 } from 'arx-convert/types'
import type { FaceUv } from '../../../../../generator/arxMap/uvs.ts'

/**
 * The step that takes faces out of the level.
 */
export type DeleteFacesRecord = {
  readonly version: number
  readonly kind: 'deleteFaces'
  /**
   * The faces the step takes out, by their index in the level.
   *
   * @remarks
   * The indices are the ones of the moment the step was made, and a replay walks the steps in the same order from
   * the same level, so it finds the same faces: that is why the polygons themselves are not in the record (a level
   * of 70 000 polygons would be megabytes, a list of indices is a few hundred bytes).
   */
  readonly faces: readonly number[]
}

/**
 * The step that changes the flags of faces.
 */
export type SetFlagsRecord = {
  readonly version: number
  readonly kind: 'setFlags'
  /**
   * The faces the step changes, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The flags of every face before the step, in the order of {@link SetFlagsRecord.faces}.
   */
  readonly before: readonly number[]
  /**
   * The flags of every face after the step, in the order of {@link SetFlagsRecord.faces}.
   */
  readonly after: readonly number[]
}

/**
 * The step that changes how faces blend with what is behind them.
 *
 * @remarks
 * The blend mode of the game is the `Transparent` bit of the flags and the `transval` of the face together, so the step
 * carries both states of both numbers.
 */
export type SetBlendRecord = {
  readonly version: number
  readonly kind: 'setBlend'
  /**
   * The faces the step changes, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The flags of every face before the step.
   */
  readonly beforeFlags: readonly number[]
  /**
   * The `transval` of every face before the step.
   */
  readonly beforeTransval: readonly number[]
  /**
   * The flags of every face after the step.
   */
  readonly afterFlags: readonly number[]
  /**
   * The `transval` of every face after the step.
   */
  readonly afterTransval: readonly number[]
}

/**
 * The step that permanently splits model faces into their baked tiles.
 *
 * @remarks
 * The preview toggle of the `.rooms` editor is not a step; the first edit of a baked tile makes the split permanent.
 * The step is part of the same composite as that edit: the split runs before the edit and the undo reverts the edit
 * first, then puts the large model faces back.
 */
export type SubdivideFacesRecord = {
  readonly version: number
  readonly kind: 'subdivideFaces'
  /**
   * The model faces that were split, by their index in {@link before}.
   */
  readonly faces: readonly number[]
  /**
   * The model faces of the level before the split.
   */
  readonly before: readonly ArxPolygon[]
  /**
   * The model faces of the level after the split, with the baked tiles in the place of the large faces.
   */
  readonly after: readonly ArxPolygon[]
}

/**
 * The step that merges two triangles into one quad.
 */
export type MergeTrianglesRecord = {
  readonly version: number
  readonly kind: 'mergeTriangles'
  /**
   * The two triangles, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The quad that takes their place.
   */
  readonly polygon: ArxPolygon
}

/**
 * The step that moves the corners of faces on their texture.
 *
 * @remarks
 * A selection of faces that **share** their texture and their uv is edited together (the uv mapper allows it), so the
 * step is a list of faces and one set of corners: the corners of every face are the ones of the record, before and
 * after. A step of one face is the same shape with one index.
 */
export type SetUvRecord = {
  readonly version: number
  readonly kind: 'setUv'
  /**
   * The faces, by their index in the level.
   */
  readonly faces: readonly number[]
  /**
   * The uv of the corners before the step, in the order of the polygon.
   */
  readonly from: readonly FaceUv[]
  /**
   * The uv of the corners after it.
   */
  readonly to: readonly FaceUv[]
}

/**
 * The step that moves the corners of faces by an offset.
 *
 * @remarks
 * The delta is in the coordinates of the level (the game's), so the step replays on the polygons and the meshes follow
 * their own mirrored buffers. The drag writes the model while it runs; the step goes on the stack when the pointer is
 * let go, with the whole offset of the drag (the command applies it once, and the undo takes it back).
 */
export type TranslateFacesRecord = {
  readonly version: number
  readonly kind: 'translateFaces'
  /**
   * The faces the step moves, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The offset the corners take, in the coordinates of the level.
   */
  readonly delta: ArxVector3
}

/**
 * A step that turns faces around a point.
 *
 * @remarks
 * The turn is stored as the axis and the angle of it, the way the game writes a rotation: the step applies it, and the
 * undo applies the same axis with the opposite angle. A turn of more than half a circle is stored as the shorter way
 * around (a quaternion has no memory of the other one), which is what a dragged ring gives anyway.
 */
export type RotateFacesRecord = {
  readonly version: number
  readonly kind: 'rotateFaces'
  /**
   * The faces the step turns, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The point they turn around, in the coordinates of the level.
   */
  readonly pivot: ArxVector3
  /**
   * The axis of the turn, in the coordinates of the level (a unit vector).
   */
  readonly axis: ArxVector3
  /**
   * The angle of the turn, in radians, in the 0..π range of the shortest way of the axis.
   */
  readonly angle: number
}

/**
 * A step that scales faces around a point.
 *
 * @remarks
 * The factors of the scale are stored with the point it scales around: the step applies them, and the undo applies their
 * inverse (a factor is never zero, see `MIN_SCALE_FACTOR` of `ArxMap`), so the record needs no second state.
 */
export type ScaleFacesRecord = {
  readonly version: number
  readonly kind: 'scaleFaces'
  /**
   * The faces the step scales, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The point they scale around, in the coordinates of the level.
   */
  readonly pivot: ArxVector3
  /**
   * How far the corners move along the three axes, around 1.
   */
  readonly scale: ArxVector3
}
