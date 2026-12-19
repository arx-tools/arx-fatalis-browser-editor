import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { useInlineRename } from '../../../../../src/editor/components/widgets/shared/useInlineRename.ts'

/**
 * The rename of a fake list, with the commits and the highlights it made.
 *
 * @returns The state of the rename, its actions and what the host saw.
 */
function renameOf(): {
  rename: ReturnType<typeof useInlineRename>
  commits: Array<{ id: number; value: string }>
  highlights: Array<number | undefined>
} {
  const commits: Array<{ id: number; value: string }> = []
  const highlights: Array<number | undefined> = []
  const rename = useInlineRename({
    allowedOf: (id) => {
      return id !== 3
    },
    valueOf: (id) => {
      if (id === 2) {
        return 'Hallway'
      }

      return ''
    },
    commitOf: (id, value) => {
      commits.push({ id, value })
    },
    highlightOf: (id) => {
      highlights.push(id)
    },
  })

  return { rename, commits, highlights }
}

void describe('useInlineRename', () => {
  void it('opens the field with the name of the row, and highlights the row', () => {
    const { rename, highlights } = renameOf()

    rename.startRename(2)

    assert.equal(rename.renaming.value, 2)
    assert.equal(rename.draft.value, 'Hallway')
    assert.deepEqual(highlights, [2])
  })

  void it('does not open a row that has no name to edit', () => {
    const { rename, highlights } = renameOf()

    rename.startRename(3)

    assert.equal(rename.renaming.value, undefined)
    assert.deepEqual(highlights, [])
  })

  void it('writes the typed name, and closes the field', () => {
    const { rename, commits, highlights } = renameOf()

    rename.startRename(2)
    rename.draft.value = 'Corridor'
    rename.commitRename()

    assert.equal(rename.renaming.value, undefined)
    assert.deepEqual(commits, [{ id: 2, value: 'Corridor' }])
    assert.deepEqual(highlights, [2, undefined])
  })

  void it('keeps the name when the field is cancelled, and writes nothing on a second close', () => {
    const { rename, commits, highlights } = renameOf()

    rename.startRename(2)
    rename.draft.value = 'Corridor'
    rename.cancelRename()
    rename.commitRename()

    assert.equal(rename.renaming.value, undefined)
    assert.deepEqual(commits, [])
    assert.deepEqual(highlights, [2, undefined])
  })
})
