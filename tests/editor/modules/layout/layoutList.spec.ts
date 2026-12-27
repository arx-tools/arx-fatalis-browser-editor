import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addBlankLayout,
  createFactoryLayoutList,
  ensureBlankFallback,
  moveLayoutItem,
  parseLayoutList,
  renameLayoutItem,
  removeLayoutItem,
  resetFactoryLayouts,
} from '../../../../src/editor/modules/layout/layoutList.ts'

void describe('the layout list', () => {
  void it('starts with the factory layouts and without the blank row', () => {
    assert.deepEqual(
      createFactoryLayoutList().map((layout) => {
        return layout.label
      }),
      ['Viewer', 'Editor', 'Painter', 'Rooms', 'Lighter', 'Entities', '.rooms Editor'],
    )
  })

  void it('adds blank layouts with the next free names', () => {
    const first = addBlankLayout(createFactoryLayoutList())
    const second = addBlankLayout(first.list)

    assert.equal(first.item.id, 'layout-1')
    assert.equal(first.item.label, 'Layout 1')
    assert.equal(second.item.id, 'layout-2')
    assert.equal(second.item.label, 'Layout 2')
    assert.equal(second.list.length, 9)
  })

  void it('moves a layout to another position', () => {
    const list = createFactoryLayoutList()
    const moved = moveLayoutItem(list, 'editor', 0)

    assert.deepEqual(
      moved.map((layout) => {
        return layout.id
      }),
      ['editor', 'viewer', 'painter', 'rooms', 'lighter', 'entities', 'rooms-editor'],
    )
    assert.equal(moveLayoutItem(list, 'editor', 1), list)
  })

  void it('renames a layout and ignores an empty name', () => {
    const list = createFactoryLayoutList()
    const renamed = renameLayoutItem(list, 'viewer', '  Home  ')

    assert.equal(
      renamed.find((layout) => {
        return layout.id === 'viewer'
      })?.label,
      'Home',
    )
    assert.equal(renameLayoutItem(list, 'viewer', ' '.repeat(3)), list)
    assert.equal(renameLayoutItem(list, 'viewer', 'Viewer'), list)
  })

  void it('keeps a blank layout when the last layout is removed', () => {
    const one = createFactoryLayoutList().slice(0, 1)

    assert.deepEqual(
      removeLayoutItem(one, 'viewer').map((layout) => {
        return layout.label
      }),
      [],
    )
    assert.deepEqual(
      ensureBlankFallback(removeLayoutItem(one, 'viewer')).map((layout) => {
        return layout.label
      }),
      ['Blank'],
    )
  })

  void it('restores the factory layouts and keeps custom layouts after them', () => {
    const list = [
      { id: 'layout-2', label: 'Layout 2', custom: true },
      { id: 'editor', label: 'Editor', custom: false },
      { id: 'layout-1', label: 'Layout 1', custom: true },
    ]

    assert.deepEqual(
      resetFactoryLayouts(list).map((layout) => {
        return layout.id
      }),
      ['viewer', 'editor', 'painter', 'rooms', 'lighter', 'entities', 'rooms-editor', 'layout-2', 'layout-1'],
    )
  })

  void it('reads a valid list and rejects a broken one', () => {
    const list = [
      { id: 'viewer', label: 'Viewer', custom: false },
      { id: 'layout-1', label: 'Layout 1', custom: true },
    ]

    assert.deepEqual(parseLayoutList(JSON.stringify(list)), list)
    assert.equal(parseLayoutList('not json'), undefined)
    assert.equal(parseLayoutList(JSON.stringify({ id: 'viewer' })), undefined)
    assert.equal(parseLayoutList(JSON.stringify([list[0], list[0]])), undefined)
  })
})
