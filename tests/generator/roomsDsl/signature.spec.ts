import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { parseRooms } from '../../../src/generator/roomsDsl/parse.ts'
import { documentSignatureOf } from '../../../src/generator/roomsDsl/signature.ts'

/**
 * Reads the signature of a source.
 *
 * @param source The source to read.
 *
 * @returns The signature of its document.
 */
function signatureOf(source: string): string {
  return documentSignatureOf(parseRooms(source).document)
}

/**
 * The source of one room with a plain definition.
 */
const ROOM_SOURCE = `define box {
  floor custom a.jpg
  wall custom b.jpg
  ceiling custom c.jpg
}

room add 300 400 300 box
with light 70%
`

void describe('documentSignatureOf', () => {
  void it('reads the same signature for a source that builds the same level', () => {
    const other = `# a comment of the author
define box {
  floor custom a.jpg
  wall custom b.jpg
  ceiling custom c.jpg
}


room add 300 400 300 box
# and one under the room
with light 70%
`

    // a blank line, a comment and the place of a line are not the level
    assert.equal(signatureOf(other), signatureOf(ROOM_SOURCE))
  })

  void it('reads another signature when the level changes', () => {
    assert.notEqual(signatureOf(ROOM_SOURCE.replace('300 400 300', '300 400 500')), signatureOf(ROOM_SOURCE))
    assert.notEqual(signatureOf(ROOM_SOURCE.replace('custom b.jpg', 'custom d.jpg')), signatureOf(ROOM_SOURCE))
    assert.notEqual(signatureOf(ROOM_SOURCE.replace('with light 70%', 'with light 50%')), signatureOf(ROOM_SOURCE))
    assert.notEqual(
      signatureOf(ROOM_SOURCE.replace('room add 300 400 300 box', 'room add 300 400 300 box x++')),
      signatureOf(ROOM_SOURCE),
    )
  })

  void it('reads another signature when the tile size of the pragma changes', () => {
    assert.notEqual(
      signatureOf(`pragma tile-size 50\n${ROOM_SOURCE}`),
      signatureOf(`pragma tile-size 100\n${ROOM_SOURCE}`),
    )
  })

  void it('keeps the order of the definitions and of the operations', () => {
    const swapped = `define box {
  floor custom a.jpg
  wall custom b.jpg
  ceiling custom c.jpg
}

define other {
  floor custom d.jpg
}

room add 300 400 300 box
with light 70%
`

    assert.notEqual(signatureOf(swapped), signatureOf(ROOM_SOURCE))
  })
})
