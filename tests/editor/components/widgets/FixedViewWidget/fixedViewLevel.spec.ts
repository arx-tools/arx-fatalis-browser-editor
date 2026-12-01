import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Scene, type LineSegments, type Mesh } from 'three'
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
  rooms: boolean
  portals: boolean
  zones: boolean
  fogs: boolean
  wireframe: boolean
  lit: ReadonlySet<number>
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
 * Builds the level of a fixed view over an empty scene.
 *
 * @param over The switches the test starts with, beside the defaults.
 *
 * @returns The level, its scene and the switches the test can change.
 */
function levelOf(over: Partial<Switches> = {}): { level: FixedViewLevel; scene: Scene; switches: Switches } {
  const switches: Switches = {
    mesh: true,
    rooms: false,
    portals: true,
    zones: false,
    fogs: true,
    wireframe: false,
    lit: new Set(),
    revision: 0,
    ...over,
  }
  const scene = new Scene()
  const level = createFixedViewLevel({
    scene,
    isMeshVisible: (): boolean => {
      return switches.mesh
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
    isFogsVisible: (): boolean => {
      return switches.fogs
    },
    isWireframeVisible: (): boolean => {
      return switches.wireframe
    },
    litRooms: (): ReadonlySet<number> => {
      return switches.lit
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
    // the wrappers of the level, the room map and the outline of the portals (both on by default)
    assert.equal(countOf(scene, 'mesh'), map.solidMeshes.length + 1)
    assert.equal(countOf(scene, 'line'), 1)

    assert.ok(
      level.meshes().every((mesh) => {
        return scene.children.includes(mesh)
      }),
    )

    assert.equal(level.player(), map.player.position)
    assert.equal(level.scenePosition(), map.scenePosition)
    assert.equal(level.lightMarks().length, map.lights.length)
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
  })
})
