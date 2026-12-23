import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { EntityRow } from '../../../../../src/editor/modules/level/entities/entityRows.ts'
import {
  scriptErrorCountsOf,
  scriptErrorSummaryOf,
} from '../../../../../src/editor/modules/level/entities/entityScriptErrors.ts'

/**
 * Builds an entity row of the test.
 *
 * @param identifier The identifier of the entity.
 * @param index The index of the entity in the DLF.
 *
 * @returns The row of the test.
 */
function rowOf(identifier: number, index: number): EntityRow {
  return {
    index,
    identifier,
    name: 'npc/human_base',
    kind: 'human_base',
    entityName: `human_base_${identifier.toString().padStart(4, '0')}`,
    category: 'npc',
    position: { x: 0, y: 0, z: 0 },
  }
}

void describe('scriptErrorCountsOf', () => {
  void it('adds the errors of the main and the instance script, reading a shared main once', async () => {
    const rows = [rowOf(0, 0), rowOf(1, 1)]
    const main = 'graph/obj3d/interactive/npc/human_base/human_base.asl'
    const firstInstance = 'graph/obj3d/interactive/npc/human_base/human_base_0000/human_base.asl'
    const secondInstance = 'graph/obj3d/interactive/npc/human_base/human_base_0001/human_base.asl'
    const texts = new Map<string, string>([
      [main, 'ON INIT {\n  ACC EPT\n}\n'],
      [firstInstance, 'ON INIT {\n  ACCEPT\n}\n'],
      [secondInstance, 'ON INIT {\n  SET #x "😀"\n}\n'],
    ])
    const read: string[] = []

    const counts = await scriptErrorCountsOf(rows, async (path) => {
      read.push(path)

      const text = await Promise.resolve(texts.get(path))

      return text
    })

    assert.deepEqual(
      [...counts],
      [
        [0, 1],
        [1, 2],
      ],
    )
    assert.deepEqual(read.toSorted(), [main, firstInstance, secondInstance].toSorted())
  })

  void it('counts a missing script as no errors', async () => {
    assert.deepEqual(
      [
        ...(await scriptErrorCountsOf([rowOf(0, 0)], async () => {
          await Promise.resolve()

          return undefined
        })),
      ],
      [[0, 0]],
    )
  })

  void it('collects the paths of the scripts with errors', async () => {
    const rows = [rowOf(0, 0), rowOf(1, 1)]
    const main = 'graph/obj3d/interactive/npc/human_base/human_base.asl'
    const firstInstance = 'graph/obj3d/interactive/npc/human_base/human_base_0000/human_base.asl'
    const secondInstance = 'graph/obj3d/interactive/npc/human_base/human_base_0001/human_base.asl'
    const texts = new Map<string, string>([
      [main, 'ON INIT {\n  ACC EPT\n}\n'],
      [firstInstance, 'ON INIT {\n  ACCEPT\n}\n'],
      [secondInstance, 'ON INIT {\n  SET #x "😀"\n}\n'],
    ])

    const summary = await scriptErrorSummaryOf(rows, async (path) => {
      await Promise.resolve()

      return texts.get(path)
    })

    assert.deepEqual([...summary.errorPaths].toSorted(), [main, secondInstance].toSorted())
    assert.equal(summary.errorsByPath.get(main), 1)
    assert.equal(summary.errorsByPath.get(firstInstance), 0)
    assert.equal(summary.errorsByPath.get(secondInstance), 1)
  })
})
