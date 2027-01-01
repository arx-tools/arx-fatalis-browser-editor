import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ArxPolygonFlags,
  type ArxInteractiveObject,
  type ArxLight,
  type ArxPolygon,
  type ArxVertex,
} from 'arx-convert/types'
import {
  clipboardInfoOf,
  crossLevelPasteOf,
  type ClipboardContent,
} from '../../../../src/editor/modules/selection/clipboard.ts'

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

  void it('counts a copied model face once when the large face view is on', () => {
    const content: ClipboardContent = {
      ...clipboardOf([polygonOf(), polygonOf(), polygonOf({ textureContainerId: 2 })]),
      modelFaces: [{ faceIndices: [0, 1], polygon: polygonOf({ area: 200 }) }],
    }

    const raw = clipboardInfoOf(content)
    const counted = clipboardInfoOf(content, undefined, true)

    assert.equal(raw.faceCount, 3)
    assert.equal(raw.quadCount, 3)
    assert.equal(counted.faceCount, 2)
    assert.equal(counted.quadCount, 2)
    assert.equal(counted.triangleCount, 0)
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

void describe('crossLevelPasteOf', () => {
  void it('puts the center of the faces at the spawn and moves the lights and entities with them', () => {
    const polygon = polygonOf()
    const light = lightOf({ position: { x: 1, y: 2, z: 3 } })
    const entity: ArxInteractiveObject = {
      identifier: 1,
      name: 'items/movable/mug',
      orientation: { a: 0, b: 0, g: 0 },
      position: { x: 4, y: 5, z: 6 },
    }
    const content: ClipboardContent = {
      ...clipboardOf([polygon], new Map(), 'arx:1', { entities: [entity], lights: [light] }),
      sourceScenePosition: { x: 1000, y: 0, z: 1000 },
    }
    const pasted = crossLevelPasteOf(content, {
      nextTextureContainerId: (): number => {
        return 50
      },
      scenePosition: { x: 2000, y: 0, z: 2000 },
      spawn: { x: 10, y: 0, z: 20 },
      textureContainerIdOfName: (): number | undefined => {
        return undefined
      },
    })

    // the face box is 0..10 on x and z, so its center is (5, 0, 5); the target spawn is the absolute (2010, 0, 2020),
    // and the content moves by (2005, 0, 2015)
    assert.equal(pasted.polygons[0]?.vertices[0]?.x, 2005)
    assert.equal(pasted.polygons[0]?.vertices[0]?.y, 0)
    assert.equal(pasted.polygons[0]?.vertices[0]?.z, 2015)
    assert.equal(pasted.polygons[0]?.vertices[2]?.x, 2015)
    assert.equal(pasted.polygons[0]?.vertices[2]?.z, 2025)

    // the light and the entity keep their sides: their absolute place in the source moves with the faces, and the target
    // scene position is taken out again
    assert.deepEqual(pasted.lights[0]?.position, { x: 1006, y: 2, z: 1018 })
    assert.deepEqual(pasted.entities[0]?.position, { x: 1009, y: 5, z: 1021 })

    // the source snapshot stays as it was
    assert.equal(polygon.vertices[0]?.x, 0)
    assert.deepEqual(light.position, { x: 1, y: 2, z: 3 })
    assert.deepEqual(entity.position, { x: 4, y: 5, z: 6 })
  })

  void it('moves the copied model face with the faces and maps its texture', () => {
    const content: ClipboardContent = {
      ...clipboardOf([polygonOf({ textureContainerId: 1 })], new Map([[1, 'wood.bmp']])),
      modelFaces: [{ faceIndices: [0], polygon: polygonOf({ area: 200, textureContainerId: 1 }) }],
      sourceScenePosition: { x: 1000, y: 0, z: 1000 },
    }
    const pasted = crossLevelPasteOf(content, {
      nextTextureContainerId: (): number => {
        return 50
      },
      scenePosition: { x: 2000, y: 0, z: 2000 },
      spawn: { x: 10, y: 0, z: 20 },
      textureContainerIdOfName: (): number | undefined => {
        return undefined
      },
    })

    assert.equal(pasted.modelFaces.length, 1)
    assert.deepEqual(pasted.modelFaces[0]?.faceIndices, [0])
    assert.equal(pasted.modelFaces[0]?.polygon.textureContainerId, 50)
    assert.equal(pasted.modelFaces[0]?.polygon.vertices[0]?.x, pasted.polygons[0]?.vertices[0]?.x)
    assert.equal(pasted.modelFaces[0]?.polygon.vertices[0]?.z, pasted.polygons[0]?.vertices[0]?.z)
  })

  void it('uses the target id of a texture it already has, and adds the missing ones', () => {
    const content = {
      ...clipboardOf(
        [
          polygonOf({ textureContainerId: 1 }),
          polygonOf({ textureContainerId: 2 }),
          polygonOf({ textureContainerId: 3 }),
          polygonOf({ textureContainerId: 4 }),
        ],
        new Map([
          [1, 'wood.bmp'],
          [2, 'missing.bmp'],
          [3, 'other.bmp'],
          [4, 'wood.bmp'],
        ]),
      ),
      sourceScenePosition: { x: 0, y: 0, z: 0 },
    }
    const pasted = crossLevelPasteOf(content, {
      nextTextureContainerId: (): number => {
        return 10
      },
      scenePosition: { x: 0, y: 0, z: 0 },
      spawn: { x: 0, y: 0, z: 0 },
      textureContainerIdOfName: (name: string): number | undefined => {
        if (name === 'wood.bmp') {
          return 7
        }

        return undefined
      },
    })

    assert.deepEqual(
      pasted.polygons.map((polygon) => {
        return polygon.textureContainerId
      }),
      [7, 10, 11, 7],
    )
    assert.deepEqual(pasted.textures, [
      { id: 10, name: 'missing.bmp' },
      { id: 11, name: 'other.bmp' },
    ])
    assert.deepEqual(
      content.polygons.map((polygon) => {
        return polygon.textureContainerId
      }),
      [1, 2, 3, 4],
    )
  })

  void it('uses the center of the lights and entities when the clipboard has no face', () => {
    const content = {
      ...clipboardOf([], new Map(), 'arx:1', { lights: [lightOf({ position: { x: 10, y: 0, z: 10 } })] }),
      sourceScenePosition: { x: 100, y: 0, z: 100 },
    }
    const pasted = crossLevelPasteOf(content, {
      nextTextureContainerId: (): number => {
        return 1
      },
      scenePosition: { x: 0, y: 0, z: 0 },
      spawn: { x: 0, y: 0, z: 0 },
      textureContainerIdOfName: (): number | undefined => {
        return undefined
      },
    })

    assert.deepEqual(pasted.lights[0]?.position, { x: 0, y: 0, z: 0 })
  })
})
