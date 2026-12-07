import type { ArxPolygon, ArxVector3, ArxVertex } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import { BufferAttribute, BufferGeometry, MeshBasicMaterial, type Material } from 'three'
import { Brush } from 'three-bvh-csg/src/index.js'
import { arxVector3toVector3 } from '../meshes.ts'
import { signedVolumeOf } from './volume.ts'

/**
 * The name of the attribute that carries the texture container of a face through the CSG.
 */
export const CSG_TEXTURE_ATTRIBUTE = 'csgTexture'

/**
 * The name of the attribute that carries the room of a face through the CSG.
 */
export const CSG_ROOM_ATTRIBUTE = 'csgRoom'

/**
 * The name of the attribute that carries the flags of a face through the CSG.
 */
export const CSG_FLAGS_ATTRIBUTE = 'csgFlags'

/**
 * The name of the attribute that carries the opacity of a face through the CSG.
 */
export const CSG_TRANSVAL_ATTRIBUTE = 'csgTransval'

/**
 * The name of the attribute that says whether a face of the result is visible.
 *
 * @remarks
 * A cut of the `.rooms` builder subtracts a box from a room, and the top and bottom of the box are the floor and the
 * ceiling of the room: they are not a surface the author sees, and the builder asks the CSG to leave them out. The
 * attribute travels through the operation like the others (it is the same on every corner of a face), so the
 * polygonizer can drop the triangles of a face the caller marked as hidden.
 */
export const CSG_KEEP_ATTRIBUTE = 'csgKeep'

/**
 * The attributes every brush of the CSG carries.
 *
 * @remarks
 * The library copies the attributes of the two brushes through the operation, and it reads the list from the first
 * brush: a name that is missing from either one of them stops the operation. `position`, `normal` and `uv` are the three
 * the renderer needs, and the four `csg*` ones carry the fields of an Arx face that are not geometry: the texture
 * container, the room, the flags and the opacity. They are numbers, so the library can interpolate them like any other
 * attribute, and a corner the cut creates takes the value of the face it was cut from (the value is the same on every
 * corner of a face).
 */
export const CSG_ATTRIBUTES = [
  'position',
  'normal',
  'uv',
  CSG_TEXTURE_ATTRIBUTE,
  CSG_ROOM_ATTRIBUTE,
  CSG_FLAGS_ATTRIBUTE,
  CSG_TRANSVAL_ATTRIBUTE,
  CSG_KEEP_ATTRIBUTE,
] as const

/**
 * The options of a brush of the CSG.
 */
export type BrushOptions = {
  /**
   * Which faces of the volume the result keeps.
   *
   * @remarks
   * A face the predicate gives `false` for is still a part of the brush (the volume has to be closed for the library),
   * but its triangles are dropped from the result. The `.rooms` builder uses it for the top and bottom of a cut: they
   * close the brush, and they are not a surface of the level.
   */
  readonly keep?: (polygon: ArxPolygon) => boolean
}

/**
 * The normals of the four corners of a face, the way the file holds them.
 *
 * @param polygon The face to read.
 *
 * @returns The four normals, the fallback of the writer of the file when the face has no list of its own.
 */
function cornerNormalsOf(polygon: ArxPolygon): readonly [ArxVector3, ArxVector3, ArxVector3, ArxVector3] {
  const normals = polygon.normals ?? [polygon.norm, polygon.norm, polygon.norm, polygon.norm2]

  return [
    normals[0] ?? polygon.norm,
    normals[1] ?? polygon.norm,
    normals[2] ?? polygon.norm,
    normals[3] ?? polygon.norm2,
  ]
}

/**
 * Reads a position of the game in the space of three.js.
 *
 * @param vertex The corner to read.
 *
 * @returns The coordinates of the corner, mirrored the way the editor draws the level.
 */
function positionOf(vertex: ArxVertex): { readonly x: number; readonly y: number; readonly z: number } {
  const position = arxVector3toVector3(vertex)

  return { x: position.x, y: position.y, z: position.z }
}

/**
 * Reads a normal of the game in the space of three.js.
 *
 * @param normal The normal to read.
 * @param inward Whether the face turns away from the volume the brush is, so the normal turns with it.
 *
 * @returns The coordinates of the normal.
 */
function normalOf(
  normal: ArxPolygon['norm'],
  inward: boolean,
): { readonly x: number; readonly y: number; readonly z: number } {
  const vector = arxVector3toVector3(normal)
  let sign = 1

  if (inward) {
    sign = -1
  }

  return { x: vector.x * sign, y: vector.y * sign, z: vector.z * sign }
}

