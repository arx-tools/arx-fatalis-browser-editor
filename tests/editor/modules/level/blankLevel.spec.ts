import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { ArxPolygon } from 'arx-convert/types'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../src/generator/Settings.ts'
import {
  BLANK_LEVEL_ORIGIN,
  BLANK_LEVEL_TILE_SIZE,
  createBlankLevelFiles,
  FLAT_PRESET,
  FLAT_ROOMS_SOURCE,
  MINIMAL_PRESET,
  NEW_LEVEL_PRESETS,
  type NewLevelPreset,
} from '../../../../src/editor/modules/level/blankLevel.ts'
import { createBlankLevelSource, loadLevel } from '../../../../src/editor/modules/level/source/levelSource.ts'
import { NO_ROOM } from '../../../../src/editor/modules/rooms/roomList.ts'
import { BLANK_LEVEL_TEXTURE, GENERATOR_ASSETS } from '../../../../src/generator/assets.ts'

/**
 * Reads the floor of a blank level: the faces in a room, without the guard the map has.
 *
 * @param map The map of the blank level.
 *
 * @returns The polygons of the floor.
 */
function floorOf(map: ArxMap): ArxPolygon[] {
  return map.polygons.filter((polygon) => {
    return polygon.room !== NO_ROOM
  })
}

/**
 * Builds the map of a blank level the way the editor does: the three files go through the same loader the original
 * levels do.
 *
 * @param preset How the floor of the level starts, `Minimal` by default.
 *
 * @returns The map of its floor.
 */
function blankMap(preset?: NewLevelPreset): ArxMap {
  const files = createBlankLevelFiles(preset)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '123456789' }) })
}

void describe('createBlankLevelFiles', () => {
  void it('gives the three packed files', () => {
    const files = createBlankLevelFiles()

    assert.ok(files.dlf.byteLength > 0)
    assert.ok(files.fts.byteLength > 0)
    assert.ok(files.llf.byteLength > 0)
  })

  void it('carries the model face of the source before the bake', () => {
    const files = createBlankLevelFiles(FLAT_PRESET)

    assert.strictEqual(files.modelPolygons?.length, 1)
    assert.strictEqual(files.modelPolygons?.[0]?.area, 1100 * 1100)
  })

  void it('makes a level of one quad', () => {
    const map = blankMap()

    assert.deepEqual(map.statistics, {
      faceCount: 1,
      triangleCount: 0,
      quadCount: 1,
      lightCount: 0,
      anchorCount: 0,
      portalCount: 0,
    })
    assert.equal(floorOf(map).length, 1)
    // a quad is two triangles, so six vertices in the geometry of the mesh
    assert.equal(map.solidMeshes[0].geometry.getAttribute('position').count, 6)
  })

  void it('starts in the middle of the game map, and stores the positions relative to it', () => {
    const map = blankMap()
    const half = BLANK_LEVEL_TILE_SIZE / 2
    const vertices = floorOf(map)[0]?.vertices ?? []

    // a level of the game is a square of 16000 units, and the polygons of a level are absolute: a new one stands around
    // 6000/0/6000 of it, not around 0 (2026-11-26, the owner)
    assert.deepEqual(map.scenePosition, { x: BLANK_LEVEL_ORIGIN.x, y: BLANK_LEVEL_ORIGIN.y, z: BLANK_LEVEL_ORIGIN.z })
    assert.deepEqual(
      vertices.map((vertex) => {
        return [vertex.x, vertex.z]
      }),
      [
        [BLANK_LEVEL_ORIGIN.x - half, BLANK_LEVEL_ORIGIN.z - half],
        [BLANK_LEVEL_ORIGIN.x + half, BLANK_LEVEL_ORIGIN.z - half],
        [BLANK_LEVEL_ORIGIN.x - half, BLANK_LEVEL_ORIGIN.z + half],
        [BLANK_LEVEL_ORIGIN.x + half, BLANK_LEVEL_ORIGIN.z + half],
      ],
    )
    // the player is stored relative to the scene position, so the origin of the level does not move it: the middle of
    // the floor is 0 from the scene
    assert.deepEqual(map.player.position, { x: 0, y: -170, z: 0 })
  })

  void it('keeps the plane of the Flat preset around the origin', () => {
    const map = blankMap(FLAT_PRESET)
    const half = (11 * BLANK_LEVEL_TILE_SIZE) / 2
    const xs = floorOf(map).flatMap((polygon) => {
      return polygon.vertices.map((vertex) => {
        return vertex.x
      })
    })

    assert.equal(Math.min(...xs), BLANK_LEVEL_ORIGIN.x - half)
    assert.equal(Math.max(...xs), BLANK_LEVEL_ORIGIN.x + half)
  })

  void it('names the texture of the floor, which is the own one of the generator', () => {
    const map = blankMap()
    const texture = map.polygons[0]?.textureContainerId ?? 0

    assert.equal(map.textureNameOf(texture), BLANK_LEVEL_TEXTURE)
    // the container id is the first one: a level that brings its own files numbers them from 1
    assert.equal(texture, 1)
  })

  void it('has the texture file it names', async () => {
    const url = GENERATOR_ASSETS[BLANK_LEVEL_TEXTURE]
    const file = await readFile(fileURLToPath(url))

    // the level stores the plain name, the build stores the file under a url: the two have to meet
    assert.ok(file.byteLength > 0)
  })

  void it('has no wall, no light and nothing else in it', () => {
    const map = blankMap()

    assert.equal(map.lights.length, 0)
    assert.equal(map.meshes.length, 1)
  })

  void it('lights the Flat preset with one light over the middle of the floor', () => {
    const map = blankMap(FLAT_PRESET)

    // the plane the editor opens with is a place to build in, and the light of the level is the first thing to see
    // (2026-11-20, the owner); the game's Y axis points down, so the light hangs over the floor at a negative one
    assert.equal(map.lights.length, 1)
    // the light of a room hangs over the middle of it: the floor is at 0 and the room is 500 high, so it is 250 up
    assert.deepEqual(map.lights[0]?.position, { x: 0, y: -250, z: 0 })
    // the file keeps the three channels of a light's color: the alpha comes back as the reader normalizes it
    assert.deepEqual([map.lights[0]?.color.r, map.lights[0]?.color.g, map.lights[0]?.color.b], [255, 230, 190])
  })
})

