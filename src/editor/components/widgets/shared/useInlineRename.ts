import { shallowRef, type ShallowRef } from 'vue'

/**
 * What a row of a list hands to {@link useInlineRename}: the text of the field and the write of the commit.
 */
export type InlineRenameOptions = {
  /**
   * Reads the name the field starts with.
   *
   * @param id The id of the row.
   */
  readonly valueOf: (id: number) => string
  /**
   * Writes the name the author typed.
   *
   * @param id The id of the row.
   * @param value The new name.
   */
  readonly commitOf: (id: number, value: string) => void
  /**
   * Paints the row in the view while the name is typed.
   *
   * @param id The id of the row, or `undefined` when the rename closes.
   */
  readonly highlightOf?: (id: number | undefined) => void
  /**
   * Tells whether the row can be renamed.
   *
   * @param id The id of the row.
   *
   * @returns True when the row has a name to edit.
   */
  readonly allowedOf?: (id: number) => boolean
}

/**
 * The state of a rename in a row of a list.
 */
export type InlineRename = {
  /**
   * The id of the row being renamed.
   */
  readonly renaming: ShallowRef<number | undefined>
  /**
   * The text of the field.
   */
  readonly draft: ShallowRef<string>
  /**
   * Opens the field of a row.
   */
  readonly startRename: (id: number) => void
  /**
   * Writes the name on the row, and closes the field.
   */
  readonly commitRename: () => void
  /**
   * Closes the field of a row, and keeps the name it had.
   */
  readonly cancelRename: () => void
}

/**
 * The state of the rename of a row of a list: the id, the draft, and the start, commit and cancel of the field.
 *
 * @remarks
 * The group inspector and the room inspector rename a row in the row itself. The state is the same; the commit and the
 * preview of the row differ, so those come from the host through {@link InlineRenameOptions}.
 *
 * @param options The callbacks of the host.
 *
 * @returns The state and the actions of the rename.
 */
export function useInlineRename(options: InlineRenameOptions): InlineRename {
  const renaming = shallowRef<number | undefined>(undefined)
  const draft = shallowRef('')

  /**
   * Opens the field of a row.
   *
   * @param id The id of the row.
   */
  function startRename(id: number): void {
    if (options.allowedOf !== undefined && !options.allowedOf(id)) {
      return
    }

    renaming.value = id
    options.highlightOf?.(id)
    draft.value = options.valueOf(id)
  }

  /**
   * Writes the name the author typed on the row, and closes the field.
   */
  function commitRename(): void {
    const id = renaming.value

    if (id === undefined) {
      return
    }

    renaming.value = undefined
    options.highlightOf?.(undefined)
    options.commitOf(id, draft.value)
  }

  /**
   * Closes the field of a row, and keeps the name it had.
   */
  function cancelRename(): void {
    if (renaming.value === undefined) {
      return
    }

    renaming.value = undefined
    options.highlightOf?.(undefined)
  }

  return { renaming, draft, startRename, commitRename, cancelRename }
}
