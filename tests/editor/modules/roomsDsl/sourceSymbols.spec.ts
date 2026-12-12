import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  declarationOf,
  occurrencesOf,
  roomsSymbolsOf,
  symbolAt,
  type RoomsSymbol,
} from '../../../../src/editor/modules/roomsDsl/sourceSymbols.ts'

/**
 * A source with every name the editor reads: a definition, a reference, two variables and a saved cursor.
 */
const SOURCE = `$base = 400
$height = $base
# define commented {
define corridor {
  floor custom corridor.jpg
  ceiling off
}
room add 100 $height 100 corridor
room add 200 $height 200 corridor x+
cursor save start
cursor restore start
`

/**
 * The text a symbol covers in a source.
 *
 * @param source The source the symbol was read from.
 * @param symbol The symbol to read.
 *
 * @returns The word of the source.
 */
function wordIn(source: string, symbol: RoomsSymbol | undefined): string {
  if (symbol === undefined) {
    return ''
  }

  return source.slice(symbol.from, symbol.to)
}

/**
 * The text a symbol covers in the source of the test.
 *
 * @param symbol The symbol to read.
 *
 * @returns The word of the source.
 */
function wordOf(symbol: RoomsSymbol | undefined): string {
  return wordIn(SOURCE, symbol)
}

void describe('roomsSymbolsOf', () => {
  void it('reads the definition and the rooms that name it', () => {
    const symbols = roomsSymbolsOf(SOURCE)
    const definitions = symbols.symbols.filter((symbol) => {
      return symbol.group === 'definition'
    })

    assert.deepEqual(
      definitions.map((symbol) => {
        return { kind: symbol.kind, name: symbol.name, word: wordOf(symbol), line: symbol.line }
      }),
      [
        { kind: 'definition', name: 'corridor', word: 'corridor', line: 4 },
        { kind: 'definition-reference', name: 'corridor', word: 'corridor', line: 8 },
        { kind: 'definition-reference', name: 'corridor', word: 'corridor', line: 9 },
      ],
    )
  })

  void it('reads the value of a variable and the variables it stands for', () => {
    const symbols = roomsSymbolsOf(SOURCE)

    assert.deepEqual(symbols.variables.get('base'), { value: '400', resolved: '400', line: 1 })
    assert.deepEqual(symbols.variables.get('height'), { value: '$base', resolved: '400', line: 2 })
  })

  void it('reads every use of a variable, and the line of its declaration', () => {
    const symbols = roomsSymbolsOf(SOURCE)
    const uses = symbols.symbols.filter((symbol) => {
      return symbol.kind === 'variable'
    })

    assert.deepEqual(
      uses.map((symbol) => {
        return { word: wordOf(symbol), line: symbol.line }
      }),
      [
        { word: '$base', line: 2 },
        { word: '$height', line: 8 },
        { word: '$height', line: 9 },
      ],
    )

    const declaration = symbols.symbols.find((symbol) => {
      return symbol.kind === 'variable-definition' && symbol.name === 'base'
    })

    assert.equal(wordOf(declaration), '$base')
    assert.equal(declaration?.sigil, '$')
  })

  void it('reads a definition a variable of the sizes stands in front of', () => {
    const source = '$w = 100\nroom add $w 100 $w corridor\n'
    const symbols = roomsSymbolsOf(source)
    const reference = symbols.symbols.find((symbol) => {
      return symbol.kind === 'definition-reference'
    })

    // the definition is the sixth word the parser reads, and the fifth one of the text
    assert.equal(wordIn(source, reference), 'corridor')
    assert.equal(reference?.column, 20)
  })

  void it('takes a definition word written with a variable for a use, and not for a reference', () => {
    const symbols = roomsSymbolsOf('$room = corridor\nroom add 100 100 100 $room\n')

    assert.equal(
      symbols.symbols.some((symbol) => {
        return symbol.kind === 'definition-reference'
      }),
      false,
    )
    assert.equal(
      symbols.symbols.some((symbol) => {
        return symbol.kind === 'variable' && symbol.name === 'room' && symbol.line === 2
      }),
      true,
    )
  })

  void it('reads both lines of a saved cursor', () => {
    const symbols = roomsSymbolsOf(SOURCE)
    const cursors = symbols.symbols.filter((symbol) => {
      return symbol.group === 'cursor'
    })

    assert.deepEqual(
      cursors.map((symbol) => {
        return { kind: symbol.kind, name: symbol.name, line: symbol.line }
      }),
      [
        { kind: 'cursor-save', name: 'start', line: 10 },
        { kind: 'cursor-restore', name: 'start', line: 11 },
      ],
    )
  })

  void it('reads no name of a comment, and stops the words at the quoted ones', () => {
    const symbols = roomsSymbolsOf('# $hidden = 1\n# define commented {\ndefine room {\n}\n')

    assert.deepEqual(
      symbols.symbols.map((symbol) => {
        return { kind: symbol.kind, name: symbol.name, line: symbol.line }
      }),
      [{ kind: 'definition', name: 'room', line: 3 }],
    )
    assert.equal(symbols.variables.size, 0)
  })

  void it('keeps the quotes of a quoted name in the place of it', () => {
    const source = 'define "my room" {\n}\nroom add 100 100 100 "my room"\n'
    const symbols = roomsSymbolsOf(source)
    const reference = symbols.symbols.find((symbol) => {
      return symbol.kind === 'definition-reference'
    })

    assert.equal(declarationOf(symbols, reference as RoomsSymbol)?.name, 'my room')
    assert.equal(wordIn(source, reference), '"my room"')
    assert.equal(reference?.quoted, true)
  })

  void it('reads the names in the order of the text', () => {
    const symbols = roomsSymbolsOf(SOURCE)
    const places = symbols.symbols.map((symbol) => {
      return symbol.from
    })

    assert.deepEqual(
      places,
      places.toSorted((one, other) => {
        return one - other
      }),
    )
  })
})

