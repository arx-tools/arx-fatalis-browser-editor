import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseRooms } from '../../../../src/generator/roomsDsl/parse.ts'
import { prettifyRoomsOf } from '../../../../src/editor/modules/roomsDsl/prettify.ts'

void describe('prettifyRoomsOf', () => {
  void it('formats the indentation, the spaces and the empty lines', () => {
    const input =
      'define room {\n\tfloor   arx   aliciaroom_mur02.jpg   \n\n\n\twall arx aliciaroom_mur02.jpg\n}\n\n\nroom add 500 350 500 room\n'
    const expected =
      'define room {\n  floor arx aliciaroom_mur02.jpg\n\n  wall arx aliciaroom_mur02.jpg\n}\n\nroom add 500 350 500 room\n'

    assert.equal(prettifyRoomsOf(input), expected)
    assert.equal(prettifyRoomsOf(expected), expected)
  })

  void it('keeps the comments, the quoted names and their braces', () => {
    const input = 'define x {  # the block\n\tfloor custom "my # stone {a}.jpg"   # the file\n\t# a comment { }\n}\n'
    const expected = 'define x { # the block\n  floor custom "my # stone {a}.jpg" # the file\n  # a comment { }\n}\n'

    assert.equal(prettifyRoomsOf(input), expected)
    assert.equal(prettifyRoomsOf(expected), expected)
  })

  void it('normalizes the braces of a definition and keeps the old texture spelling', () => {
    const input = 'define room{\n\tfloor custom textures [stone]-office.jpg fit-y\n}\nroom add 100 100 100 room'
    const expected = 'define room {\n  floor custom textures [stone]-office.jpg fit-y\n}\n\nroom add 100 100 100 room'

    assert.equal(prettifyRoomsOf(input), expected)
    assert.equal(prettifyRoomsOf(expected), expected)
  })

  void it('moves the pragma lines first, then the define blocks, and separates them with empty lines', () => {
    const input = [
      '# header',
      '# docs',
      '',
      'room add 100 100 100 plane',
      '',
      'define plane {',
      '  floor arx a.jpg',
      '}',
      '',
      '$h = 300',
      '',
      '# the pool',
      'define pool {',
      '  wall arx b.jpg',
      '}',
      '',
      'pragma tile-size 50',
      '',
      'with light',
      '',
    ].join('\n')
    const expected = [
      '# header',
      '# docs',
      '',
      'pragma tile-size 50',
      '',
      'define plane {',
      '  floor arx a.jpg',
      '}',
      '',
      '# the pool',
      'define pool {',
      '  wall arx b.jpg',
      '}',
      '',
      'room add 100 100 100 plane',
      '',
      '$h = 300',
      '',
      'with light',
      '',
    ].join('\n')

    assert.equal(prettifyRoomsOf(input), expected)
    assert.equal(prettifyRoomsOf(expected), expected)
  })

  void it('drops the empty lines at the ends and keeps the last line end', () => {
    assert.equal(
      prettifyRoomsOf('\n\ndefine room {\n  floor arx a.jpg\n}\n\n\n'),
      'define room {\n  floor arx a.jpg\n}\n',
    )
    assert.equal(prettifyRoomsOf('room add 100 100 100 default'), 'room add 100 100 100 default')
    assert.equal(prettifyRoomsOf(' \n\t\n'), '')
    assert.equal(
      prettifyRoomsOf('define room {\r\n\tfloor arx a.jpg\r\n}\r\n'),
      'define room {\n  floor arx a.jpg\n}\n',
    )
  })

  void it('keeps the parsed document of the source', () => {
    const source =
      'pragma tile-size 50\n\ndefine plane {\n\tfloor   custom "jorge-[stone].jpg"\n}\n\nroom add 100 500 100 plane\nwith light\n'
    const formatted = prettifyRoomsOf(source)

    assert.deepEqual(parseRooms(formatted).document, parseRooms(source).document)
    assert.deepEqual(parseRooms(formatted).diagnostics, [])
  })
})
