import { describe, it, type TestContext } from 'node:test'
import { parseRooms } from '../../../src/generator/roomsDsl/parse.ts'
import type { RoomsOperation } from '../../../src/generator/roomsDsl/types.ts'

/**
 * The source of a flat plane, the one a blank level of the editor starts from.
 */
const FLAT_SOURCE = `# the plane of the blank level
define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 1100 500 1100 plane
with light
`

/**
 * Reads the rooms of a document.
 *
 * @param source The source to parse.
 *
 * @returns The room operations, in order.
 */
function roomsOf(source: string): Array<RoomsOperation & { readonly type: 'room' }> {
  const { document } = parseRooms(source)
  const rooms: Array<RoomsOperation & { readonly type: 'room' }> = []

  for (const operation of document.operations) {
    if (operation.type === 'room') {
      rooms.push(operation)
    }
  }

  return rooms
}

void describe('parseRooms', () => {
  void it('reads the definition of a plane and the room of the source', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(FLAT_SOURCE)

    t.assert.deepStrictEqual(diagnostics, [])

    const plane = document.definitions.get('plane')

    t.assert.strictEqual(plane?.faces.size, 1)
    t.assert.deepStrictEqual([...(plane?.faces.keys() ?? [])], ['floor'])
    t.assert.deepStrictEqual(plane?.faces.get('floor'), {
      filename: 'jorge-[stone].jpg',
      source: 'custom',
      fitX: false,
      fitY: false,
      scale: 1,
    })

    t.assert.deepStrictEqual(document.operations, [
      { type: 'room', size: { x: 1100, y: 500, z: 1100 }, definition: 'plane', alignments: [], line: 8 },
      { type: 'light', brightness: 1, line: 9 },
    ])
  })

  void it('reads the comments out of the source', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define plane { # the block
  floor custom jorge-[stone].jpg # the file
}

room add 100 500 100 plane
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.operations.length, 1)
  })

  void it('reads a quoted file name as one word', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define plane {
  floor custom "my stone.jpg"
}

room add 100 500 100 plane
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.definitions.get('plane')?.faces.get('floor')?.filename, 'my stone.jpg')
  })

  void it('reads the single quote of a file name too', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define plane {
  floor custom 'my stone.jpg'
}

room add 100 500 100 plane
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.definitions.get('plane')?.faces.get('floor')?.filename, 'my stone.jpg')
  })

  void it('reads the file name of a custom texture', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  floor custom [stone]-floor.jpg
}

room add 500 500 500 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.deepStrictEqual(document.definitions.get('room')?.faces.get('floor'), {
      filename: '[stone]-floor.jpg',
      source: 'custom',
      fitX: false,
      fitY: false,
      scale: 1,
    })
  })

  void it('reads the folder of the old format of a custom texture, and leaves it out', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  floor custom textures [stone]-floor.jpg stretch
}

room add 500 500 500 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.deepStrictEqual(document.definitions.get('room')?.faces.get('floor'), {
      filename: '[stone]-floor.jpg',
      source: 'custom',
      fitX: true,
      fitY: true,
      scale: 1,
    })
  })

  void it('reads a texture of the game', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  wall arx aliciaroom_mur02.jpg
}

room add 500 500 500 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.definitions.get('room')?.faces.get('east')?.source, 'arx')
    t.assert.strictEqual(document.definitions.get('room')?.faces.get('west')?.filename, 'aliciaroom_mur02.jpg')
  })

  void it('reads the three modifiers of a face', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  ceiling off
  floor custom floor.jpg fit-x
  wall custom wall.jpg stretch
}

room add 500 500 500 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.deepStrictEqual(document.definitions.get('room')?.faces.get('floor'), {
      filename: 'floor.jpg',
      source: 'custom',
      fitX: true,
      fitY: false,
      scale: 1,
    })
    t.assert.deepStrictEqual(document.definitions.get('room')?.faces.get('north'), {
      filename: 'wall.jpg',
      source: 'custom',
      fitX: true,
      fitY: true,
      scale: 1,
    })
  })

  void it('reads the scale of a face', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  floor custom floor.jpg scale:1.5
}

