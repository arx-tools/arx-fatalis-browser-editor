import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type {
  EntityAppearance,
  EntityAppearanceIssue,
} from '../../../../../src/editor/modules/level/entities/interactiveModel/appearance.ts'
import type { EntityRow } from '../../../../../src/editor/modules/level/entities/entityRows.ts'
import { appearanceIssueSummaryOf } from '../../../../../src/editor/modules/level/entities/entityAppearanceIssues.ts'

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

/**
 * Builds the appearance of a test entity.
 *
 * @param issues The issues of the first-load read.
 *
 * @returns The appearance of the entity.
 */
function appearanceOf(issues: readonly EntityAppearanceIssue[]): EntityAppearance {
  return {
    modelPath: 'graph/obj3d/interactive/npc/human_base/human_base.ftl',
    partialTweaks: [],
    textureReplacements: new Map(),
    scale: 1,
    opacity: 1,
    hidden: false,
    halo: { active: false, negative: false, color: { r: 0.2, g: 0.5, b: 1 }, radius: 45 },
    shadow: true,
    issues,
  }
}

void describe('appearanceIssueSummaryOf', () => {
  void it('groups the issues of a shared main script once and keeps the instance issue', async () => {
    const rows = [rowOf(0, 0), rowOf(1, 1)]
    const main = 'graph/obj3d/interactive/npc/human_base/human_base.asl'
    const firstInstance = 'graph/obj3d/interactive/npc/human_base/human_base_0000/human_base.asl'
    const unknown: EntityAppearanceIssue = {
      kind: 'unknown-command',
      script: 'main',
      event: 'init',
      command: 'notacommand',
    }
    const broken: EntityAppearanceIssue = { kind: 'script-error', script: 'instance', event: 'init' }
    const summary = await appearanceIssueSummaryOf(rows, async (row) => {
      await Promise.resolve()

      if (row.index === 0) {
        return appearanceOf([unknown, broken])
      }

      return appearanceOf([unknown])
    })

    assert.deepEqual([...summary.issuePaths].toSorted(), [main, firstInstance].toSorted())
    assert.deepEqual(summary.issuesByPath.get(main), [unknown])
    assert.deepEqual(summary.issuesByPath.get(firstInstance), [broken])
  })

  void it('gives no paths when the scripts have no appearance issue', async () => {
    const summary = await appearanceIssueSummaryOf([rowOf(0, 0)], async () => {
      await Promise.resolve()

      return appearanceOf([])
    })

    assert.deepEqual([...summary.issuePaths], [])
    assert.equal(summary.issuesByPath.size, 0)
  })
})
