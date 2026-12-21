import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ANCHOR_MODES,
  anchorMode,
  anchorModeOptionOf,
  isAnchorMode,
  isAnchorTicksVisible,
  isAnchorsVisible,
} from '../../../../src/editor/modules/anchors/anchorMode.ts'

void describe('the anchor modes', () => {
  void it('lists the original graph and the generated keep-all mode', () => {
    assert.deepEqual(
      ANCHOR_MODES.map((option) => {
        return option.id
      }),
      ['original', 'keep-all'],
    )
  })

  void it('maps the keep-all mode to its component settings', () => {
    assert.deepEqual(anchorModeOptionOf('keep-all').generatorOptions, {
      dropUnreachableComponents: false,
      dropIsolated: false,
      minComponentSize: 1,
    })
  })

  void it('keeps the loaded graph in the original mode', () => {
    assert.equal(anchorModeOptionOf('original').generatorOptions, undefined)
  })

  void it('accepts every listed mode and nothing else', () => {
    assert.equal(
      ANCHOR_MODES.every((option) => {
        return isAnchorMode(option.id)
      }),
      true,
    )

    assert.equal(isAnchorMode('some-other-mode'), false)
    assert.equal(isAnchorMode('keep-connected'), false)
    assert.equal(isAnchorMode('drop-small'), false)
    assert.equal(isAnchorMode('largest'), false)
    assert.equal(isAnchorMode(undefined), false)
  })

  void it('starts on the original graph, with the anchors hidden and the ticks on', () => {
    assert.equal(anchorMode.value, 'original')
    assert.equal(isAnchorsVisible.value, false)
    assert.equal(isAnchorTicksVisible.value, true)
  })
})
