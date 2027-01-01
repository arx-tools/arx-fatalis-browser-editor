import type { ArxColor, ArxPolygon, ArxVertex } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { CsgError, csgOf, type CsgOperation } from '../../../../generator/csg/csg.ts'
import { subdivideLargePolygonsOf } from '../../../../generator/faceSubdivision.ts'
import { isClosedVolume, positionKeyOf, signedVolumeOf } from '../../../../generator/csg/volume.ts'
import { commandOf } from '../../history/commands.ts'
import { createCsgFacesRecord } from '../../history/records/csg.ts'
import { t as tr } from '../../i18n/i18n.ts'
import { runStep } from './editing.ts'

/**
 * The white color a new corner takes when its source has no color in the palette.
 */
const WHITE: ArxColor = { r: 255, g: 255, b: 255, a: 255 }

/**
 * The wrong side of a CSG operand, for the error the widget shows.
 */
type CsgVolumeFailure = {
  readonly ok: false
  /**
   * What the author has to change.
   */
  readonly error: string
}

/**
 * The polygons of a level, as the volume reader needs them.
 */
export type CsgPolygonSource = {
  /**
   * The faces of the level.
   */
  readonly polygons: ReadonlyArray<ArxPolygon | undefined>
}

/**
 * A closed volume the CSG can work with.
 */
export type CsgVolume = {
  /**
   * The faces of the volume, sorted and unique.
   */
  readonly faces: readonly number[]
  /**
   * The polygons of the volume, in the order of {@link faces}.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * Whether the faces look inward, the way a room of the game does.
   */
  readonly inward: boolean
  /**
   * How many faces the volume has.
   */
  readonly faceCount: number
}

/**
 * The result of reading a selection as a closed volume.
 */
export type CsgVolumeResult =
  | CsgVolumeFailure
  | {
      readonly ok: true
      /**
       * The volume.
       */
      readonly volume: CsgVolume
    }

/**
 * The result of applying a CSG operation to the level.
 */
export type CsgApplyResult =
  | {
      readonly ok: true
      /**
       * The indices of the new faces at the end of the level.
       */
      readonly resultFaces: readonly number[]
    }
  | {
      readonly ok: false
      /**
       * What the author has to change.
       */
      readonly error: string
    }

/**
 * Reads the sorted and unique face indices of a selection.
 *
 * @param faces The face indices.
 *
 * @returns The indices sorted and without duplicates.
 */
function uniqueFacesOf(faces: Iterable<number>): number[] {
  return [...new Set(faces)].toSorted((one, other) => {
    return one - other
  })
}

/**
 * Reads the faces of the current selection as a closed volume.
 *
 * @remarks
 * The CSG library works with solids: every edge of the selection has to meet exactly one other face, and the faces have
 * to enclose a volume. The `.rooms` builder makes closed rooms for exactly this reason. A face selection of the level
 * does not have to be closed, and a wall with a missing side or a flat floor is refused here before the library sees
 * it. The signed volume says which way the faces look; two volumes of an operation have to look the same way.
 *
 * @param map The level the faces belong to.
 * @param faces The selected face indices.
 *
 * @returns The volume, or why the selection is not a volume.
 */
export function csgVolumeOfFaces(map: CsgPolygonSource, faces: readonly number[]): CsgVolumeResult {
  const unique = uniqueFacesOf(faces)

  if (unique.length === 0) {
    return {
      ok: false,
      get error(): string {
        return tr('ui.modules.level.edit.csgEdit.selectFacesForTheVolumeFirst')
      },
    }
  }

  const polygons: ArxPolygon[] = []

  for (const index of unique) {
    const polygon = map.polygons[index]

    if (polygon === undefined) {
      return {
        ok: false,
        get error(): string {
          return tr('ui.modules.level.edit.csgEdit.someOfTheSelectedFacesAreNoLongerInTheLevel')
        },
      }
    }

    polygons.push(polygon)
  }

  if (!isClosedVolume(polygons)) {
    return {
      ok: false,
      get error(): string {
        return tr(
          'ui.modules.level.edit.csgEdit.theSelectedFacesAreNotAClosedVolumeEveryEdgeHasToMeetExactlyOneOtherFa',
        )
      },
    }
  }

  const volume = signedVolumeOf(polygons)

  if (volume === 0) {
    return {
      ok: false,
      get error(): string {
        return tr('ui.modules.level.edit.csgEdit.theSelectedFacesEncloseNoVolume')
      },
    }
  }

  return {
    ok: true,
    volume: {
      faces: unique,
      polygons,
      inward: volume < 0,
      faceCount: unique.length,
    },
  }
}

