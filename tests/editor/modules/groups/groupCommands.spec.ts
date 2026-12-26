import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxInteractiveObject, ArxLight } from 'arx-convert/types'
import {
  createGroupOf,
  deleteFaceGroups,
  groupOrUngroupTheSelection,
} from '../../../../src/editor/modules/groups/groupCommands.ts'
import { refreshPresentMembers } from '../../../../src/editor/modules/groups/groupDerived.ts'
import { hoveredFaceGroup, renamingFaceGroup } from '../../../../src/editor/modules/groups/groupHighlight.ts'
import { activeFaceGroups, groupState } from '../../../../src/editor/modules/groups/groupState.ts'
import { history } from '../../../../src/editor/modules/history/history.ts'
import { copySelection, pasteSelection } from '../../../../src/editor/modules/selection/clipboard.ts'
import { commandOf } from '../../../../src/editor/modules/history/commands.ts'
import { createDeleteLightsRecord } from '../../../../src/editor/modules/history/records/lights.ts'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../src/editor/modules/level/blankLevel.ts'
import { levelStore } from '../../../../src/editor/modules/level/edit/levelStore.ts'
import { currentMapId } from '../../../../src/editor/modules/level/source/maps.ts'
import { selectionStore } from '../../../../src/editor/modules/selection/selectionStore.ts'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../src/generator/Settings.ts'

/**
 * A light of the test.
 *
 * @returns A white light at the origin.
 */
function lightOf(): ArxLight {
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
  }
}

/**
 * An entity of the test.
 *
 * @returns A lamp entity at the origin.
 */
function entityOf(): ArxInteractiveObject {
  return { identifier: 1, name: 'fix_inter/lamp', orientation: { a: 0, b: 0, g: 0 }, position: { x: 0, y: 0, z: 0 } }
}

/**
 * Puts a blank level of the test on the store, with a light and an entity.
 *
 * @returns The level and the light and the entity it holds.
 */
function levelWithObjects(): {
  readonly map: ArxMap
  readonly light: ArxLight
  readonly entity: ArxInteractiveObject
} {
  const files = createBlankLevelFiles(FLAT_PRESET)
  const map = new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
  const light = lightOf()
  const entity = entityOf()

  map.llf.lights = [light]
  map.dlf.interactiveObjects = [entity]
  levelStore.map.value = map
  refreshPresentMembers()
  groupState.activeMap = map
  groupState.activeMapId = 'blank:flat'
  groupState.isLoaded = true
  groupState.nextGroupId = 1
  currentMapId.value = 'blank:flat'
  activeFaceGroups.value = []
  selectionStore.clear()
  history.clear()

  return { entity, light, map }
}

/**
 * Clears the state the cases share.
 */
function reset(): void {
  activeFaceGroups.value = []
  history.clear()
  selectionStore.clear()
  levelStore.map.value = undefined
  refreshPresentMembers()
  groupState.activeMap = undefined
  groupState.activeMapId = undefined
  groupState.isLoaded = false
  groupState.nextGroupId = 1
}

void describe('createGroupOf', () => {
  void it('puts faces, a light and an entity into one group', () => {
    const { entity, light, map } = levelWithObjects()

    const id = createGroupOf({ faces: [0], lights: [0], entities: [0] }, 'mixed')

    assert.equal(id, 1)
    const group = activeFaceGroups.value[0]

    assert.notEqual(group, undefined)
    const face = map.polygons[0]

    assert.notEqual(face, undefined)
    assert.equal(group.name, 'mixed')
    assert.equal(group.faces.has(face), true)
    assert.equal(group.lights.has(light), true)
    assert.equal(group.entities.has(entity), true)

    reset()
  })

  void it('refuses a member that a group holds already', () => {
    levelWithObjects()

    assert.equal(createGroupOf({ faces: [0], lights: [0], entities: [] }, 'first'), 1)
    assert.equal(createGroupOf({ faces: [], lights: [0], entities: [] }, 'second'), undefined)
    assert.equal(activeFaceGroups.value.length, 1)

    reset()
  })
})

