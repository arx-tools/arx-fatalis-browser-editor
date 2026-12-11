import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { compileRooms, RoomsDiagnosticError } from '../../../src/generator/roomsDsl/compile.ts'

/**
 * Where the levels of the test stand, and how their faces are cut.
 */
const OPTIONS = { origin: { x: 0, y: 0, z: 0 }, tileSize: 100 }

void describe('compileRooms', () => {
  void it('builds a source without a problem', () => {
    const level = compileRooms(
      `define room {
  floor custom floor.jpg
}

room add 100 100 100 room
`,
      OPTIONS,
    )

    assert.ok(level.polygons.length > 0)
  })

  void it('builds a room of zero width and depth, which the format allows', () => {
    const level = compileRooms(
      `define room {
  floor custom floor.jpg
}

room add 0 0 50 room
`,
      OPTIONS,
    )

    // the format allows a zero side: the room is valid, and it has no area, so the surface of the level has no piece
    // of it (a phantom room is a place to align a room to, not a face of the level)
    assert.equal(level.polygons.length, 0)
  })

  void it('throws the diagnostics of a source with a problem, with their places', () => {
    let thrown: unknown

    try {
      compileRooms('curse here\n', OPTIONS)
    } catch (error) {
      thrown = error
    }

    if (!(thrown instanceof RoomsDiagnosticError)) {
      throw new TypeError('the source should throw a RoomsDiagnosticError')
    }

    assert.equal(thrown.diagnostics.length, 1)
    assert.deepEqual(thrown.diagnostics[0], {
      message: 'The command "curse" is not known: use "define", "room", "with", "cursor" or "pragma".',
      severity: 'error',
      line: 1,
      column: 1,
      endColumn: 6,
    })
    assert.match(thrown.message, /line 1, column 1/u)
  })

  void it('says how many problems the source has beyond the first one', () => {
    let thrown: unknown

    try {
      compileRooms('curse one\ncurse two\n', OPTIONS)
    } catch (error) {
      thrown = error
    }

    if (!(thrown instanceof RoomsDiagnosticError)) {
      throw new TypeError('the source should throw a RoomsDiagnosticError')
    }

    assert.equal(thrown.diagnostics.length, 2)
    assert.match(thrown.message, /\(and 1 more\)/u)
  })
})
