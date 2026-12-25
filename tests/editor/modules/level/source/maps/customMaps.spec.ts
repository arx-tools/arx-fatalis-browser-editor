import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addCustomMap,
  customMapOf,
  customMaps,
  forgetCustomMaps,
  removeCustomMap,
  renameCustomMap,
} from '../../../../../../src/editor/modules/level/source/maps/customMaps.ts'

/**
 * A zip of the tests.
 *
 * @param size The length of the bytes.
 *
 * @returns The bytes of the zip.
 */
function zipOf(size = 8): ArrayBuffer {
  return new ArrayBuffer(size)
}

void describe('customMaps', () => {
  void it('adds maps with stable ids that are not used again', () => {
    forgetCustomMaps()

    const first = addCustomMap({ label: 'first.zip', name: 'First', data: zipOf() })
    const second = addCustomMap({ label: 'second.zip', name: 'Second', data: zipOf() })

    assert.equal(first, 'custom:0')
    assert.equal(second, 'custom:1')
    assert.equal(customMapOf(first)?.name, 'First')
    assert.equal(customMapOf(second)?.label, 'second.zip')

    assert.equal(removeCustomMap(second), true)

    const third = addCustomMap({ label: 'third.zip', name: 'Third', data: zipOf() })

    assert.equal(third, 'custom:2')
    assert.deepEqual(
      customMaps.value.map((entry) => {
        return entry.id
      }),
      ['custom:0', 'custom:2'],
    )
  })

  void it('renames a map, but keeps its id and its source', () => {
    forgetCustomMaps()

    const id = addCustomMap({ label: 'source.zip', name: 'Old name', data: zipOf(12) })

    assert.equal(renameCustomMap(id, 'New name'), true)
    assert.equal(customMapOf(id)?.name, 'New name')
    assert.equal(customMapOf(id)?.label, 'source.zip')
    assert.equal(customMapOf(id)?.data.byteLength, 12)
    assert.equal(renameCustomMap(id, 'New name'), false)
    assert.equal(renameCustomMap(id, ' '.repeat(3)), false)
    assert.equal(renameCustomMap('custom:99', 'Other'), false)
  })

  void it('removes a map, and says nothing about one that is not there', () => {
    forgetCustomMaps()

    const id = addCustomMap({ label: 'source.zip', name: 'Source', data: zipOf() })

    assert.equal(removeCustomMap(id), true)
    assert.equal(removeCustomMap(id), false)
    assert.equal(customMapOf(id), undefined)
    assert.deepEqual(customMaps.value, [])
  })
})
