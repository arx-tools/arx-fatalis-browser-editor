import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { textureFileNamesOf } from '../../../../../../src/editor/modules/level/entities/interactiveModel/materials.ts'

const EXTENSIONS = ['.png', '.jpg', '.jpeg', '.bmp', '.tga']

void describe('textureFileNamesOf', () => {
  void it('tries the extensions of the game for an extensionless name', () => {
    assert.deepEqual(
      textureFileNamesOf('screen-neofetch'),
      EXTENSIONS.map((extension) => {
        return `screen-neofetch${extension}`
      }),
    )
  })

  void it('replaces the extension of the FTL name with the extensions of the game', () => {
    assert.deepEqual(
      textureFileNamesOf('[wood]_aliciaroom_lambris02.bmp'),
      EXTENSIONS.map((extension) => {
        return `[wood]_aliciaroom_lambris02${extension}`
      }),
    )
  })
})