/**
 * Builds the geometry of a brush from the faces of a closed volume.
 *
 * @remarks
 * The faces of a `.rooms` room look **inward** (the game draws the inside of a room), and a brush of the CSG looks
 * **outward** (the volume it works with is the solid). A negative signed volume says which one a set of faces is, and
 * the brush turns the triangles around when it is the first one, so the library sees a solid with its normals pointing
 * away from it. The corners and their uv travel as they are: the cut interpolates them, and the texture of a tile keeps
 * its place on the face.
 *
 * A quad is split the way the renderer splits it (`a, b, c` and `c, b, d`), and the four `csg*` attributes are written on
 * every corner of it: the cut of a triangle interpolates them, and they are the same on the three corners, so a piece
 * keeps the texture, the room, the flags and the opacity of the face it came from.
 *
 * @param polygons The faces of the closed volume.
 * @param inward Whether the faces of the volume look inward, so they have to be turned around for the brush.
 * @param options Which faces of the result the caller keeps.
 *
 * @returns The geometry of the brush, in the space of three.js.
 */
function geometryOf(polygons: readonly ArxPolygon[], inward: boolean, options: BrushOptions = {}): BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const textures: number[] = []
  const rooms: number[] = []
  const flags: number[] = []
  const transvals: number[] = []
  const keeps: number[] = []

  for (const polygon of polygons) {
    const corners = polygon.vertices
    const cornerNormals = cornerNormalsOf(polygon)
    const keep = options.keep?.(polygon) ?? true
    let keepValue = 0
    let triangles: ReadonlyArray<readonly [number, number, number]>

    if (keep) {
      keepValue = 1
    }

    if (!isQuad(polygon)) {
      if (inward) {
        triangles = [[0, 2, 1]]
      } else {
        triangles = [[0, 1, 2]]
      }
    } else if (inward) {
      triangles = [
        [0, 2, 1],
        [1, 2, 3],
      ]
    } else {
      triangles = [
        [0, 1, 2],
        [2, 1, 3],
      ]
    }

    for (const triangle of triangles) {
      for (const at of triangle) {
        const vertex = corners[at]

        if (vertex === undefined) {
          continue
        }

        const position = positionOf(vertex)
        const normal = normalOf(cornerNormals[at] ?? polygon.norm, inward)

        positions.push(position.x, position.y, position.z)
        normals.push(normal.x, normal.y, normal.z)
        uvs.push(vertex.u, vertex.v)
        textures.push(polygon.textureContainerId)
        rooms.push(polygon.room)
        flags.push(polygon.flags)
        transvals.push(polygon.transval)
        keeps.push(keepValue)
      }
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setAttribute(CSG_TEXTURE_ATTRIBUTE, new BufferAttribute(new Float32Array(textures), 1))
  geometry.setAttribute(CSG_ROOM_ATTRIBUTE, new BufferAttribute(new Float32Array(rooms), 1))
  geometry.setAttribute(CSG_FLAGS_ATTRIBUTE, new BufferAttribute(new Float32Array(flags), 1))
  geometry.setAttribute(CSG_TRANSVAL_ATTRIBUTE, new BufferAttribute(new Float32Array(transvals), 1))
  geometry.setAttribute(CSG_KEEP_ATTRIBUTE, new BufferAttribute(new Float32Array(keeps), 1))

  return geometry
}

/**
 * Builds a brush of the CSG from the faces of a closed volume.
 *
 * @remarks
 * The volume is read once for its orientation: a negative signed volume says the faces look inward (the way a room of
 * the `.rooms` builder is stored), and the geometry turns them around, so the brush is the solid the library expects.
 * The material is a flat white one: the CSG does not draw anything, and the texture of the faces travels in their
 * attributes, not in the material.
 *
 * @param polygons The faces of the closed volume.
 * @param options Which faces of the result the caller keeps.
 *
 * @returns The brush, ready for an operation of the library.
 */
export function brushOf(polygons: readonly ArxPolygon[], options: BrushOptions = {}): Brush {
  const inward = signedVolumeOf(polygons) < 0

  return new Brush(geometryOf(polygons, inward, options), new MeshBasicMaterial())
}

/**
 * Takes a brush and the geometry it holds out of the memory.
 *
 * @remarks
 * A brush of the CSG keeps a BVH and a half-edge map on its geometry, and the library builds a new one for every
 * operation. A round of a `.rooms` build makes one brush per room, so the ones the step is done with are disposed here
 * and not left to the collector of the browser.
 *
 * @param brush The brush to take out.
 */
export function disposeBrush(brush: Brush): void {
  brush.geometry.dispose()

  const { material } = brush
  let materials: Material[]

  if (Array.isArray(material)) {
    materials = material
  } else {
    materials = [material]
  }

  for (const one of materials) {
    one.dispose()
  }
}
