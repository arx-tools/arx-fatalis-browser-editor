import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ANCHOR_MODES,
  anchorMode,
  anchorModeOfMapId,
  anchorModeOptionOf,
  defaultAnchorModeOfMapId,
  isAnchorMode,
  isAnchorTicksVisible,
  isAnchorsVisible,
} from '../../../../src/editor/modules/anchors/anchorMode.ts'
import { currentMapId } from '../../../../src/editor/modules/level/source/maps/mapId.ts'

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

  void it('defaults to the loaded graph on an Arx map and generated anchors on the other maps', () => {
    assert.equal(defaultAnchorModeOfMapId('arx:8'), 'original')
    assert.equal(defaultAnchorModeOfMapId('blank:flat'), 'keep-all')
    assert.equal(defaultAnchorModeOfMapId('custom:0'), 'keep-all')
    assert.equal(anchorModeOfMapId('arx:8', {}), 'original')
    assert.equal(anchorModeOfMapId('blank:flat', {}), 'keep-all')
    assert.equal(anchorModeOfMapId('arx:8', { 'arx:8': 'keep-all' }), 'keep-all')
    assert.equal(anchorModeOfMapId('blank:flat', { 'blank:flat': 'original' }), 'original')
  })

  void it('starts with the anchors hidden and the ticks on', () => {
    currentMapId.value = 'arx:8'
    assert.equal(anchorMode.value, 'original')
    currentMapId.value = 'blank:flat'
    assert.equal(anchorMode.value, 'keep-all')
    assert.equal(isAnchorsVisible.value, false)
    assert.equal(isAnchorTicksVisible.value, true)
  })
})
