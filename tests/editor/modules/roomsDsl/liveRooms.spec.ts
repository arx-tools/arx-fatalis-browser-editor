import { afterEach, describe, it, type TestContext } from 'node:test'
import { rebuildLevelFromRooms, type RoomsRebuild } from '../../../../src/editor/modules/roomsDsl/liveRooms.ts'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../src/editor/modules/level/blankLevel.ts'
import { levelStore } from '../../../../src/editor/modules/level/edit/levelStore.ts'
import { selectRoom, selectedRooms } from '../../../../src/editor/modules/rooms/roomStore.ts'
import { selectionStore } from '../../../../src/editor/modules/selection/selectionStore.ts'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../src/generator/Settings.ts'

/**
 * The source of a smaller plane: a square of five by five squares of a hundred (the default tile size).
 */
const SMALL_SOURCE = `define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 500 500 500 plane
`

/**
 * Builds the level the editor opens with: the flat plane of the blank level.
 *
 * @returns The level, ready to be rebuilt.
 */
function mapOf(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

/**
 * Reads the result of a rebuild without the level element of its lines.
 *
 * @remarks
 * The faces and the lights a line of the source made are read by the tests of the builder and of the editor's mark: the
 * tests of a rebuild read the counts and the problems, so the elements are left out of them.
 *
 * @param result The result of the rebuild.
 *
 * @returns The counts and the problems of a rebuild that ran, and the message of the one that did not.
 */
function countsOf(result: RoomsRebuild): unknown {
  if (!result.ok) {
    return { ok: false, message: result.message, diagnostics: result.diagnostics }
  }

  return {
    ok: true,
    faceCount: result.faceCount,
    roomLines: result.roomLines,
    diagnostics: result.diagnostics,
    partial: result.partial,
  }
}

afterEach(() => {
  levelStore.map.value = undefined
})

void describe('rebuildLevelFromRooms', () => {
  void it('rebuilds the geometry of the level from the source', async (t: TestContext) => {
    const map = mapOf()

    t.assert.strictEqual(map.polygons.length, 121)

    const result = await rebuildLevelFromRooms(map, SMALL_SOURCE)

    t.assert.deepStrictEqual(countsOf(result), {
      ok: true,
      faceCount: 25,
      roomLines: [7],
      diagnostics: [],
      partial: false,
    })
    t.assert.strictEqual(map.polygons.length, 25)
    t.assert.strictEqual(map.statistics.faceCount, 25)
  })

  void it('adds the source to the level of the files, and keeps the level of the files in the base', async (t: TestContext) => {
    const map = mapOf()

    t.assert.strictEqual(map.polygons.length, 121)

    // a level of the files has no source of its own: the source adds its rooms after the level's, and the level stays
    const first = await rebuildLevelFromRooms(map, SMALL_SOURCE, { additive: true })

    t.assert.deepStrictEqual(countsOf(first), {
      ok: true,
      faceCount: 146,
      roomLines: [undefined, 7],
      diagnostics: [],
      partial: false,
    })
    t.assert.strictEqual(map.polygons.length, 146)
    // the plane of the level is room 1, and the room of the source is the room after it
    t.assert.strictEqual(
      new Set(
        map.polygons.map((polygon) => {
          return polygon.room
        }),
      ).size,
      2,
    )

    // the source goes away: the level of the files is the level again (the undo of the first keystroke)
    const second = await rebuildLevelFromRooms(map, '', { additive: true })

    t.assert.strictEqual(second.ok, true)
    t.assert.strictEqual(map.polygons.length, 121)
  })

  void it('keeps the faces the author edited in the base of a level of the files', async (t: TestContext) => {
    const map = mapOf()
    await rebuildLevelFromRooms(map, SMALL_SOURCE, { additive: true })

    // a face of the level of the files, painted after the source was built: the build after it keeps the face
    const base = map.polygons[0]

    t.assert.notStrictEqual(base, undefined)

    if (base !== undefined) {
      base.textureContainerId = 99
    }

    await rebuildLevelFromRooms(map, `${SMALL_SOURCE}\n# a comment\n`, { additive: true })

    t.assert.strictEqual(map.polygons[0]?.textureContainerId, 99)
    t.assert.strictEqual(map.polygons.length, 146)
  })

  void it('builds the valid parts of a source with a problem', async (t: TestContext) => {
    const map = mapOf()
    const result = await rebuildLevelFromRooms(map, `${SMALL_SOURCE}room add oops\n`)

    let faceCount: number | undefined
    let partial: boolean | undefined
    let problems = 0

    if (result.ok) {
      faceCount = result.faceCount
      partial = result.partial
      problems = result.diagnostics.length
    }

    t.assert.strictEqual(result.ok, true)
    t.assert.strictEqual(faceCount, 25)
    t.assert.strictEqual(partial, true)
    t.assert.strictEqual(problems, 1)
    t.assert.strictEqual(map.polygons.length, 25)
  })

  void it('builds a room whose definition is missing its opening brace', async (t: TestContext) => {
    const map = mapOf()
    const source = `define plane
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 500 500 500 plane
`
    const result = await rebuildLevelFromRooms(map, source)

    let faceCount: number | undefined
    let partial: boolean | undefined
    let message = ''

    if (result.ok) {
      faceCount = result.faceCount
      partial = result.partial
      message = result.diagnostics[0]?.message ?? ''
    }

    t.assert.strictEqual(result.ok, true)
    t.assert.strictEqual(faceCount, 25)
    t.assert.strictEqual(partial, true)
    t.assert.match(message, /missing "\{"/u)
    t.assert.strictEqual(map.polygons.length, 25)
  })

  void it('empties the level of an empty source', async (t: TestContext) => {
    const map = mapOf()
    const result = await rebuildLevelFromRooms(map, '')

    t.assert.deepStrictEqual(countsOf(result), {
      ok: true,
      faceCount: 0,
      roomLines: [],
      diagnostics: [],
      partial: false,
    })
    t.assert.strictEqual(map.polygons.length, 0)
  })

  void it('clears the selection and the room pick the faces were on', async (t: TestContext) => {
    const map = mapOf()

    selectionStore.selectFaces([0, 1], 'replace')
    selectRoom(1)
    t.assert.strictEqual(selectionStore.faces.value.size, 2)

    await rebuildLevelFromRooms(map, SMALL_SOURCE)

    t.assert.strictEqual(selectionStore.faces.value.size, 0)
    t.assert.strictEqual(selectedRooms.value.size, 0)
  })

  void it('writes the colors of the new triangles, so the level is not drawn black', async (t: TestContext) => {
    const map = mapOf()

    await rebuildLevelFromRooms(map, SMALL_SOURCE)

    const geometry = map.solidMeshes[0]?.geometry
    const positions = geometry?.getAttribute('position')
    const colors = geometry?.getAttribute('color')

    t.assert.notStrictEqual(positions, undefined)
    t.assert.notStrictEqual(colors, undefined)
    t.assert.strictEqual(colors?.count, positions?.count)
  })

  void it('names the textures of the source, so a new name reaches the paint', async (t: TestContext) => {
    const map = mapOf()
    const source = SMALL_SOURCE.replace('jorge-[stone].jpg', 'aliciaroom_mur02.jpg')

    t.assert.strictEqual(map.textureNameOf(1), 'jorge-[stone].jpg')

    await rebuildLevelFromRooms(map, source)

    t.assert.strictEqual(map.textureNameOf(1), 'aliciaroom_mur02.jpg')
    t.assert.deepStrictEqual(map.fts.textureContainers, [{ id: 1, filename: 'aliciaroom_mur02.jpg' }])
  })

  void it('bakes the light of the source into the corners of the new faces', async (t: TestContext) => {
    const map = mapOf()

    levelStore.map.value = map

    await rebuildLevelFromRooms(map, `${SMALL_SOURCE}with light\n`)

    const indices = map.polygons.flatMap((polygon) => {
      return polygon.vertices.map((vertex) => {
        return vertex.llfColorIdx
      })
    })
    const lit = map.llf.colors.filter((color) => {
      return color.r > 0 || color.g > 0 || color.b > 0
    })

    // every corner names a color of its own, and the bake of the light writes them
    t.assert.strictEqual(new Set(indices).size, indices.length)
    t.assert.notStrictEqual(lit.length, 0)
  })

  void it('keeps the rest of the level: the textures and the player', async (t: TestContext) => {
    const map = mapOf()

    await rebuildLevelFromRooms(map, SMALL_SOURCE)

    t.assert.strictEqual(map.textureNameOf(1), 'jorge-[stone].jpg')
    t.assert.strictEqual(map.player.position.x, 0)
  })

  void it('writes the light of the source, and takes the lights away with it', async (t: TestContext) => {
    const map = mapOf()

    t.assert.strictEqual(map.lights.length, 1)

    const without = await rebuildLevelFromRooms(map, SMALL_SOURCE)

    t.assert.deepStrictEqual(countsOf(without), {
      ok: true,
      faceCount: 25,
      roomLines: [7],
      diagnostics: [],
      partial: false,
    })
    t.assert.strictEqual(map.lights.length, 0)

    await rebuildLevelFromRooms(map, `${SMALL_SOURCE}with light dim\n`)

    t.assert.strictEqual(map.lights.length, 1)
    t.assert.deepStrictEqual(map.lights[0]?.position, { x: 0, y: -250, z: 0 })
    t.assert.strictEqual(map.lights[0]?.intensity, 0.5)
    t.assert.deepStrictEqual(map.lights[0]?.color, { r: 255, g: 230, b: 190, a: 255 })
    t.assert.strictEqual(map.statistics.lightCount, 1)
  })

  void it('moves the light of a room when the size of the room changes', async (t: TestContext) => {
    const map = mapOf()
    const source = `${SMALL_SOURCE}with light\n`

    map.replaceLights([])

    await rebuildLevelFromRooms(map, source)

    t.assert.deepStrictEqual(map.lights[0]?.position, { x: 0, y: -250, z: 0 })
    t.assert.strictEqual(map.lights[0]?.fallEnd, 500)

    await rebuildLevelFromRooms(map, source.replace('room add 500 500 500 plane', 'room add 500 700 500 plane'))

    t.assert.deepStrictEqual(map.lights[0]?.position, { x: 0, y: -350, z: 0 })
    t.assert.strictEqual(map.lights[0]?.fallEnd, 700)
  })

  void it('moves the light of a resized room even when the author moved it, and keeps the edited values', async (t: TestContext) => {
    const map = mapOf()
    const source = `${SMALL_SOURCE}with light\n`

    map.replaceLights([])

    await rebuildLevelFromRooms(map, source)

    const light = map.llf.lights[0]

    t.assert.notStrictEqual(light, undefined)

    if (light !== undefined) {
      light.position = { x: 60, y: -100, z: 90 }
      light.intensity = 2.5
      light.fallEnd = 250
    }

    await rebuildLevelFromRooms(map, source.replace('room add 500 500 500 plane', 'room add 500 700 500 plane'))

    // the room change moves the light, even the one the author moved; the values the author edited stay
    t.assert.deepStrictEqual(map.lights[0]?.position, { x: 0, y: -350, z: 0 })
    t.assert.strictEqual(map.lights[0]?.intensity, 2.5)
    t.assert.strictEqual(map.lights[0]?.fallEnd, 250)
  })

  void it('moves the light of a resized room in a source that adds to the level', async (t: TestContext) => {
    const map = mapOf()
    const source = `${SMALL_SOURCE}with light\n`

    map.replaceLights([])

    await rebuildLevelFromRooms(map, source, { additive: true })

    t.assert.deepStrictEqual(map.lights[0]?.position, { x: 0, y: -250, z: 0 })

    await rebuildLevelFromRooms(map, source.replace('room add 500 500 500 plane', 'room add 500 700 500 plane'), {
      additive: true,
    })

    t.assert.deepStrictEqual(map.lights[0]?.position, { x: 0, y: -350, z: 0 })
    t.assert.strictEqual(map.lights[0]?.fallEnd, 700)
  })
})

void describe('the portals of the rebuild', () => {
  void it('writes the portals of the source into the level', async (t: TestContext) => {
    const map = mapOf()
    const source = `define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 500 500 500 plane
room add 500 500 500 plane x++
`
    const result = await rebuildLevelFromRooms(map, source)

    t.assert.strictEqual(result.ok, true)
    t.assert.strictEqual(map.fts.portals.length, 1)
    t.assert.deepStrictEqual(
      [map.fts.portals[0]?.room1, map.fts.portals[0]?.room2].toSorted((one, other) => {
        return (one ?? 0) - (other ?? 0)
      }),
      [1, 2],
    )
    t.assert.deepStrictEqual(map.fts.rooms[1]?.portals, [0])
    t.assert.deepStrictEqual(map.fts.rooms[2]?.portals, [0])
  })
})

void describe('the pragma of the tile size', () => {
  void it('builds with the tile size of the source over the one of the editor', async (t: TestContext) => {
    const map = mapOf()
    const result = await rebuildLevelFromRooms(map, `pragma tile-size 50\n${SMALL_SOURCE}`)

    // the smaller plane of five hundred units is ten by ten squares of fifty; without the pragma it would be five by
    // five squares of the default hundred
    t.assert.deepStrictEqual(countsOf(result), {
      ok: true,
      faceCount: 100,
      roomLines: [8],
      diagnostics: [],
      partial: false,
    })
    t.assert.strictEqual(map.polygons.length, 100)
  })
})
