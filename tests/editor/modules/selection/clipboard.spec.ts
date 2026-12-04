import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ArxPolygonFlags,
  type ArxInteractiveObject,
  type ArxLight,
  type ArxPolygon,
  type ArxVertex,
} from 'arx-convert/types'
import { clipboardInfoOf, type ClipboardContent } from '../../../../src/editor/modules/selection/clipboard.ts'

/**
 * A corner of a face, at a place.
 *
 * @param x The first number of the place.
 * @param y The second number of the place.
 * @param z The third number of the place.
 *
 * @returns The corner, with the uv at the origin.
 */
function cornerOf(x: number, y: number, z: number): ArxVertex {
  return { u: 0, v: 0, x, y, z }
}

/**
 * A face of a level, with the fields a test changes.
 *
 * @param overrides The fields the test changes.
 *
 * @returns The face.
 */
function polygonOf(overrides: Partial<ArxPolygon> = {}): ArxPolygon {
  return {
    area: 100,
    flags: ArxPolygonFlags.Quad,
    norm: { x: 0, y: 1, z: 0 },
    norm2: { x: 0, y: 1, z: 0 },
    room: 0,
    textureContainerId: 1,
    transval: 0,
    vertices: [cornerOf(0, 0, 0), cornerOf(10, 0, 0), cornerOf(10, 0, 10), cornerOf(0, 0, 10)],
    ...overrides,
  }
}

/**
 * A light of a level, with the fields a test changes.
 *
 * @param overrides The fields the test changes.
 *
 * @returns The light, with the fields of the test.
 */
