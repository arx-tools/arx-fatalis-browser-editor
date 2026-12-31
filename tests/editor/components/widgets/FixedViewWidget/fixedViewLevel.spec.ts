import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Scene, Vector3, type LineSegments, type Mesh } from 'three'
import type { ArxFog, ArxInteractiveObject } from 'arx-convert/types'
import {
  createFixedViewLevel,
  type FixedViewLevel,
} from '../../../../../src/editor/components/widgets/FixedViewWidget/fixedViewLevel.ts'
import { ArxMap } from '../../../../../src/generator/ArxMap.ts'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../../src/editor/modules/level/blankLevel.ts'
import { Settings } from '../../../../../src/generator/Settings.ts'

/**
 * What the level reads from the widget in a test: the switches and the revision of the rooms, which the test changes.
 */
type Switches = {
  mesh: boolean
  anchors: boolean
  anchorTicks: boolean
  rooms: boolean
  portals: boolean
  zones: boolean
  wireframe: boolean
  exportGrid: boolean
  lit: ReadonlySet<number>
  active: ReadonlySet<number>
  renaming: number | undefined
  revision: number
}

/**
 * Builds the blank level of the editor, whose faces are all in room 1.
 *
 * @returns The level, ready to be read.
 */
function mapOf(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

/**
 * Builds a fog of the DLF at a known place.
 *
 * @returns The fog the level holds.
 */
function fogOf(): ArxFog {
  return {
    position: { x: 10, y: 20, z: 30 },
    color: { r: 69, g: 86, b: 70, a: 1 },
    size: 80,
    special: 0,
    scale: 1,
    move: { x: 1, y: 0, z: 0 },
    orientation: { a: 0, b: 0, g: 0 },
    speed: 1,
    rotateSpeed: 0.001,
    toLive: 6400,
    frequency: 17,
  }
}

/**
 * Builds the level of a fixed view over an empty scene.
 *
 * @param over The switches the test starts with, beside the defaults.
 *
 * @returns The level, its scene and the switches the test can change.
 */
function levelOf(over: Partial<Switches> = {}): { level: FixedViewLevel; scene: Scene; switches: Switches } {
  const switches: Switches = {
    mesh: true,
    anchors: false,
    anchorTicks: true,
    rooms: false,
    portals: true,
    zones: false,
    wireframe: false,
    exportGrid: true,
    lit: new Set(),
    active: new Set(),
    renaming: undefined,
    revision: 0,
    ...over,
  }
  const scene = new Scene()
  const level = createFixedViewLevel({
    scene,
    isMeshVisible: (): boolean => {
      return switches.mesh
    },
    isAnchorsVisible: (): boolean => {
      return switches.anchors
    },
    isAnchorTicksVisible: (): boolean => {
      return switches.anchorTicks
    },
    isRoomColorsVisible: (): boolean => {
      return switches.rooms
    },
    isPortalsVisible: (): boolean => {
      return switches.portals
    },
    isZonesVisible: (): boolean => {
      return switches.zones
    },
    isWireframeVisible: (): boolean => {
      return switches.wireframe
    },
    isExportGridVisible: (): boolean => {
      return switches.exportGrid
    },
    hoverRooms: (): ReadonlySet<number> => {
      return switches.lit
    },
    activeRooms: (): ReadonlySet<number> => {
      return switches.active
    },
    inspectorHoverRooms: (): ReadonlySet<number> => {
      return switches.lit
    },
    renamingRoom: (): number | undefined => {
      return switches.renaming
    },
    roomRevision: (): number => {
      return switches.revision
    },
  })

  return { level, scene, switches }
}

/**
 * Counts the objects of a scene a test asks for.
 *
 * @param scene The scene to walk.
 * @param wanted What the objects should be: a mesh, a line of the wireframe or the portals.
 *
 * @returns The number of the objects of that kind in the scene.
 */
function countOf(scene: Scene, wanted: 'mesh' | 'line'): number {
  let count = 0

  for (const child of scene.children) {
    if (wanted === 'mesh' && (child as Mesh).isMesh) {
      count = count + 1
    }

    if (wanted === 'line' && (child as LineSegments).isLineSegments) {
      count = count + 1
    }
  }

  return count
}

void describe('createFixedViewLevel', () => {
  void it('reads the level into the scene', () => {
    const map = mapOf()
    const { level, scene } = levelOf()

    level.show(map)

    assert.equal(level.meshes().length, map.solidMeshes.length)
    // the wrappers of the level, the room map, the three layers of the room tint (TODO 380) and the mark of the lines of
    // the caret of the `.rooms` editor (TODO 426)
    assert.equal(countOf(scene, 'mesh'), map.solidMeshes.length + 5)
    assert.equal(countOf(scene, 'line'), 1)

    assert.ok(
      level.meshes().every((mesh) => {
        return scene.children.includes(mesh)
      }),
    )

    assert.equal(level.player(), map.player.position)
    assert.equal(level.scenePosition(), map.scenePosition)
    assert.equal(level.lightMarks().length, map.lights.length)
    assert.equal(level.entityMarks().length, map.dlf.interactiveObjects.length)
    assert.equal(level.fogMarks().length, map.dlf.fogs.length)
  })

  void it('reads the entities of the level into dots, and follows a move', () => {
    const map = mapOf()
    const entity: ArxInteractiveObject = {
      name: 'goblin_base_0001',
      position: { x: 10, y: 20, z: 30 },
      orientation: { a: 0, b: 0, g: 0 },
      identifier: 1,
    }

    map.dlf.interactiveObjects.push(entity)

    const { level } = levelOf()

    level.show(map)

    assert.equal(level.entityMarks().length, 1)
    assert.equal(level.entityMarks()[0]?.entity, entity)
    // the game's place, mirrored into the space of three: (x, y) is negated, z is kept
    assert.deepEqual(level.entityMarks()[0]?.position, new Vector3(-10, -20, 30))

    // the editor moves an entity in place: the view reads the place again, and the dot follows it
    entity.position.y = 40
    level.refreshMarks()

    assert.deepEqual(level.entityMarks()[0]?.position, new Vector3(-10, -40, 30))

    level.hide()

    assert.deepEqual(level.entityMarks(), [])
  })

  void it('reads the fogs of the level into circles, and lets them go', () => {
    const map = mapOf()
    const fog = fogOf()

    map.dlf.fogs.push(fog)

    const { level } = levelOf()

    level.show(map)

    assert.equal(level.fogMarks().length, 1)
    assert.equal(level.fogMarks()[0]?.fog, fog)
    // the game's place, mirrored into the space of three: (x, y) is negated, z is kept
    assert.deepEqual(level.fogMarks()[0]?.position, new Vector3(-10, -20, 30))

    level.hide()

    assert.deepEqual(level.fogMarks(), [])
  })

  void it('takes the level out of the scene again', () => {
    const { level, scene } = levelOf()

    level.show(mapOf())
    level.hide()

    assert.equal(scene.children.length, 0)
    assert.equal(level.meshes().length, 0)
    assert.equal(level.player(), undefined)
    assert.equal(level.bounds(), undefined)
    assert.equal(level.scenePosition(), undefined)
    assert.deepEqual(level.lightMarks(), [])
    assert.deepEqual(level.fogMarks(), [])
  })

  void it('draws the room map instead of the surfaces, by the switches', () => {
    const { level, scene, switches } = levelOf({ rooms: true })

    level.show(mapOf())

    /**
     * Counts the visible meshes of the scene: the wrappers of the level and the room map.
     *
     * @returns The number of the meshes the view would draw.
     */
    function visibleMeshes(): number {
      return scene.children.filter((child) => {
        return (child as Mesh).isMesh && child.visible
      }).length
    }

    // the room map is the only visible mesh: the surfaces are off, and the map stands in their place
    assert.equal(visibleMeshes(), 1)

    switches.rooms = false
    level.setMeshVisible(true)

    // the surfaces are back, and the room map is hidden
    assert.equal(visibleMeshes(), level.meshes().length)

    switches.rooms = true
    level.setMeshVisible(true)

    assert.equal(visibleMeshes(), 1)

    level.setMeshVisible(false)

    // the switch takes the map with the surfaces: the view draws no mesh at all
    assert.equal(visibleMeshes(), 0)
  })

  void it('shows the wireframe on its switch, beside the portals', () => {
    const { level, scene } = levelOf()

    level.show(mapOf())

    assert.equal(countOf(scene, 'line'), 1)

    level.setWireframeVisible(true)

    assert.equal(countOf(scene, 'line'), 2)

    level.setWireframeVisible(false)

    assert.equal(countOf(scene, 'line'), 1)
  })

  void it('reads the selection into the fill', () => {
    const map = mapOf()
    const { level, scene } = levelOf()

    level.show(map)

    const withoutSelection = countOf(scene, 'mesh')
    const polygon = map.polygons[0]

    level.setSelection([polygon], () => {
      return false
    })

    assert.equal(countOf(scene, 'mesh'), withoutSelection + 1)

    level.setSelection([], () => {
      return false
    })

    assert.equal(countOf(scene, 'mesh'), withoutSelection)
  })

  void it('frees the level on dispose', () => {
    const { level, scene } = levelOf()

    level.show(mapOf())
    level.dispose()

    assert.equal(scene.children.length, 0)
    assert.equal(level.meshes().length, 0)

    // a refresh without a level has nothing to read, and it does not wake anything up
    level.refreshMarks()

    assert.deepEqual(level.entityMarks(), [])
  })
})