void describe('symbolAt', () => {
  void it('reads the name a place stands on, and nothing between the names', () => {
    const symbols = roomsSymbolsOf(SOURCE)
    const reference = symbols.symbols.find((symbol) => {
      return symbol.kind === 'definition-reference'
    })

    assert.notEqual(reference, undefined)
    assert.equal(symbolAt(symbols, reference?.from ?? 0)?.name, 'corridor')
    assert.equal(symbolAt(symbols, (reference?.to ?? 0) - 1)?.name, 'corridor')
    assert.equal(symbolAt(symbols, reference?.to ?? 0), undefined)
    // the space after the first name of the source is not a name
    assert.equal(symbolAt(symbols, 5), undefined)
  })
})

void describe('declarationOf', () => {
  void it('finds the define line of a reference and the line of a variable use', () => {
    const symbols = roomsSymbolsOf(SOURCE)
    const reference = symbols.symbols.find((symbol) => {
      return symbol.kind === 'definition-reference'
    })
    const use = symbols.symbols.find((symbol) => {
      return symbol.kind === 'variable' && symbol.name === 'height'
    })

    assert.notEqual(reference, undefined)
    assert.notEqual(use, undefined)
    assert.equal(declarationOf(symbols, reference as RoomsSymbol)?.line, 4)
    assert.equal(declarationOf(symbols, use as RoomsSymbol)?.line, 2)
  })

  void it('has no declaration for the built-in default definition', () => {
    const symbols = roomsSymbolsOf('room add 100 100 100 default\n')
    const reference = symbols.symbols.find((symbol) => {
      return symbol.kind === 'definition-reference'
    })

    assert.notEqual(reference, undefined)
    assert.equal(declarationOf(symbols, reference as RoomsSymbol), undefined)
  })
})

void describe('occurrencesOf', () => {
  void it('reads every place of a definition, of a variable and of a cursor', () => {
    const symbols = roomsSymbolsOf(SOURCE)
    function wordsOf(symbol: RoomsSymbol): string[] {
      return occurrencesOf(symbols, symbol).map((place) => {
        return `${wordOf(place)}@${String(place.line)}`
      })
    }

    const definition = symbols.symbols.find((symbol) => {
      return symbol.kind === 'definition'
    })
    const variable = symbols.symbols.find((symbol) => {
      return symbol.kind === 'variable-definition' && symbol.name === 'height'
    })
    const cursor = symbols.symbols.find((symbol) => {
      return symbol.kind === 'cursor-save'
    })

    assert.deepEqual(wordsOf(definition as RoomsSymbol), ['corridor@4', 'corridor@8', 'corridor@9'])
    assert.deepEqual(wordsOf(variable as RoomsSymbol), ['$height@2', '$height@8', '$height@9'])
    assert.deepEqual(wordsOf(cursor as RoomsSymbol), ['start@10', 'start@11'])
  })
})
