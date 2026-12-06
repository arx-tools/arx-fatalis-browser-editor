import { describe, it, type TestContext } from 'node:test'
import { highlightRooms } from '../../../../src/editor/modules/roomsDsl/highlight.ts'

/**
 * A source with one piece of every kind the highlighter knows.
 */
const SOURCE = `define plane {
  ceiling off
  wall arx aliciaroom_mur02.jpg
  floor custom textures [fabric]-carpet.jpg stretch
  wall-north scale:1.5
}

# pragma tile-size 50
$roomHeight = 400
room add 400 $roomHeight 400 plane x- z++ with light
`

/**
 * The non plain pieces of a source, as `kind=text`.
 *
 * @param source The source to read.
 *
 * @returns The pieces, without the plain ones.
 */
function piecesOf(source: string): string[] {
  return highlightRooms(source)
    .filter((segment) => {
      return segment.kind !== 'plain'
    })
    .map((segment) => {
      return `${segment.kind}=${segment.text}`
    })
}

void describe('highlightRooms', () => {
  void it('covers the source without a gap and without an overlap', (t: TestContext) => {
    const text = highlightRooms(SOURCE)
      .map((segment) => {
        return segment.text
      })
      .join('')

    t.assert.strictEqual(text, SOURCE)
  })

  void it('colours the words of the format', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('define plane {\n  room add 1 2 3 plane x- with light\n}'), [
      'keyword=define',
      'brace={',
      'keyword=room',
      'keyword=add',
      'number=1',
      'number=2',
      'number=3',
      'alignment=x-',
      'keyword=with',
      'keyword=light',
      'brace=}',
    ])
  })

  void it('colours the sources of a face, the modifiers and the variables', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('$size = 400\n  ceiling off\n  wall arx a.jpg\n  floor custom b.jpg stretch\n'), [
      'variable=$size',
      'number=400',
      'source=off',
      'source=arx',
      'texture=a.jpg',
      'source=custom',
      'texture=b.jpg',
      'modifier=stretch',
    ])
  })

  void it('colours a scale of a texture', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  floor custom a.jpg scale:1.37\n'), [
      'source=custom',
      'texture=a.jpg',
      'modifier=scale:1.37',
    ])
  })

  void it('colours a texture of a name with brackets', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  wall custom jorge-[stone].jpg\n'), [
      'source=custom',
      'texture=jorge-[stone].jpg',
    ])
  })

  void it('colours a comment to the end of its line', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('# pragma tile-size 50\n'), ['comment=# pragma tile-size 50'])
  })

  void it('colours a quoted word as one string', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  floor custom "my file.jpg"\n'), ['source=custom', 'string="my file.jpg"'])
  })

  void it('colours a quote left open to the end of the line', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf("  floor custom 'my file.jpg\n"), ['source=custom', "string='my file.jpg"])
  })
})
