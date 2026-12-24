import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DLF, FTS, LLF } from 'arx-convert'
import { isQuad } from 'arx-convert/utils'
import {
  ArxLightFlags,
  type ArxColor,
  type ArxInteractiveObject,
  type ArxLight,
  type ArxLLF,
  type ArxPolygon,
} from 'arx-convert/types'
import JSZip from 'jszip'
import {
  BLANK_LEVEL_ORIGIN,
  createBlankLevelFiles,
  FLAT_PRESET,
} from '../../../../src/editor/modules/level/blankLevel.ts'
import { MAP_GUARD_FAR, MAP_GUARD_SIZE } from '../../../../src/editor/modules/level/mapGuards.ts'
import { MAP_LIMIT } from '../../../../src/generator/clipToMap.ts'
import { setPlayerSpawn } from '../../../../src/editor/modules/level/entities/playerSpawn.ts'
import { BLANK_LEVEL_TEXTURE } from '../../../../src/generator/assets.ts'
import { NO_ROOM } from '../../../../src/editor/modules/rooms/roomList.ts'
import { syncGeneratedPortals } from '../../../../src/editor/modules/level/edit/generatedPortals.ts'
import { lightingProfile, paletteBakeOptionsOf } from '../../../../src/editor/modules/level/edit/lightingProfile.ts'
import { litLlfOf } from '../../../../src/editor/modules/level/edit/lightingLights.ts'
import {
  MINIMAP_OFFSETS_PATH,
  blankBmpOf,
  bmpSizeOf,
  minimapExportPathOf,
} from '../../../../src/editor/modules/level/minimap/minimap.ts'
import { EDITOR_GROUPS_PATH, EDITOR_ROOMS_PATH } from '../../../../src/editor/modules/editorFiles.ts'
import {
  ROOMS_SOURCE_PATH,
  SETTINGS_PATH,
  SOURCE_FOLDER,
} from '../../../../src/editor/modules/level/source/editorSettings.ts'
import type { StoredPose } from '../../../../src/editor/modules/level/source/maps/mapPoses.ts'
import {
  exportLevelFiles,
  exportLevelZip,
  prepareExportOf,
  exportZipNameOf,
  levelFilePath,
} from '../../../../src/editor/modules/export/exportLevel.ts'
import { buildExportDlf } from '../../../../src/editor/modules/export/level/dlf.ts'
import { buildExportFts, cellOrderedPolygonsOf } from '../../../../src/editor/modules/export/level/fts.ts'
import { buildExportLlf } from '../../../../src/editor/modules/export/level/llf.ts'
import { buildExportManifest, renumberedRoomNamesOf } from '../../../../src/editor/modules/export/level/manifest.ts'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { unpackArxFile } from '../../../../src/generator/files.ts'
import { bakeLlfColors } from '../../../../src/generator/lighting.ts'
import { Settings } from '../../../../src/generator/Settings.ts'

/**
 * Builds the Flat level (an 11×11 floor) as a map.
 *
 * @returns The map, ready to be edited.
 */
