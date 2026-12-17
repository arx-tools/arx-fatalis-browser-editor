import { describe, it, type TestContext } from 'node:test'
import {
  roomsCompletionChoicesAtOf,
  roomsCompletionChoicesOf,
  type RoomsCompletionChoice,
  type RoomsCompletionTexture,
} from '../../../../src/editor/modules/roomsDsl/completionChoices.ts'

/**
 * A source with a definition, a saved cursor and a variable.
 */
const SOURCE = `$height = 400

define room {
  floor custom jorge-[stone].jpg
  wall off
}

cursor save start
room add 500 $height 500 room
`

/**
 * The choices of the given source and textures, as `label|type|detail`.
 *
 * @param source The source to read.
 *
 * @returns The choices, one text each.
 */
function textsOf(source: string): string[] {
  return roomsCompletionChoicesOf(source, []).map((choice) => {
    return `${choice.label}|${choice.type}|${choice.detail}`
  })
}

/**
 * The choice of a label and a detail, when the list has one.
 *
 * @param source The source to read.
 * @param label The label to find.
 * @param detail The detail to find.
 *
 * @returns The choice, or `undefined`.
 */
function choiceOf(source: string, label: string, detail: string): RoomsCompletionChoice | undefined {
  return roomsCompletionChoicesOf(source, []).find((choice) => {
    return choice.label === label && choice.detail === detail
  })
}

void describe('roomsCompletionChoicesOf', () => {
  void it('offers the words of the language', (t: TestContext) => {
    const texts = textsOf('')

    t.assert.ok(texts.includes('pragma|keyword|command'))
    t.assert.ok(texts.includes('define|keyword|command'))
    t.assert.ok(texts.includes('room|keyword|command'))
    t.assert.ok(texts.includes('floor|keyword|face'))
    t.assert.ok(texts.includes('wall-north|keyword|face'))
    t.assert.ok(texts.includes('arx|enum|source'))
    t.assert.ok(texts.includes('custom|enum|source'))
    t.assert.ok(texts.includes('fit-x|modifier|modifier'))
    t.assert.ok(texts.includes('stretch|modifier|modifier'))
    t.assert.ok(texts.includes('scale:|modifier|modifier'))
    t.assert.ok(texts.includes('x++|property|alignment'))
    t.assert.ok(texts.includes('z--|property|alignment'))
  })

  void it('offers the definitions, the cursors and the variables of the source', (t: TestContext) => {
    t.assert.deepStrictEqual(choiceOf(SOURCE, 'room', 'definition'), {
      label: 'room',
      type: 'class',
      detail: 'definition',
      info: 'A definition from this file, declared with `define`; use its name here.',
    })
    t.assert.deepStrictEqual(choiceOf(SOURCE, 'start', 'cursor'), {
      label: 'start',
      type: 'constant',
      detail: 'cursor',
      info: 'A cursor saved earlier with `cursor save`; `cursor restore` returns to it.',
    })
    t.assert.deepStrictEqual(choiceOf(SOURCE, '$height', 'variable'), {
      label: '$height',
      type: 'variable',
      detail: 'variable',
      info: 'A shorthand for a value defined earlier on a `$name = ...` line; using `$name` puts that value in its place.',
    })
  })

  void it('offers a name once, even when the source writes it twice', (t: TestContext) => {
    const twice = `define room {
  floor off
}

room add 1 1 1 room
room add 2 2 2 room
`

    const rooms = textsOf(twice).filter((text) => {
      return text === 'room|class|definition'
    })

    t.assert.deepStrictEqual(rooms, ['room|class|definition'])
  })

  void it('offers the textures of the level with their source', (t: TestContext) => {
    const choices = roomsCompletionChoicesOf('', [
      { name: 'jorge-[stone].jpg', source: 'custom' },
      { name: 'aliciaroom_mur02.jpg', source: 'arx' },
    ])

    t.assert.deepStrictEqual(choices.slice(-2), [
      {
        label: 'jorge-[stone].jpg',
        type: 'text',
        detail: 'texture (custom)',
        info: 'A texture file that can be used to paint a face.',
      },
      {
        label: 'aliciaroom_mur02.jpg',
        type: 'text',
        detail: 'texture (arx)',
        info: 'A texture file that can be used to paint a face.',
      },
    ])
  })

  void it('puts the words of the language before the names and the textures', (t: TestContext) => {
    const texts = roomsCompletionChoicesOf(SOURCE, [{ name: 'jorge-[stone].jpg', source: 'custom' }]).map((choice) => {
      return choice.label
    })

    const defineIndex = texts.indexOf('define')
    const roomIndex = texts.indexOf('room')
    const textureIndex = texts.indexOf('jorge-[stone].jpg')

    t.assert.ok(defineIndex < roomIndex)
    t.assert.ok(roomIndex < textureIndex)
  })
})

