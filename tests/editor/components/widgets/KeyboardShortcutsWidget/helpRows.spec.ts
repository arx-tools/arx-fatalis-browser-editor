import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { helpSections } from '../../../../../src/editor/components/widgets/KeyboardShortcutsWidget/helpRows.ts'
import { keyboardActions } from '../../../../../src/editor/modules/keyboard/actions.ts'

/**
 * The actions the rows of the help name.
 *
 * @returns The ids of the actions a row stands for.
 */
function listedActionIds(): Set<string> {
  const ids = new Set<string>()

  for (const section of helpSections) {
    for (const row of section.rows) {
      if (row.actionId !== undefined) {
        ids.add(row.actionId)
      }
    }
  }

  return ids
}

void describe('the rows of the key help', () => {
  void it('lists every action which has a key', () => {
    const listed = listedActionIds()
    const missing = keyboardActions
      .filter((action) => {
        return action.keys.length > 0 && !listed.has(action.id)
      })
      .map((action) => {
        return action.id
      })

    // a row names its action, and the caps come from the bindings: an action without a row would be a key the help
    // does not show, which is the drift the central list is for
    assert.deepStrictEqual(missing, [])
  })

  void it('leaves the actions without a key out', () => {
    const listed = listedActionIds()
    const withRow = keyboardActions
      .filter((action) => {
        return action.keys.length === 0 && listed.has(action.id)
      })
      .map((action) => {
        return action.id
      })

    // a row of a key that is not there has nothing to show: the help is the list of the keys
    assert.deepStrictEqual(withRow, [])
  })

  void it('names only actions of the table', () => {
    const known = new Set<string>(
      keyboardActions.map((action) => {
        return action.id
      }),
    )
    const unknown = [...listedActionIds()].filter((id) => {
      return !known.has(id)
    })

    assert.deepStrictEqual(unknown, [])
  })

  void it('names the 3D view and the kinds the selection can hold', () => {
    const view3d = helpSections.find((section) => {
      return section.title === '3D view'
    })
    const editModes = helpSections.find((section) => {
      return section.title === 'Edit modes'
    })
    const selection = helpSections.find((section) => {
      return section.title === 'Selection'
    })

    assert.ok(view3d)
    assert.ok(editModes)
    assert.ok(selection)
    assert.equal(
      editModes.rows.find((row) => {
        return row.action.includes('snapping')
      })?.action,
      'Translate snapping / Rotation snapping',
    )
    assert.equal(selection.rows[0]?.action, 'Select faces, lights, entities, etc.')
    assert.equal(selection.rows[1]?.action, 'Fill selection by view context')
    assert.equal(selection.rows[4]?.action, 'Clear the selection')
    assert.equal(selection.rows[6]?.action, 'Paste from clipboard')
    assert.equal(selection.rows[8]?.action, 'Jump to previous face of the selection')
    assert.equal(selection.rows[9]?.action, 'Jump to next face of the selection')
    assert.equal(selection.rows[10]?.actionId, 'createFaceGroup')
    assert.equal(selection.rows[10]?.action, 'Group or ungroup the selection')

    const miscellaneous = helpSections.find((section) => {
      return section.title === 'Miscellaneous'
    })

    assert.deepEqual(
      view3d.rows.map((row) => {
        return row.actionId
      }),
      ['moveForward', 'moveBackward', 'moveLeft', 'moveRight', 'moveSlower', 'unlockPointer'],
    )
    assert.deepEqual(
      miscellaneous?.rows.map((row) => {
        return row.actionId
      }),
      ['toggleHelp', 'closeDialog'],
    )
    assert.equal(miscellaneous?.rows[1]?.action, 'Close open dialog')
  })

  void it('gives every row keys or an action', () => {
    const empty: string[] = []

    for (const section of helpSections) {
      for (const row of section.rows) {
        if (row.actionId === undefined && (row.keys ?? []).length === 0) {
          empty.push(row.action)
        }
      }
    }

    assert.deepStrictEqual(empty, [])
  })
})