room add 500 500 500 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.definitions.get('room')?.faces.get('floor')?.scale, 1.5)
  })

  void it('lets a specific wall override the four of a wall', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  wall custom wall.jpg
  wall-north custom north.jpg
}

room add 500 500 500 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.definitions.get('room')?.faces.get('north')?.filename, 'north.jpg')
    t.assert.strictEqual(document.definitions.get('room')?.faces.get('south')?.filename, 'wall.jpg')
  })

  void it('removes a face a later line turns off', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  wall custom wall.jpg
  wall-north off
}

room add 500 500 500 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.definitions.get('room')?.faces.has('north'), false)
    t.assert.strictEqual(document.definitions.get('room')?.faces.has('south'), true)
  })

  void it('reads the alignments of a room in the order of the source', (t: TestContext) => {
    const rooms = roomsOf(`define room {
  floor custom floor.jpg
}

room add 500 500 500 room z++ y- x
`)

    t.assert.deepStrictEqual(rooms[0]?.alignments, ['z++', 'y-', 'x'])
  })

  void it('reads the brightness of a light', (t: TestContext) => {
    const source = `define room {
  floor custom floor.jpg
}

room add 500 500 500 room
with light dim

room add 100 100 100 room
with light 25%
`
    const { document, diagnostics } = parseRooms(source)
    const lights = document.operations.filter((operation) => {
      return operation.type === 'light'
    })

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.deepStrictEqual(
      lights.map((light) => {
        return light.brightness
      }),
      [0.5, 0.25],
    )
  })

  void it('resolves a definition the source writes after the room', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`room add 500 500 500 room

define room {
  floor custom floor.jpg
}
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(
      roomsOf(`define room {
  floor custom floor.jpg
}

room add 500 500 500 room
`).length,
      1,
    )
    t.assert.strictEqual(document.operations.length, 1)
  })
})

void describe('the diagnostics of parseRooms', () => {
  void it('reports an unknown command with its place', (t: TestContext) => {
    const { diagnostics } = parseRooms('curse room\n')

    t.assert.deepStrictEqual(diagnostics, [
      {
        message: 'The command "curse" is not known: use "define", "room", "with", "cursor" or "pragma".',
        severity: 'error',
        line: 1,
        column: 1,
        endColumn: 6,
      },
    ])
  })

  void it('gives the token of the problem its end column, so the editor can underline it', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  ground custom floor.jpg
}
`)

    t.assert.deepStrictEqual(diagnostics, [
      {
        message: 'The word "ground" is not a face of a room: use "floor", "ceiling", "wall" or "wall-<direction>".',
        severity: 'error',
        line: 2,
        column: 3,
        endColumn: 9,
      },
    ])
  })

  void it('gives the definition of a room its end column', (t: TestContext) => {
    const { diagnostics } = parseRooms('room add 500 500 500 nope\n')

    t.assert.deepStrictEqual(diagnostics, [
      { message: 'The definition "nope" is not known.', severity: 'error', line: 1, column: 22, endColumn: 26 },
    ])
  })

  void it('underlines the rest of the line of a quoted text that is not closed', (t: TestContext) => {
    const source = '  floor custom "floor.jpg'
    const { diagnostics } = parseRooms(source)
    const quoted = diagnostics.find((candidate) => {
      return candidate.message === 'The quoted text is not closed.'
    })

    t.assert.deepStrictEqual(quoted, {
      message: 'The quoted text is not closed.',
      severity: 'error',
      line: 1,
      column: 16,
      endColumn: source.length + 1,
    })
  })

  void it('reports a face that is not one of the six', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  ground custom floor.jpg
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /"ground" is not a face/u)
  })

  void it('reports a face without a texture', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /has no texture/u)
  })

  void it('reports a texture source that is not known', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor weird floor.jpg
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /source "weird" is not known/u)
  })

  void it('reports a broken scale', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom floor.jpg scale:0
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /not a positive number/u)
  })

  void it('reports a misspelled modifier at the word of it', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  wall arx ALICIAROOM_MUR01 fit-xy
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /word "fit-xy" is not a modifier/u)
    t.assert.strictEqual(diagnostics[0]?.line, 2)
    t.assert.strictEqual(diagnostics[0]?.column, 29)
    t.assert.strictEqual(diagnostics[0]?.endColumn, 35)
  })

  void it('reports any word after the file of an arx face at the word', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  wall arx ALICIAROOM_MUR01 anything
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /word "anything" is not a modifier/u)
    t.assert.strictEqual(diagnostics[0]?.line, 2)
    t.assert.strictEqual(diagnostics[0]?.column, 29)
  })

  void it('reports a second modifier after the first one at the second word', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  wall arx ALICIAROOM_MUR01 fit-x fit-y
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /one modifier/u)
    t.assert.strictEqual(diagnostics[0]?.column, 35)
  })

  void it('reports the word after the file of a custom face at the word', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  wall custom textures forest.bmp anything
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /word "anything" is not a modifier/u)
    t.assert.strictEqual(diagnostics[0]?.column, 35)
  })

  void it('keeps a file name that starts with fit- as the file of the face', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  wall custom fit-texture.jpg
}
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.definitions.get('room')?.faces.get('north')?.filename, 'fit-texture.jpg')
  })

  void it('reports a size that is not a length of zero or more', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 500 -5 500 room
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /is not a length of zero or more/u)
  })

  void it('accepts a room of zero width, height or depth', (t: TestContext) => {
    const { diagnostics, document } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 0 0 50 room
room add 20 0 300 room x++ y+ z--
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.operations.length, 2)
  })

  void it('reports an alignment that is not known', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 500 500 500 room upward
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /alignment "upward" is not known/u)
  })

  void it('reports a room of a definition the source does not have, and leaves the room out', (t: TestContext) => {
    const { document, diagnostics } = parseRooms('room add 500 500 500 nowhere\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /definition "nowhere" is not known/u)
    t.assert.deepStrictEqual(document.operations, [])
  })

  void it('reports a light before a room', (t: TestContext) => {
    const { diagnostics } = parseRooms('with light\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /needs a room before it/u)
  })

  void it('reports a definition that is not closed', (t: TestContext) => {
    const { diagnostics } = parseRooms('define room {\n  floor custom floor.jpg\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /missing "\}"/u)
    t.assert.strictEqual(diagnostics[0]?.line, 2)
  })

  void it('reports a definition that is not opened', (t: TestContext) => {
    const { diagnostics } = parseRooms('define room\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /missing "\{"/u)
  })

  void it('reads a block whose opening brace is missing, and keeps its faces', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define door
  floor custom door.jpg
  wall custom wall.jpg
}

room add 100 200 100 door
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /missing "\{"/u)
    t.assert.strictEqual(document.definitions.get('door')?.faces.get('floor')?.filename, 'door.jpg')
    t.assert.strictEqual(
      document.operations.filter((operation) => {
        return operation.type === 'room'
      }).length,
      1,
    )
  })

  void it('closes a block at the next operation, and keeps its faces', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define door {
  floor custom door.jpg
room add 100 200 100 door
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /missing "\}"/u)
    t.assert.strictEqual(diagnostics[0]?.line, 2)
    t.assert.strictEqual(document.definitions.get('door')?.faces.get('floor')?.filename, 'door.jpg')
    t.assert.strictEqual(
      document.operations.filter((operation) => {
        return operation.type === 'room'
      }).length,
      1,
    )
  })

  void it('keeps the default texture of a face whose line is wrong', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define door {
  floor arx door.jpg fit-xy
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /not a modifier/u)
    t.assert.strictEqual(document.definitions.get('door')?.faces.get('floor')?.filename, 'jorge-[stone].jpg')
  })

  void it('reports a definition that is already defined', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom one.jpg
}