void describe('the membership after a delete and its undo', () => {
  void it('keeps the light in its group, and the same light object in the level', () => {
    const { light, map } = levelWithObjects()

    createGroupOf({ faces: [], lights: [0], entities: [] }, 'torch')

    const command = commandOf(createDeleteLightsRecord([{ index: 0, light }]), map)

    assert.notEqual(command, undefined)

    if (command === undefined) {
      throw new Error('the delete of the light has no command')
    }

    history.run(command)
    assert.equal(map.lights[0], undefined)

    history.undo()

    assert.equal(map.lights[0], light)
    assert.equal(activeFaceGroups.value[0]?.lights.has(light), true)

    reset()
  })
})

void describe('groupOrUngroupTheSelection', () => {
  void it('makes no group of the spawn alone, and leaves the spawn selected', () => {
    levelWithObjects()
    selectionStore.selectMany([{ index: 0, kind: 'spawn' }], 'replace')

    groupOrUngroupTheSelection()

    assert.equal(activeFaceGroups.value.length, 0)
    assert.equal(selectionStore.spawn.value, true)

    reset()
  })

  void it('groups the selection, and takes the group apart on the same key', () => {
    levelWithObjects()
    selectionStore.selectLights([0], 'replace')
    selectionStore.selectMany([{ index: 0, kind: 'spawn' }], 'add')

    groupOrUngroupTheSelection()
    assert.equal(activeFaceGroups.value.length, 1)
    assert.equal(activeFaceGroups.value[0]?.lights.size, 1)
    // the spawn is not a member: it leaves the selection with the group of the rest
    assert.equal(selectionStore.spawn.value, false)
    assert.equal(selectionStore.lights.value.size, 1)

    groupOrUngroupTheSelection()
    assert.equal(activeFaceGroups.value.length, 0)

    reset()
  })
})

void describe('deleteFaceGroups', () => {
  void it('takes the group out, and the undo puts its members back', () => {
    levelWithObjects()
    createGroupOf({ faces: [0], lights: [0], entities: [0] }, 'mixed')

    deleteFaceGroups('blank:flat', [1])
    assert.equal(activeFaceGroups.value.length, 0)

    history.undo()
    assert.equal(activeFaceGroups.value.length, 1)
    assert.equal(activeFaceGroups.value[0]?.lights.size, 1)
    assert.equal(activeFaceGroups.value[0]?.entities.size, 1)

    reset()
  })

  void it('clears the list hover and rename of the group it takes out', () => {
    levelWithObjects()
    createGroupOf({ faces: [0] }, 'grouped')
    const id = activeFaceGroups.value[0]?.id

    assert.notEqual(id, undefined)

    hoveredFaceGroup.value = id
    renamingFaceGroup.value = id

    deleteFaceGroups('blank:flat', [id])

    assert.equal(hoveredFaceGroup.value, undefined)
    assert.equal(renamingFaceGroup.value, undefined)

    reset()
  })
})

void describe('the copy of a mixed group', () => {
  void it('puts the copies in a new group', async () => {
    levelWithObjects()
    createGroupOf({ faces: [0], lights: [0], entities: [] }, 'mixed')
    selectionStore.selectMany(
      [
        { index: 0, kind: 'face' },
        { index: 0, kind: 'light' },
      ],
      'replace',
    )

    copySelection()
    pasteSelection()

    // the paste settles in a microtask: the entity files are read before the step only when the copy holds an entity
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })

    assert.equal(activeFaceGroups.value.length, 2)
    const copy = activeFaceGroups.value[1]

    assert.notEqual(copy, undefined)
    assert.equal(copy.name, 'mixed copy 1')
    assert.equal(copy.faces.size, 1)
    assert.equal(copy.lights.size, 1)

    reset()
  })
})
