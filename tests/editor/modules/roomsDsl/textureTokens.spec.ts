import { describe, it, type TestContext } from 'node:test'
import { quotedTextureNameOf, textureTokensOf } from '../../../../src/editor/modules/roomsDsl/textureTokens.ts'

/**
 * A definition with a texture of the level, an `off`, a quoted name, and a comment that hides a face.
 */
const SOURCE = `define room {
  floor custom forest.bmp
  ceiling off
  wall custom "my wall.jpg"
  # floor custom commented.jpg
}
`

void describe('textureTokensOf', () => {
  void it('reads the name and the source of every face line, with the place of the words', (t: TestContext) => {
    const tokens = textureTokensOf(SOURCE)

    t.assert.deepStrictEqual(
      tokens.map((token) => {
        return { name: token.name, source: token.source, quoted: token.quoted }
      }),
      [
        { name: 'forest.bmp', source: 'custom', quoted: false },
        { name: 'off', source: 'off', quoted: false },
        { name: 'my wall.jpg', source: 'custom', quoted: true },
      ],
    )

    const floor = tokens[0]

    t.assert.notStrictEqual(floor, undefined)
    t.assert.strictEqual(SOURCE.slice(floor.from, floor.to), 'forest.bmp')
    t.assert.strictEqual(SOURCE.slice(floor.sourceFrom, floor.sourceTo), 'custom')

    const quoted = tokens[2]

    t.assert.notStrictEqual(quoted, undefined)
    t.assert.strictEqual(SOURCE.slice(quoted.from, quoted.to), '"my wall.jpg"')
  })

  void it('reads the off of a face as the word the picker changes', (t: TestContext) => {
    const off = textureTokensOf(SOURCE).find((token) => {
      return token.source === 'off'
    })

    t.assert.notStrictEqual(off, undefined)

    if (off === undefined) {
      return
    }

    t.assert.strictEqual(off.from, off.sourceFrom)
    t.assert.strictEqual(off.to, off.sourceTo)
    t.assert.strictEqual(SOURCE.slice(off.from, off.to), 'off')
  })

  void it('skips a comment, and a line that does not start with a face', (t: TestContext) => {
    const tokens = textureTokensOf(
      'define room {\n  # floor custom hidden.jpg\n  room add 1 1 1 room\n  floor custom forest.bmp\n}\n',
    )

    t.assert.deepStrictEqual(
      tokens.map((token) => {
        return token.name
      }),
      ['forest.bmp'],
    )
  })

  void it('reads the file of the old custom form, not the folder word', (t: TestContext) => {
    const tokens = textureTokensOf('floor custom textures forest.bmp\n')

    t.assert.deepStrictEqual(
      tokens.map((token) => {
        return { name: token.name, source: token.source }
      }),
      [{ name: 'forest.bmp', source: 'custom' }],
    )

    const file = tokens[0]

    t.assert.notStrictEqual(file, undefined)

    if (file === undefined) {
      return
    }

    t.assert.strictEqual('floor custom textures forest.bmp'.slice(file.from, file.to), 'forest.bmp')
    t.assert.strictEqual('floor custom textures forest.bmp'.slice(file.sourceFrom, file.sourceTo), 'custom')
  })

  void it('skips a face line without a source, or without a name', (t: TestContext) => {
    t.assert.deepStrictEqual(textureTokensOf('floor\nceiling custom\n'), [])
  })

  void it('reads the textures of the lines of a source that is not in a definition', (t: TestContext) => {
    const tokens = textureTokensOf('floor arx stone.jpg\nwall-north custom wood.bmp\n')

    t.assert.deepStrictEqual(
      tokens.map((token) => {
        return `${token.source}:${token.name}`
      }),
      ['arx:stone.jpg', 'custom:wood.bmp'],
    )
  })
})

void describe('quotedTextureNameOf', () => {
  void it('keeps a name without a space, and quotes a name with one', (t: TestContext) => {
    t.assert.strictEqual(quotedTextureNameOf('forest.bmp'), 'forest.bmp')
    t.assert.strictEqual(quotedTextureNameOf('my wall.jpg'), '"my wall.jpg"')
    t.assert.strictEqual(quotedTextureNameOf('the "wall".jpg'), '"the \\"wall\\".jpg"')
  })
})
