import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  aslSymbolsOf,
  assignmentTargetOf,
  definitionInOf,
  describeVariableOf,
  isRenameable,
  jumpTargetAt,
  labelDefinitionOf,
  occurrencesOf,
  symbolAt,
  wordOf,
  type AslSymbol,
} from '../../../../src/editor/modules/asl/sourceSymbols.ts'

/**
 * The script of the owner's example: a local variable set in two event blocks and read by interpolations in three.
 *
 * @remarks
 * The two `SET` lines are the assignments, and the interpolations are the uses: the first use jumps to the `SET` of
 * its block, the second to the one of its block, and the third to the last `SET` above it (2026-12-14, the owner).
 */
const SCRIPT = `ON INIT {
  SET §is_active 0
  HEROSAY "is active: ~§is_active~"
  ACCEPT
}

ON INITEND {
  SET §is_active 1
  HEROSAY "is active: ~§is_active~"
  ACCEPT
}

ON CUSTOM_EVENT {
  HEROSAY "is active: ~§is_active~"
  ACCEPT
}

>>done
goto done
gosub done
`

/**
 * The text a symbol covers in a script.
 *
 * @param source The script the symbol was read from.
 * @param symbol The symbol to read.
 *
 * @returns The word of the script.
 */
function wordIn(source: string, symbol: AslSymbol | undefined): string {
  if (symbol === undefined) {
    return ''
  }

  return source.slice(symbol.from, symbol.to)
}

/**
 * The offset of a place of a script.
 *
 * @param source The script to search.
 * @param text The text to find.
 * @param from The place to search from.
 *
 * @returns The offset of the text, from the start of the script.
 */
function offsetOf(source: string, text: string, from = 0): number {
  return source.indexOf(text, from)
}

