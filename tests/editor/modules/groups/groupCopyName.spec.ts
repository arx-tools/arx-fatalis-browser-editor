import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { nextCopyNameOfGroup } from '../../../../src/editor/modules/groups/groupQueries.ts'
import { activeFaceGroups } from '../../../../src/editor/modules/groups/groupState.ts'

/**
 * Puts groups with the given names into the level of the test.
 *
 * @param names The labels the groups take, in order.
 */
function groupsNamed(...names: string[]): void {
  activeFaceGroups.value = names.map((name, at) => {
    return { entities: new Set(), faces: new Set(), id: at + 1, lights: new Set(), name, spawn: false, visible: true }
  })
}

void describe('nextCopyNameOfGroup', () => {
  void it('names the first copy with the number one', () => {
    groupsNamed('pillars')

    assert.equal(nextCopyNameOfGroup('pillars'), 'pillars copy 1')
  })

  void it('takes the first free number, not the count of the groups', () => {
    groupsNamed('pillars', 'pillars copy 1', 'pillars copy 3')

    assert.equal(nextCopyNameOfGroup('pillars'), 'pillars copy 4')
  })

  void it('reads the copies of the name, not the other groups', () => {
    groupsNamed('pillars copy 2', 'towers', 'pillars two')

    assert.equal(nextCopyNameOfGroup('pillars'), 'pillars copy 3')
  })

  void it('reads a name with a regular expression in it as text', () => {
    groupsNamed('wall (2).*', 'wall (2).* copy 1')

    assert.equal(nextCopyNameOfGroup('wall (2).*'), 'wall (2).* copy 2')
  })
})
