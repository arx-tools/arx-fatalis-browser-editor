import { acceptCompletion, autocompletion, type CompletionSource } from '@codemirror/autocomplete'
import type { Extension } from '@codemirror/state'
import { keymap } from '@codemirror/view'

/**
 * The renderers the completion adds to its rows: the type of the `addToOptions` of the autocompletion, which the package
 * does not export on its own.
 */
export type CompletionAddToOptions = NonNullable<NonNullable<Parameters<typeof autocompletion>[0]>['addToOptions']>

/**
 * The Tab of the completion list: it takes the choice under the cursor.
 *
 * @remarks
 * The list of the choices is accepted with Enter, the way the code mirror has it, and the author of a source types with
 * Tab as well: the Tab of the list takes the choice, and a Tab without a list falls through to the indentation of the
 * field below it (2026-12-14, the owner: the Tab indented the whole line at the end of a completion).
 */
export const completionTabKeymap = keymap.of([{ key: 'Tab', run: acceptCompletion }])

/**
 * Reads the extension of the completions of the field.
 *
 * @param source The source the host gives, or nothing when it has no completions.
 * @param options The renderers the rows of the list take, or nothing when the host has none.
 *
 * @returns The extension of the list, or nothing when the host has no source.
 */
export function completionExtensionOf(
  source: CompletionSource | undefined,
  options: CompletionAddToOptions | undefined,
): Extension[] {
  if (source === undefined) {
    return []
  }

  if (options === undefined) {
    return [autocompletion({ override: [source] })]
  }

  return [autocompletion({ override: [source], addToOptions: options })]
}
