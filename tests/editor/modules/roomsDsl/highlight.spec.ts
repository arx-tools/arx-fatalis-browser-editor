import { describe, it, type TestContext } from 'node:test'
import { highlightRooms } from '../../../../src/editor/modules/roomsDsl/highlight.ts'

/**
 * A source with one piece of every kind the highlighter knows.
 */
const SOURCE = `define plane {
  ceiling off
  wall arx aliciaroom_mur02.jpg
  floor custom [fabric]-carpet.jpg stretch
  wall-north scale:1.5
}

pragma tile-size 50
# a note to the end of its line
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
      'keyword=ceiling',
      'source=off',
      'keyword=wall',
      'source=arx',
      'texture=a.jpg',
      'keyword=floor',
      'source=custom',
      'texture=b.jpg',
      'modifier=stretch',
    ])
  })

  void it('colours a scale of a texture', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  floor custom a.jpg scale:1.37\n'), [
      'keyword=floor',
      'source=custom',
      'texture=a.jpg',
      'modifier=scale:1.37',
    ])
  })

  void it('colours a texture of a name with brackets', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  wall custom jorge-[stone].jpg\n'), [
      'keyword=wall',
      'source=custom',
      'texture=jorge-[stone].jpg',
    ])
  })

  void it('colours a texture of a name with round brackets', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  floor arx (fx)_bambambam.bmp\n'), [
      'keyword=floor',
      'source=arx',
      'texture=(fx)_bambambam.bmp',
    ])
  })

  void it('colours a comment to the end of its line', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('# a note to the end of its line\n'), ['comment=# a note to the end of its line'])
  })

  void it('keeps a `# pragma` line a comment, the whole line', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('# pragma tile-size 50\n'), ['comment=# pragma tile-size 50'])
    t.assert.deepStrictEqual(piecesOf('#pragma tilesize 50\n'), ['comment=#pragma tilesize 50'])
  })

  void it('colours the words of the pragma line', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('pragma tile-size 50\n'), ['keyword=pragma', 'keyword=tile-size', 'number=50'])
    t.assert.deepStrictEqual(piecesOf('pragma tilesize 50\n'), ['keyword=pragma', 'keyword=tilesize', 'number=50'])
  })

  void it('colours the alignments with and without a sign', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('room add 100 200 300 plane x y z x- y+ z++\n'), [
      'keyword=room',
      'keyword=add',
      'number=100',
      'number=200',
      'number=300',
      'alignment=x',
      'alignment=y',
      'alignment=z',
      'alignment=x-',
      'alignment=y+',
      'alignment=z++',
    ])
  })

  void it('keeps a word that ends with an axis letter whole', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  wall arx ALICIAROOM_MUR01 fit-xy\n'), [
      'keyword=wall',
      'source=arx',
      'texture=ALICIAROOM_MUR01',
    ])
  })

  void it('colours the names a cursor saves and restores', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('cursor save bbcourse\ncursor restore bbcourse\n'), [
      'keyword=cursor',
      'keyword=save',
      'cursor-name=bbcourse',
      'keyword=cursor',
      'keyword=restore',
      'cursor-name=bbcourse',
    ])
  })

  void it('keeps a definition name that is a word of the language plain', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('define room {\n  floor custom a.jpg\n}\n\nroom add 1 2 3 room x++ y-\n'), [
      'keyword=define',
      'brace={',
      'keyword=floor',
      'source=custom',
      'texture=a.jpg',
      'brace=}',
      'keyword=room',
      'keyword=add',
      'number=1',
      'number=2',
      'number=3',
      'alignment=x++',
      'alignment=y-',
    ])
  })

  void it('colours a room remove, and keeps its definition name plain', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('room remove 1 2 3 room x- y-\n'), [
      'keyword=room',
      'keyword=remove',
      'number=1',
      'number=2',
      'number=3',
      'alignment=x-',
      'alignment=y-',
    ])
  })

  void it('keeps the definition name of a room with a variable size plain', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('room add 50 $corridorHeight 200 room x++ y-\n'), [
      'keyword=room',
      'keyword=add',
      'number=50',
      'variable=$corridorHeight',
      'number=200',
      'alignment=x++',
      'alignment=y-',
    ])
  })

  void it('colours the brightness of a light as a modifier', (t: TestContext) => {
    t.assert.deepStrictEqual(
      piecesOf('define room {\n  floor custom a.jpg\n}\n\nroom add 1 2 3 room\nwith light dim\n'),
      [
        'keyword=define',
        'brace={',
        'keyword=floor',
        'source=custom',
        'texture=a.jpg',
        'brace=}',
        'keyword=room',
        'keyword=add',
        'number=1',
        'number=2',
        'number=3',
        'keyword=with',
        'keyword=light',
        'modifier=dim',
      ],
    )
  })

  void it('colours a percentage brightness as a modifier', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('with light 50%\n'), ['keyword=with', 'keyword=light', 'modifier=50%'])
  })

  void it('colours a quoted word as one string', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  floor custom "my file.jpg"\n'), [
      'keyword=floor',
      'source=custom',
      'string="my file.jpg"',
    ])
  })

  void it('colours a quote left open to the end of the line', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf("  floor custom 'my file.jpg\n"), [
      'keyword=floor',
      'source=custom',
      "string='my file.jpg",
    ])
  })

  void it('colours a game texture name without an extension as one piece', (t: TestContext) => {
    t.assert.deepStrictEqual(
      piecesOf('  floor arx [WOOD]_FLOOR1\n  wall arx ALICIAROOM_MUR01\n  wall-east arx [GLASS]_GLASS01\n'),
      [
        'keyword=floor',
        'source=arx',
        'texture=[WOOD]_FLOOR1',
        'keyword=wall',
        'source=arx',
        'texture=ALICIAROOM_MUR01',
        'keyword=wall-east',
        'source=arx',
        'texture=[GLASS]_GLASS01',
      ],
    )
  })

  void it('keeps a digit inside a word out of the numbers', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  wall arx ALICIAROOM_MUR01\n'), [
      'keyword=wall',
      'source=arx',
      'texture=ALICIAROOM_MUR01',
    ])
  })

  void it('keeps a variable the texture of a game face', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('  floor arx $texture\n'), ['keyword=floor', 'source=arx', 'variable=$texture'])
  })

  void it('keeps a negative offset a number of its own', (t: TestContext) => {
    t.assert.deepStrictEqual(piecesOf('cursor move -100 0 25\n'), [
      'keyword=cursor',
      'keyword=move',
      'number=-100',
      'number=0',
      'number=25',
    ])
  })
})
