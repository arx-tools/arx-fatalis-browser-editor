import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'
import {
  groupCountLabelOf,
  groupExtentOf,
  groupMemberPartsOf,
} from '../../../../src/editor/components/widgets/GroupInspectorWidget/groupInspector.ts'
import {
  presentMembersOf,
  refreshPresentMembers,
  withoutOverlapsOf,
} from '../../../../src/editor/modules/groups/groupDerived.ts'
import { groupOfSelection, selectionItemsWithGroupsOf } from '../../../../src/editor/modules/groups/groupQueries.ts'
import { hoveredFaceGroup, hoveredViewGroup } from '../../../../src/editor/modules/groups/groupHighlight.ts'
import {
  hoveredViewGroupMembers,
  selectedGroupEntities,
  selectedGroupFaceOutlines,
  selectedGroupLights,
} from '../../../../src/editor/modules/groups/groupSelection.ts'
import { activeFaceGroups } from '../../../../src/editor/modules/groups/groupState.ts'
import type { FaceGroup } from '../../../../src/editor/modules/groups/groupTypes.ts'
import { levelStore } from '../../../../src/editor/modules/level/edit/levelStore.ts'
import { selectionStore } from '../../../../src/editor/modules/selection/selectionStore.ts'
import type { ArxMap } from '../../../../src/generator/ArxMap.ts'

/**
 * A face of the test, with the fields the groups read.
 *
 * @param area The number of the face, which tells two of them apart.
 *
 * @returns The polygon, with its four corners.
 */
function polygonOf(area: number): ArxPolygon {
  return {
    area,
    flags: 0,
    norm: { x: 0, y: 1, z: 0 },
    norm2: { x: 0, y: 1, z: 0 },
    room: 1,
    textureContainerId: 1,
    transval: 0,
    vertices: [
      { u: 0, v: 0, x: 0, y: 0, z: 0 },
      { u: 1, v: 0, x: 1, y: 0, z: 0 },
      { u: 1, v: 1, x: 1, y: 0, z: 1 },
      { u: 0, v: 1, x: 0, y: 0, z: 1 },
    ],
  }
}

/**
 * A light of a level, with the fields a test changes.
 *
 * @param x The x of the position.
 *
 * @returns A light at the x of the test.
 */
