import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { ArxPolygonFlags, type ArxInteractiveObject, type ArxPolygon, type ArxVector3 } from 'arx-convert/types'
import type { ArxMap } from '../../../src/generator/ArxMap.ts'
import {
  entitiesWithoutFloorOf,
  floorBelow,
  floorBelowFacesOf,
  STRANDED_NAMES_SHOWN,
  strandedTextOf,
} from '../../../src/generator/meshes/floor.ts'
import { arxPolygonsToGeometry, accelerateRaycast } from '../../../src/generator/meshes.ts'
import { triangleToPolygonMap } from '../../../src/generator/polygons.ts'

/**
 * How wide the test floor is, from its middle to its side.
 */
const HALF = 20

/**
 * The two triangles of a floor that faces up, in the space of the mesh.
 *
 * @param x The middle of the floor.
 * @param y The height of the floor.
 * @param z The middle of the floor.
 *
 * @returns The corners of the two triangles, as the flat list of a position attribute.
 */
function quadAt(x: number, y: number, z: number): number[] {
  // the winding of a face whose front looks up: the ray comes down on it
  return [
    x - HALF,
    y,
    z + HALF,
    x + HALF,
    y,
    z + HALF,
    x + HALF,
    y,
    z - HALF,
    x - HALF,
    y,
    z + HALF,
    x + HALF,
    y,
    z - HALF,
    x - HALF,
    y,
    z - HALF,
  ]
}

/**
 * A level of the test: the floors it holds, and nothing else.
 *
 * @param floors The floors, in the space of the mesh.
 *
 * @returns The solid mesh of the level, the one the drop casts its ray on.
 */
function meshOf(floors: ReadonlyArray<{ readonly x: number; readonly y: number; readonly z: number }>): Mesh {
  const positions = floors.flatMap((floor) => {
    return quadAt(floor.x, floor.y, floor.z)
  })
  const geometry = new BufferGeometry()

  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  // the level carries the tree its picking uses, and the hint of the leftovers reads the distance to the nearest face
  // through it
  geometry.boundsTree = new MeshBVH(geometry)

  return new Mesh(geometry, new MeshBasicMaterial())
}

/**
 * A horizontal quad of the test, in the game's coordinates.
 *
 * @param x The middle of the quad.
 * @param y The height of the quad.
 * @param z The middle of the quad.
 * @param half The half of its side.
 *
 * @returns The polygon, with its four corners and the normal up.
 */
function quadPolygonOf(x: number, y: number, z: number, half = 5): ArxPolygon {
  const normal: ArxVector3 = { x: 0, y: 1, z: 0 }

  return {
    area: (half * 2) ** 2,
    flags: ArxPolygonFlags.Quad,
    norm: normal,
    norm2: normal,
    room: 1,
    textureContainerId: 1,
    transval: 0,
    vertices: [
      { x: x - half, y, z: z - half, u: 0, v: 0 },
      { x: x + half, y, z: z - half, u: 1, v: 0 },
      { x: x + half, y, z: z + half, u: 1, v: 1 },
      { x: x - half, y, z: z + half, u: 0, v: 1 },
    ],
  }
}

void describe('floorBelowFacesOf', () => {
  void it('skips the selected faces and finds the floor under a floating selection', () => {
    const floor = quadPolygonOf(0, 0, 0, 20)
    const selected = quadPolygonOf(0, -100, 0)
    const polygons = [floor, selected]
    const geometry = arxPolygonsToGeometry(polygons, new Vector3())
    const mesh = new Mesh(geometry, new MeshBasicMaterial())

    accelerateRaycast(mesh)
    mesh.updateMatrixWorld(true)

    const result = floorBelowFacesOf(mesh, polygons, [1], triangleToPolygonMap(polygons), { x: 0, y: 0, z: 0 })

    assert.deepEqual(result, { bottom: -100, floor: 0 })
  })

  void it('takes the highest floor under the selection', () => {
    const upper = quadPolygonOf(0, 0, 0, 20)
    const lower = quadPolygonOf(0, 50, 0, 20)
    const selected = quadPolygonOf(0, -100, 0)
    const polygons = [upper, lower, selected]
    const geometry = arxPolygonsToGeometry(polygons, new Vector3())
    const mesh = new Mesh(geometry, new MeshBasicMaterial())

    accelerateRaycast(mesh)
    mesh.updateMatrixWorld(true)

    const result = floorBelowFacesOf(mesh, polygons, [2], triangleToPolygonMap(polygons), { x: 0, y: 0, z: 0 })

    assert.deepEqual(result, { bottom: -100, floor: 0 })
  })
})

