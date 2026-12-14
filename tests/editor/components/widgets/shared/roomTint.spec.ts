import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Mesh, MeshBasicMaterial } from 'three'
import { createRoomTint } from '../../../../../src/editor/components/widgets/shared/roomTint.ts'
import { isTexturesVisible } from '../../../../../src/editor/modules/level/edit/levelTextures.ts'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../../src/editor/modules/level/blankLevel.ts'
import { ArxMap } from '../../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../../src/generator/Settings.ts'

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
 * Reads the layer of a state.
 *
 * @param tint The tint to read.
 * @param name The name of the layer, like `room-tint-hover`.
 *
 * @returns The mesh of the layer.
 */
function layerOf(tint: ReturnType<typeof createRoomTint>, name: string): Mesh {
  const mesh = tint.meshes.find((candidate) => {
    return candidate.name === name
  }) as Mesh

  return mesh
}

/**
 * Reads the material of a layer, the thing its opacity lives on.
 *
 * @param mesh The mesh of a layer.
 *
 * @returns The material of the layer.
 */
function materialOf(mesh: Mesh): MeshBasicMaterial {
  return mesh.material as MeshBasicMaterial
}

void describe('createRoomTint', () => {
  void it('paints nothing before the inspector points at a room', () => {
    const tint = createRoomTint(mapOf())

    tint.setShown(true)

    assert.deepEqual(
      tint.meshes.map((mesh) => {
        return mesh.visible
      }),
      [false, false, false],
    )
  })

  void it('builds no layer while it is hidden, and fills them when it is shown', () => {
    const tint = createRoomTint(mapOf())

    // the tint is off at the start, and the highlight of the inspector arrives while it is off: the hidden tint has no
    // picture to show (2026-12-14, the owner: a room switch had a lag)
    tint.setRooms({ active: new Set(), hover: new Set([1]), rename: undefined })

    assert.equal(layerOf(tint, 'room-tint-hover').geometry.getAttribute('position'), undefined)

    tint.setShown(true)

    assert.ok(layerOf(tint, 'room-tint-hover').geometry.getAttribute('position').count > 0)
  })

  void it('does not build the layers again for the same highlight', () => {
    const tint = createRoomTint(mapOf())

    tint.setShown(true)
    tint.setRooms({ active: new Set(), hover: new Set([1]), rename: undefined })

    const hover = layerOf(tint, 'room-tint-hover')
    const { geometry } = hover

    tint.setRooms({ active: new Set(), hover: new Set([1]), rename: undefined })

    assert.strictEqual(hover.geometry, geometry)
  })

  void it('paints the hovered room in its own layer, at the faint opacity', () => {
    const tint = createRoomTint(mapOf())

    tint.setShown(true)
    tint.setRooms({ active: new Set(), hover: new Set([1]), rename: undefined })

    const hover = layerOf(tint, 'room-tint-hover')

    assert.equal(hover.visible, true)
    assert.equal(materialOf(hover).opacity, 0.5)
    assert.ok(hover.geometry.getAttribute('position').count > 0)
    // the pick and the rename have nothing to paint
    assert.equal(layerOf(tint, 'room-tint-active').visible, false)
    assert.equal(layerOf(tint, 'room-tint-rename').visible, false)
  })

  void it('moves the room to the layer of the pick, which is the stronger one', () => {
    const tint = createRoomTint(mapOf())

    tint.setShown(true)
    tint.setRooms({ active: new Set([1]), hover: new Set(), rename: undefined })

    const active = layerOf(tint, 'room-tint-active')

    assert.equal(active.visible, true)
    assert.equal(layerOf(tint, 'room-tint-hover').visible, false)
    assert.ok(materialOf(active).opacity > 0.5)
  })

  void it('gives the room being renamed its own layer', () => {
    const tint = createRoomTint(mapOf())

    tint.setShown(true)
    tint.setRooms({ active: new Set(), hover: new Set(), rename: 1 })

    const rename = layerOf(tint, 'room-tint-rename')

    assert.equal(rename.visible, true)
    assert.ok(materialOf(rename).opacity > 0.5)
    assert.ok(materialOf(rename).opacity < 0.75)
  })

  void it('paints the rooms whole when the level has no textures', () => {
    const tint = createRoomTint(mapOf())

    isTexturesVisible.value = false
    tint.setShown(true)
    tint.setRooms({ active: new Set(), hover: new Set([1]), rename: undefined })

    assert.equal(materialOf(layerOf(tint, 'room-tint-hover')).opacity, 1)

    isTexturesVisible.value = true
    tint.setRooms({ active: new Set(), hover: new Set([1]), rename: undefined })

    assert.equal(materialOf(layerOf(tint, 'room-tint-hover')).opacity, 0.5)
  })
})