function lightOf(overrides: Partial<ArxLight> = {}): ArxLight {
  return {
    position: { x: 0, y: 0, z: 0 },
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

/**
 * A clipboard with the faces of a test.
 *
 * @param polygons The faces of the clipboard.
 * @param textureNames The names of the textures, by the id of their container.
 * @param source The id of the level the faces came from.
 * @param objects The lights and the entities the copy took, when the test has any.
 * @param objects.lights The lights the copy took, in the order of the LLF.
 * @param objects.entities The entities the copy took, in the order of the DLF list.
 *
 * @returns The content of the clipboard.
 */
function clipboardOf(
  polygons: readonly ArxPolygon[],
  textureNames = new Map<number, string>(),
  source: string | undefined = 'arx:1',
  objects: { readonly lights?: readonly ArxLight[]; readonly entities?: readonly ArxInteractiveObject[] } = {},
): ClipboardContent {
  return { colors: [], entities: objects.entities ?? [], lights: objects.lights ?? [], polygons, source, textureNames }
}

void describe('clipboardInfoOf', () => {
  void it('counts the faces, the quads and the triangles', () => {
    const info = clipboardInfoOf(clipboardOf([polygonOf(), polygonOf({ flags: ArxPolygonFlags.None }), polygonOf()]))

    assert.equal(info.faceCount, 3)
    assert.equal(info.quadCount, 2)
    assert.equal(info.triangleCount, 1)
    assert.equal(info.isEmpty, false)
  })

  void it('lists the textures with the faces they draw, the most faces first', () => {
    const textures = new Map([
      [1, '[stone]_wall.bmp'],
      [2, '[wood]_floor.bmp'],
    ])
    const info = clipboardInfoOf(
      clipboardOf(
        [
          polygonOf({ textureContainerId: 1 }),
          polygonOf({ textureContainerId: 2 }),
          polygonOf({ textureContainerId: 1 }),
        ],
        textures,
      ),
    )

    assert.equal(info.textureCount, 2)
    assert.deepEqual(info.textures, [
      { count: 2, name: '[stone]_wall.bmp' },
      { count: 1, name: '[wood]_floor.bmp' },
    ])
  })

  void it('names a texture the source level does not know', () => {
    const info = clipboardInfoOf(clipboardOf([polygonOf({ textureContainerId: 7 })]))

    assert.deepEqual(info.textures, [{ count: 1, name: '(no texture)' }])
  })

  void it('counts the rooms of the faces, and not the place of a pasted face', () => {
    const info = clipboardInfoOf(
      clipboardOf([polygonOf({ room: 2 }), polygonOf({ room: 2 }), polygonOf({ room: 5 }), polygonOf({ room: -1 })]),
    )

    assert.equal(info.roomCount, 2)
  })

  void it('takes the box of the corners, and leaves the fourth vertex of a triangle out', () => {
    // a triangle of the format keeps a fourth vertex, which is not a corner of the face
    const triangle = polygonOf({
      flags: ArxPolygonFlags.None,
      vertices: [cornerOf(20, 0, 20), cornerOf(30, 0, 20), cornerOf(30, 0, 30), cornerOf(999, 999, 999)],
    })
    const info = clipboardInfoOf(clipboardOf([polygonOf(), triangle]))

    assert.deepEqual(info.box, { maxX: 30, maxY: 0, maxZ: 30, minX: 0, minY: 0, minZ: 0 })
  })

  void it('is empty before the first copy', () => {
    const info = clipboardInfoOf({
      colors: [],
      entities: [],
      lights: [],
      polygons: [],
      source: undefined,
      textureNames: new Map(),
    })

    assert.equal(info.isEmpty, true)
    assert.equal(info.faceCount, 0)
    assert.equal(info.textureCount, 0)
    assert.equal(info.roomCount, 0)
    assert.equal(info.box, undefined)
    assert.equal(info.source, undefined)
  })

  void it('groups the textures by their source, the way the selection inspector lists them', () => {
    const textures = new Map([
      [1, '[stone]_wall.bmp'],
      [2, 'item_sword.jpg'],
      [3, 'my_own_texture.png'],
    ])
    /**
     * Reads the group of the textures of the test: the three of the catalog, and nothing else.
     *
     * @param name The name of the texture.
     *
     * @returns The group of the texture, or `undefined` for a name the test does not know.
     */
    function groupOfName(name: string): 'arx-materials' | 'arx-items' | 'custom' | undefined {
      if (name === '[stone]_wall.bmp') {
        return 'arx-materials'
      }

      if (name === 'item_sword.jpg') {
        return 'arx-items'
      }

      if (name === 'my_own_texture.png') {
        return 'custom'
      }

      return undefined
    }

    const info = clipboardInfoOf(
      clipboardOf(
        [
          polygonOf({ textureContainerId: 1 }),
          polygonOf({ textureContainerId: 2 }),
          polygonOf({ textureContainerId: 1 }),
          polygonOf({ textureContainerId: 3 }),
        ],
        textures,
      ),
      groupOfName,
    )

    assert.deepEqual(
      info.groups.map((group) => {
        return [group.source, group.label, group.faces]
      }),
      [
        ['arx-materials', 'Arx Fatalis materials', 2],
        ['arx-items', 'Arx Fatalis items', 1],
        ['custom', 'Custom', 1],
      ],
    )
    assert.deepEqual(info.groups[0]?.textures, [{ count: 2, name: '[stone]_wall.bmp' }])
  })

  void it('puts a texture no source knows in the missing group', () => {
    const info = clipboardInfoOf(clipboardOf([polygonOf({ textureContainerId: 7 })]))

    assert.deepEqual(
      info.groups.map((group) => {
        return [group.source, group.label, group.faces]
      }),
      [['missing', 'Missing', 1]],
    )
  })

  void it('keeps the source level of the faces', () => {
    const info = clipboardInfoOf(clipboardOf([polygonOf()], new Map(), 'arx:11'))

    assert.equal(info.source, 'arx:11')
  })

  void it('counts the lights and the entities of the clipboard', () => {
    const info = clipboardInfoOf(
      clipboardOf([polygonOf()], new Map(), 'arx:11', {
        entities: [
          {
            identifier: 1,
            name: 'items/movable/mug',
            orientation: { a: 0, b: 0, g: 0 },
            position: { x: 0, y: 0, z: 0 },
          },
        ],
        lights: [lightOf()],
      }),
    )

    assert.equal(info.lightCount, 1)
    assert.equal(info.entityCount, 1)
    assert.equal(info.faceCount, 1)
    assert.equal(info.isEmpty, false)
  })

  void it('keeps the group the copy took', () => {
    const info = clipboardInfoOf({ ...clipboardOf([polygonOf()]), group: { name: 'pillars' } })

    assert.deepEqual(info.group, { name: 'pillars' })
  })

  void it('is not empty when the copy took no face at all', () => {
    const info = clipboardInfoOf(clipboardOf([], new Map(), 'arx:11', { lights: [lightOf()] }))

    assert.equal(info.isEmpty, false)
    assert.equal(info.faceCount, 0)
    assert.equal(info.lightCount, 1)
    assert.equal(info.box, undefined)
  })
})
