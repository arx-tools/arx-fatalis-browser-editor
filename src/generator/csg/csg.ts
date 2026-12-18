import type { ArxPolygon } from 'arx-convert/types'
import {
  ADDITION,
  DIFFERENCE,
  Evaluator,
  INTERSECTION,
  SUBTRACTION,
  type Brush,
  type CSGOperation,
} from 'three-bvh-csg/src/index.js'
import { brushOf, CSG_ATTRIBUTES, disposeBrush } from './brush.ts'
import { polygonsOf, type QuadMerge } from './polygonize.ts'
import { isClosedVolume, signedVolumeOf } from './volume.ts'

/**
 * What a CSG operation does with the two volumes.
 *
 * @remarks
 * A `union` keeps the volume of both and drops the faces inside the other one (the two overlapping rooms of a `cursor
 * move` become one room); a `subtract` keeps the first volume without the second one (a door, a window or a room cut
 * out of another); an `intersect` keeps the part both share; an `exclusion` keeps the parts only one of them has, so
 * the overlap is dropped too.
 */
export type CsgOperation = 'union' | 'subtract' | 'intersect' | 'exclusion'

/**
 * The options of a CSG operation.
 */
export type CsgOptions = {
  /**
   * Which faces of the **second** volume the result keeps.
   *
   * @remarks
   * The cut of a `.rooms` room subtracts a box whose top and bottom are the floor and the ceiling of the room: they are
   * not a surface of the level, so the builder asks the CSG to leave them out. The face is still a part of the brush (a
   * closed volume is what the library needs), and the polygonizer drops its triangles from the result.
   */
  readonly operandKeep?: (polygon: ArxPolygon) => boolean
  /**
   * Which faces of the **volumes** the union keeps.
   *
   * @remarks
   * The rooms of a `.rooms` source are closed for the CSG with the faces their definition leaves out (the missing
   * texture), and those faces are not a surface of the level: the union drops them from its result (2026-12-08, the
   * closed brush of an open room). A face the predicate gives `false` for is still a part of the brush (the volume has to
   * be closed), and its triangles are left out of the result.
   */
  readonly keepOf?: (polygon: ArxPolygon) => boolean
  /**
   * How the two halves of a face are put back together.
   *
   * @remarks
   * The default keeps any flat, convex pair, which is what a level of the game holds. The `.rooms` builder asks for
   * `axis-aligned`: a pair of triangles from two different tiles makes a diamond, and the grid of a room would read as
   * rhombuses in the wireframe (2026-12-07, the owner).
   *
   * @default 'any'
   */
  readonly quadMerge?: QuadMerge
}

/**
 * The operation of the library every {@link CsgOperation} stands for.
 */
const OPERATION_OF: Record<CsgOperation, CSGOperation> = {
  union: ADDITION,
  subtract: SUBTRACTION,
  intersect: INTERSECTION,
  exclusion: DIFFERENCE,
}

/**
 * An evaluator of the library with the two options of this module set.
 *
 * @remarks
 * `useCDTClipping` is the clip of the library that triangulates a face with the edges of the intersection, so two
 * neighbouring faces are cut at the **same** points: the legacy clip cuts a face into triangles that end in the middle
 * of the edge of another one (a T-junction), and the crack between them is a hole the game may draw and the closed
 * volume check sees. The option arrived in `three-bvh-csg` 0.0.18, and the type declarations of the package do not name
 * it yet.
 */
type ClippingEvaluator = Evaluator & {
  /**
   * Whether the clip triangulates a face with the edges of the intersection.
   */
  useCDTClipping: boolean
}

/**
 * Builds the evaluator of an operation.
 *
 * @returns The evaluator, with the attributes and the clip the module uses.
 */
function evaluatorOf(): ClippingEvaluator {
  const evaluator = new Evaluator() as ClippingEvaluator

  evaluator.attributes = [...CSG_ATTRIBUTES]
  evaluator.useGroups = false
  evaluator.useCDTClipping = true

  return evaluator
}

