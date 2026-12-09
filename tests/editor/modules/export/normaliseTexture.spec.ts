import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { normalisedSideOf, textureTypeOf } from '../../../../src/editor/modules/export/normaliseTexture.ts'

void describe('the size of a texture in the archive', () => {
  void it('brings a tiled picture to the floor power of two of its smallest side', () => {
    // the engine forces a picture that is not a power of two to WrapClamp, so the tiles of a texture would not repeat
    assert.equal(normalisedSideOf(644, 644, true), 512)
    assert.equal(normalisedSideOf(644, 700, true), 512)
    assert.equal(normalisedSideOf(960, 960, true), 512)
    assert.equal(normalisedSideOf(462, 460, true), 256)
    assert.equal(normalisedSideOf(256, 256, true), 256)
  })

  void it('leaves the size of a picture that stretches over its face, and of a row of one pixel', () => {
    // a texture with no tiling draws once over its face: its size is the one of the author
    assert.equal(normalisedSideOf(644, 700, false), undefined)
    assert.equal(normalisedSideOf(1, 1, true), undefined)
    assert.equal(normalisedSideOf(1024, 1024, true), 1024)
  })
})

void describe('the format of a texture in the archive', () => {
  void it('writes a JPEG again as a baseline JPEG, and every other file as a PNG', () => {
    assert.equal(textureTypeOf('jorge-[stone].jpg'), 'image/jpeg')
    assert.equal(textureTypeOf('[stone]-dark-brick-WALL.JPEG'), 'image/jpeg')
    assert.equal(textureTypeOf('forest.bmp'), 'image/png')
    assert.equal(textureTypeOf('solid-non-transparent-black.bmp'), 'image/png')
  })
})