void describe('aslSymbolsOf', () => {
  void it('reads the assignments, the interpolations and the labels of a script', () => {
    const symbols = aslSymbolsOf(SCRIPT)
    const isActive = symbols.symbols.filter((symbol) => {
      return symbol.name === 'is_active'
    })

    assert.strictEqual(isActive.length, 5)

    // the two SET lines are the assignments, the three interpolations are the uses
    assert.deepStrictEqual(
      isActive.map((symbol) => {
        return symbol.kind
      }),
      ['variable-assignment', 'variable', 'variable-assignment', 'variable', 'variable'],
    )

    // every place of the variable carries the sigil and the name, the interpolations without their tildes
    assert.deepStrictEqual(
      isActive.map((symbol) => {
        return wordIn(SCRIPT, symbol)
      }),
      ['§is_active', '§is_active', '§is_active', '§is_active', '§is_active'],
    )

    // the labels are the mark and the two jumps to it
    const labels = symbols.symbols.filter((symbol) => {
      return symbol.group === 'label'
    })

    assert.deepStrictEqual(
      labels.map((symbol) => {
        return `${wordIn(SCRIPT, symbol)} ${symbol.kind}`
      }),
      ['done label-definition', 'done label-reference', 'done label-reference'],
    )
  })

  void it('reads the uses of a variable outside the interpolations as uses', () => {
    const source = `SET §x 1
IF (§x == 1) SET_EVENT HEAR ON
INC §x #TMP
SETSCALE §x
SET GROUP §friend
`
    const symbols = aslSymbolsOf(source)
    const x = symbols.symbols.filter((symbol) => {
      return symbol.name === 'x'
    })

    assert.deepStrictEqual(
      x.map((symbol) => {
        return symbol.kind
      }),
      ['variable-assignment', 'variable', 'variable', 'variable'],
    )

    // the use in the condition jumps to the `set` above it
    const condition = x[1]
    const target = jumpTargetAt(symbols, condition.from)

    assert.strictEqual(target?.target.line, 1)
    assert.strictEqual(target?.target.kind, 'variable-assignment')

    // the name after the subcommand of a `set` is a use, and not the target of the assignment
    const friend = symbols.symbols.find((symbol) => {
      return symbol.name === 'friend'
    })

    assert.strictEqual(friend?.kind, 'variable')
  })

  void it('reads the variables of the two sigils apart', () => {
    const source = 'set #x 1\nset $x "a"\nherosay "~#x~ ~$x~"\n'
    const symbols = aslSymbolsOf(source)

    // two assignments and two uses in the interpolations
    assert.strictEqual(symbols.symbols.length, 4)

    const hash = occurrencesOf(
      symbols,
      symbols.symbols.find((symbol) => {
        return symbol.sigil === '#'
      }) ?? symbols.symbols[0],
    )
    const dollar = occurrencesOf(
      symbols,
      symbols.symbols.find((symbol) => {
        return symbol.sigil === '$'
      }) ?? symbols.symbols[0],
    )

    assert.strictEqual(hash.length, 2)
    assert.strictEqual(dollar.length, 2)
  })

  void it('reads the names apart by their sigil and together by their case', () => {
    const source = 'set $Player "a"\nherosay "~$player~"\n'
    const symbols = aslSymbolsOf(source)

    assert.strictEqual(symbols.symbols.length, 2)
    assert.strictEqual(occurrencesOf(symbols, symbols.symbols[0]).length, 2)
  })

  void it('jumps to the assignment above a use, and to the last one of them', () => {
    const symbols = aslSymbolsOf(SCRIPT)

    const uses = symbols.symbols.filter((symbol) => {
      return symbol.kind === 'variable'
    })

    assert.strictEqual(uses.length, 3)

    // the first HEROSAY jumps to the SET of its block
    const first = jumpTargetAt(symbols, uses[0].from)
    assert.strictEqual(wordIn(SCRIPT, first?.target), '§is_active')
    assert.strictEqual(first?.target.kind, 'variable-assignment')
    assert.strictEqual(first?.target.line, 2)

    // the second to the SET of its block
    const second = jumpTargetAt(symbols, uses[1].from)
    assert.strictEqual(second?.target.line, 8)

    // the third jumps to the last SET above it, which is the one of the second block
    const third = jumpTargetAt(symbols, uses[2].from)
    assert.strictEqual(third?.target.line, 8)
  })

  void it('jumps to the first assignment when the script has no assignment above a use', () => {
    const source = 'herosay "~§x~"\nset §x 1\nherosay "~§x~"\n'
    const symbols = aslSymbolsOf(source)
    const use = symbols.symbols.find((symbol) => {
      return symbol.kind === 'variable'
    })

    assert.notStrictEqual(use, undefined)

    const target = assignmentTargetOf(symbols, use!)

    assert.strictEqual(wordIn(source, target), '§x')
    assert.strictEqual(target?.line, 2)
  })

  void it('reads the definition of a name in the other script', () => {
    const main = aslSymbolsOf('set §x 1\n>>done\n')
    const instance = aslSymbolsOf('if (§x == 1) {\n  goto done\n}\n')
    const use = instance.symbols.find((symbol) => {
      return symbol.kind === 'variable'
    })
    const reference = instance.symbols.find((symbol) => {
      return symbol.kind === 'label-reference'
    })
    const system = aslSymbolsOf('herosay "~^amount~"\n')

    assert.strictEqual(definitionInOf(main, use!)?.line, 1)
    assert.strictEqual(definitionInOf(main, reference!)?.line, 2)
    assert.strictEqual(definitionInOf(main, main.symbols[0]), undefined)
    assert.strictEqual(definitionInOf(main, system.symbols[0]), undefined)
  })

  void it('has no jump from an assignment, a system variable or a label mark', () => {
    const symbols = aslSymbolsOf(SCRIPT)
    const assignment = symbols.symbols.find((symbol) => {
      return symbol.kind === 'variable-assignment'
    })
    const label = symbols.symbols.find((symbol) => {
      return symbol.kind === 'label-definition'
    })

    assert.strictEqual(jumpTargetAt(symbols, assignment!.from), undefined)
    assert.strictEqual(jumpTargetAt(symbols, label!.from), undefined)

    const system = aslSymbolsOf('herosay "~^amount~"\n')
    assert.strictEqual(jumpTargetAt(system, system.symbols[0].from), undefined)
  })

  void it('jumps from a goto and a gosub to their label', () => {
    const symbols = aslSymbolsOf(SCRIPT)
    const references = symbols.symbols.filter((symbol) => {
      return symbol.kind === 'label-reference'
    })

    assert.strictEqual(references.length, 2)

    const targets = references.map((reference) => {
      return jumpTargetAt(symbols, reference.from)
    })

    assert.deepStrictEqual(
      targets.map((target) => {
        return target?.target.kind
      }),
      ['label-definition', 'label-definition'],
    )
    assert.deepStrictEqual(
      references.map((reference) => {
        return labelDefinitionOf(symbols, reference)?.line
      }),
      [18, 18],
    )
    assert.deepStrictEqual(
      targets.map((target) => {
        return wordIn(SCRIPT, target?.target)
      }),
      ['done', 'done'],
    )
  })

  void it('reads the symbol under a place, and the places of the name', () => {
    const symbols = aslSymbolsOf(SCRIPT)
    const offset = offsetOf(SCRIPT, '§is_active')
    const symbol = symbolAt(symbols, offset + 2)

    assert.strictEqual(symbol?.name, 'is_active')
    assert.strictEqual(symbol?.line, 2)
    assert.strictEqual(symbol?.column, 7)
    assert.strictEqual(symbolAt(symbols, offsetOf(SCRIPT, 'HEROSAY')), undefined)
  })

  void it('describes the scope and the type of the sigils', () => {
    assert.strictEqual(describeVariableOf('#'), 'global integer variable')
    assert.strictEqual(describeVariableOf('&'), 'global number variable')
    assert.strictEqual(describeVariableOf('$'), 'global string variable')
    assert.strictEqual(describeVariableOf('§'), 'local integer variable')
    assert.strictEqual(describeVariableOf('@'), 'local number variable')
    assert.strictEqual(describeVariableOf('£'), 'local string variable')
    assert.strictEqual(describeVariableOf('^'), 'system variable')
  })

  void it('keeps the system variables out of the rename, and reads the word of a name', () => {
    const symbols = aslSymbolsOf(SCRIPT)
    const variable = symbols.symbols.find((symbol) => {
      return symbol.kind === 'variable'
    })

    assert.strictEqual(isRenameable(variable!), true)
    assert.strictEqual(wordOf(variable!), '§is_active')

    const system = aslSymbolsOf('herosay "~^amount~"\n')

    assert.strictEqual(isRenameable(system.symbols[0]), false)
  })
})
