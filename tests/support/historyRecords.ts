import {
  ArxPolygonFlags,
  type ArxColor,
  type ArxInteractiveObject,
  type ArxLight,
  type ArxPolygon,
  type ArxPortal,
  type ArxRotation,
  type ArxVector3,
} from 'arx-convert/types'
import { Quaternion, Vector3 } from 'three'
import { isQuad } from 'arx-convert/utils'
import type { FaceRoom, FaceTexture } from '../../src/generator/ArxMap.ts'
import type { PolygonInsertion } from '../../src/generator/arxMap/removal.ts'
import type { PolygonTurn } from '../../src/generator/arxMap/transforms.ts'
import type { FaceUv } from '../../src/generator/arxMap/uvs.ts'
import type { MutableLevel, MutablePolygons } from '../../src/editor/modules/history/records/types.ts'

/**
 * The fake level, the faces and the objects of the history tests.
 *
 * @remarks
 * The steps of the history write a level, and most of them do not need the real one: this module holds the small
 * `MutableLevel` the tests of the records build, with the polygons of a level, its palette, its assets, its lights and
 * its interactive objects. The specs of the records import them from here, so the fake is spelled once (TODO 372 split the
 * file it used to live in).
 */

/**
 * An interactive object of the test: a mug that stands where the test puts it.
 *
 * @param index Which entity it is: the identifier follows from it, so two are never the same object.
 *
 * @returns The interactive object, with the fields a DLF holds.
 */
export function entity(index: number): ArxInteractiveObject {
  return {
    name: 'items/movable/mug',
    position: { x: index, y: 0, z: 0 },
    orientation: { a: 0, b: 0, g: 0 },
    identifier: index,
  }
}

/**
 * A triangle of the test, with everything a polygon has: four vertices (the file holds four, the flag says how many
 * of them are used), the normal, the area and the room.
 *
 * @param index Which triangle it is: the area and the texture follow from it, so two are never the same object.
 *
 * @returns The polygon.
 */
export function triangle(index: number): ArxPolygon {
  return {
    // a polygon holds four vertices in the file, a triangle keeps the fourth one (the flag says which shape it is)
    vertices: [
      { x: index, y: 0, z: 0, u: 0, v: 0 },
      { x: index + 1, y: 0, z: 0, u: 1, v: 0 },
      { x: index + 1, y: 0, z: 1, u: 1, v: 1 },
      { x: index, y: 0, z: 0, u: 0, v: 0 },
    ],
    textureContainerId: 1,
    norm: { x: 0, y: 1, z: 0 },
    norm2: { x: 0, y: 1, z: 0 },
    transval: 0,
    area: index,
    flags: ArxPolygonFlags.None,
    room: 1,
  }
}

/**
 * A level of the test: a list of polygons, their texture containers, and the halves of the steps that only keep them.
 *
 * @remarks
 * The polygons start on the container `1` (the wall of the test), so a paint has a container to leave and the undo has
 * one to come back to. The level keeps its containers in a map, the way the FTS keeps them in a list.
 *
 * @param count How many polygons it starts with.
 * @param entityCount How many interactive objects the level carries (the entities the steps of a place move).
 *
 * @returns The level, the list of polygons behind it, the containers and the entities.
 */