define room {
  floor custom two.jpg
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /is already defined/u)
  })

  void it('tells a warning from an error', (t: TestContext) => {
    const duplicate = parseRooms(`define room {
  floor off
}

define room {
  floor off
}

cursor restore nope
`).diagnostics

    t.assert.deepStrictEqual(
      duplicate.map((diagnostic) => {
        return diagnostic.severity
      }),
      ['warning', 'warning'],
    )

    const secondModifier = parseRooms(`define room {
  wall arx a.jpg fit-x fit-y
}

room add 1 1 1 room
`).diagnostics

    t.assert.deepStrictEqual(
      secondModifier.map((diagnostic) => {
        return diagnostic.severity
      }),
      ['warning'],
    )

    const error = parseRooms('curse here\n').diagnostics

    t.assert.deepStrictEqual(
      error.map((diagnostic) => {
        return diagnostic.severity
      }),
      ['error'],
    )
  })

  void it('reports a duplicate definition before the shape of its line', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define window {
  floor custom one.jpg
}

define window {}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /Duplicate definition/u)
    t.assert.strictEqual(diagnostics[0]?.line, 5)
  })

  void it('reports a quoted word that is not closed', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom "one.jpg
}
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /is not closed/u)
    t.assert.strictEqual(diagnostics[0]?.line, 2)
  })

  void it('reports a closing brace without a definition', (t: TestContext) => {
    const { diagnostics } = parseRooms('}\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /has no definition to close/u)
  })

  void it('reports a "with" that is not a light', (t: TestContext) => {
    const { diagnostics } = parseRooms('with fog\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /needs the word "light"/u)
  })

  void it('reports a "room" that is neither an add nor a remove', (t: TestContext) => {
    const { diagnostics } = parseRooms('room subtract 500 500 500 room\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /the word after "room" is "subtract"/u)
    t.assert.match(diagnostics[0]?.message ?? '', /starts with "add" or "remove"/u)
  })

  void it('reports a room line without the add or remove word', (t: TestContext) => {
    const { diagnostics } = parseRooms('room\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /missing "add" or "remove" after "room"/u)
  })

  void it('reports a room remove without a room before it', (t: TestContext) => {
    const { diagnostics } = parseRooms('room remove 100 300 100 column y-\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /needs a room before it/u)
  })

  void it('reads a room remove after the room it cuts, without stepping the number', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`room add 700 300 700 default
room remove 100 300 100 default y-
room add 100 100 100 default
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.deepStrictEqual(
      document.operations.map((operation) => {
        return operation.type
      }),
      ['room', 'room-remove', 'room'],
    )
  })

  void it('names the missing pieces of a room remove', (t: TestContext) => {
    const { diagnostics } = parseRooms(`room add 700 300 700 default
room remove 100
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /"room remove" is missing: y size, z size, definition name/u)
  })

  void it('names the missing pieces of a room add', (t: TestContext) => {
    const { diagnostics } = parseRooms('room add 100\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /missing: y size, z size, definition name/u)
  })

  void it('reports a cursor line without an action', (t: TestContext) => {
    const { diagnostics } = parseRooms('cursor\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /missing "save", "restore" or "move"/u)
  })

  void it('names the missing offsets of a cursor move', (t: TestContext) => {
    const { diagnostics } = parseRooms('cursor move 10\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /missing: y offset, z offset/u)
  })

  void it('reports the opening brace that is not the last token', (t: TestContext) => {
    const { diagnostics } = parseRooms('define room {}\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /the opening "\{" has to be the last token/u)
  })

  void it('reports a light with two brightnesses', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 100 100 100 room
with light dim 50%
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /takes one brightness/u)
  })

  void it('reports a brightness that is not known', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 100 100 100 room
with light bright
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /Invalid brightness level: use "dim" or a value between 0% and 100%/u)
  })

  void it('reports a brightness above a hundred percent', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 100 100 100 room
with light 200%
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /Invalid brightness level: use "dim" or a value between 0% and 100%/u)
  })
})