/**
 * Tells whether two volumes can be the two sides of a CSG operation.
 *
 * @remarks
 * The two volumes have to look the same way: the library reads both as a solid, and one looking from the inside and the
 * other from the outside are not a solid and a hole. They also have to be two selections, not the same face twice: the
 * step removes both source volumes, so a shared face would be removed twice.
 *
 * @param first The first volume.
 * @param second The second volume.
 *
 * @returns Why they can not be used together, or `undefined` when they can.
 */
export function csgPairErrorOf(first: CsgVolume, second: CsgVolume): string | undefined {
  if (first.inward !== second.inward) {
    return tr('ui.modules.level.edit.csgEdit.theTwoVolumesLookAtDifferentSidesBothHaveToBeASolid')
  }

  const firstFaces = new Set(first.faces)

  if (
    second.faces.some((face) => {
      return firstFaces.has(face)
    })
  ) {
    return tr('ui.modules.level.edit.csgEdit.theTwoVolumesShareFacesSelectTwoDisjointFaceSets')
  }

  return undefined
}

/**
 * A source corner of a CSG result, with the color the palette gives it.
 */
type SourceCorner = {
  /**
   * The place of the corner.
   */
  readonly vertex: ArxVertex
  /**
   * The color of the corner.
   */
  readonly color: ArxColor
}

/**
 * Reads the key of the faces of a volume, for the color lookup.
 *
 * @param polygon The face.
 *
 * @returns The key of its texture and its room.
 */
function colorKeyOf(polygon: ArxPolygon): string {
  return `${polygon.textureContainerId}|${polygon.room}`
}

/**
 * Reads how many corners of a face the file uses.
 *
 * @param polygon The face.
 *
 * @returns Four for a quad, three for a triangle.
 */
function cornerCountOf(polygon: ArxPolygon): number {
  if (isQuad(polygon)) {
    return 4
  }

  return 3
}

/**
 * Reads the palette color of a corner.
 *
 * @param palette The palette of the level.
 * @param vertex The corner.
 *
 * @returns The color, or white when the palette has none.
 */
function paletteColorOf(palette: readonly ArxColor[], vertex: ArxVertex): ArxColor {
  const color = palette[vertex.llfColorIdx ?? -1]

  if (color === undefined) {
    return WHITE
  }

  return color
}

/**
 * Reads the source corners of a CSG result, grouped by the texture and the room they belong to.
 *
 * @param polygons The source faces.
 * @param palette The palette of the level.
 *
 * @returns Every corner, and the corners by the key of their face.
 */
function sourceCornersOf(
  polygons: readonly ArxPolygon[],
  palette: readonly ArxColor[],
): { readonly all: SourceCorner[]; readonly byKey: Map<string, SourceCorner[]> } {
  const all: SourceCorner[] = []
  const byKey = new Map<string, SourceCorner[]>()

  for (const polygon of polygons) {
    const key = colorKeyOf(polygon)
    const corners = byKey.get(key) ?? []
    const count = cornerCountOf(polygon)

    for (let at = 0; at < count; at = at + 1) {
      const vertex = polygon.vertices[at]

      if (vertex === undefined) {
        continue
      }

      const corner = { color: paletteColorOf(palette, vertex), vertex }

      all.push(corner)
      corners.push(corner)
    }

    byKey.set(key, corners)
  }

  return { all, byKey }
}

/**
 * Finds the closest source corner to a corner of the result.
 *
 * @param corners The source corners.
 * @param vertex The corner of the result.
 *
 * @returns The color of the closest source corner.
 */
function closestColorOf(corners: readonly SourceCorner[], vertex: ArxVertex): ArxColor {
  let closest = WHITE
  let closestDistance = Number.POSITIVE_INFINITY

  for (const corner of corners) {
    const dx = corner.vertex.x - vertex.x
    const dy = corner.vertex.y - vertex.y
    const dz = corner.vertex.z - vertex.z
    const distance = Math.hypot(dx, dy, dz)

    if (distance < closestDistance) {
      closestDistance = distance
      closest = corner.color

      if (distance === 0) {
        break
      }
    }
  }

  return closest
}

/**
 * Reads the colors the new faces start with.
 *
 * @remarks
 * The CSG library carries the texture, the room, the flags and the opacity of a face through the cut, but not the
 * palette of the level. The new corners therefore take the color of the closest source corner of the same texture and
 * room, and the step of the level bakes the corners of the appended faces again when the lighting profile reads the
 * palette. The result is the starting color for a profile that does not read the lights (the flat and the rainbow ones
 * draw the palette as it is). The color is not a geometric field, so the closest corner is a choice and not a cut of
 * an interpolation.
 *
 * @param result The faces of the result.
 * @param source The faces of the two source volumes.
 * @param palette The palette of the level.
 *
 * @returns The color of every corner of the result, three or four per face.
 */
