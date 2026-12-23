import type { CodeDiagnostic } from '../editorText/diagnostics.ts'
import { iso885915ByteOf } from './scriptEncoding.ts'

/**
 * Reads the characters of a script that ISO 8859-15 has no letter for.
 *
 * @param text The script to read.
 *
 * @returns The problems of the characters, at their line and column.
 */
export function aslDiagnosticsOf(text: string): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = []
  let line = 1
  let column = 1
  let index = 0

  while (index < text.length) {
    const codePoint = text.codePointAt(index)

    if (codePoint === undefined) {
      break
    }

    const character = String.fromCodePoint(codePoint)
    const { length } = character

    if (iso885915ByteOf(character) === undefined) {
      diagnostics.push({
        severity: 'error',
        line,
        column,
        endColumn: column + length,
        message: `The character ${JSON.stringify(character)} is not in ISO 8859-15 and is left out at export.`,
      })
    }

    if (character === '\n') {
      line = line + 1
      column = 1
    } else {
      column = column + length
    }

    index = index + length
  }

  return diagnostics
}