void describe('the floor under an entity', () => {
  void it('takes the highest surface under the place, not the lowest', () => {
    // the game's Y points down, so the place at -200 is high above both floors, and the one at world 0 is the nearer
    const mesh = meshOf([
      { x: 0, y: 0, z: 0 },
      { x: 0, y: -50, z: 0 },
    ])

    assert.equal(floorBelow(mesh, { x: 0, y: -200, z: 0 }), 0)
  })

  void it('finds the floor an entity already stands on', () => {
    // the ray starts a unit above the feet, so a surface the feet touch is not lost on the floating point numbers
    const mesh = meshOf([{ x: 0, y: 0, z: 0 }])

    assert.equal(floorBelow(mesh, { x: 0, y: 0, z: 0 }), 0)
  })

  void it('looks down only: a surface over the place is not a floor', () => {
    const mesh = meshOf([{ x: 0, y: 0, z: 0 }])

    // the place is under the floor (the game's Y points down): the floor is over it, and the ray goes away from it
    assert.equal(floorBelow(mesh, { x: 0, y: 100, z: 0 }), undefined)
  })

  void it('mirrors the x of the place the way the level mirrors the file', () => {
    // the floor is at the world x of a place whose x is 30, and the other way around for a place at -30
    const mesh = meshOf([{ x: -30, y: 0, z: 0 }])

    assert.equal(floorBelow(mesh, { x: 30, y: -100, z: 0 }), 0)
    assert.equal(floorBelow(mesh, { x: -30, y: -100, z: 0 }), undefined)
  })

  void it('keeps the z of the place as it is', () => {
    const mesh = meshOf([{ x: 0, y: 0, z: 30 }])

    assert.equal(floorBelow(mesh, { x: 0, y: -100, z: 30 }), 0)
    assert.equal(floorBelow(mesh, { x: 0, y: -100, z: -30 }), undefined)
  })

  void it('gives no floor when nothing is under the place', () => {
    assert.equal(floorBelow(meshOf([]), { x: 0, y: -100, z: 0 }), undefined)
  })
})

/**
 * An interactive object of the test, at a place of the level.
 *
 * @param name The path of the model, like `fix_inter/lamp_human_palace_room`.
 * @param identifier The number of the entity in its folder.
 * @param place The place of the feet, in the local space of the level.
 *
 * @returns The object the list of the DLF holds.
 */
function entityOf(name: string, identifier: number, place: ArxVector3): ArxInteractiveObject {
  return { name, identifier, position: { ...place }, orientation: { a: 0, b: 0, g: 0 } }
}

/**
 * The two triangles of a wall facing +z, in the space of the mesh.
 *
 * @param x The middle of the wall.
 * @param y The middle of the wall.
 * @param z The place of the wall.
 *
 * @returns The corners of the two triangles, as the flat list of a position attribute.
 */
function wallAt(x: number, y: number, z: number): number[] {
  return [
    x - HALF,
    y - HALF,
    z,
    x + HALF,
    y - HALF,
    z,
    x + HALF,
    y + HALF,
    z,
    x - HALF,
    y - HALF,
    z,
    x + HALF,
    y + HALF,
    z,
    x - HALF,
    y + HALF,
    z,
  ]
}

/**
 * A level of the test with a wall and no floor: a place next to the wall has nothing under it.
 *
 * @returns The solid mesh of the level, with the tree of its picking.
 */
function meshWithWall(): Mesh {
  const geometry = new BufferGeometry()

  // the place of the entity at -100 is at 100 in the space of the mesh (`M` mirrors the y)
  const corners = new Float32Array(wallAt(0, 100, 0))

  geometry.setAttribute('position', new BufferAttribute(corners, 3))
  geometry.boundsTree = new MeshBVH(geometry)

  return new Mesh(geometry, new MeshBasicMaterial())
}

/**
 * A level of the test: its floor and its entities.
 *
 * @param floors The floor of the level, in the space of the mesh, at the places the test names.
 * @param entities The interactive objects the DLF of the level holds.
 *
 * @returns The part of a level the list of the entities without a floor reads.
 */
function levelOf(
  floors: ReadonlyArray<{ readonly x: number; readonly y: number; readonly z: number }>,
  entities: readonly ArxInteractiveObject[],
): Pick<ArxMap, 'entities' | 'solidMeshes'> {
  return { entities, solidMeshes: [meshOf(floors)] }
}