/**
 * A definition with a `wall`, a specific wall, a floor and a ceiling, and a blank line inside it.
 */
const CONTEXT_SOURCE = `pragma tile-size 100

define outside-west {
  ceiling off
  wall custom forest.bmp fit-y
  wall-east custom [stone]-dark-brick-wall.jpg
  floor arx l2_troll_[sand]_ground04.jpg

}

room add 500 500 500 outside-west
with light
cursor save start
cursor restore 
`

/**
 * The textures of the test.
 */
const CONTEXT_TEXTURES: readonly RoomsCompletionTexture[] = [
  { name: 'forest.bmp', source: 'custom' },
  { name: 'l2_troll_[sand]_ground04.jpg', source: 'arx' },
]

/**
 * The labels of the choices at the place of the source after the given word of the text.
 *
 * @param word The word to stand after.
 *
 * @returns The labels of the choices, in the order of the list.
 */
function labelsAtOf(word: string): string[] {
  const at = CONTEXT_SOURCE.indexOf(word)

  return roomsCompletionChoicesAtOf(CONTEXT_SOURCE, at + word.length, CONTEXT_TEXTURES).map((choice) => {
    return choice.label
  })
}

void describe('roomsCompletionChoicesAtOf', () => {
  void it('offers only the faces a definition does not write yet, on a blank line of the definition', (t: TestContext) => {
    const at = CONTEXT_SOURCE.indexOf('ground04.jpg\n\n') + 'ground04.jpg\n'.length

    t.assert.deepStrictEqual(
      roomsCompletionChoicesAtOf(CONTEXT_SOURCE, at, CONTEXT_TEXTURES).map((choice) => {
        return choice.label
      }),
      ['wall-north', 'wall-south', 'wall-west'],
    )
  })

  void it('offers the sources after a face, and the textures of the source after it', (t: TestContext) => {
    t.assert.deepStrictEqual(labelsAtOf('ceiling '), ['arx', 'custom', 'off'])
    t.assert.deepStrictEqual(labelsAtOf('wall custom '), ['forest.bmp'])
    t.assert.deepStrictEqual(labelsAtOf('floor arx '), ['l2_troll_[sand]_ground04.jpg'])
  })

  void it('offers the modifiers after the file of a texture', (t: TestContext) => {
    t.assert.deepStrictEqual(labelsAtOf('l2_troll_[sand]_ground04.jpg'), ['fit-x', 'fit-y', 'stretch', 'scale:'])
  })

  void it('offers no choice in a comment', (t: TestContext) => {
    const source = 'define room {\n  # a note\n}\n'

    t.assert.deepStrictEqual(roomsCompletionChoicesAtOf(source, source.indexOf('# a note') + 4, []), [])
  })

  void it('offers the commands of a line of the top level, and not the words of a command', (t: TestContext) => {
    const at = CONTEXT_SOURCE.indexOf('\n\nroom add')
    const labels = new Set(
      roomsCompletionChoicesAtOf(CONTEXT_SOURCE, at + 1, CONTEXT_TEXTURES).map((choice) => {
        return choice.label
      }),
    )

    t.assert.ok(labels.has('define'))
    t.assert.ok(labels.has('room'))
    t.assert.ok(labels.has('with'))
    t.assert.ok(labels.has('cursor'))
    t.assert.ok(labels.has('pragma'))
    t.assert.ok(!labels.has('add'))
    t.assert.ok(!labels.has('remove'))
    t.assert.ok(!labels.has('light'))
    t.assert.ok(!labels.has('save'))
  })

  void it('offers the words of a command after its own word', (t: TestContext) => {
    t.assert.deepStrictEqual(labelsAtOf('room '), ['add', 'remove'])
    t.assert.deepStrictEqual(labelsAtOf('cursor '), ['save', 'restore', 'move'])
    t.assert.deepStrictEqual(labelsAtOf('with '), ['light'])
    t.assert.deepStrictEqual(labelsAtOf('with light'), ['dim'])
    t.assert.deepStrictEqual(labelsAtOf('pragma'), ['tile-size'])
  })

  void it('offers the definitions after the sizes of a room, and the saved names of a restore', (t: TestContext) => {
    t.assert.deepStrictEqual(labelsAtOf('room add 500 500 500 '), ['outside-west', 'default'])
    t.assert.deepStrictEqual(labelsAtOf('cursor restore '), ['start'])
  })
})
