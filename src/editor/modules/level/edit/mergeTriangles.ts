import { ArxPolygonFlags, type ArxPolygon, type ArxVector3, type ArxVertex } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import { t as tr } from '../../i18n/i18n.ts'

/**
 * The distance under which two corners of two faces are the same point.
 */
const POSITION_EPSILON = 1e-3

/**
 * The difference under which two corners have the same uv.
 */
const UV_EPSILON = 1e-4

/**
 * The difference under which two corner normals point the same way.
 */
const NORMAL_EPSILON = 1e-3

/**
 * What merging two triangles gives: the quad, or why the two triangles can not form one.
 */
export type MergeTrianglesResult = { readonly polygon: ArxPolygon } | { readonly reason: string }

/**
 * A corner of a triangle, by its index in the face.
 */
type Corner = {
  readonly vertex: ArxVertex
  readonly normal: ArxVector3
}

/**
 * The three corners a triangle draws with.
 *
 * @param polygon The triangle to read.
 *
 * @returns Its corners, in the order of the face.
 */
function cornersOf(polygon: ArxPolygon): Corner[] {
  return polygon.vertices.slice(0, 3).map((vertex, index) => {
    return { vertex, normal: polygon.normals?.[index] ?? polygon.norm }
  })
}

/**
 * Tells whether two corners stand on the same point.
 *
 * @param one The first corner.
 * @param other The other corner.
 *
 * @returns True when their positions are the same within {@link POSITION_EPSILON}.
 */
function samePosition(one: ArxVertex, other: ArxVertex): boolean {
  return (
    Math.abs(one.x - other.x) <= POSITION_EPSILON &&
    Math.abs(one.y - other.y) <= POSITION_EPSILON &&
    Math.abs(one.z - other.z) <= POSITION_EPSILON
  )
}

/**
 * Tells whether two corners have the same texture coordinate.
 *
 * @param one The first corner.
 * @param other The other corner.
 *
 * @returns True when their uvs are the same within {@link UV_EPSILON}.
 */
function sameUv(one: ArxVertex, other: ArxVertex): boolean {
  return Math.abs(one.u - other.u) <= UV_EPSILON && Math.abs(one.v - other.v) <= UV_EPSILON
}

/**
 * Tells whether two normals point the same way.
 *
 * @param one The first normal.
 * @param other The normal to compare with.
 *
 * @returns True when their components are the same within {@link NORMAL_EPSILON}.
 */
function sameNormal(one: ArxVector3, other: ArxVector3): boolean {
  return (
    Math.abs(one.x - other.x) <= NORMAL_EPSILON &&
    Math.abs(one.y - other.y) <= NORMAL_EPSILON &&
    Math.abs(one.z - other.z) <= NORMAL_EPSILON
  )
}

/**
 * Copies a vertex or a normal.
 *
 * @param value The vertex or normal to copy.
 *
 * @returns A plain copy.
 */
function copyOf<T extends ArxVertex | ArxVector3>(value: T): T {
  return { ...value }
}

/**
 * The direction a triangle is wound around, from its three corners.
 *
 * @param corners The corners of the triangle.
 *
 * @returns The cross product of its two edges; its length is twice the area.
 */
function windingNormalOf(corners: readonly Corner[]): ArxVector3 {
  const [first, second, third] = corners

  if (first === undefined || second === undefined || third === undefined) {
    return { x: 0, y: 0, z: 0 }
  }

  const one = {
    x: second.vertex.x - first.vertex.x,
    y: second.vertex.y - first.vertex.y,
    z: second.vertex.z - first.vertex.z,
  }
  const other = {
    x: third.vertex.x - first.vertex.x,
    y: third.vertex.y - first.vertex.y,
    z: third.vertex.z - first.vertex.z,
  }
  const yz = one.y * other.z
  const zy = one.z * other.y
  const zx = one.z * other.x
  const xz = one.x * other.z
  const xy = one.x * other.y
  const yx = one.y * other.x

  return { x: yz - zy, y: zx - xz, z: xy - yx }
}

/**
 * Merges two triangles that share an edge into one quad.
 *
 * @remarks
 * The two faces must be triangles of the same texture, flags, blend and room, and they must share an edge with the same
 * uv and corner normals on both sides. The shared edge is the diagonal of the quad: the quad stores the four corners in
 * the order the game draws a quad (`a, b, c` and `c, b, d`), so the two new triangles are the two old ones, and the
 * texture coordinates and normals of every corner stay as they were.
 *
 * @param first The first triangle.
 * @param second The other triangle.
 *
 * @returns The quad, or the reason the two faces can not be merged.
 */