void describe('parseRooms: cursor, variables and the default definition', () => {
  void it('reads the save and the restore of a cursor, in order', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 100 100 100 room
cursor save a
room add 100 100 100 room
cursor restore a
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.deepStrictEqual(
      document.operations.filter((operation) => {
        return operation.type === 'cursor'
      }),
      [
        { type: 'cursor', action: 'save', name: 'a', line: 6 },
        { type: 'cursor', action: 'restore', name: 'a', line: 8 },
      ],
    )
  })

  void it('reports a restore of a name the source has not saved', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 100 100 100 room
cursor restore nope
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /"nope"/u)
  })

  void it('reads a cursor move with its offsets', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 100 100 100 room
cursor move 0 0 50
room add 100 100 100 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.deepStrictEqual(document.operations[1], {
      type: 'cursor-move',
      offset: { x: 0, y: 0, z: 50 },
      line: 6,
    })
  })

  void it('resolves a variable in the sizes of a room', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

$height = 400
room add 400 $height 400 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.deepStrictEqual(document.operations[0], {
      type: 'room',
      size: { x: 400, y: 400, z: 400 },
      definition: 'room',
      alignments: [],
      line: 6,
    })
  })

  void it('resolves a variable that stands for an alignment', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

$align = z++ x-
room add 400 400 400 room $align
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.deepStrictEqual((document.operations[0] as { alignments: readonly string[] }).alignments, ['z++', 'x-'])
  })

  void it('resolves a variable in the texture of a face', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`$wall = arx aliciaroom_mur01.jpg
define room {
  floor custom floor.jpg
  wall $wall
}

room add 400 400 400 room
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.definitions.get('room')?.faces.get('north')?.filename, 'aliciaroom_mur01.jpg')
    t.assert.strictEqual(document.definitions.get('room')?.faces.get('north')?.source, 'arx')
  })

  void it('reports a variable that is not known', (t: TestContext) => {
    const { diagnostics } = parseRooms(`define room {
  floor custom floor.jpg
}

room add 100 $height 100 room
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /variable "\$height" is not known/u)
  })

  void it('reports a variable that is defined twice', (t: TestContext) => {
    const { diagnostics } = parseRooms(`$height = 400
$height = 500
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /already defined/u)
  })

  void it('reports a variable without a value', (t: TestContext) => {
    const { diagnostics } = parseRooms(`$height =
`)

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /has no value/u)
  })

  void it('reads a room of the default definition without a definition of its own', (t: TestContext) => {
    const { document, diagnostics } = parseRooms('room add 500 300 500 default\n')

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.operations.length, 1)
  })

  void it('lets a definition of the source take the name of the default one', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`define default {
  floor custom own.jpg
}

room add 500 300 500 default
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.definitions.get('default')?.faces.get('floor')?.filename, 'own.jpg')
  })
})