export function fakeLevel(
  count: number,
  entityCount = 0,
): {
  level: MutableLevel
  polygons: ArxPolygon[]
  containers: Map<number, string>
  assets: Map<string, ArrayBuffer>
  lighting: ArxColor[]
  portals: ArxPortal[]
  lights: ArxLight[]
  entities: ArxInteractiveObject[]
} {
  // the list of the level: an array of polygons with the operations a step calls (the map owns the real one)
  const polygons = Array.from({ length: count }, (_, index) => {
    return triangle(index)
  }) as ArxPolygon[] & MutablePolygons
  const containers = new Map<number, string>([[1, '[stone]_wall1.bmp']])
  const assets = new Map<string, ArrayBuffer>()
  const lighting: ArxColor[] = [{ r: 1, g: 2, b: 3, a: 1 }]
  const portals: ArxPortal[] = []
  const lights: ArxLight[] = []
  // the interactive objects of the level: the entity editor writes their place, the way the DLF of the map holds them
  const entities: ArxInteractiveObject[] = Array.from({ length: entityCount }, (_, index) => {
    return entity(index)
  })

  Object.assign(polygons, {
    remove: (removed: readonly ArxPolygon[]): void => {
      const gone = new Set(removed)
      const kept = polygons.filter((polygon) => {
        return !gone.has(polygon)
      })

      polygons.splice(0, polygons.length, ...kept)
    },
    insert: (insertions: readonly PolygonInsertion[]): void => {
      for (const insertion of insertions) {
        polygons.splice(insertion.index, 0, insertion.polygon)
      }
    },
    translate: (faces: readonly number[], delta: ArxVector3): void => {
      for (const index of faces) {
        const polygon = polygons[index]

        if (polygon === undefined) {
          continue
        }

        let corners = 3

        if (isQuad(polygon)) {
          corners = 4
        }

        for (let corner = 0; corner < corners; corner++) {
          const vertex = polygon.vertices[corner]

          if (vertex !== undefined) {
            vertex.x = vertex.x + delta.x
            vertex.y = vertex.y + delta.y
            vertex.z = vertex.z + delta.z
          }
        }
      }
    },
    rotate: (faces: readonly number[], turnOfList: PolygonTurn): void => {
      const { angle, axis, pivot } = turnOfList
      const turn = new Quaternion().setFromAxisAngle(new Vector3(axis.x, axis.y, axis.z).normalize(), angle)
      const center = new Vector3(pivot.x, pivot.y, pivot.z)
      const point = new Vector3()

      for (const index of faces) {
        const polygon = polygons[index]

        if (polygon === undefined) {
          continue
        }

        let corners = 3

        if (isQuad(polygon)) {
          corners = 4
        }

        for (let corner = 0; corner < corners; corner++) {
          const vertex = polygon.vertices[corner]

          if (vertex === undefined) {
            continue
          }

          point.set(vertex.x, vertex.y, vertex.z).sub(center).applyQuaternion(turn).add(center)
          vertex.x = point.x
          vertex.y = point.y
          vertex.z = point.z
        }
      }
    },
    scale: (faces: readonly number[], pivot: ArxVector3, scale: ArxVector3): void => {
      for (const index of faces) {
        const polygon = polygons[index]

        if (polygon === undefined) {
          continue
        }

        let corners = 3

        if (isQuad(polygon)) {
          corners = 4
        }

        for (let corner = 0; corner < corners; corner++) {
          const vertex = polygon.vertices[corner]

          if (vertex === undefined) {
            continue
          }

          const offsetX = (vertex.x - pivot.x) * scale.x
          const offsetY = (vertex.y - pivot.y) * scale.y
          const offsetZ = (vertex.z - pivot.z) * scale.z

          vertex.x = pivot.x + offsetX
          vertex.y = pivot.y + offsetY
          vertex.z = pivot.z + offsetZ
        }
      }
    },
  })

  return {
    polygons,
    containers,
    lighting,
    portals,
    lights,
    assets,
    entities,
    level: {
      polygons,
      llf: { colors: lighting },
      portals,
      setPortals: (next: readonly ArxPortal[]): void => {
        portals.splice(0, portals.length, ...next)
      },
      setFaceTextures: (changes: readonly FaceTexture[]): void => {
        for (const change of changes) {
          const polygon = polygons[change.index]

          if (polygon !== undefined) {
            polygon.textureContainerId = change.textureContainerId
          }
        }
      },
      setFaceRooms: (changes: readonly FaceRoom[]): void => {
        for (const change of changes) {
          const polygon = polygons[change.index]

          if (polygon !== undefined) {
            polygon.room = change.room
          }
        }
      },
      addTextureContainer: (id: number, filename: string): void => {
        containers.set(id, filename)
      },
      removeTextureContainer: (id: number): void => {
        containers.delete(id)
      },
      addLightingColors: (colors: readonly ArxColor[]): void => {
        lighting.push(...colors)
      },
      removeLightingColors: (count: number): void => {
        lighting.splice(Math.max(0, lighting.length - count), count)
      },
      setFaceUvs: (faceIndex: number, uvs: readonly FaceUv[]): void => {
        const polygon = polygons[faceIndex]

        for (const [corner, uv] of uvs.entries()) {
          const vertex = polygon?.vertices[corner]

          if (vertex !== undefined) {
            vertex.u = uv.u
            vertex.v = uv.v
          }
        }
      },
      assets,
      addAsset: (path: string, bytes: ArrayBuffer): void => {
        assets.set(path.toLowerCase(), bytes)
      },
      removeAsset: (path: string): void => {
        assets.delete(path.toLowerCase())
      },
      lights,
      player: { position: { x: 100, y: -170, z: 200 }, orientation: { a: 0, b: 90, g: 0 } },
      setLights: (changes: ReadonlyArray<{ readonly index: number; readonly light: ArxLight }>): void => {
        for (const change of changes) {
          if (lights[change.index] !== undefined) {
            lights[change.index] = change.light
          }
        }
      },
      removeLights: (indices: readonly number[]): void => {
        const gone = new Set(indices)

        lights.splice(
          0,
          lights.length,
          ...lights.filter((_, index) => {
            return !gone.has(index)
          }),
        )
      },
      insertLights: (insertions: ReadonlyArray<{ readonly index: number; readonly light: ArxLight }>): void => {
        const sorted = [...insertions].toSorted((one, other) => {
          return one.index - other.index
        })

        for (const insertion of sorted) {
          lights.splice(insertion.index, 0, insertion.light)
        }
      },
      entities,
      removeEntities: (indices: readonly number[]): void => {
        const gone = new Set(indices)

        entities.splice(
          0,
          entities.length,
          ...entities.filter((_, index) => {
            return !gone.has(index)
          }),
        )
      },
      insertEntities: (
        insertions: ReadonlyArray<{ readonly index: number; readonly entity: ArxInteractiveObject }>,
      ): void => {
        const sorted = [...insertions].toSorted((one, other) => {
          return one.index - other.index
        })

        for (const insertion of sorted) {
          entities.splice(insertion.index, 0, insertion.entity)
        }
      },
      setEntityPositions: (changes: ReadonlyArray<{ readonly index: number; readonly position: ArxVector3 }>): void => {
        for (const change of changes) {
          const object = entities[change.index]

          if (object !== undefined) {
            object.position.x = change.position.x
            object.position.y = change.position.y
            object.position.z = change.position.z
          }
        }
      },
      setEntityTransforms: (
        changes: ReadonlyArray<{
          readonly index: number
          readonly position: ArxVector3
          readonly orientation: ArxRotation
        }>,
      ): void => {
        for (const change of changes) {
          const object = entities[change.index]

          if (object !== undefined) {
            object.position.x = change.position.x
            object.position.y = change.position.y
            object.position.z = change.position.z
            object.orientation.a = change.orientation.a
            object.orientation.b = change.orientation.b
            object.orientation.g = change.orientation.g
          }
        }
      },
    },
  }
}

/**
 * A light of the test, with every field of an LLF light.
 *
 * @param overrides The fields the test changes.
 *
 * @returns The light, with the fields of the test.
 */
export function light(overrides: Partial<ArxLight> = {}): ArxLight {
  return {
    position: { x: 1, y: 2, z: 3 },
    color: { r: 255, g: 255, b: 255, a: 255 },
    fallStart: 100,
    fallEnd: 200,
    intensity: 1,
    exFlicker: { r: 0, g: 0, b: 0, a: 255 },
    exRadius: 0,
    exFrequency: 0,
    exSize: 0,
    exSpeed: 0,
    exFlareSize: 0,
    flags: 0,
    ...overrides,
  }
}