function flatMap(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

/**
 * A polygon of the test, with the fields the palette reads.
 *
 * @param colorIndex The place of its first color in the palette of the LLF.
 * @param quad Whether it is a quad (four colors) or a triangle (three).
 *
 * @returns The polygon, with the place of its colors in the palette.
 */
function polygonOf(colorIndex: number, quad: boolean): ArxPolygon {
  let flags = 0

  if (quad) {
    flags = 64
  }

  return {
    flags,
    room: 1,
    vertices: [
      { llfColorIdx: colorIndex },
      { llfColorIdx: colorIndex + 1 },
      { llfColorIdx: colorIndex + 2 },
      { llfColorIdx: colorIndex + 3 },
    ],
  } as unknown as ArxPolygon
}

/**
 * A color of the test, from its red channel.
 *
 * @param red The red channel.
 *
 * @returns The color, gray.
 */
function colorOf(red: number): ArxColor {
  return { r: red, g: red, b: red, a: 255 }
}

/**
 * A light of the test.
 *
 * @param flags The bits that mark the light.
 *
 * @returns The light, with the fields an LLF light has.
 */
function lightOf(flags: number): ArxLight {
  return {
    position: { x: 0, y: 0, z: 0 },
    color: { r: 255, g: 255, b: 255, a: 255 },
    fallStart: 0,
    fallEnd: 100,
    intensity: 1,
    exFlicker: { r: 0, g: 0, b: 0, a: 255 },
    exRadius: 0,
    exFrequency: 0,
    exSize: 0,
    exSpeed: 0,
    exFlareSize: 0,
    flags,
  }
}

void describe('buildExportLlf', () => {
  void it('rebuilds the palette in the order of the polygons of the screen', () => {
    const llf: ArxLLF = {
      header: { lastModifiedBy: '', lastModifiedAt: 0, numberOfPolygonsInFTS: 2 },
      lights: [],
      colors: [colorOf(1), colorOf(2), colorOf(3), colorOf(4), colorOf(5), colorOf(6), colorOf(7)],
    }
    // the second polygon (a quad, four colors from index 3) comes first, then the first (a triangle, from 0)
    const polygons = [polygonOf(3, true), polygonOf(0, false)]
    const exported = buildExportLlf(llf, polygons)

    assert.deepEqual(
      exported.colors.map((color) => {
        return color.r
      }),
      [4, 5, 6, 7, 1, 2, 3],
    )
    assert.equal(exported.header.numberOfPolygonsInFTS, 2)
  })

  void it('writes white for a vertex the palette does not have', () => {
    const llf: ArxLLF = {
      header: { lastModifiedBy: '', lastModifiedAt: 0, numberOfPolygonsInFTS: 1 },
      lights: [],
      colors: [colorOf(1)],
    }
    const exported = buildExportLlf(llf, [polygonOf(0, false)])

    assert.deepEqual(
      exported.colors.map((color) => {
        return color.r
      }),
      [1, 255, 255],
    )
  })

  void it('leaves the semi-dynamic lights of a switched off dynamic layer out', () => {
    const llf: ArxLLF = {
      header: { lastModifiedBy: '', lastModifiedAt: 0, numberOfPolygonsInFTS: 1 },
      lights: [lightOf(ArxLightFlags.None), lightOf(ArxLightFlags.SemiDynamic)],
      colors: [colorOf(1)],
    }
    const exported = buildExportLlf(llf, [polygonOf(0, false)], { dynamicLights: false })

    assert.equal(exported.lights.length, 1)
    assert.equal(exported.lights[0].flags, ArxLightFlags.None)
  })

  void it('leaves the static lights out, and writes a black palette with the static layer off', () => {
    const llf: ArxLLF = {
      header: { lastModifiedBy: '', lastModifiedAt: 0, numberOfPolygonsInFTS: 1 },
      lights: [lightOf(ArxLightFlags.None), lightOf(ArxLightFlags.SemiDynamic)],
      colors: [colorOf(1), colorOf(2), colorOf(3), colorOf(4)],
    }
    const exported = buildExportLlf(llf, [polygonOf(0, false)], { staticLights: false })

    assert.equal(exported.lights.length, 1)
    assert.equal(exported.lights[0].flags, ArxLightFlags.SemiDynamic)
    assert.deepEqual(exported.colors, [colorOf(0), colorOf(0), colorOf(0)])
  })

  void it('writes no light and a black palette with both layers off', () => {
    const llf: ArxLLF = {
      header: { lastModifiedBy: '', lastModifiedAt: 0, numberOfPolygonsInFTS: 1 },
      lights: [lightOf(ArxLightFlags.None), lightOf(ArxLightFlags.SemiDynamic)],
      colors: [colorOf(1), colorOf(2), colorOf(3), colorOf(4)],
    }
    const exported = buildExportLlf(llf, [polygonOf(0, false)], { staticLights: false, dynamicLights: false })

    assert.deepEqual(exported.lights, [])
    assert.deepEqual(exported.colors, [colorOf(0), colorOf(0), colorOf(0)])
  })

  void it('keeps a level without a palette without one', () => {
    const llf: ArxLLF = {
      header: { lastModifiedBy: '', lastModifiedAt: 0, numberOfPolygonsInFTS: 1 },
      lights: [],
      colors: [],
    }
    const exported = buildExportLlf(llf, [polygonOf(0, false)])

    assert.deepEqual(exported.colors, [])
    assert.equal(exported.header.numberOfPolygonsInFTS, 1)
  })
})

void describe('buildExportDlf', () => {
  void it('writes the count of the polygons of the export', () => {
    const map = flatMap()
    const exported = buildExportDlf(map.dlf, 120)

    assert.equal(exported.header.numberOfPolygonsInFTS, 120)
    // everything else is the description of the loaded level
    assert.deepEqual(exported.interactiveObjects, map.dlf.interactiveObjects)
    assert.equal(exported.header.levelIdx, map.dlf.header.levelIdx)
  })

  void it('writes the index the user gave the level', () => {
    const map = flatMap()
    const exported = buildExportDlf(map.dlf, 120, 13)

    assert.equal(exported.header.levelIdx, 13)
    assert.equal(exported.header.numberOfPolygonsInFTS, 120)
  })
})

/**
 * The build of the editor the manifest tests write, so the block is the same on every run.
 */
const editorBuild = {
  name: 'arx-fatalis-browser-editor',
  version: '0.23.1',
  commit: 'abc1234',
  builtAt: '2026-11-12',
  url: 'https://example.com/editor',
}

/**
 * The moment the manifest tests were written at.
 */
const exportedAt = '2026-11-12T20:30:00.000Z'

/**
 * The files of the level of the given index, in the order the export writes them.
 *
 * @param level The index of the level.
 *
 * @returns The paths inside the archive.
 */
function filesOf(level: number): string[] {
  return [levelFilePath(level, 'fts'), levelFilePath(level, 'dlf'), levelFilePath(level, 'llf')]
}

void describe('buildExportManifest', () => {
  void it('signs the archive with the build of the editor', () => {
    const manifest = buildExportManifest({
      seed: '590085197',
      files: filesOf(13),
      metadata: undefined,
      author: undefined,
      project: undefined,
      roomNames: undefined,
      editor: editorBuild,
      exportedAt,
    })

    assert.deepEqual(manifest, {
      seed: 590_085_197,
      name: undefined,
      version: undefined,
      description: undefined,
      author: undefined,
      project: undefined,
      roomNames: undefined,
      editor: { ...editorBuild, exportedAt },
      files: filesOf(13),
    })
  })

  void it('leaves the seed out when there is none', () => {
    const manifest = buildExportManifest({
      seed: undefined,
      files: filesOf(8),
      metadata: undefined,
      author: undefined,
      project: undefined,
      roomNames: undefined,
      editor: editorBuild,
      exportedAt,
    })

    assert.equal(manifest.seed, undefined)
    assert.deepEqual(manifest.files, filesOf(8))
  })

  void it('keeps a seed that is not a number as the text it is', () => {
    const manifest = buildExportManifest({
      seed: 'the seed of my map',
      files: filesOf(8),
      metadata: undefined,
      author: undefined,
      project: undefined,
      roomNames: undefined,
      editor: editorBuild,
      exportedAt,
    })

    assert.equal(manifest.seed, 'the seed of my map')
  })

  void it('writes a seed of digits as the number the generator writes', () => {
    const manifest = buildExportManifest({
      seed: '590085197',
      files: filesOf(8),
      metadata: undefined,
      author: undefined,
      project: undefined,
      roomNames: undefined,
      editor: editorBuild,
      exportedAt,
    })

    assert.equal(manifest.seed, 590_085_197)
  })

  void it('keeps the keys of the zip the level came from', () => {
    const manifest = buildExportManifest({
      seed: '12345',
      files: filesOf(1),
      metadata: {
        name: 'arx-map-lalees-minigame',
        version: '2.1.1',
        description: 'A map',
        author: { name: 'Lajos Meszaros' },
        project: { homepage: 'https://example.com/the-mod' },
        seed: 999,
        files: ['/the/files/of/the/zip'],
      },
      author: undefined,
      project: undefined,
      roomNames: undefined,
      editor: editorBuild,
      exportedAt,
    })

    assert.equal(manifest.name, 'arx-map-lalees-minigame')
    assert.equal(manifest.version, '2.1.1')
    assert.equal(manifest.description, 'A map')
    assert.deepEqual(manifest.author, { name: 'Lajos Meszaros' })
    assert.deepEqual(manifest.project, { homepage: 'https://example.com/the-mod' })

    // the seed of the dialog wins over the one of the base, and the files are the ones of this archive
    assert.equal(manifest.seed, 12_345)
    assert.deepEqual(manifest.files, filesOf(1))

    // the author of the zip is kept when the dialog has none
    assert.deepEqual(manifest.author, { name: 'Lajos Meszaros' })
  })

  void it('writes the author and the page the dialog read over the ones of the zip', () => {
    const manifest = buildExportManifest({
      seed: '12345',
      files: filesOf(1),
      metadata: { author: { name: 'The old author' }, project: { homepage: 'https://example.com/old' } },
      author: { name: 'Lali' },
      project: { homepage: 'https://example.com/me' },
      roomNames: { '35': "Maria's shop storefront" },
      editor: editorBuild,
      exportedAt,
    })

    assert.deepEqual(manifest.author, { name: 'Lali' })
    assert.deepEqual(manifest.project, { homepage: 'https://example.com/me' })
    assert.deepEqual(manifest.roomNames, { '35': "Maria's shop storefront" })
  })

  void it('writes the seed of the base when the dialog has none', () => {
    const manifest = buildExportManifest({
      seed: undefined,
      files: filesOf(1),
      metadata: { seed: 987 },
      author: undefined,
      project: undefined,
      roomNames: undefined,
      editor: editorBuild,
      exportedAt,
    })

    assert.equal(manifest.seed, 987)
  })
})

void describe('the corners that center the map', () => {
  void it('adds the two quads at the corners when the export centers the map', () => {
    const map = flatMap()
    const without = exportLevelFiles(map)
    const withGuards = exportLevelFiles(map, { centerMap: true })

    const plain = FTS.load(unpackArxFile(without.fts, 'fts'))
    const guarded = FTS.load(unpackArxFile(withGuards.fts, 'fts'))

    assert.equal(guarded.polygons.length, plain.polygons.length + 2)
    // the guards stand in no room, at the corners of the map: the game draws the faces of a room only
    assert.deepEqual(
      guarded.polygons
        .filter((polygon) => {
          return polygon.room === NO_ROOM
        })
        .map((polygon) => {
          return polygon.vertices.map((vertex) => {
            return [vertex.x, vertex.z]
          })
        }),
      [
        [
          [0, 0],
          [MAP_GUARD_SIZE, 0],
          [0, MAP_GUARD_SIZE],
          [MAP_GUARD_SIZE, MAP_GUARD_SIZE],
        ],
        [
          [MAP_GUARD_FAR - MAP_GUARD_SIZE, MAP_GUARD_FAR - MAP_GUARD_SIZE],
          [MAP_GUARD_FAR, MAP_GUARD_FAR - MAP_GUARD_SIZE],
          [MAP_GUARD_FAR - MAP_GUARD_SIZE, MAP_GUARD_FAR],
          [MAP_GUARD_FAR, MAP_GUARD_FAR],
        ],
      ],
    )
  })

  void it('counts the guards in the files that name the polygons', () => {
    const map = flatMap()
    const files = exportLevelFiles(map, { centerMap: true })
    const plain = exportLevelFiles(map)
    const description = DLF.load(unpackArxFile(files.dlf, 'dlf'))
    const descriptionOfThePlain = DLF.load(unpackArxFile(plain.dlf, 'dlf'))
    const lighting = LLF.load(unpackArxFile(files.llf, 'llf'))

    assert.equal(description.header.numberOfPolygonsInFTS, descriptionOfThePlain.header.numberOfPolygonsInFTS + 2)
    assert.equal(lighting.header.numberOfPolygonsInFTS, description.header.numberOfPolygonsInFTS)
  })

  void it('leaves the level alone, so the guards are not faces of the editor', () => {
    const map = flatMap()
    const before = map.polygons.length

    exportLevelFiles(map, { centerMap: true })

    assert.equal(map.polygons.length, before)
  })
})

void describe('the spawn of the level', () => {
  void it('puts a tile under a spawn that stands over a hole', async () => {
    const map = flatMap()

    // the spawn of the flat level leaves the floor and stands over a hole of the map: the export puts the tile of the
    // generator under its feet, so the player does not fall through the level on its first step
    setPlayerSpawn(map, { position: { x: -5000, y: 0, z: -5000 }, yaw: 0 })

    const files = exportLevelFiles(map)
    const scene = FTS.load(unpackArxFile(files.fts, 'fts'))
    const tile = scene.polygons.find((polygon) => {
      return polygon.vertices.every((vertex) => {
        return Math.abs(vertex.x - 1000) <= 50 && Math.abs(vertex.z - 1000) <= 50
      })
    })

    assert.notStrictEqual(tile, undefined)
    // the tile is a floor of the level around it: a quad, a hundred units of it, in the room of the nearest face, with
    // the placeholder of the generator on it, so the author sees it in the game
    assert.equal(tile?.room, 1)
    assert.equal(tile?.norm.y, -1)
    assert.equal(tile?.textureContainerId, map.textureContainerIdOfName(BLANK_LEVEL_TEXTURE))
    // the level of the editor is not touched: the tile lives in the archive
    assert.equal(map.polygons.length, 11 * 11)

    // and the archive says it put the tile there, so the dialog can tell the author
    const archive = await exportLevelZip(map, undefined, {})

    assert.equal(archive.floor, true)
  })

  void it('says nothing of a floor when the spawn stands on one', async () => {
    const archive = await exportLevelZip(flatMap(), undefined, {})

    assert.equal(archive.floor, false)
  })

  void it('refuses a spawn that stands outside the map, instead of writing a level without a player', () => {
    const map = flatMap()

    setPlayerSpawn(map, { position: { x: 20_000, y: 0, z: -6000 }, yaw: 0 })

    assert.throws(() => {
      return exportLevelFiles(map)
    }, /The spawn of the level stands outside the map: its feet are at x 26000, z 0/u)
  })
})

void describe('the faces the map cuts at the export', () => {
  void it('cuts a face that stands past the map, instead of refusing it', () => {
    const map = flatMap()
    const moved = map.polygons[3]

    assert.notStrictEqual(moved, undefined)
    // a step that pushes the face over the origin of the map: half of it stands outside it now
    map.polygons.translate([3], { x: 0, y: 0, z: -5500 })

    const files = exportLevelFiles(map)
    const scene = FTS.load(unpackArxFile(files.fts, 'fts'))

    assert.ok(
      scene.polygons.every((polygon) => {
        return polygon.vertices.every((vertex) => {
          return vertex.x >= 0 && vertex.x <= MAP_LIMIT && vertex.z >= 0 && vertex.z <= MAP_LIMIT
        })
      }),
    )
    // the part of the face that stays is written, and the level itself is not touched
    assert.equal(map.polygons.length, 11 * 11)
  })

  void it('says how many faces the map cut, and how many it left out', async () => {
    const map = flatMap()

    // one face over the origin (a part of it stays), and one that stands outside the map whole
    map.polygons.translate([3], { x: 0, y: 0, z: -5500 })
    map.polygons.translate([4], { x: 0, y: 0, z: -6000 })

    const archive = await exportLevelZip(map, undefined, {})

    assert.equal(archive.clipped, 1)
    assert.equal(archive.dropped, 1)
  })
})

void describe('buildExportFts', () => {
  void it('keeps the polygons and rebuilds the rooms and the distances', () => {
    const map = flatMap()
    const polygons = map.polygons.slice(0, 10)
    const exported = buildExportFts(map.fts, polygons)

    assert.equal(exported.polygons.length, 10)

    const roomPolygons = exported.rooms.flatMap((room) => {
      return room.polygons
    })

    assert.equal(roomPolygons.length, 10)
    assert.equal(exported.roomDistances.length, exported.rooms.length ** 2)
    assert.ok(
      exported.roomDistances.every((distance) => {
        return distance.distance === -1
      }),
    )
  })

  void it('measures the rooms through the portals, so a wall is a wall in the game too', () => {
    const map = flatMap()
    const polygons = map.polygons.map((polygon, index) => {
      const third = Math.floor((index / map.polygons.length) * 3)

      return { ...polygon, room: third + 1 }
    })

    /**
     * Builds a portal with its crossing point at a place on the x axis.
     *
     * @param first One room.
     * @param second The other room.
     * @param x Where the quad crosses.
     *
     * @returns The door between the two rooms.
     */
    function portalOf(first: number, second: number, x: number): (typeof map.fts.portals)[number] {
      const corner = { position: { x, y: 0, z: 0 } }

      return {
        room1: first,
        room2: second,
        usePortal: 0,
        polygon: { type: 0, vertices: [corner, corner, corner, corner] },
      } as unknown as (typeof map.fts.portals)[number]
    }

    // a chain of three rooms: 1 and 3 are only reachable through 2, so their pair has a path distance and the pairs
    // that share a portal keep the straight line
    const fts = {
      ...map.fts,
      rooms: [...map.fts.rooms, { portals: [], polygons: [] }, { portals: [], polygons: [] }],
      portals: [portalOf(1, 2, 0), portalOf(2, 3, 10)],
      // the file carries a matrix of its own, and the export does not trust it: the polygons of the screen are what the
      // distances are measured from, not the values of the level that was loaded
      roomDistances: [{ distance: 999, startPosition: { x: 0, y: 0, z: 0 }, endPosition: { x: 0, y: 0, z: 0 } }],
    }
    const exported = buildExportFts(fts, polygons)
    const size = exported.rooms.length
    const secondRow = size * 2
    const thirdRow = size * 3

    assert.equal(size, 4)
    assert.equal(exported.roomDistances[1 + secondRow].distance, -1)
    assert.equal(exported.roomDistances[2 + size].distance, -1)
    // the measured path, not the stale 999 of the loaded file
    assert.equal(exported.roomDistances[1 + thirdRow].distance, 10)
  })

  void it('rebuilds the portal lists of the rooms from the portals', () => {
    const map = flatMap()

    map.fts.rooms.push({ portals: [], polygons: [] })
    map.setFaceRooms(
      map.polygons.map((polygon, index) => {
        const side = polygon.vertices[0]?.x ?? 0
        let room = 1

        if (side < BLANK_LEVEL_ORIGIN.x) {
          room = 2
        }

        return { index, room }
      }),
    )
    syncGeneratedPortals(map)

    const exported = buildExportFts(map.fts, map.polygons)

    assert.equal(exported.portals.length, 1)
    // the game walks the portals from both of their rooms: the lists are rebuilt, not the ones of the loaded file
    assert.deepEqual(exported.rooms[1].portals, [0])
    assert.deepEqual(exported.rooms[2].portals, [0])
  })

  void it('drops a portal of a room that lost its polygons', () => {
    const map = flatMap()

    // a portal into a room that is not there any more (the room id is past the polygons of the export)
    const portal = {
      room1: 1,
      room2: 9,
      usePortal: 0,
      polygon: { type: 0, vertices: [] },
    } as unknown as (typeof map.fts.portals)[number]
    const fts = { ...map.fts, portals: [portal] }
    const exported = buildExportFts(fts, map.polygons.slice(0, 5))

    assert.deepEqual(exported.portals, [])
  })

  void it('refuses a level without a polygon', () => {
    const map = flatMap()

    assert.throws(() => {
      return buildExportFts(map.fts, [])
    }, /no polygon left/u)
  })

  void it('names the face that is outside the map, instead of a library error', () => {
    const map = flatMap()
    const moved = map.polygons[3]

    // a step that pushed the face past the grid of the file: the export can not place it, and it says which one
    for (const vertex of moved.vertices) {
      vertex.z = -420
    }

    assert.throws(() => {
      return buildExportFts(map.fts, map.polygons)
    }, /The face 3 is outside the map: its middle is at x .*, z -420/u)
  })
})

void describe('exportLevelFiles', () => {
  void it('leaves the faces a hidden group takes out of the view out of the files', () => {
    const map = flatMap()
    const hidden = map.polygons[0]

    if (hidden === undefined) {
      throw new TypeError('the level has no face')
    }

    map.setHiddenPolygons(new Set([hidden]))

    const files = exportLevelFiles(map)
    const scene = FTS.load(unpackArxFile(files.fts, 'fts'))
    const description = DLF.load(unpackArxFile(files.dlf, 'dlf'))
    const lighting = LLF.load(unpackArxFile(files.llf, 'llf'))

    // the level keeps the face, the archive does not: the game never draws it
    assert.equal(map.polygons.length, 121)
    assert.equal(scene.polygons.length, 120)
    assert.equal(description.header.numberOfPolygonsInFTS, 120)
    assert.equal(lighting.header.numberOfPolygonsInFTS, 120)
  })

  void it('leaves the lights and the entities of a hidden group out of the files, and bakes their light out of the palette', () => {
    const map = flatMap()
    const hiddenLight = map.llf.lights[0]

    if (hiddenLight === undefined) {
      throw new TypeError('the level has no light')
    }

    const hiddenEntity: ArxInteractiveObject = {
      identifier: 11,
      name: 'hidden/lamp',
      orientation: { a: 0, b: 0, g: 0 },
      position: { x: 0, y: 0, z: 0 },
    }
    const visibleEntity: ArxInteractiveObject = {
      identifier: 12,
      name: 'visible/lamp',
      orientation: { a: 0, b: 0, g: 0 },
      position: { x: 0, y: 0, z: 0 },
    }

    map.dlf.interactiveObjects = [hiddenEntity, visibleEntity]
    map.setHiddenLights(new Set([hiddenLight]))
    map.setHiddenEntities(new Set([hiddenEntity]))

    const before = lightingProfile.value
    lightingProfile.value = 'Arx'

    try {
      const files = exportLevelFiles(map)
      const description = DLF.load(unpackArxFile(files.dlf, 'dlf'))
      const lighting = LLF.load(unpackArxFile(files.llf, 'llf'))

      // the level keeps them, the archive does not carry them
      assert.equal(map.llf.lights.length, 1)
      assert.deepEqual(
        description.interactiveObjects.map((entity) => {
          return entity.name
        }),
        [visibleEntity.name],
      )
      assert.deepEqual(lighting.lights, [])

      const scene = { ...map.fts, polygons: [...map.visiblePolygons] }
      const baked = bakeLlfColors(scene, litLlfOf(map), paletteBakeOptionsOf(map))
      const withHiddenLight = bakeLlfColors(scene, map.llf, paletteBakeOptionsOf(map))
      const reference = buildExportLlf({ ...litLlfOf(map), colors: baked }, cellOrderedPolygonsOf(map.visiblePolygons))

      // the hidden light was lighting the floor: the palette has to differ from the one with every light
      assert.notDeepEqual(
        baked.map((color) => {
          return color.r
        }),
        withHiddenLight.map((color) => {
          return color.r
        }),
      )

      assert.deepEqual(
        lighting.colors.map((color) => {
          return [color.r, color.g, color.b]
        }),
        reference.colors.map((color) => {
          return [color.r, color.g, color.b]
        }),
      )
    } finally {
      lightingProfile.value = before
    }
  })

  void it('bakes the palette of the files from the scene they hold', () => {
    const map = flatMap()

    // the editor's palette is stale: the white of a place the face was copied from, not the light of the place it moved
    // to. The face goes under a blue light and nothing bakes it in the editor.
    map.llf.colors = [0, 1, 2, 3].map(() => {
      return { r: 255, g: 255, b: 255, a: 255 }
    })
    map.llf.lights = [
      {
        ...lightOf(ArxLightFlags.None),
        position: { x: -250, y: -20, z: -550 },
        color: { r: 0, g: 0, b: 255, a: 255 },
      },
    ]
    map.polygons.translate([0], { x: 300, y: 0, z: 0 })

    const before = lightingProfile.value
    lightingProfile.value = 'Arx'

    try {
      const files = exportLevelFiles(map)
      const exported = LLF.load(unpackArxFile(files.llf, 'llf'))
      // the reference is the same bake on the final scene: the palette of the editor must not be copied as it is
      const baked = bakeLlfColors(
        { ...map.fts, polygons: [...map.visiblePolygons] },
        map.llf,
        paletteBakeOptionsOf(map),
      )
      const reference = buildExportLlf({ ...map.llf, colors: baked }, cellOrderedPolygonsOf(map.visiblePolygons))

      // the alpha of a color is a byte of the file and a fraction in the reader: the light is its three channels
      assert.deepEqual(
        exported.colors.map((color) => {
          return [color.r, color.g, color.b]
        }),
        reference.colors.map((color) => {
          return [color.r, color.g, color.b]
        }),
      )
    } finally {
      lightingProfile.value = before
    }
  })

  void it('writes the palette in the order the FTS file writes the polygons', () => {
    const map = flatMap()

    // a palette block of its own for every face, so a color tells which face it belongs to
    let at = 0

    for (const polygon of map.polygons) {
      let count = 3

      if (isQuad(polygon)) {
        count = 4
      }

      for (let vertex = 0; vertex < count; vertex = vertex + 1) {
        polygon.vertices[vertex].llfColorIdx = at + vertex
      }

      at = at + count
    }

    map.llf.colors = Array.from({ length: at }, () => {
      return { r: 255, g: 255, b: 255, a: 255 }
    })

    // the first face of the map goes to a cell the file writes last, under a blue light. The light of the file is in
    // the space of the scene: the face moved 5000 from its corner, and the half of the floor (550) is what the scene
    // takes off the level's own coordinates
    map.polygons.translate([0], { x: 5000, y: 0, z: 5000 })
    map.llf.lights = [
      {
        ...lightOf(ArxLightFlags.None),
        position: { x: 5000 - 550, y: -20, z: 5000 - 550 },
        color: { r: 0, g: 0, b: 255, a: 255 },
      },
    ]

    const before = lightingProfile.value
    lightingProfile.value = 'Arx'

    try {
      const files = exportLevelFiles(map)
      const scene = FTS.load(unpackArxFile(files.fts, 'fts'))
      const lighting = LLF.load(unpackArxFile(files.llf, 'llf'))
      // the floor of the level ends at 6550 around its origin, and the moved face stands at 10450: the far cell is the
      // one the file writes last
      const moved = scene.polygons.find((polygon) => {
        return (polygon.vertices[0]?.x ?? 0) > 8000
      })

      assert.notEqual(moved, undefined)

      // the loader numbers the palette in the order it reads the file: the face must find its own color there
      const base = moved?.vertices[0]?.llfColorIdx ?? 0
      const color = lighting.colors[base]

      assert.notEqual(color, undefined)
      assert.ok((color?.b ?? 0) > (color?.r ?? 0))
      assert.ok((color?.b ?? 0) > 100)
    } finally {
      lightingProfile.value = before
    }
  })

  void it('writes the three packed files of the edited level', () => {
    const map = flatMap()

    map.polygons.delete([0])

    const files = exportLevelFiles(map)
    const scene = FTS.load(unpackArxFile(files.fts, 'fts'))

    assert.equal(scene.polygons.length, 120)
    assert.equal(
      scene.rooms.flatMap((room) => {
        return room.polygons
      }).length,
      120,
    )

    const description = DLF.load(unpackArxFile(files.dlf, 'dlf'))
    const lighting = LLF.load(unpackArxFile(files.llf, 'llf'))

    assert.equal(description.header.numberOfPolygonsInFTS, 120)
    assert.equal(lighting.header.numberOfPolygonsInFTS, 120)
  })

  void it('writes the index of the dialog into the description', () => {
    const map = flatMap()
    const files = exportLevelFiles(map, { levelIndex: 13 })
    const description = DLF.load(unpackArxFile(files.dlf, 'dlf'))

    assert.equal(description.header.levelIdx, 13)
  })
})

void describe('exportLevelZip', () => {
  void it('writes the textures it is given beside the level files, and lists them in the manifest', async () => {
    const map = flatMap()
    const path = 'graph/obj3d/textures/jorge-[stone].jpg'
    const bytes = new TextEncoder().encode('the placeholder of the level').buffer
    const { data, textures } = await exportLevelZip(map, undefined, {
      textures: [{ path, bytes }],
      exportedAt: '2026-11-27T10:00:00.000Z',
    })
    const archive = await JSZip.loadAsync(data)
    const file = archive.file(path)

    assert.equal(textures, 1)
    assert.notEqual(file, null)
    assert.deepEqual(new Uint8Array((await file?.async('arraybuffer')) ?? new ArrayBuffer(0)), new Uint8Array(bytes))

    const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
      readonly files?: readonly string[]
    }

    // the manifest lists every file of the archive, the textures too
    assert.equal(manifest.files?.includes(path), true)
  })

  void it('reports the steps of the export, in the order they run', async () => {
    const map = flatMap()
    const steps: number[] = []

    await exportLevelZip(map, (percent) => {
      steps.push(percent)
    })

    assert.deepEqual(steps, [0, 10, 70, 80, 90, 100])
  })

  void it('bakes the palette of the archive from the scene it holds', async () => {
    const map = flatMap()

    map.llf.colors = [0, 1, 2, 3].map(() => {
      return { r: 255, g: 255, b: 255, a: 255 }
    })
    map.llf.lights = [
      {
        ...lightOf(ArxLightFlags.None),
        position: { x: -250, y: -20, z: -550 },
        color: { r: 0, g: 0, b: 255, a: 255 },
      },
    ]
    map.polygons.translate([0], { x: 300, y: 0, z: 0 })

    const before = lightingProfile.value
    lightingProfile.value = 'Arx'

    try {
      const level = map.dlf.header.levelIdx
      const { data } = await exportLevelZip(map)
      const archive = await JSZip.loadAsync(data)
      const lighting = await archive.file(levelFilePath(level, 'llf'))?.async('arraybuffer')

      assert.notEqual(lighting, undefined)

      const exported = LLF.load(unpackArxFile(lighting as ArrayBuffer, 'llf'))
      const baked = bakeLlfColors(
        { ...map.fts, polygons: [...map.visiblePolygons] },
        map.llf,
        paletteBakeOptionsOf(map),
      )
      const reference = buildExportLlf({ ...map.llf, colors: baked }, cellOrderedPolygonsOf(map.visiblePolygons))

      assert.deepEqual(
        exported.colors.map((color) => {
          return [color.r, color.g, color.b]
        }),
        reference.colors.map((color) => {
          return [color.r, color.g, color.b]
        }),
      )
    } finally {
      lightingProfile.value = before
    }
  })

  void it('zips the files under the paths of the game', async () => {
    const map = flatMap()
    const level = map.dlf.header.levelIdx
    const { name, data } = await exportLevelZip(map)
    const archive = await JSZip.loadAsync(data)

    assert.match(name, /^arx-fatalis-browser-editor-export-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.zip$/u)
    assert.deepEqual(
      Object.values(archive.files)
        .filter((entry) => {
          return !entry.dir
        })
        .map((entry) => {
          return entry.name
        })
        .toSorted(),
      [
        levelFilePath(level, 'dlf'),
        levelFilePath(level, 'fts'),
        levelFilePath(level, 'llf'),
        SETTINGS_PATH,
        EDITOR_ROOMS_PATH,
        EDITOR_GROUPS_PATH,
        'manifest.json',
      ].toSorted(),
    )

    const scene = await archive.file(levelFilePath(level, 'fts'))?.async('arraybuffer')

    assert.notEqual(scene, undefined)
    assert.ok((scene?.byteLength ?? 0) > 0)
  })

  void it('writes the minimap to the map of the real level and lists it in the manifest', async () => {
    const map = flatMap()
    const bytes = blankBmpOf(5, 3)
    const path = minimapExportPathOf(8)
    const { data } = await exportLevelZip(map, undefined, {
      levelIndex: 8,
      minimap: { bytes },
    })
    const archive = await JSZip.loadAsync(data)
    const file = archive.file(path)
    const exported = await file?.async('arraybuffer')

    assert.equal(path, 'graph/levels/level0/map.bmp')
    assert.deepEqual(new Uint8Array(exported ?? new ArrayBuffer(0)), new Uint8Array(bytes))
    assert.equal(archive.file('graph/levels/level8/map.bmp'), null)

    const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
      readonly files?: readonly string[]
    }

    assert.equal(manifest.files?.includes(path), true)
  })

  void it('generates the minimap from the exported mesh and writes it to the map of the real level', async () => {
    const map = flatMap()
    const path = minimapExportPathOf(8)
    const { data, minimap } = await exportLevelZip(map, undefined, {
      levelIndex: 8,
      minimap: { generated: true },
    })
    const archive = await JSZip.loadAsync(data)
    const file = archive.file(path)
    const exported = await file?.async('arraybuffer')
    const size = bmpSizeOf(exported ?? new ArrayBuffer(0))

    assert.equal(path, 'graph/levels/level0/map.bmp')
    assert.notEqual(exported, undefined)
    assert.notEqual(size, undefined)
    assert.equal(minimap?.generated, true)
    assert.equal(minimap?.width, size?.width)
    assert.equal(minimap?.height, size?.height)
    assert.ok(
      new Uint8Array(exported ?? new ArrayBuffer(0), 54).some((byte) => {
        return byte !== 0
      }),
    )
    assert.equal(archive.file('graph/levels/level8/map.bmp'), null)

    const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
      readonly files?: readonly string[]
    }

    assert.equal(manifest.files?.includes(path), true)
  })

  void it('takes the bounds of the centered map into the generated minimap', async () => {
    const map = flatMap()
    const { data, minimap } = await exportLevelZip(map, undefined, {
      levelIndex: 8,
      centerMap: true,
      minimap: { generated: true },
    })
    const archive = await JSZip.loadAsync(data)
    const exported = await archive.file(minimapExportPathOf(8))?.async('arraybuffer')

    assert.deepEqual(bmpSizeOf(exported ?? new ArrayBuffer(0)), { width: 640, height: 640 })
    assert.equal(minimap?.width, 640)
    assert.equal(minimap?.height, 640)
  })

  void it('leaves the faces with the alpha texture out of the generated minimap', async () => {
    const map = flatMap()
    const alpha = map.nextTextureContainerId()

    map.addTextureContainer(alpha, 'alpha.bmp')

    for (const polygon of map.visiblePolygons) {
      polygon.textureContainerId = alpha
    }

    const { data, minimap } = await exportLevelZip(map, undefined, {
      minimap: { generated: true },
    })
    const archive = await JSZip.loadAsync(data)

    assert.equal(minimap, undefined)
    assert.equal(archive.file(minimapExportPathOf(map.dlf.header.levelIdx)), null)
  })

  void it('writes the black map of the generated size when the minimap is off', async () => {
    const map = flatMap()
    const generated = await exportLevelZip(map, undefined, {
      levelIndex: 8,
      minimap: { generated: true },
    })
    const generatedArchive = await JSZip.loadAsync(generated.data)
    const generatedBytes = await generatedArchive.file(minimapExportPathOf(8))?.async('arraybuffer')
    const blank = await exportLevelZip(map, undefined, {
      levelIndex: 8,
      minimap: { generated: true, blank: true },
    })
    const blankArchive = await JSZip.loadAsync(blank.data)
    const blankBytes = await blankArchive.file(minimapExportPathOf(8))?.async('arraybuffer')

    assert.deepEqual(bmpSizeOf(blankBytes ?? new ArrayBuffer(0)), bmpSizeOf(generatedBytes ?? new ArrayBuffer(0)))
    assert.equal(
      new Uint8Array(blankBytes ?? new ArrayBuffer(0), 54).some((byte) => {
        return byte !== 0
      }),
      false,
    )
    assert.equal(blank.minimap?.generated, true)
  })

  void it('writes the full offsets file the minimap asks for and lists it in the manifest', async () => {
    const map = flatMap()
    const offsets = new TextEncoder().encode('Level0 0 0\nLevel1 0 0\n').buffer
    const { data } = await exportLevelZip(map, undefined, {
      levelIndex: 25,
      minimap: { generated: true },
      minimapOffsets: offsets,
    })
    const archive = await JSZip.loadAsync(data)
    const exported = await archive.file(MINIMAP_OFFSETS_PATH)?.async('arraybuffer')

    assert.deepEqual(new Uint8Array(exported ?? new ArrayBuffer(0)), new Uint8Array(offsets))

    const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
      readonly files?: readonly string[]
    }

    assert.equal(manifest.files?.includes(MINIMAP_OFFSETS_PATH), true)
  })

  void it('writes the edited scripts into the archive as ISO 8859-15', async () => {
    const map = flatMap()
    const path = 'graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl'
    const { data } = await exportLevelZip(map, undefined, {
      scriptEdits: new Map([[path, 'SET #x "€"\nSET #y "😀"\n']]),
    })
    const archive = await JSZip.loadAsync(data)
    const bytes = await archive.file(path)?.async('uint8array')

    assert.notEqual(bytes, undefined)
    assert.equal(new TextDecoder('iso-8859-15').decode(bytes), 'SET #x "€"\r\nSET #y ""\r\n')

    const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
      readonly files?: readonly string[]
    }

    assert.equal(manifest.files?.includes(path), true)
  })

  void it('keeps the level it was made from, and its steps, when the level has some', async () => {
    const map = flatMap()
    const record = { version: 1, kind: 'deleteFaces', faces: [0] } as const
    const { data } = await exportLevelZip(map, undefined, {
      levelIndex: 13,
      seed: '590085197',
      exportedAt: '2026-11-12T20:30:00.000Z',
      history: { records: [record], position: 1 },
    })
    const archive = await JSZip.loadAsync(data)
    const entries = Object.values(archive.files).map((entry) => {
      return entry.name
    })

    // the source goes under the folder of the editor, with the paths of the game, and the steps beside the manifest
    const level = map.dlf.header.levelIdx
    const written = new Set(entries)
    function sourcePath(kind: 'fts' | 'dlf' | 'llf'): string {
      return `editor/source/${levelFilePath(level, kind).replace(/^\//u, '')}`
    }

    assert.ok(written.has(sourcePath('fts')))
    assert.ok(written.has(sourcePath('dlf')))
    assert.ok(written.has(sourcePath('llf')))
    assert.ok(written.has(SETTINGS_PATH))

    // the source is the level the map was built from, byte for byte
    const source = await archive.file(sourcePath('fts'))?.async('arraybuffer')

    assert.deepEqual(new Uint8Array(source ?? new ArrayBuffer(0)), new Uint8Array(map.source.fts))

    // the steps are in the settings of the editor, with the fingerprint of that level, so a replay lands on it
    const settings = JSON.parse((await archive.file(SETTINGS_PATH)?.async('string')) ?? '{}') as {
      readonly history?: {
        readonly version?: number
        readonly fingerprint?: string
        readonly records?: readonly unknown[]
        readonly position?: number
      }
    }

    assert.equal(settings.history?.version, 2)
    assert.equal(settings.history?.fingerprint, map.fingerprint)
    assert.deepEqual(settings.history?.records, [record])
    assert.equal(settings.history?.position, 1)

    // and the manifest lists every file of the archive: the level, the source and the settings
    const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
      readonly files?: readonly string[]
    }

    assert.deepEqual(manifest.files, [
      levelFilePath(13, 'fts'),
      levelFilePath(13, 'dlf'),
      levelFilePath(13, 'llf'),
      SETTINGS_PATH,
      EDITOR_ROOMS_PATH,
      EDITOR_GROUPS_PATH,
      sourcePath('fts'),
      sourcePath('dlf'),
      sourcePath('llf'),
    ])
  })

  void it('writes the settings of the editor without a source when the level has no steps', async () => {
    const camera: StoredPose = { position: [120, -60, 430], rotation: [10, 45, 0] }
    const { data } = await exportLevelZip(flatMap(), undefined, { camera })
    const archive = await JSZip.loadAsync(data)
    const entries = new Set(
      Object.values(archive.files).map((entry) => {
        return entry.name
      }),
    )

    // the pose of the camera is the state of the editor: it goes into the settings, and the settings into the manifest
    assert.ok(entries.has(SETTINGS_PATH))
    assert.equal(
      [...entries].some((entry) => {
        return entry.startsWith(SOURCE_FOLDER)
      }),
      false,
    )

    const settings = JSON.parse((await archive.file(SETTINGS_PATH)?.async('string')) ?? '{}') as {
      readonly camera?: unknown
      readonly history?: unknown
    }

    assert.deepEqual(settings.camera, camera)
    assert.equal(settings.history, undefined)
  })

  void it('minifies the settings of the editor, which carry the steps of a big level', async () => {
    const map = flatMap()
    const record = { version: 1, kind: 'deleteFaces', faces: [0] } as const
    const { data } = await exportLevelZip(map, undefined, { history: { records: [record], position: 1 } })
    const archive = await JSZip.loadAsync(data)
    const text = (await archive.file(SETTINGS_PATH)?.async('string')) ?? ''

    // the steps of an import are hundreds of megabytes of JSON: the indentation is a waste, and the editor is the only
    // reader of the file
    assert.equal(text.includes('\n'), false)
    assert.deepEqual((JSON.parse(text) as { readonly history?: { readonly records?: unknown } }).history?.records, [
      record,
    ])
  })

  void it('writes the names of the rooms and the groups into the editor folder', async () => {
    const { data } = await exportLevelZip(flatMap(), undefined, {
      roomNames: { '1': 'The yard' },
      groups: [{ id: 1, name: 'the floor', faces: [0, 1] }],
    })
    const archive = await JSZip.loadAsync(data)
    const rooms = JSON.parse((await archive.file(EDITOR_ROOMS_PATH)?.async('string')) ?? '{}') as unknown
    const groups = JSON.parse((await archive.file(EDITOR_GROUPS_PATH)?.async('string')) ?? '{}') as unknown

    assert.deepEqual(rooms, { version: 1, roomNames: { '1': 'The yard' } })
    assert.deepEqual(groups, { version: 2, groups: [{ id: 1, name: 'the floor', faces: [0, 1] }] })
  })

  void it('writes the level under the index and the seed of the dialog', async () => {
    const map = flatMap()
    const { data } = await exportLevelZip(map, undefined, {
      levelIndex: 13,
      seed: '590085197',
      exportedAt: '2026-11-12T20:30:00.000Z',
    })
    const archive = await JSZip.loadAsync(data)
    const raw = (await archive.file('manifest.json')?.async('string')) ?? '{}'

    // the manifest says what the level is made with, and the three files are under the index of the dialog
    const manifest = JSON.parse(raw) as Record<string, unknown>

    assert.deepEqual(manifest.files, [...filesOf(13), SETTINGS_PATH, EDITOR_ROOMS_PATH, EDITOR_GROUPS_PATH])
    assert.equal(manifest.seed, 590_085_197)

    // one signing key, the editor's: two of them would say the same thing twice
    assert.equal('generator' in manifest, false)

    // the block of the editor is the build, and a key without a value is not written at all
    assert.deepEqual(manifest.editor, {
      name: 'arx-fatalis-browser-editor',
      version: 'local',
      commit: 'local',
      builtAt: 'local',
      url: 'https://github.com/arx-tools/arx-fatalis-browser-editor',
      exportedAt: '2026-11-12T20:30:00.000Z',
    })
    assert.equal('name' in manifest, false)
    assert.equal('camera' in manifest, false)
    assert.notEqual(archive.file(levelFilePath(13, 'fts')), null)
    assert.notEqual(archive.file(levelFilePath(13, 'dlf')), null)
    assert.notEqual(archive.file(levelFilePath(13, 'llf')), null)

    // the description carries the index too, so the game reads the level as the level 13
    const description = (await archive.file(levelFilePath(13, 'dlf'))?.async('arraybuffer')) ?? new ArrayBuffer(0)

    assert.ok(description.byteLength > 0)
    assert.equal(DLF.load(unpackArxFile(description, 'dlf')).header.levelIdx, 13)
  })

  void it('writes the .rooms source of the level beside the archive, whatever the history says', async () => {
    const { source } = FLAT_PRESET
    const { data } = await exportLevelZip(flatMap(), undefined, { roomsSource: source, roomsSourceMode: 'own' })
    const archive = await JSZip.loadAsync(data)
    const entries = Object.values(archive.files).map((entry) => {
      return entry.name
    })
    const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
      readonly files?: readonly string[]
    }
    const settings = JSON.parse((await archive.file(SETTINGS_PATH)?.async('string')) ?? '{}') as {
      readonly history?: unknown
      readonly roomsSourceMode?: string
    }

    assert.equal(await archive.file(ROOMS_SOURCE_PATH)?.async('string'), source)
    assert.equal(manifest.files?.includes(ROOMS_SOURCE_PATH), true)
    assert.equal(settings.roomsSourceMode, 'own')
    assert.equal(settings.history, undefined)
    // the source of a blank level is the whole level: the result of the archive already carries it
    assert.equal(
      entries.some((entry) => {
        return entry.startsWith(SOURCE_FOLDER)
      }),
      false,
    )
  })

  void it('writes the level of the files of an additive source, so an import can add the source again', async () => {
    const { source } = FLAT_PRESET
    const { data } = await exportLevelZip(flatMap(), undefined, {
      roomsSource: source,
      roomsSourceMode: 'additive',
    })
    const archive = await JSZip.loadAsync(data)
    const entries = Object.values(archive.files).map((entry) => {
      return entry.name
    })
    const settings = JSON.parse((await archive.file(SETTINGS_PATH)?.async('string')) ?? '{}') as {
      readonly roomsSourceMode?: string
    }

    assert.equal(settings.roomsSourceMode, 'additive')
    assert.equal(
      entries.some((entry) => {
        return entry.startsWith(SOURCE_FOLDER)
      }),
      true,
    )
  })
})