/**
 * The error of a CSG operation that can not run.
 *
 * @remarks
 * The operation needs two closed volumes with the same side: a selection that is a single face, a wall with a missing
 * side, an edge that more than two faces meet on, or two volumes that look the other way around can not be a solid. The
 * error says which one of them failed, so the editor can tell the author what to select instead of dropping the step.
 */
export class CsgError extends Error {
  /**
   * Builds the error of an operation.
   *
   * @param message Why the operation can not run.
   * @param options The error the library threw, when there is one.
   */
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'CsgError'
  }
}

/**
 * Reads the side a closed set of faces looks at.
 *
 * @remarks
 * The signed volume is positive for the outward-facing solid the library wants and negative for the inward-facing one
 * the `.rooms` builder stores. A set of faces that is not closed has no side: the operation would build a half-edge
 * structure with holes, so it is refused here, before the library sees it.
 *
 * @param polygons The faces of the volume.
 * @param role What the volume is in the operation, for the message of the error.
 *
 * @returns True when the faces look inward.
 *
 * @throws When the faces do not make a closed volume.
 */
function inwardOf(polygons: readonly ArxPolygon[], role: string): boolean {
  if (!isClosedVolume(polygons)) {
    throw new CsgError(
      `The ${role} of the CSG is not a closed volume: every edge of it has to meet exactly one other face.`,
    )
  }

  const volume = signedVolumeOf(polygons)

  if (volume === 0) {
    throw new CsgError(`The ${role} of the CSG has no volume: its faces do not enclose a solid.`)
  }

  return volume < 0
}

/**
 * Reads the message of an error the library threw.
 *
 * @param error The error to read.
 *
 * @returns The message of the error, or a note when it was not an `Error`.
 */
function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return 'unknown error'
}

/**
 * Runs one operation of the library and gives the geometry of its result.
 *
 * @remarks
 * The evaluator is made for the operation: it copies the attributes of {@link CSG_ATTRIBUTES} through the cut, so a
 * piece of a face keeps its texture, room, flags and opacity, and it puts every face of the result in one material group
 * (`useGroups: false`), because the texture of an Arx face travels in its attributes and not in a material.
 *
 * @param target The brush of the first volume.
 * @param operand The brush of the second volume.
 * @param operation The operation to run.
 *
 * @returns The geometry of the result, with the attributes of the two brushes.
 *
 * @throws When the library can not run the operation.
 */
function evaluateOf(target: Brush, operand: Brush, operation: CsgOperation): Brush {
  const evaluator = evaluatorOf()

  try {
    return evaluator.evaluate(target, operand, OPERATION_OF[operation])
  } catch (error) {
    throw new CsgError(`The CSG operation could not run: ${messageOf(error)}.`, {
      cause: error,
    })
  }
}

/**
 * Runs a CSG operation on two closed volumes of a level.
 *
 * @remarks
 * The two volumes are read the way the game stores them (a face looks at the side the game draws it from), and the
 * result keeps that side: the walls of a room are drawn from the inside, so a union of two rooms gives walls the same
 * way. Both volumes have to look at the same side, or the operation has no meaning: the library works with solids, and
 * a solid and a hole are not two solids.
 *
 * The result is the faces of the game: the triangles of the library are joined back into quads where they make one, and
 * a degenerate sliver is dropped. The faces carry the texture, the room, the flags and the opacity of the face they
 * were cut from, and the uv of a corner is interpolated along the cut, so a tile keeps its place on the wall.
 *
 * @param target The faces of the first volume.
 * @param operand The faces of the second volume.
 * @param operation What to do with the two volumes.
 * @param options Which faces of the second volume the result keeps.
 *
 * @returns The faces of the result.
 *
 * @throws When a volume is not closed, the two look at different sides, or the library fails.
 */
