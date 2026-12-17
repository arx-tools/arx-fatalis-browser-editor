import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  editorGroupsJsonOf,
  editorRoomsJsonOf,
  groupsOfEditorFile,
  roomNamesOfEditorFile,
} from '../../../src/editor/modules/editorFiles.ts'

void describe('the rooms file', () => {
  void it('writes the names, and reads them back', () => {
    const file = editorRoomsJsonOf({ '1': 'The yard' })

    assert.deepEqual(file, { version: 1, roomNames: { '1': 'The yard' } })
    assert.deepEqual(roomNamesOfEditorFile(file), { '1': 'The yard' })
  })

  void it('writes an empty file when the level has no name', () => {
    assert.deepEqual(editorRoomsJsonOf(undefined), { version: 1, roomNames: {} })
  })

  void it('reads nothing from a file of another version', () => {
    assert.equal(roomNamesOfEditorFile({ version: 2, roomNames: {} }), undefined)
  })
})

void describe('the groups file', () => {
  void it('writes the groups with every kind of member, and reads them back', () => {
    const groups = [{ id: 1, name: 'the floor', faces: [2, 4], lights: [7], entities: [3] }]
    const file = editorGroupsJsonOf(groups)

    assert.deepEqual(file, { version: 2, groups })
    assert.deepEqual(groupsOfEditorFile(file), groups)
  })

  void it('reads a group of faces of a file of the older version', () => {
    const groups = groupsOfEditorFile({
      version: 1,
      groups: [{ id: 1, name: 'the floor', faces: [2, 4] }],
    })

    assert.deepEqual(groups, [{ id: 1, name: 'the floor', faces: [2, 4] }])
  })

  void it('skips a group of another shape, and keeps the rest', () => {
    const groups = groupsOfEditorFile({
      version: 2,
      groups: [
        { id: 1, name: 'ok', faces: [0], lights: [1], entities: [2] },
        { id: 'nope', name: 'bad', faces: [] },
      ],
    })

    assert.deepEqual(groups, [{ id: 1, name: 'ok', faces: [0], lights: [1], entities: [2] }])
  })

  void it('ignores the spawn of a group of the older file', () => {
    const groups = groupsOfEditorFile({
      version: 2,
      groups: [{ id: 1, name: 'the floor', faces: [2, 4], spawn: true }],
    })

    assert.deepEqual(groups, [{ id: 1, name: 'the floor', faces: [2, 4] }])
  })

  void it('reads nothing from a file of another version', () => {
    assert.equal(groupsOfEditorFile({ version: 3, groups: [] }), undefined)
  })
})