void describe('the room numbering of the file', () => {
  void it('writes the rooms of the level without the holes', () => {
    const files = createBlankLevelFiles(FLAT_PRESET)
    const map = new ArxMap(files.dlf, files.fts, files.llf)
    const polygon = map.polygons[0]

    // a face of the level takes room 7: the file must not carry room 2 ... 6 with nothing in them
    if (polygon !== undefined) {
      polygon.room = 7
    }

    const fts = buildExportFts(map.fts, map.polygons)
    const rooms = [
      ...new Set(
        fts.polygons.map((one) => {
          return one.room
        }),
      ),
    ].toSorted((one, other) => {
      return one - other
    })

    // the room of the outside stays at 0, and the two rooms of the level are 1 and 2
    assert.equal(fts.rooms.length, 3)
    assert.deepEqual(rooms, [1, 2])
    assert.equal(fts.roomDistances.length, 9)
  })

  void it('keeps the names with their rooms', () => {
    const files = createBlankLevelFiles(FLAT_PRESET)
    const map = new ArxMap(files.dlf, files.fts, files.llf)
    const polygon = map.polygons[0]

    if (polygon !== undefined) {
      polygon.room = 7
    }

    assert.deepEqual(renumberedRoomNamesOf({ '7': 'The vault' }, map.polygons), { '2': 'The vault' })
  })
})