export function csgOf(
  target: readonly ArxPolygon[],
  operand: readonly ArxPolygon[],
  operation: CsgOperation,
  options: CsgOptions = {},
): ArxPolygon[] {
  const targetInward = inwardOf(target, 'first volume')
  const operandInward = inwardOf(operand, 'second volume')

  if (targetInward !== operandInward) {
    throw new CsgError('The two volumes of the CSG look at different sides: both have to be a solid.')
  }

  const targetBrush = brushOf(target)
  const operandBrush = brushOf(operand, { keep: options.operandKeep })
  let result: Brush | undefined

  try {
    result = evaluateOf(targetBrush, operandBrush, operation)

    return polygonsOf(result.geometry, targetInward, { quadMerge: options.quadMerge })
  } finally {
    disposeBrush(targetBrush)
    disposeBrush(operandBrush)

    if (result !== undefined) {
      disposeBrush(result)
    }
  }
}

/**
 * Merges the brushes of a round of the union by pairs.
 *
 * @remarks
 * The rounds halve the count until one brush is left: the two halves of a level meet in one operation and not on a mesh
 * that already holds every room before it, which is what a chain of a source of ninety rooms grows at every step. The
 * merged brushes are kept in `opened`, so the ones the operation leaves are disposed here and the rest at the end.
 *
 * @param evaluator The evaluator of the operation.
 * @param brushes The brushes of the round, in the order they come.
 * @param opened The brushes the operation has open.
 *
 * @returns The brushes of the next round, half as many.
 */
function mergeRoundOf(evaluator: ClippingEvaluator, brushes: readonly Brush[], opened: Set<Brush>): Brush[] {
  const merged: Brush[] = []

  for (let at = 0; at < brushes.length; at = at + 2) {
    const one = brushes[at]
    const other = brushes[at + 1]

    if (one === undefined) {
      continue
    }

    if (other === undefined) {
      merged.push(one)

      continue
    }

    const result = evaluator.evaluate(one, other, ADDITION)

    opened.add(result)
    disposeBrush(one)
    disposeBrush(other)
    opened.delete(one)
    opened.delete(other)
    merged.push(result)
  }

  return merged
}

/**
 * Joins closed volumes into one.
 *
 * @remarks
 * The volumes are unioned **in pairs, round after round** until one brush is left: a chain would union the whole level
 * with the next room at every step, and the mesh of the level grows with each of them (a source of ninety rooms is
 * twice as slow that way, measured 2026-12-08: 1305 ms of a chain against 707 ms of the rounds). The union is
 * associative, and the faces of the result are the same.
 *
 * Every volume has to be closed and look at the same side. The result keeps that side.
 *
 * @param solids The faces of the volumes to join, in the order they come.
 * @param options How the quads of the result are made, and which faces of the volumes it keeps.
 *
 * @returns The faces of the union, or an empty list when there is nothing to join.
 *
 * @throws When a volume is not closed, two of them look at different sides, or the library fails.
 */
export function unionOf(solids: ReadonlyArray<readonly ArxPolygon[]>, options: CsgOptions = {}): ArxPolygon[] {
  const volumes = solids.filter((solid) => {
    return solid.length > 0
  })
  const [first] = volumes

  if (first === undefined) {
    return []
  }

  if (volumes.length === 1) {
    return [...first]
  }

  const firstInward = inwardOf(first, 'first volume')

  for (const [position, volume] of volumes.entries()) {
    if (position === 0) {
      continue
    }

    if (inwardOf(volume, `volume ${position + 1}`) !== firstInward) {
      throw new CsgError('The volumes of the CSG look at different sides: all of them have to be a solid.')
    }
  }

  const evaluator = evaluatorOf()

  // every brush the operation opens, so the ones the error path leaves behind are taken out of the memory too
  const opened = new Set<Brush>()
  let current: Brush[] = volumes.map((volume) => {
    const brush = brushOf(volume, { keep: options.keepOf })

    opened.add(brush)

    return brush
  })

  try {
    while (current.length > 1) {
      current = mergeRoundOf(evaluator, current, opened)
    }

    const [result] = current

    if (result === undefined) {
      return []
    }

    return polygonsOf(result.geometry, firstInward, { quadMerge: options.quadMerge })
  } catch (error) {
    throw new CsgError(`The CSG union could not run: ${messageOf(error)}.`, {
      cause: error,
    })
  } finally {
    for (const brush of opened) {
      disposeBrush(brush)
    }
  }
}
