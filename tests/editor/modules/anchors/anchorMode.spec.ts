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
  void it('lists the original graph and the four generated component modes', () => {
    assert.deepEqual(
      ANCHOR_MODES.map((option) => {
        return option.id
      }),
      ['original', 'keep-all', 'keep-connected', 'drop-small', 'largest'],
    )
  })

  void it('maps the generated modes to their component settings', () => {
    assert.deepEqual(anchorModeOptionOf('keep-all').generatorOptions, {
      dropUnreachableComponents: false,
      dropIsolated: false,
      minComponentSize: 1,
    })
    assert.deepEqual(anchorModeOptionOf('keep-connected').generatorOptions, {
      dropUnreachableComponents: false,
      dropIsolated: true,
      minComponentSize: 1,
    })
    assert.deepEqual(anchorModeOptionOf('drop-small').generatorOptions, {
      dropUnreachableComponents: false,
      dropIsolated: true,
      minComponentSize: 20,
    })
    assert.deepEqual(anchorModeOptionOf('largest').generatorOptions, {
      dropUnreachableComponents: true,
      dropIsolated: true,
      minComponentSize: 20,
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
    assert.equal(isAnchorMode(undefined), false)
  })

  void it('starts on the original graph, with the anchors hidden and the ticks on', () => {
    assert.equal(anchorMode.value, 'original')
    assert.equal(isAnchorsVisible.value, false)
    assert.equal(isAnchorTicksVisible.value, true)
  })
})