void describe('exportZipNameOf', () => {
  void it('names the archive after the time of the export', () => {
    assert.equal(
      exportZipNameOf(new Date(2026, 10, 24, 14, 9, 12)),
      'arx-fatalis-browser-editor-export-2026-11-24T14-09-12.zip',
    )
  })

  void it('pads a month, a day, an hour and a second of one digit', () => {
    assert.equal(
      exportZipNameOf(new Date(2026, 0, 5, 3, 4, 5)),
      'arx-fatalis-browser-editor-export-2026-01-05T03-04-05.zip',
    )
  })
})

void describe('the texture batches of a level that is too big', () => {
  /**
   * The Flat level with more faces than a batch of the game may hold.
   *
   * @param count How many faces to add to the floor, in the room of its first face.
   *
   * @returns The map, ready to be exported.
   *
   * @throws When the Flat level has no face to copy.
   */
  function crowdedMapOf(count: number): ArxMap {
    const map = flatMap()
    const face = map.polygons[0]

    if (face === undefined) {
      throw new Error('the flat level has no face')
    }

    map.polygons.push(
      ...Array.from({ length: count }, () => {
        return { ...face, room: face.room }
      }),
    )

    // the visible faces are a list of their own (a group that hides its faces leaves it): a hidden set is the public
    // step that writes the view again, and the two calls below put every face of the level back into it
    map.setHiddenPolygons(new Set([face]))
    map.setHiddenPolygons(new Set())

    return map
  }

  void it('leaves the batches of a level that fits alone', () => {
    const prepared = prepareExportOf(flatMap())

    assert.deepEqual(prepared.copies, [])
    assert.deepEqual(prepared.fts.textureContainers, flatMap().fts.textureContainers)
  })

  void it('gives a container of a name no source has the placeholder', () => {
    // the copy of the crowded level is a container of its own: the export of a level whose zip has no file for it
    const map = crowdedMapOf(12_000)
    const prepared = prepareExportOf(map, { placeholderNames: new Set(['jorge-[stone]~2.jpg']) })
    const before = prepareExportOf(map)

    // the level draws with the placeholder of the generator, and the faces keep the container the split gave them
    assert.equal(prepared.fts.textureContainers.at(-1)?.filename, 'jorge-[stone].jpg')
    assert.equal(before.fts.textureContainers.at(-1)?.filename, 'jorge-[stone]~2.jpg')
    assert.deepEqual(
      prepared.polygons.map((polygon) => {
        return polygon.textureContainerId
      }),
      before.polygons.map((polygon) => {
        return polygon.textureContainerId
      }),
    )
  })

  void it('gives the faces over the limit a copy of the texture', () => {
    const map = crowdedMapOf(12_000)
    const prepared = prepareExportOf(map)
    const copy = prepared.copies[0]

    assert.deepEqual(copy, { name: 'jorge-[stone]~2.jpg', from: BLANK_LEVEL_TEXTURE })
    assert.equal(prepared.fts.textureContainers.length, map.fts.textureContainers.length + 1)
    assert.equal(prepared.polygons.length, 12_121)

    const copyId = prepared.fts.textureContainers.at(-1)?.id
    const onCopy = prepared.polygons.filter((polygon) => {
      return polygon.textureContainerId === copyId
    }).length

    // a batch holds 10 922 quads (65 535 indices of six), and the rest of the faces draw with the copy
    assert.equal(onCopy, 12_121 - 10_922)
  })

  void it('carries the copy under the extension of the file it came from', async () => {
    const map = crowdedMapOf(12_000)
    const bytes = new TextEncoder().encode('the floor of the level').buffer
    const { data, copies, uncopied, textures } = await exportLevelZip(map, undefined, {
      readTextureFile: async () => {
        // a tick of the event loop: the page reads the file of a copy the same way
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0)
        })

        return { bytes, extension: '.png' }
      },
    })
    const archive = await JSZip.loadAsync(data)
    const path = 'graph/obj3d/textures/jorge-[stone]~2.png'
    const file = archive.file(path)
    const level = map.dlf.header.levelIdx
    const scene = await archive.file(levelFilePath(level, 'fts'))?.async('arraybuffer')
    const fts = FTS.load(unpackArxFile(scene as ArrayBuffer, 'fts'))

    assert.equal(copies, 1)
    assert.deepEqual(uncopied, [])
    assert.equal(textures, 1)
    assert.notEqual(file, null)
    assert.deepEqual(new Uint8Array((await file?.async('arraybuffer')) ?? new ArrayBuffer(0)), new Uint8Array(bytes))

    // the copy is a container of the file with the name of the FTS, which keeps the extension of the level's name
    assert.deepEqual(fts.textureContainers.at(-1), {
      id: fts.textureContainers.at(-1)?.id,
      filename: 'jorge-[stone]~2.jpg',
    })

    const manifest = JSON.parse((await archive.file('manifest.json')?.async('string')) ?? '{}') as {
      readonly files?: readonly string[]
    }

    assert.equal(manifest.files?.includes(path), true)
  })

  void it('says which copies the archive does not carry, when no source has their bytes', async () => {
    const { copies, uncopied } = await exportLevelZip(crowdedMapOf(12_000))

    assert.equal(copies, 0)
    assert.deepEqual(uncopied, ['jorge-[stone]~2.jpg'])
  })
})
