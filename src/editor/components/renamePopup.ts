/**
 * The request of the input of a rename: the name it edits, the name it shows, and the places of it.
 */
export type RenamePopupRequest = {
  /**
   * The word the input starts with.
   */
  readonly name: string
  /**
   * The name the label shows.
   */
  readonly label: string
  /**
   * How many places of the source carry the name.
   */
  readonly count: number
  /**
   * The left side of the box of the name, on the screen.
   */
  readonly left: number
  /**
   * The bottom of the box of the name, on the screen.
   */
  readonly top: number
  /**
   * The characters a new name can not hold.
   */
  readonly invalidPattern: RegExp
  /**
   * Writes the new name into every place of the source.
   *
   * @param next The new name.
   */
  readonly apply: (next: string) => void
}