function lightOf(x: number): ArxLight {
  return {
    position: { x, y: 0, z: 0 },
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
 * An entity of a level, with the fields a test changes.
 *
 * @param x The x of the position.
 *
 * @returns An entity at the x of the test.
 */
function entityOf(x: number): ArxInteractiveObject {
  return { identifier: 1, name: 'fix_inter/lamp', orientation: { a: 0, b: 0, g: 0 }, position: { x, y: 0, z: 0 } }
}

/**
 * A group with the members of the test.
 *
 * @param members The sets that replace the empty members of the group, by kind.
 *
 * @returns A group with the id and the name of the test.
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

/**
 * Puts a level of the test on the store, with its present members read.
 *
 * @param parts The lists of the level, by kind.
 * @param parts.faces The polygons of the level, one per face.
 * @param parts.lights The lights of the LLF.
 * @param parts.entities The objects of the DLF list.
 */
function levelOf(parts: {
  readonly faces: readonly ArxPolygon[]
  readonly lights: readonly ArxLight[]
  readonly entities: readonly ArxInteractiveObject[]
}): void {
  levelStore.map.value = {
    entities: parts.entities,
    isHidden: (): boolean => {
      return false
    },
    lights: parts.lights,
    polygons: parts.faces,
    scenePosition: { x: 0, y: 0, z: 0 },
  } as unknown as ArxMap
  refreshPresentMembers()
}

/**
 * Clears the state the cases share.
 */
function reset(): void {
  activeFaceGroups.value = []
  hoveredFaceGroup.value = undefined
  hoveredViewGroup.value = undefined
  selectionStore.clear()
  levelStore.map.value = undefined
  refreshPresentMembers()
}

void describe('selectionItemsWithGroupsOf', () => {
  void it('brings the whole group of the picked light, of every kind', () => {
    const faces = [polygonOf(1), polygonOf(2)]
    const lights = [lightOf(1), lightOf(2)]
    const entities = [entityOf(3)]
    levelOf({ faces, lights, entities })
    activeFaceGroups.value = [groupOf({ faces: new Set(faces), lights: new Set(lights), entities: new Set(entities) })]

    assert.deepEqual(selectionItemsWithGroupsOf([{ index: 1, kind: 'light' }]), [
      { index: 0, kind: 'face' },
      { index: 1, kind: 'face' },
      { index: 0, kind: 'light' },
      { index: 1, kind: 'light' },
      { index: 0, kind: 'entity' },
    ])

    reset()
  })

  void it('leaves a free item alone', () => {
    levelOf({ faces: [polygonOf(1)], lights: [], entities: [] })

    assert.deepEqual(selectionItemsWithGroupsOf([{ index: 0, kind: 'face' }]), [{ index: 0, kind: 'face' }])

    reset()
  })
})

void describe('groupOfSelection', () => {
  void it('reads a mixed selection that is exactly one group', () => {
    const faces = [polygonOf(1)]
    const lights = [lightOf(1)]
    const entities = [entityOf(2)]
    levelOf({ faces, lights, entities })
    activeFaceGroups.value = [groupOf({ faces: new Set(faces), lights: new Set(lights), entities: new Set(entities) })]
    selectionStore.selectMany(
      [
        { index: 0, kind: 'face' },
        { index: 0, kind: 'light' },
        { index: 0, kind: 'entity' },
        { index: 0, kind: 'spawn' },
      ],
      'replace',
    )

    assert.equal(groupOfSelection()?.id, 1)

    reset()
  })

  void it('gives nothing for a selection of the spawn alone', () => {
    levelOf({ faces: [polygonOf(1)], lights: [], entities: [] })
    activeFaceGroups.value = [groupOf({ faces: new Set([polygonOf(2)]) })]
    selectionStore.selectMany([{ index: 0, kind: 'spawn' }], 'replace')

    assert.equal(groupOfSelection(), undefined)

    reset()
  })

  void it('gives nothing for a selection that is only a part of the group', () => {
    const faces = [polygonOf(1), polygonOf(2)]
    levelOf({ faces, lights: [], entities: [] })
    activeFaceGroups.value = [groupOf({ faces: new Set(faces) })]
    selectionStore.selectFaces([0], 'replace')

    assert.equal(groupOfSelection(), undefined)

    reset()
  })
})

void describe('withoutOverlapsOf', () => {
  void it('keeps a member in the first group, and drops a group that lost every present member', () => {
    const first = polygonOf(1)
    const second = polygonOf(2)
    const present = presentMembersOf({
      polygons: [first, second],
      lights: [],
      entities: [],
    } as unknown as ArxMap)
    const groupWithLight = groupOf({ id: 3, lights: new Set([lightOf(1)]) })
    const groups = [
      groupOf({ id: 1, faces: new Set([first]) }),
      groupOf({ id: 2, faces: new Set([first, second]) }),
      groupWithLight,
    ]

    const kept = withoutOverlapsOf(groups, present)

    assert.deepEqual(
      kept.map((group) => {
        return { id: group.id, faces: [...group.faces], lights: [...group.lights] }
      }),
      [
        { id: 1, faces: [first], lights: [] },
        { id: 2, faces: [second], lights: [] },
        { id: 3, faces: [], lights: [...groupWithLight.lights] },
      ],
    )
  })

  void it('keeps a group whose every member is gone until an undo brings them back', () => {
    const gone = polygonOf(1)
    const present = presentMembersOf({ polygons: [], lights: [], entities: [] } as unknown as ArxMap)

    const kept = withoutOverlapsOf([groupOf({ faces: new Set([gone]) })], present)

    assert.equal(kept.length, 1)
    assert.deepEqual([...kept[0].faces], [gone])
  })
})

void describe('groupExtentOf', () => {
  void it('reads the middle of the lights and the entities of a group', () => {
    const map = {
      entities: [entityOf(20)],
      lights: [lightOf(10)],
      polygons: [],
      scenePosition: { x: 5, y: 0, z: 0 },
    } as unknown as ArxMap

    const extent = groupExtentOf(map, { entities: [0], faces: [], lights: [0] })

    assert.notEqual(extent, undefined)

    if (extent === undefined) {
      throw new Error('the group has no extent')
    }

    assert.equal(extent.center.x, 20)
    assert.equal(extent.radius, 5)
  })
})

void describe('the count label of a group row', () => {
  void it('lists the present kinds of a mixed group', () => {
    const row = {
      entityCount: 2,
      faceCount: 3,
      id: 1,
      label: 'pillars',
      lightCount: 1,
      name: 'pillars',
      visible: true,
    }

    assert.equal(groupCountLabelOf(row), '6 elements')
    assert.deepEqual(groupMemberPartsOf(row), [
      { kind: 'face', label: '3 faces' },
      { kind: 'light', label: '1 light' },
      { kind: 'entity', label: '2 entities' },
    ])
  })

  void it('writes the count of a group of one kind', () => {
    assert.equal(
      groupCountLabelOf({
        entityCount: 0,
        faceCount: 3,
        id: 1,
        label: 'pillars',
        lightCount: 0,
        name: 'pillars',
        visible: true,
      }),
      '3 elements',
    )
    assert.equal(
      groupCountLabelOf({
        entityCount: 2,
        faceCount: 0,
        id: 1,
        label: 'pillars',
        lightCount: 0,
        name: 'pillars',
        visible: true,
      }),
      '2 elements',
    )
  })

  void it('writes the unit of one element', () => {
    assert.equal(
      groupCountLabelOf({
        entityCount: 0,
        faceCount: 1,
        id: 1,
        label: 'pillars',
        lightCount: 0,
        name: 'pillars',
        visible: true,
      }),
      '1 element',
    )
  })

  void it('keeps the face count of a group without a present member', () => {
    assert.equal(
      groupCountLabelOf({
        entityCount: 0,
        faceCount: 0,
        id: 1,
        label: 'pillars',
        lightCount: 0,
        name: 'pillars',
        visible: true,
      }),
      '0 elements',
    )
  })
})

void describe('the group states of the selection and the hover', () => {
  void it('tells the selected members of a group from the free ones', () => {
    const faces = [polygonOf(1)]
    const lights = [lightOf(1), lightOf(2)]
    const entities = [entityOf(1), entityOf(2)]
    levelOf({ faces, lights, entities })
    activeFaceGroups.value = [
      groupOf({
        faces: new Set(faces),
        lights: new Set([lights[0]]),
        entities: new Set([entities[0]]),
      }),
    ]
    selectionStore.selectMany(
      [
        { index: 0, kind: 'face' },
        { index: 0, kind: 'light' },
        { index: 1, kind: 'light' },
        { index: 0, kind: 'entity' },
        { index: 1, kind: 'entity' },
      ],
      'replace',
    )

    assert.deepEqual([...selectedGroupLights.value], [0])
    assert.deepEqual([...selectedGroupEntities.value], [0])

    reset()
  })

  void it('outlines the selected faces of an enabled group, and leaves the hidden or hovered group out', () => {
    const face = polygonOf(1)
    const other = polygonOf(2)

    levelOf({ entities: [], faces: [face, other], lights: [] })
    activeFaceGroups.value = [groupOf({ faces: new Set([face]) })]
    selectionStore.selectFaces([0], 'replace')

    assert.deepEqual([...selectedGroupFaceOutlines.value], [face])

    hoveredFaceGroup.value = 1
    assert.equal(selectedGroupFaceOutlines.value.size, 0)

    hoveredFaceGroup.value = undefined
    activeFaceGroups.value = [groupOf({ faces: new Set([face]), visible: false })]
    assert.equal(selectedGroupFaceOutlines.value.size, 0)

    reset()
  })

  void it('reads the members of the list hovered group too', () => {
    const faces = [polygonOf(1)]
    const lights = [lightOf(1)]
    const entities = [entityOf(1)]
    levelOf({ faces, lights, entities })
    activeFaceGroups.value = [groupOf({ faces: new Set(faces), lights: new Set(lights), entities: new Set(entities) })]

    hoveredFaceGroup.value = 1

    assert.deepEqual(hoveredViewGroupMembers.value, {
      entities: [0],
      faces: [0],
      lights: [0],
    })

    reset()
  })

  void it('reads the members of the group the crosshair is on', () => {
    const faces = [polygonOf(1)]
    const lights = [lightOf(1)]
    const entities = [entityOf(1)]
    levelOf({ faces, lights, entities })
    activeFaceGroups.value = [groupOf({ faces: new Set(faces), lights: new Set(lights), entities: new Set(entities) })]

    hoveredViewGroup.value = 1

    assert.deepEqual(hoveredViewGroupMembers.value, {
      entities: [0],
      faces: [0],
      lights: [0],
    })

    hoveredViewGroup.value = 2

    assert.equal(hoveredViewGroupMembers.value, undefined)

    reset()
  })
})
