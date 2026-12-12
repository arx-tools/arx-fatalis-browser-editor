import type { CompletionResult, CompletionSource } from '@codemirror/autocomplete'
import { roomsCompletionChoicesAtOf, type RoomsCompletionTexture } from './completionChoices.ts'

/**
 * The word the completion of a source is about: the letters, the digits, the `$` of a variable, and the brackets, the
 * dots and the dashes of a texture name.
 *
 * @remarks
 * A texture name is `[stone]-office-ceiling-tile.jpg`, so the word of the completion is not the word of the code
 * mirror: the list has to stay open while the author types the brackets and the dots of the name.
 */
const WORD_PATTERN = /[\w$()\-.[\]]*/u

/**
 * Builds the source of the completion of a `.rooms` source.
 *
 * @param texturesOf The textures the level can paint with, read at the moment of the typing (the catalog of a level
 * fills after it opens).
 *
 * @returns The source the field asks for the choices, with the text of the source at the moment of the typing.
 */
export function roomsCompletionSourceOf(texturesOf: () => readonly RoomsCompletionTexture[]): CompletionSource {
  return (context): CompletionResult | null => {
    const word = context.matchBefore(WORD_PATTERN)

    if (word === null || (word.from === word.to && !context.explicit)) {
      return null
    }

    return {
      from: word.from,
      options: roomsCompletionChoicesAtOf(context.state.doc.toString(), word.from, texturesOf()),
      validFor: WORD_PATTERN,
    }
  }
}