export function csgColorsOf(
  result: readonly ArxPolygon[],
  source: readonly ArxPolygon[],
  palette: readonly ArxColor[],
): ArxColor[] {
  const corners = sourceCornersOf(source, palette)
  const cache = new Map<string, ArxColor>()
  const colors: ArxColor[] = []

  for (const polygon of result) {
    const key = colorKeyOf(polygon)
    const candidates = corners.byKey.get(key) ?? corners.all
    let candidateKey = '*'

    if (corners.byKey.has(key)) {
      candidateKey = key
    }

    const count = cornerCountOf(polygon)

    for (let at = 0; at < count; at = at + 1) {
      const vertex = polygon.vertices[at]

      if (vertex === undefined) {
        colors.push({ ...WHITE })

        continue
      }

      const cacheKey = `${candidateKey}|${positionKeyOf(vertex)}`
      let color = cache.get(cacheKey)

      if (color === undefined) {
        color = closestColorOf(candidates, vertex)
        cache.set(cacheKey, color)
      }

      colors.push({ ...color })
    }
  }

  return colors
}

/**
 * Reads the message of an error that a CSG step threw.
 *
 * @param error The thrown value.
 *
 * @returns The message of the error, or a note when it was not an `Error`.
 */
function errorMessageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return tr('ui.modules.level.edit.csgEdit.unknownError')
}

/**
 * Applies a CSG operation to two closed volumes of the level.
 *
 * @remarks
 * The operation runs on the polygons of the two volumes, replaces both source volumes with the result at the end of the
 * level, and records the step in the history, so the undo puts both source volumes back. The result inherits the
 * textures, rooms, flags and uv of the faces it came from, and the new corners take their starting colors from the
 * source corners. The step is refused before the level changes when either volume is not a closed solid, the two look
 * at different sides, they share faces, the library fails, or the result is not a closed volume.
 *
 * @param map The level.
 * @param operation The operation to run.
 * @param facesA The faces of the first volume.
 * @param facesB The faces of the second volume.
 *
 * @returns The indices of the result faces at the end of the level, or why the step did not run.
 */
export function applyCsgOf(
  map: ArxMap,
  operation: CsgOperation,
  facesA: readonly number[],
  facesB: readonly number[],
): CsgApplyResult {
  const first = csgVolumeOfFaces(map, facesA)

  if (!first.ok) {
    return first
  }

  const second = csgVolumeOfFaces(map, facesB)

  if (!second.ok) {
    return second
  }

  const pairError = csgPairErrorOf(first.volume, second.volume)

  if (pairError !== undefined) {
    return { ok: false, error: pairError }
  }

  let result: ArxPolygon[]

  try {
    result = csgOf(first.volume.polygons, second.volume.polygons, operation)
  } catch (error) {
    if (error instanceof CsgError) {
      return { ok: false, error: error.message }
    }

    return {
      ok: false,
      get error(): string {
        return tr('ui.modules.level.edit.csgEdit.theCsgOperationCouldNotRunP0', { p0: errorMessageOf(error) })
      },
    }
  }

  if (result.length > 0 && (!isClosedVolume(result) || signedVolumeOf(result) === 0)) {
    return {
      ok: false,
      get error(): string {
        return tr('ui.modules.level.edit.csgEdit.theCsgOperationProducedAnOpenResultSoTheLevelWasNotChanged')
      },
    }
  }

  result = subdivideLargePolygonsOf(result)

  const colors = csgColorsOf(result, [...first.volume.polygons, ...second.volume.polygons], map.llf.colors)
  const record = createCsgFacesRecord(operation, [...first.volume.faces, ...second.volume.faces], result, colors)
  const command = commandOf(record, map)

  if (command === undefined) {
    return {
      ok: false,
      get error(): string {
        return tr('ui.modules.level.edit.csgEdit.theCsgStepCouldNotBeBuiltForThisLevel')
      },
    }
  }

  try {
    runStep(command)
  } catch (error) {
    return {
      ok: false,
      get error(): string {
        return tr('ui.modules.level.edit.csgEdit.theCsgStepCouldNotRunP0', { p0: errorMessageOf(error) })
      },
    }
  }

  const start = map.polygons.length - result.length

  return {
    ok: true,
    resultFaces: result.map((_, offset) => {
      return start + offset
    }),
  }
}