export function mergeTrianglesOf(first: ArxPolygon, second: ArxPolygon): MergeTrianglesResult {
  if (isQuad(first) || isQuad(second)) {
    return {
      get reason(): string {
        return tr('ui.modules.level.edit.mergeTriangles.bothFacesMustBeTriangles')
      },
    }
  }

  if (first.textureContainerId !== second.textureContainerId) {
    return {
      get reason(): string {
        return tr('ui.modules.level.edit.mergeTriangles.theTrianglesHaveDifferentTextures')
      },
    }
  }

  if (first.flags !== second.flags) {
    return {
      get reason(): string {
        return tr('ui.modules.level.edit.mergeTriangles.theTrianglesHaveDifferentFlags')
      },
    }
  }

  if (first.transval !== second.transval) {
    return {
      get reason(): string {
        return tr('ui.modules.level.edit.mergeTriangles.theTrianglesHaveDifferentBlendModes')
      },
    }
  }

  if (first.room !== second.room) {
    return {
      get reason(): string {
        return tr('ui.modules.level.edit.mergeTriangles.theTrianglesAreInDifferentRooms')
      },
    }
  }

  const firstCorners = cornersOf(first)
  const secondCorners = cornersOf(second)
  const matches = firstCorners.map((firstCorner) => {
    return secondCorners.findIndex((secondCorner) => {
      return samePosition(firstCorner.vertex, secondCorner.vertex)
    })
  })
  const shared = matches
    .map((match, index) => {
      if (match >= 0) {
        return index
      }

      return -1
    })
    .filter((index) => {
      return index >= 0
    })

  if (shared.length !== 2 || matches[shared[0]] === matches[shared[1]]) {
    return {
      get reason(): string {
        return tr('ui.modules.level.edit.mergeTriangles.theTrianglesDoNotShareAnEdge')
      },
    }
  }

  // the common edge of the two triangles runs in opposite directions when both faces point the same side
  let firstStart = shared[0]
  let firstEnd = shared[1]

  if ((firstStart + 1) % 3 !== firstEnd) {
    ;[firstStart, firstEnd] = [firstEnd, firstStart]
  }

  if ((firstStart + 1) % 3 !== firstEnd) {
    return {
      get reason(): string {
        return tr('ui.modules.level.edit.mergeTriangles.theTrianglesDoNotShareAnEdge_2')
      },
    }
  }

  const secondStart = matches[firstStart]
  const secondEnd = matches[firstEnd]

  if (
    secondStart === undefined ||
    secondEnd === undefined ||
    secondStart < 0 ||
    secondEnd < 0 ||
    (secondEnd + 1) % 3 !== secondStart
  ) {
    return {
      get reason(): string {
        return tr('ui.modules.level.edit.mergeTriangles.theTrianglesFaceOppositeWaysAlongTheSharedEdge')
      },
    }
  }

  for (const [firstIndex, secondIndex] of [
    [firstStart, secondStart],
    [firstEnd, secondEnd],
  ] as const) {
    if (!sameUv(firstCorners[firstIndex].vertex, secondCorners[secondIndex].vertex)) {
      return {
        get reason(): string {
          return tr('ui.modules.level.edit.mergeTriangles.theTrianglesHaveDifferentUvsAtTheSharedEdge')
        },
      }
    }

    if (!sameNormal(firstCorners[firstIndex].normal, secondCorners[secondIndex].normal)) {
      return {
        get reason(): string {
          return tr('ui.modules.level.edit.mergeTriangles.theTrianglesHaveDifferentNormalsAtTheSharedEdge')
        },
      }
    }
  }

  const winding = windingNormalOf(firstCorners)
  const otherWinding = windingNormalOf(secondCorners)
  const x = winding.x * otherWinding.x
  const y = winding.y * otherWinding.y
  const z = winding.z * otherWinding.z

  if (x + y + z <= 0) {
    return {
      get reason(): string {
        return tr('ui.modules.level.edit.mergeTriangles.theTrianglesOverlapOrFaceOppositeWays')
      },
    }
  }

  const firstOther = (firstEnd + 1) % 3
  const secondOther = (secondStart + 1) % 3
  const vertices = [
    copyOf(firstCorners[firstOther].vertex),
    copyOf(firstCorners[firstStart].vertex),
    copyOf(firstCorners[firstEnd].vertex),
    copyOf(secondCorners[secondOther].vertex),
  ] as ArxPolygon['vertices']
  const normals = [
    copyOf(firstCorners[firstOther].normal),
    copyOf(firstCorners[firstStart].normal),
    copyOf(firstCorners[firstEnd].normal),
    copyOf(secondCorners[secondOther].normal),
  ] as NonNullable<ArxPolygon['normals']>

  return {
    polygon: {
      vertices,
      textureContainerId: first.textureContainerId,
      norm: copyOf(normals[0]),
      norm2: copyOf(normals[2]),
      normals,
      transval: first.transval,
      area: first.area + second.area,
      flags: first.flags | ArxPolygonFlags.Quad,
      room: first.room,
    },
  }
}
