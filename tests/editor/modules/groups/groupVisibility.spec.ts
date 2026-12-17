import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxInteractiveObject, ArxLight } from 'arx-convert/types'
import { applyGroupVisibility } from '../../../../src/editor/modules/groups/groupDerived.ts'
import { activeFaceGroups } from '../../../../src/editor/modules/groups/groupState.ts'
import type { FaceGroup } from '../../../../src/editor/modules/groups/groupTypes.ts'
import { litLlfOf } from '../../../../src/editor/modules/level/edit/lightingLights.ts'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../src/editor/modules/level/blankLevel.ts'
import { levelStore } from '../../../../src/editor/modules/level/edit/levelStore.ts'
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
 * @returns The level, the light and the entity it holds.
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
  selectionStore.clear()
  activeFaceGroups.value = []

  return { entity, light, map }
}

/**
 * A group with the members of the test.
 *
 * @param members The sets and the visibility of the group.
 *
 * @returns A group with the id of the test.
 */
function groupOf(members: Partial<FaceGroup>): FaceGroup {
  return {
    entities: new Set(),
    faces: new Set(),
    id: 1,
    lights: new Set(),
    name: '',
    visible: true,
    ...members,
  }
}

void describe('applyGroupVisibility', () => {
  void it('takes the faces, the lights and the entities of a hidden group out of the map and the selection', () => {
    const { entity, light, map } = levelWithObjects()
    const face = map.polygons[0]

    if (face === undefined) {
      throw new TypeError('the level has no face')
    }

    activeFaceGroups.value = [
      groupOf({ entities: new Set([entity]), faces: new Set([face]), lights: new Set([light]), visible: false }),
    ]
    selectionStore.selectFaces([0], 'replace')
    selectionStore.selectLights([0], 'add')
    selectionStore.selectEntities([0], 'add')

    applyGroupVisibility()

    assert.equal(map.isHidden(face), true)
    assert.equal(map.isHiddenLight(light), true)
    assert.equal(map.isHiddenEntity(entity), true)
    assert.equal(selectionStore.faces.value.size, 0)
    assert.equal(selectionStore.lights.value.size, 0)
    assert.equal(selectionStore.entities.value.size, 0)

    activeFaceGroups.value = [
      groupOf({ entities: new Set([entity]), faces: new Set([face]), lights: new Set([light]) }),
    ]

    applyGroupVisibility()

    // the members come back, and the selection does not
    assert.equal(map.isHidden(face), false)
    assert.equal(map.isHiddenLight(light), false)
    assert.equal(map.isHiddenEntity(entity), false)
    assert.equal(selectionStore.count.value, 0)

    selectionStore.clear()
    activeFaceGroups.value = []
    levelStore.map.value = undefined
  })

  void it('keeps a hidden light selected when another group is hidden', () => {
    const { entity, light, map } = levelWithObjects()
    const first = groupOf({ lights: new Set([light]), visible: false })
    const second = groupOf({ entities: new Set([entity]), id: 2 })

    activeFaceGroups.value = [first]
    applyGroupVisibility()
    selectionStore.selectLights([0], 'replace')

    activeFaceGroups.value = [first, { ...second, visible: false }]
    applyGroupVisibility()

    assert.equal(map.isHiddenLight(light), true)
    assert.deepEqual([...selectionStore.lights.value], [0])

    selectionStore.clear()
    activeFaceGroups.value = []
    applyGroupVisibility()
    levelStore.map.value = undefined
  })
})

void describe('litLlfOf', () => {
  void it('leaves the lights of the hidden groups out of the bake', () => {
    const { light, map } = levelWithObjects()
    const visible = lightOf()

    map.llf.lights = [light, visible]
    map.setHiddenLights(new Set([light]))
    levelStore.map.value = undefined

    assert.deepEqual(litLlfOf(map).lights, [visible])
    assert.deepEqual(map.llf.lights, [light, visible])
  })
})