void describe('the presets of a new level', () => {
  void it('lists Minimal and then Flat', () => {
    assert.deepEqual(
      NEW_LEVEL_PRESETS.map((preset) => {
        return preset.name
      }),
      ['Minimal', 'Flat'],
    )
  })

  void it('starts with the Minimal one', () => {
    assert.equal(floorOf(blankMap()).length, 1)
    assert.ok(MINIMAL_PRESET.source.includes('room add 100 500 100 plane'))
    assert.equal(NEW_LEVEL_PRESETS[0], MINIMAL_PRESET)
  })

  void it('leaves the floor of the plane implicit in the source', () => {
    // the parser gives a face the definition does not name the default texture of the generator, which is the floor of
    // the blank level: the block needs only the two sides it turns off
    assert.equal(FLAT_ROOMS_SOURCE.includes('floor '), false)
    assert.equal(MINIMAL_PRESET.source.includes('floor '), false)
    assert.ok(FLAT_ROOMS_SOURCE.startsWith('define plane {\n  ceiling off\n  wall off\n}'))
  })

  void it('makes an 11×11 plane of tiles on the Flat one', () => {
    const map = blankMap(FLAT_PRESET)
    const half = (11 * BLANK_LEVEL_TILE_SIZE) / 2
    const corners = floorOf(map).flatMap((polygon) => {
      return polygon.vertices
    })
    const xs = corners.map((vertex) => {
      return vertex.x
    })
    const zs = corners.map((vertex) => {
      return vertex.z
    })

    assert.equal(floorOf(map).length, 11 * 11)
    assert.equal(map.statistics.faceCount, 11 * 11)
    // the plane stands around the origin of the level: the scene sits in the middle of it, and the player is measured
    // from there
    assert.deepEqual([Math.min(...xs), Math.max(...xs)], [BLANK_LEVEL_ORIGIN.x - half, BLANK_LEVEL_ORIGIN.x + half])
    assert.deepEqual([Math.min(...zs), Math.max(...zs)], [BLANK_LEVEL_ORIGIN.z - half, BLANK_LEVEL_ORIGIN.z + half])
    assert.deepEqual(map.player.position, { x: 0, y: -170, z: 0 })
  })
})

void describe('createBlankLevelSource', () => {
  void it('names itself, so a picker can show it', () => {
    assert.equal(createBlankLevelSource().label, 'Blank level')
  })

  void it('builds its files without a network', () => {
    const files = createBlankLevelSource().load()

    assert.ok(!(files instanceof Promise))
  })

  void it('builds the same level as the files do', async () => {
    const map = await loadLevel(createBlankLevelSource())

    assert.equal(map.statistics.faceCount, 1)
    assert.equal(map.statistics.quadCount, 1)
  })
})