void describe('the entities without a floor', () => {
  void it('reads the name of every fixed object the level leaves outside its rooms', () => {
    const stranded = entitiesWithoutFloorOf(
      levelOf(
        [{ x: 0, y: 0, z: 0 }],
        [
          entityOf('fix_inter/lamp_human_palace_room', 2, { x: 0, y: -100, z: 0 }),
          entityOf('fix_inter/public_notice', 18, { x: 500, y: -100, z: 0 }),
        ],
      ),
    )

    assert.deepEqual(stranded, [{ index: 1, name: 'public_notice_0018' }])
  })

  void it('reads a fixed object the floor holds as one in a room', () => {
    const stranded = entitiesWithoutFloorOf(
      levelOf([{ x: 0, y: 0, z: 0 }], [entityOf('fix_inter/lamp_human_palace_room', 7, { x: 0, y: 0, z: 0 })]),
    )

    assert.deepEqual(stranded, [])
  })

  void it('reads a fixed object the level sank into the floor as one in a room', () => {
    // the origin of the entity is under the surface: the game draws it where it stands, and a ray from the feet would
    // miss the floor over it
    const stranded = entitiesWithoutFloorOf(
      levelOf([{ x: 0, y: 0, z: 0 }], [entityOf('fix_inter/useless_book', 3, { x: 0, y: 20, z: 0 })]),
    )

    assert.deepEqual(stranded, [])
  })

  void it('reads a fixed object of a wall as one in a room', () => {
    // a wall lamp has no floor under its own origin, and the wall is five units away: the room of the face is its room
    const stranded = entitiesWithoutFloorOf({
      entities: [entityOf('fix_inter/lamp_human_palace_room', 1, { x: 0, y: -100, z: 5 })],
      solidMeshes: [meshWithWall()],
    })

    assert.deepEqual(stranded, [])
  })

  void it('reads the entities of a level without its tree as ones to look at', () => {
    // the tree is the distance of the hint: without it the notice names the object, and the author decides
    const mesh = meshWithWall()

    mesh.geometry.boundsTree = undefined

    const stranded = entitiesWithoutFloorOf({
      entities: [entityOf('fix_inter/lamp_human_palace_room', 1, { x: 0, y: -100, z: 5 })],
      solidMeshes: [mesh],
    })

    assert.deepEqual(stranded, [{ index: 0, name: 'lamp_human_palace_room_0001' }])
  })

  void it('leaves the items of a level alone: a script may put them into an inventory', () => {
    const stranded = entitiesWithoutFloorOf(
      levelOf([{ x: 0, y: 0, z: 0 }], [entityOf('items/quest_item/key_base', 24, { x: 500, y: 0, z: 0 })]),
    )

    assert.deepEqual(stranded, [])
  })

  void it('leaves the helpers of a cutscene alone', () => {
    const stranded = entitiesWithoutFloorOf(
      levelOf([{ x: 0, y: 0, z: 0 }], [entityOf('system/camera', 27, { x: 500, y: -100, z: 0 })]),
    )

    assert.deepEqual(stranded, [])
  })

  void it('reads nothing of a level without its mesh', () => {
    const stranded = entitiesWithoutFloorOf({
      entities: [entityOf('npc/human_base', 1, { x: 0, y: 0, z: 0 })],
      solidMeshes: [],
    })

    assert.deepEqual(stranded, [])
  })
})

void describe('the notice of the entities without a floor', () => {
  void it('says nothing of a level where every entity has a floor', () => {
    assert.equal(strandedTextOf([]), '')
  })

  void it('names the one entity of a level that is outside its rooms', () => {
    assert.equal(
      strandedTextOf(['lamp_human_palace_room_0002']),
      '1 entity stands outside the level (nothing is under it or near it), so the game may not show it: lamp_human_palace_room_0002.',
    )
  })

  void it('counts the entities, and names all of a few of them', () => {
    assert.equal(
      strandedTextOf(['public_notice_0018', 'lamp_human_palace_room_0002']),
      '2 entities stand outside the level (nothing is under them or near them), so the game may not show them: public_notice_0018, lamp_human_palace_room_0002.',
    )
  })

  void it('names a few of many, and counts the rest', () => {
    const names = Array.from({ length: STRANDED_NAMES_SHOWN + 3 }, (_, index) => {
      return `entity_${String(index)}`
    })
    const text = strandedTextOf(names)

    assert.match(
      text,
      /^9 entities stand outside the level \(nothing is under them or near them\), so the game may not show them: entity_0/u,
    )
    assert.ok(text.endsWith(' and 3 more.'))
  })
})