void describe('parseRooms: the pragma of the tile size', () => {
  void it('reads a tile size pragma', (t: TestContext) => {
    const { document, diagnostics } = parseRooms(`pragma tile-size 50
room add 100 100 100 default
`)

    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.tileSize, 50)
  })

  void it('keeps a `# pragma` line a comment', (t: TestContext) => {
    const { document, diagnostics } = parseRooms('# pragma tile-size 100\nroom add 100 100 100 default\n')

    // the `#` is always a comment: a commented-out pragma sets nothing (2026-12-07, the owner)
    t.assert.deepStrictEqual(diagnostics, [])
    t.assert.strictEqual(document.tileSize, undefined)
  })

  void it('takes the last pragma of the source', (t: TestContext) => {
    const { document } = parseRooms(`pragma tile-size 50
pragma tile-size 100
`)

    t.assert.strictEqual(document.tileSize, 100)
  })

  void it('reports a tile size that is not a whole number between one and a hundred', (t: TestContext) => {
    const messages = ['0', '101', '50.5', 'abc'].map((value) => {
      return parseRooms(`pragma tile-size ${value}\n`).diagnostics[0]?.message ?? ''
    })

    t.assert.strictEqual(messages.length, 4)
    t.assert.ok(
      messages.every((message) => {
        return message.includes('whole number between 1 and 100')
      }),
    )
  })

  void it('reads the two spellings of the pragma as synonyms', (t: TestContext) => {
    t.assert.strictEqual(parseRooms('pragma tilesize 50\n').document.tileSize, 50)
    t.assert.strictEqual(parseRooms('pragma tile-size 50\n').document.tileSize, 50)
  })

  void it('reports a pragma that is not known', (t: TestContext) => {
    const { diagnostics } = parseRooms('pragma nope 50\n')

    t.assert.strictEqual(diagnostics.length, 1)
    t.assert.match(diagnostics[0]?.message ?? '', /is not known/u)
  })
})
