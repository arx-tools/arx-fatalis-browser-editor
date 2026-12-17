import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxPolygon } from 'arx-convert/types'
import {
  groupPreviewPolygons,
  hoveredFaceGroup,
  renamingFaceGroup,
} from '../../../../src/editor/modules/groups/groupHighlight.ts'
import { activeFaceGroups } from '../../../../src/editor/modules/groups/groupState.ts'
import { levelStore } from '../../../../src/editor/modules/level/edit/levelStore.ts'
import type { ArxMap } from '../../../../src/generator/ArxMap.ts'

/**
 * A face of the test, with the fields the groups read.
 *
 * @param area The number of the face, which tells two of them apart.
 *
 * @returns The polygon, with its four corners (the file keeps four in a polygon).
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
 * Puts two faces and a group of them into the editor of the test.
 *
 * @returns The two faces.
 */
function levelWithGroup(): { first: ArxPolygon; second: ArxPolygon } {
  const first = polygonOf(1)
  const second = polygonOf(2)

  levelStore.map.value = { polygons: [first, second] } as unknown as ArxMap
  activeFaceGroups.value = [
    {
      entities: new Set(),
      faces: new Set([first, second]),
      id: 7,
      lights: new Set(),
      name: 'pillars',
      spawn: false,
      visible: true,
    },
  ]

  return { first, second }
}

/**
 * Clears the state the cases share, so a case does not read the previews of another one.
 */
function reset(): void {
  hoveredFaceGroup.value = undefined
  renamingFaceGroup.value = undefined
  activeFaceGroups.value = []
  levelStore.map.value = undefined
}

void describe('groupPreviewPolygons', () => {
  void it('reads the hovered group as the faint preview', () => {
    const { first, second } = levelWithGroup()

    hoveredFaceGroup.value = 7

    const previews = groupPreviewPolygons.value
    const labels = new Map<ArxPolygon, string>([
      [first, 'first'],
      [second, 'second'],
    ])

    assert.deepEqual(
      [...previews].map(([polygon, preview]) => {
        return [labels.get(polygon), preview]
      }),
      [
        ['first', 'hover'],
        ['second', 'hover'],
      ],
    )

    reset()
  })

  void it('reads the renamed group as the strong preview', () => {
    levelWithGroup()

    renamingFaceGroup.value = 7

    assert.deepEqual(groupPreviewPolygons.value.values().toArray(), ['rename', 'rename'])

    reset()
  })

  void it('leaves the faces the level no longer has out', () => {
    const { first } = levelWithGroup()

    // the second face goes out of the level: the group keeps it, and the fill must not paint it
    levelStore.map.value = { polygons: [first] } as unknown as ArxMap
    hoveredFaceGroup.value = 7

    assert.deepEqual(groupPreviewPolygons.value.keys().toArray(), [first])

    reset()
  })

  void it('gives no preview when the list points at nothing', () => {
    levelWithGroup()

    assert.equal(groupPreviewPolygons.value.size, 0)

    reset()
  })
})
